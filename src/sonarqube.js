import { logger } from './logger.js';

export function classifyRisk(issue) {
  const message = (issue.message || '').toLowerCase();
  const rule = (issue.rule || '').toLowerCase();
  const type = (issue.type || 'BUG').toUpperCase();
  const component = (issue.component || '').toLowerCase();

  let score = 10;
  let reasons = [];

  // High risk patterns: security hotspots, auth, crypto, SQL injection, secrets, blockers
  if (type === 'SECURITY_HOTSPOT' || type === 'VULNERABILITY') {
    score += 50;
    reasons.push('Security vulnerability or hotspot');
  }

  const riskyKeywords = ['auth', 'password', 'secret', 'token', 'credential', 'sql', 'injection', 'crypto', 'encrypt', 'decrypt', 'privatekey', 'bypass', 'permission'];
  for (const kw of riskyKeywords) {
    if (message.includes(kw) || rule.includes(kw) || component.includes(kw)) {
      score += 40;
      reasons.push(`Contains high-risk keyword: ${kw}`);
    }
  }

  if (issue.severity === 'BLOCKER' || issue.severity === 'HIGH') {
    score += 30;
    reasons.push(`High severity: ${issue.severity}`);
  }

  if (score >= 50) {
    return {
      tier: 'human-review',
      reason: reasons.join('; ') || 'High security risk',
      score,
    };
  }

  return {
    tier: 'auto-fix',
    reason: reasons.length ? reasons.join('; ') : 'Safe bug / code smell / maintainability issue',
    score,
  };
}

export async function fetchQualityGateStatus(config, branch = '') {
  if (!config.sonarToken || !config.sonarProjectKey) {
    logger.warn('SonarQube', 'SonarQube token or project key missing; returning mock quality gate status.');
    return { status: 'OK', conditions: [], mocked: true };
  }

  const url = new URL(`${config.sonarHostUrl}/api/qualitygates/project_status`);
  url.searchParams.append('projectKey', config.sonarProjectKey);
  if (branch) {
    url.searchParams.append('branch', branch);
  }

  const auth = Buffer.from(`${config.sonarToken}:`).toString('base64');
  const res = await fetch(url.toString(), {
    headers: {
      'Authorization': `Basic ${auth}`,
      'Accept': 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`SonarQube Quality Gate API error: ${res.status} ${res.statusText}`);
  }

  const data = await res.json();
  return data.projectStatus || data;
}

export async function fetchOpenIssues(config, { pageSize = 100, statuses = 'OPEN,CONFIRMED,REOPENED', types = 'BUG,VULNERABILITY,CODE_SMELL' } = {}) {
  if (!config.sonarToken || !config.sonarProjectKey) {
    logger.warn('SonarQube', 'SonarQube token or project key missing; returning empty mock open issues.');
    return [];
  }

  const url = new URL(`${config.sonarHostUrl}/api/issues/search`);
  url.searchParams.append('componentKeys', config.sonarProjectKey);
  url.searchParams.append('severities', 'INFO,MINOR,MAJOR,CRITICAL,BLOCKER');
  url.searchParams.append('statuses', statuses);
  url.searchParams.append('types', types);
  url.searchParams.append('ps', String(pageSize));

  const auth = Buffer.from(`${config.sonarToken}:`).toString('base64');
  const res = await fetch(url.toString(), {
    headers: {
      'Authorization': `Basic ${auth}`,
      'Accept': 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`SonarQube Issues API error: ${res.status} ${res.statusText}`);
  }

  const data = await res.json();
  return (data.issues || []).map(i => ({
    key: i.key,
    rule: i.rule,
    severity: i.severity,
    type: i.type,
    message: i.message,
    component: i.component,
    line: i.line || 1,
  }));
}