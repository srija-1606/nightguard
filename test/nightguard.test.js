import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { config, validateConfig } from '../src/config.js';
import { loadCheckpoint, saveCheckpointAtomic, createInitialCheckpoint, recordRecovery, markIssueCompleted, markIssueFailed, markIssueEscalated, isIssueDone } from '../src/checkpoint.js';
import { classifyRisk, fetchQualityGateStatus, fetchOpenIssues } from '../src/sonarqube.js';
import { buildTirionPrompt } from '../src/tirion-worker.js';
import { generateMorningReport } from '../src/report.js';
import { logger } from '../src/logger.js';

test('1. Atomic checkpoint write & reload + no leftover temp file', () => {
  const cp = createInitialCheckpoint();
  cp.cycleCount = 42;
  saveCheckpointAtomic(cp);

  const reloaded = loadCheckpoint();
  assert.strictEqual(reloaded.cycleCount, 42);

  // Check stateDir for any leftover .tmp files
  const files = fs.readdirSync(config.stateDir);
  const tmpFiles = files.filter(f => f.endsWith('.tmp'));
  assert.strictEqual(tmpFiles.length, 0, 'No leftover .tmp files should exist');
});

test('2. Crash recovery detection & recording without repeating completed issues', () => {
  const cp = createInitialCheckpoint();
  markIssueCompleted(cp, 'BUG-123', { branch: 'nightguard/fix-bug-123', url: 'http://github.com/pr/1' });
  assert.strictEqual(isIssueDone(cp, 'BUG-123'), true);
  assert.strictEqual(isIssueDone(cp, 'BUG-999'), false);

  recordRecovery(cp, 'Resumed from interrupted state');
  assert.strictEqual(cp.recoveryEvents.length, 1);
  assert.strictEqual(cp.recoveryEvents[0].reason, 'Resumed from interrupted state');
});

test('3. Risk triage (auto-fix vs human-review escalation for security/auth)', () => {
  const safeIssue = { key: 'BUG-1', type: 'BUG', severity: 'MAJOR', message: 'Null pointer check missing', rule: 's1234' };
  const riskyIssue = { key: 'SEC-1', type: 'VULNERABILITY', severity: 'BLOCKER', message: 'SQL injection vulnerability in password auth', rule: 's5678' };

  const safeTriage = classifyRisk(safeIssue);
  assert.strictEqual(safeTriage.tier, 'auto-fix');

  const riskyTriage = classifyRisk(riskyIssue);
  assert.strictEqual(riskyTriage.tier, 'human-review');
  assert.ok(riskyTriage.score >= 50);
});

test('4. SonarQube response parsing / mock behavior', async () => {
  const qg = await fetchQualityGateStatus(config, 'main');
  assert.ok(qg);
  const issues = await fetchOpenIssues(config);
  assert.ok(Array.isArray(issues));
});

test('5. Tirion prompt builder (initial + retry feedback)', () => {
  const issue = { key: 'BUG-77', rule: 'rule-1', type: 'BUG', severity: 'MINOR', component: 'src/foo.js', line: 10, message: 'Unused variable' };
  const initialPrompt = buildTirionPrompt(issue, null);
  assert.ok(initialPrompt.includes('BUG-77'));
  assert.ok(initialPrompt.includes('Unused variable'));

  const retryPrompt = buildTirionPrompt(issue, 'Tests failed on verification');
  assert.ok(retryPrompt.includes('PREVIOUS ATTEMPT FAILED WITH FEEDBACK'));
  assert.ok(retryPrompt.includes('Tests failed on verification'));
});

test('6. Morning Report HTML & Markdown generation (verifies honest failure/recovery sections)', () => {
  const cp = createInitialCheckpoint();
  markIssueCompleted(cp, 'BUG-1', { branch: 'nightguard/fix-bug-1', url: 'https://github.com/pr/1', title: 'fix(BUG-1)' });
  markIssueEscalated(cp, 'SEC-2', 'High security risk: sql', 90);
  markIssueFailed(cp, 'BUG-3', 'Compilation failed', 2);
  recordRecovery(cp, 'Crash recovery test event');

  generateMorningReport(cp);

  const mdPath = path.join(config.runsDir, 'morning-report.md');
  const htmlPath = path.join(config.runsDir, 'morning-report.html');

  assert.ok(fs.existsSync(mdPath), 'morning-report.md should be created');
  assert.ok(fs.existsSync(htmlPath), 'morning-report.html should be created');

  const mdContent = fs.readFileSync(mdPath, 'utf8');
  assert.ok(mdContent.includes('BUG-1'));
  assert.ok(mdContent.includes('SEC-2'));
  assert.ok(mdContent.includes('BUG-3'));
  assert.ok(mdContent.includes('Crash recovery test event'));

  const htmlContent = fs.readFileSync(htmlPath, 'utf8');
  assert.ok(htmlContent.includes('NightGuard Morning Handover'));
  assert.ok(htmlContent.includes('BUG-1'));
});

test('7. Logger writes timestamped lines and valid JSONL events', () => {
  logger.info('TestAgent', 'Hello test info');
  logger.event('test_event_type', { foo: 'bar' }, 'TestAgent');

  const logFile = logger.getLogFilePath();
  assert.ok(fs.existsSync(logFile));
  const logContent = fs.readFileSync(logFile, 'utf8');
  assert.ok(logContent.includes('[INFO] [TestAgent] Hello test info'));

  const recent = logger.getRecentEvents(10);
  assert.ok(recent.length > 0);
  const found = recent.find(e => e.type === 'test_event_type' && e.foo === 'bar');
  assert.ok(found, 'Should find JSONL event in recent events');
});

test('8. Config and validateConfig test', () => {
  assert.ok(config.runsDir);
  const errors = validateConfig(config);
  assert.strictEqual(errors.length, 0);
});