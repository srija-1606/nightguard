import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { logger } from './logger.js';

const CHECKPOINT_PATH = path.join(config.stateDir, 'checkpoint.json');

export function createInitialCheckpoint() {
  return {
    shiftId: `shift-${Date.now()}`,
    startedAt: new Date().toISOString(),
    lastUpdatedAt: new Date().toISOString(),
    status: 'running', // 'running' | 'completed' | 'interrupted'
    cycleCount: 0,
    currentIssueKey: null,
    currentStep: 'idle', // 'idle' | 'analyze' | 'plan' | 'fix' | 'verify' | 'report'
    completedIssues: [],
    failedIssues: [], // array of { issueKey, reason, retries }
    escalatedIssues: [], // array of { issueKey, reason, score }
    prsCreated: [], // array of { branch, url, issueKey, title }
    recoveryEvents: [], // array of { timestamp, reason }
    workflowCheckpoint: null,
    stats: {
      attempted: 0,
      completed: 0,
      failed: 0,
      escalated: 0,
      bugsFixed: 0,
      testsPassed: 0,
      testsFailed: 0,
      retriesUsed: 0,
    },
  };
}

export function loadCheckpoint() {
  try {
    if (!fs.existsSync(config.stateDir)) {
      fs.mkdirSync(config.stateDir, { recursive: true });
    }
    if (!fs.existsSync(CHECKPOINT_PATH)) {
      return createInitialCheckpoint();
    }
    const raw = fs.readFileSync(CHECKPOINT_PATH, 'utf8');
    const cp = JSON.parse(raw);
    return cp;
  } catch (e) {
    logger.error('Checkpoint', `Failed to load checkpoint: ${e.message}`);
    return createInitialCheckpoint();
  }
}

export function saveCheckpointAtomic(cp) {
  try {
    if (!fs.existsSync(config.stateDir)) {
      fs.mkdirSync(config.stateDir, { recursive: true });
    }
    cp.lastUpdatedAt = new Date().toISOString();
    const tmpPath = `${CHECKPOINT_PATH}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cp, null, 2), 'utf8');
    fs.renameSync(tmpPath, CHECKPOINT_PATH);
  } catch (e) {
    logger.error('Checkpoint', `Failed to save atomic checkpoint: ${e.message}`);
  }
}

export function recordRecovery(cp, reason) {
  cp.recoveryEvents.push({
    timestamp: new Date().toISOString(),
    reason,
  });
  logger.info('Checkpoint', `Recovery recorded: ${reason}`);
}

export function markIssueCompleted(cp, issueKey, prInfo = null) {
  if (!cp.completedIssues.includes(issueKey)) {
    cp.completedIssues.push(issueKey);
  }
  cp.stats.completed++;
  cp.stats.bugsFixed++;
  cp.stats.attempted++;
  if (prInfo) {
    cp.prsCreated.push({ issueKey, ...prInfo });
  }
  saveCheckpointAtomic(cp);
}

export function markIssueFailed(cp, issueKey, reason, retries) {
  const existing = cp.failedIssues.find(f => f.issueKey === issueKey);
  if (existing) {
    existing.reason = reason;
    existing.retries = retries;
  } else {
    cp.failedIssues.push({ issueKey, reason, retries });
  }
  cp.stats.failed++;
  cp.stats.retriesUsed += retries;
  saveCheckpointAtomic(cp);
}

export function markIssueEscalated(cp, issueKey, reason, score) {
  if (!cp.escalatedIssues.some(e => e.issueKey === issueKey)) {
    cp.escalatedIssues.push({ issueKey, reason, score });
  }
  cp.stats.escalated++;
  saveCheckpointAtomic(cp);
}

export function isIssueDone(cp, issueKey) {
  return cp.completedIssues.includes(issueKey) || cp.escalatedIssues.some(e => e.issueKey === issueKey);
}

export function resetCheckpoint() {
  const cp = createInitialCheckpoint();
  saveCheckpointAtomic(cp);
  return cp;
}