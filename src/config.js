import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

function absPath(relPath) {
  return path.resolve(process.cwd(), relPath);
}

export const config = {
  runsDir: absPath(process.env.RUNS_DIR || 'runs'),
  stateDir: absPath(process.env.STATE_DIR || 'state'),
  memoryDir: absPath(process.env.MEMORY_DIR || 'memory'),
  targetRepoPath: absPath(process.env.TARGET_REPO_PATH || '.'),
  shiftDurationHours: Number(process.env.SHIFT_DURATION_HOURS || 6),
  cycleIntervalMs: Number(process.env.CYCLE_INTERVAL_MS || 120000),
  maxRetries: Number(process.env.MAX_RETRIES || 2),
  dryRun: process.env.DRY_RUN === 'true' || process.env.DRY_RUN === '1',
  sonarToken: process.env.SONAR_TOKEN || '',
  sonarOrg: process.env.SONAR_ORG || '',
  sonarProjectKey: process.env.SONAR_PROJECT_KEY || '',
  sonarHostUrl: process.env.SONAR_HOST_URL || 'https://sonarcloud.io',
  githubToken: process.env.GITHUB_TOKEN || '',
  githubOwner: process.env.GITHUB_OWNER || '',
  githubRepo: process.env.GITHUB_REPO || '',
  tirionTimeoutSec: Number(process.env.TIRION_TIMEOUT_SEC || 300),
};

export function validateConfig(cfg = config) {
  const errors = [];
  if (!cfg.targetRepoPath) {
    errors.push('targetRepoPath is required');
  }
  return errors;
}