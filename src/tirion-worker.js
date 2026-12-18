import { execFileSync } from 'node:child_process';
import { CommandSubagentRunner, LocalSandbox } from '@future-agi/omega-core';
import { logger } from './logger.js';
import { getGitExecutable } from './executables.js';

export function createFixBranch(repoPath, issueKey) {
  const branchName = `nightguard/fix-${issueKey.toLowerCase()}`;
  const git = getGitExecutable();
  try {
    // Ensure we are on default branch or clean state, then create/checkout branch
    execFileSync(git, ['checkout', '-b', branchName], { cwd: repoPath, stdio: 'pipe' });
    logger.info('TirionWorker', `Created fix branch: ${branchName}`);
  } catch (e) {
    // If branch already exists, just checkout
    try {
      execFileSync(git, ['checkout', branchName], { cwd: repoPath, stdio: 'pipe' });
      logger.info('TirionWorker', `Checked out existing fix branch: ${branchName}`);
    } catch (err) {
      logger.error('TirionWorker', `Failed to create/checkout branch ${branchName}: ${err.message}`);
      throw err;
    }
  }
  return branchName;
}

export function checkoutDefaultBranch(repoPath, baseBranch = 'main') {
  const git = getGitExecutable();
  try {
    execFileSync(git, ['checkout', baseBranch], { cwd: repoPath, stdio: 'pipe' });
    logger.info('TirionWorker', `Checked out default branch: ${baseBranch}`);
  } catch (e) {
    try {
      execFileSync(git, ['checkout', 'master'], { cwd: repoPath, stdio: 'pipe' });
      logger.info('TirionWorker', 'Checked out default branch: master');
    } catch (err) {
      logger.error('TirionWorker', `Failed to checkout default branch: ${err.message}`);
    }
  }
}

export function buildTirionPrompt(issue, retryFeedback = null) {
  let prompt = `Fix the following SonarQube issue in this repository.
Issue Key: ${issue.key}
Rule: ${issue.rule}
Type: ${issue.type}
Severity: ${issue.severity}
File/Component: ${issue.component}
Line: ${issue.line}
Message: ${issue.message}

Please inspect the file, apply a clean, robust, minimal code fix, and verify it. Do not introduce regressions or TODOs.`;

  if (retryFeedback) {
    prompt += `\n\nPREVIOUS ATTEMPT FAILED WITH FEEDBACK:\n${retryFeedback}\nPlease address this feedback carefully in your fix.`;
  }

  return prompt;
}

export async function runTirionFix({ issue, retryFeedback = null, repoPath, timeoutSec = 300, dryRun = false }) {
  const prompt = buildTirionPrompt(issue, retryFeedback);
  logger.info('TirionWorker', `Running Tirion subagent for issue ${issue.key} (dryRun=${dryRun})...`);

  if (dryRun) {
    // In dry-run mode, simulate successful fix without invoking subprocess
    logger.info('TirionWorker', `[DRY-RUN] Simulated successful fix for ${issue.key}`);
    return {
      ok: true,
      status: 'completed',
      exitCode: 0,
      summary: `[DRY-RUN] Fixed ${issue.key}: ${issue.message}`,
      sessionId: `dryrun-session-${Date.now()}`,
      stdout: 'Simulated dry-run output',
      stderr: '',
    };
  }

  try {
    const sandbox = new LocalSandbox({ root: repoPath });
    const runner = new CommandSubagentRunner({
      sandbox,
      timeoutMs: timeoutSec * 1000,
    });

    // Command arguments matching Omega Recipe 52
    const result = await runner.run({
      prompt,
      cd: repoPath,
      format: 'result-json',
      timeoutSec,
      promptPermissionMode: 'fail-on-ask',
    });

    const success = result.exitCode === 0 && result.ok !== false;
    return {
      ok: success,
      status: success ? 'completed' : 'failed',
      exitCode: result.exitCode || (success ? 0 : 1),
      summary: result.summary || result.stdout || 'Tirion completed fix task',
      sessionId: result.sessionId || `session-${Date.now()}`,
      stdout: result.stdout || '',
      stderr: result.stderr || '',
    };
  } catch (e) {
    logger.error('TirionWorker', `Tirion subagent execution error for ${issue.key}: ${e.message}`);
    return {
      ok: false,
      status: 'failed',
      exitCode: 1,
      summary: `Execution error: ${e.message}`,
      sessionId: `error-${Date.now()}`,
      stdout: '',
      stderr: e.message,
    };
  }
}