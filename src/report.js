import fs from 'node:path'; // wait, node:fs
import nodeFs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { logger } from './logger.js';

export function generateMorningReport(cp) {
  nodeFs.mkdirSync(config.runsDir, { recursive: true });

  const htmlPath = path.join(config.runsDir, 'morning-report.html');
  const mdPath = path.join(config.runsDir, 'morning-report.md');

  const recentEvents = logger.getRecentEvents(30);

  // Markdown Report
  const mdContent = `# NightGuard Morning Handover Report
**Shift ID**: ${cp.shiftId}
**Started At**: ${cp.startedAt}
**Last Updated**: ${cp.lastUpdatedAt}
**Status**: ${cp.status.toUpperCase()}

## Executive Summary
- **Total Issues Attempted**: ${cp.stats.attempted}
- **Completed / Bugs Fixed**: ${cp.stats.completed} (${cp.stats.bugsFixed} fixed)
- **Failed Issues**: ${cp.stats.failed}
- **Escalated (Human Review)**: ${cp.stats.escalated}
- **Tests Passed**: ${cp.stats.testsPassed} | **Tests Failed**: ${cp.stats.testsFailed}
- **Retries Used**: ${cp.stats.retriesUsed}

## Pull Requests Created (${cp.prsCreated.length})
${cp.prsCreated.map(pr => `- **[${pr.issueKey}]**: [${pr.title}](${pr.url}) (Branch: \`${pr.branch}\`)`).join('\n') || '_No PRs created in this shift._'}

## Escalated Issues (${cp.escalatedIssues.length})
${cp.escalatedIssues.map(esc => `- **${esc.issueKey}** (Score: ${esc.score}): ${esc.reason}`).join('\n') || '_No issues escalated._'}

## Failed Issues (${cp.failedIssues.length})
${cp.failedIssues.map(f => `- **${f.issueKey}**: ${f.reason} (Retries: ${f.retries})`).join('\n') || '_No failed issues._'}

## Crash Recovery Events (${cp.recoveryEvents.length})
${cp.recoveryEvents.map(re => `- [${re.timestamp}] ${re.reason}`).join('\n') || '_No crash recovery events recorded._'}
`;

  nodeFs.writeFileSync(mdPath, mdContent, 'utf8');

  // HTML Report (Self-contained dark-mode dashboard)
  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>NightGuard Morning Handover Dashboard</title>
  <style>
    :root {
      --bg: #0f172a;
      --card-bg: #1e293b;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --accent: #38bdf8;
      --success: #22c55e;
      --warn: #eab308;
      --danger: #ef4444;
      --border: #334155;
    }
    body {
      font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      margin: 0;
      padding: 2rem;
    }
    .container {
      max-width: 1200px;
      margin: 0 auto;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid var(--border);
      padding-bottom: 1.5rem;
      margin-bottom: 2rem;
    }
    h1 { margin: 0; font-size: 2rem; color: var(--accent); }
    .badge {
      padding: 0.35rem 0.75rem;
      border-radius: 9999px;
      font-size: 0.875rem;
      font-weight: 600;
      background: rgba(56, 189, 248, 0.1);
      color: var(--accent);
      border: 1px solid var(--accent);
    }
    .metrics-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 1.5rem;
      margin-bottom: 2rem;
    }
    .metric-card {
      background-color: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      padding: 1.5rem;
      box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
    }
    .metric-title { font-size: 0.875rem; color: var(--text-muted); margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em; }
    .metric-value { font-size: 2.25rem; font-weight: 700; }
    .success-val { color: var(--success); }
    .danger-val { color: var(--danger); }
    .warn-val { color: var(--warn); }
    section {
      background-color: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      padding: 1.5rem;
      margin-bottom: 1.5rem;
    }
    h2 { margin-top: 0; font-size: 1.25rem; border-bottom: 1px solid var(--border); padding-bottom: 0.75rem; color: var(--accent); }
    table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
    th, td { text-align: left; padding: 0.75rem; border-bottom: 1px solid var(--border); }
    th { color: var(--text-muted); font-size: 0.875rem; text-transform: uppercase; }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .footer { text-align: center; color: var(--text-muted); margin-top: 3rem; font-size: 0.875rem; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1>NightGuard Morning Handover</h1>
        <p style="color: var(--text-muted); margin: 0.5rem 0 0 0;">Autonomous Overnight Developer Handover Dashboard</p>
      </div>
      <div>
        <span class="badge">Status: ${cp.status.toUpperCase()}</span>
      </div>
    </header>

    <div class="metrics-grid">
      <div class="metric-card">
        <div class="metric-title">Attempted</div>
        <div class="metric-value">${cp.stats.attempted}</div>
      </div>
      <div class="metric-card">
        <div class="metric-title">Bugs Fixed</div>
        <div class="metric-value success-val">${cp.stats.bugsFixed}</div>
      </div>
      <div class="metric-card">
        <div class="metric-title">Escalated (Human)</div>
        <div class="metric-value warn-val">${cp.stats.escalated}</div>
      </div>
      <div class="metric-card">
        <div class="metric-title">Failed / Retries</div>
        <div class="metric-value danger-val">${cp.stats.failed} <span style="font-size: 1rem; color: var(--text-muted);">(${cp.stats.retriesUsed} retries)</span></div>
      </div>
    </div>

    <section>
      <h2>Pull Requests Awaiting Human Approval (${cp.prsCreated.length})</h2>
      ${cp.prsCreated.length > 0 ? `
        <table>
          <thead>
            <tr><th>Issue Key</th><th>PR Title</th><th>Branch</th><th>Link</th></tr>
          </thead>
          <tbody>
            ${cp.prsCreated.map(pr => `<tr><td><strong>${pr.issueKey}</strong></td><td>${pr.title}</td><td><code>${pr.branch}</code></td><td><a href="${pr.url}" target="_blank">View PR</a></td></tr>`).join('')}
          </tbody>
        </table>
      ` : '<p style="color: var(--text-muted);">No pull requests created during this shift.</p>'}
    </section>

    <section>
      <h2>High-Risk Escalations for Human Review (${cp.escalatedIssues.length})</h2>
      ${cp.escalatedIssues.length > 0 ? `
        <table>
          <thead>
            <tr><th>Issue Key</th><th>Risk Score</th><th>Reason</th></tr>
          </thead>
          <tbody>
            ${cp.escalatedIssues.map(esc => `<tr><td><strong>${esc.issueKey}</strong></td><td><span style="color: var(--warn);">${esc.score}</span></td><td>${esc.reason}</td></tr>`).join('')}
          </tbody>
        </table>
      ` : '<p style="color: var(--text-muted);">No issues required escalation.</p>'}
    </section>

    <section>
      <h2>Crash Recovery & Timeline Events</h2>
      ${cp.recoveryEvents.length > 0 ? `
        <ul>
          ${cp.recoveryEvents.map(re => `<li><strong>[${re.timestamp}]</strong> ${re.reason}</li>`).join('')}
        </ul>
      ` : '<p style="color: var(--text-muted);">No crash recovery events recorded (clean run).</p>'}
    </section>

    <div class="footer">
      Generated by NightGuard &bull; Powered by Omega SDK &amp; Tirion AI &bull; Shift ID: ${cp.shiftId}
    </div>
  </div>
</body>
</html>
`;

  nodeFs.writeFileSync(htmlPath, htmlContent, 'utf8');
  logger.info('Reporter', `Generated morning reports at ${htmlPath} and ${mdPath}`);
}