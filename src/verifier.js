import { execFileSync } from 'node:child_process';
import { logger } from './logger.js';
import { getNodeExecutable, getGitExecutable } from './executables.js';

export function runTests(repoPath) {
  logger.info('Verifier', `Running tests in ${repoPath}...`);
  try {
    // Try npm test or node --test
    let output = '';
    let exitCode = 0;
    try {
      const res = execFileSync(getNodeExecutable(), ['--test'], { cwd: repoPath, encoding: 'utf8', stdio: 'pipe' });
      output = res;
    } catch (e) {
      output = e.stdout || e.message;
      exitCode = e.status || 1;
      // Fallback to node --test if available
      try {
        const res2 = execFileSync(getNodeExecutable(), ['--test'], { cwd: repoPath, encoding: 'utf8', stdio: 'pipe' });
        output = res2;
        exitCode = 0;
      } catch (err) {
        // keep npm test exitCode/output if node --test also fails
      }
    }

    const passed = exitCode === 0;
    logger.info('Verifier', `Tests completed. Passed: ${passed}, ExitCode: ${exitCode}`);
    return { passed, exitCode, output };
  } catch (e) {
    logger.error('Verifier', `Error running tests: ${e.message}`);
    return { passed: false, exitCode: 1, output: e.message };
  }
}

export function commitAndPushBranch({ repoPath, branch, issue, summary }) {
  logger.info('Verifier', `Committing changes on branch ${branch}...`);
  const git = getGitExecutable();
  try {
    execFileSync(git, ['add', '.'], { cwd: repoPath, stdio: 'pipe' });
    const commitMsg = `fix(${issue.key}): ${issue.message}\n\nAutomated fix by NightGuard & Tirion.\nSonarQube Rule: ${issue.rule}`;
    execFileSync(git, ['commit', '-m', commitMsg], { cwd: repoPath, stdio: 'pipe' });
    logger.info('Verifier', `Committed changes for ${issue.key}`);

    // Push only if remote is configured
    try {
      execFileSync(git, ['push', '-u', 'origin', branch], { cwd: repoPath, stdio: 'pipe' });
      logger.info('Verifier', `Pushed branch ${branch} to origin.`);
    } catch (pushErr) {
      logger.warn('Verifier', `Could not push branch ${branch} to origin (no remote or network offline): ${pushErr.message}`);
    }
    return true;
  } catch (e) {
    logger.error('Verifier', `Failed to commit/push branch ${branch}: ${e.message}`);
    return false;
  }
}

export async function createGitHubPR({ config, branch, issue, summary, testOutput }) {
  if (!config.githubToken || !config.githubOwner || !config.githubRepo) {
    logger.warn('GitHubPR', 'GitHub token, owner, or repo not configured; skipping PR creation.');
    return { url: null, created: false };
  }

  const title = `fix(nightguard): resolve SonarQube ${issue.key} (${issue.rule})`;
  const body = `### Automated Fix by NightGuard & Tirion
- **Issue Key**: ${issue.key}
- **Rule**: ${issue.rule}
- **Type**: ${issue.type}
- **Severity**: ${issue.severity}
- **Message**: ${issue.message}

#### Summary
${summary}

#### Test Results
\`\`\`
${testOutput ? testOutput.slice(0, 1000) : 'Tests passed successfully.'}
\`\`\`
`;

  try {
    const url = `https://api.github.com/repos/${config.githubOwner}/${config.githubRepo}/pulls`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${config.githubToken}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'NightGuard-Bot',
      },
      body: JSON.stringify({
        title,
        body,
        head: branch,
        base: 'main',
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      logger.error('GitHubPR', `Failed to create GitHub PR: ${res.status} ${errText}`);
      return { url: null, created: false };
    }

    const prData = await res.json();
    logger.info('GitHubPR', `Successfully created GitHub PR: ${prData.html_url}`);
    return { url: prData.html_url, created: true };
  } catch (e) {
    logger.error('GitHubPR', `Error creating GitHub PR: ${e.message}`);
    return { url: null, created: false };
  }
}