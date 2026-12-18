import path from 'node:path';
import { AgentWorkflowRunner, defineWorkflow, ToolRegistry, inputStep, toolStep, outputStep } from '@future-agi/omega-core';
import { FileMemoryStore } from '@future-agi/omega-memory';
import { config } from './config.js';
import { logger } from './logger.js';
import { loadCheckpoint, saveCheckpointAtomic, markIssueCompleted, markIssueFailed, markIssueEscalated, isIssueDone } from './checkpoint.js';
import { fetchQualityGateStatus, fetchOpenIssues, classifyRisk } from './sonarqube.js';
import { createFixBranch, checkoutDefaultBranch, runTirionFix } from './tirion-worker.js';
import { runTests, commitAndPushBranch, createGitHubPR } from './verifier.js';
import { generateMorningReport } from './report.js';

export async function runNightGuardWorkflow({ once = false, dryRun = false } = {}) {
  logger.info('Workflow', `Starting NightGuard workflow (once=${once}, dryRun=${dryRun})...`);
  const cp = loadCheckpoint();
  cp.status = 'running';
  saveCheckpointAtomic(cp);

  const memoryStore = new FileMemoryStore(config.memoryDir);
  const registry = new ToolRegistry();

  // Define 6-agent workflow using Omega defineWorkflow
  const workflowDefinition = defineWorkflow({
    name: 'nightguard-shift',
    steps: [
      inputStep(),
      toolStep('analyst', 'sonar_analyze'),
      toolStep('planner', 'plan_and_triage'),
      toolStep('coder', 'tirion_fix'),
      toolStep('verifier', 'qa_verify'),
      toolStep('reporter', 'morning_report'),
      outputStep('final', { inputFrom: 'nodes.reporter.content' }),
    ],
  });

  const runner = new AgentWorkflowRunner({
    workflow: workflowDefinition,
    memoryStore,
    registry,
    onEvent: (event) => {
      logger.event('workflow_event', { eventType: event.type || 'unknown' }, 'OmegaWorkflow');
      if (event.type === 'checkpointed' || event.checkpoint) {
        cp.workflowCheckpoint = event.checkpoint || event;
        saveCheckpointAtomic(cp);
      }
    },
  });

  try {
    cp.cycleCount++;
    saveCheckpointAtomic(cp);

    // Step 1: Analyst
    cp.currentStep = 'analyze';
    saveCheckpointAtomic(cp);
    logger.info('Analyst', 'Fetching SonarQube quality gate and open issues...');
    const qg = await fetchQualityGateStatus(config);
    const rawIssues = await fetchOpenIssues(config);
    logger.info('Analyst', `Found ${rawIssues.length} open issues from SonarQube.`);

    // Filter out issues already done
    const candidateIssues = rawIssues.filter(i => !isIssueDone(cp, i.key));
    logger.info('Analyst', `${candidateIssues.length} candidate issues remaining after filtering checkpoint.`);

    if (candidateIssues.length === 0) {
      logger.info('Analyst', 'No open issues to fix. Shifting to report generation.');
      cp.currentStep = 'report';
      saveCheckpointAtomic(cp);
      generateMorningReport(cp);
      cp.status = 'completed';
      saveCheckpointAtomic(cp);
      return { success: true, message: 'No issues found; shift completed.' };
    }

    // Step 2: Planner & Risk Triage
    cp.currentStep = 'plan';
    saveCheckpointAtomic(cp);
    logger.info('Planner', 'Classifying risk for candidate issues...');

    let selectedIssue = null;
    for (const issue of candidateIssues) {
      cp.stats.attempted++;
      const triage = classifyRisk(issue);
      logger.info('Planner', `Issue ${issue.key} classified as tier: ${triage.tier} (score: ${triage.score}, reason: ${triage.reason})`);

      if (triage.tier === 'human-review') {
        markIssueEscalated(cp, issue.key, triage.reason, triage.score);
        logger.warn('Planner', `Escalated high-risk issue ${issue.key} for human review.`);
      } else if (!selectedIssue) {
        selectedIssue = issue;
      }
    }

    if (!selectedIssue) {
      logger.info('Planner', 'All candidate issues escalated for human review. Generating report.');
      cp.currentStep = 'report';
      saveCheckpointAtomic(cp);
      generateMorningReport(cp);
      cp.status = 'completed';
      saveCheckpointAtomic(cp);
      return { success: true, message: 'All candidate issues escalated; shift completed.' };
    }

    cp.currentIssueKey = selectedIssue.key;
    saveCheckpointAtomic(cp);

    // Step 3: Coder (Tirion)
    cp.currentStep = 'fix';
    saveCheckpointAtomic(cp);
    logger.info('Coder', `Selected issue ${selectedIssue.key} for auto-fix.`);

    checkoutDefaultBranch(config.targetRepoPath);
    const branch = createFixBranch(config.targetRepoPath, selectedIssue.key);

    let fixResult = await runTirionFix({
      issue: selectedIssue,
      retryFeedback: null,
      repoPath: config.targetRepoPath,
      timeoutSec: config.tirionTimeoutSec,
      dryRun: dryRun || config.dryRun,
    });

    let retries = 0;
    while (!fixResult.ok && retries < config.maxRetries) {
      retries++;
      cp.stats.retriesUsed++;
      logger.warn('Coder', `Fix attempt ${retries} failed for ${selectedIssue.key}. Retrying with feedback...`);
      fixResult = await runTirionFix({
        issue: selectedIssue,
        retryFeedback: fixResult.summary || fixResult.stderr || 'Previous fix attempt failed verification.',
        repoPath: config.targetRepoPath,
        timeoutSec: config.tirionTimeoutSec,
        dryRun: dryRun || config.dryRun,
      });
    }

    // Step 4: Verifier (QA + SonarQube + Git/PR)
    cp.currentStep = 'verify';
    saveCheckpointAtomic(cp);

    if (!fixResult.ok) {
      logger.error('Verifier', `Fix failed after ${retries} retries for ${selectedIssue.key}. Marking failed.`);
      markIssueFailed(cp, selectedIssue.key, fixResult.summary, retries);
      checkoutDefaultBranch(config.targetRepoPath);
    } else {
      logger.info('Verifier', `Fix succeeded for ${selectedIssue.key}. Running tests...`);
      const testRes = runTests(config.targetRepoPath);

      if (!testRes.passed && !dryRun && !config.dryRun) {
        logger.error('Verifier', `Tests failed after fix for ${selectedIssue.key}. Reverting & failing.`);
        markIssueFailed(cp, selectedIssue.key, `Tests failed: ${testRes.output.slice(0, 200)}`, retries);
        cp.stats.testsFailed++;
        checkoutDefaultBranch(config.targetRepoPath);
      } else {
        logger.info('Verifier', `Tests passed for ${selectedIssue.key}. Committing and pushing branch...`);
        cp.stats.testsPassed++;

        commitAndPushBranch({
          repoPath: config.targetRepoPath,
          branch,
          issue: selectedIssue,
          summary: fixResult.summary,
        });

        let prInfo = null;
        if (!dryRun && !config.dryRun) {
          const prRes = await createGitHubPR({
            config,
            branch,
            issue: selectedIssue,
            summary: fixResult.summary,
            testOutput: testRes.output,
          });
          if (prRes.created) {
            prInfo = { branch, url: prRes.url, title: `fix(${selectedIssue.key}): ${selectedIssue.message}` };
          }
        } else {
          prInfo = { branch, url: 'https://github.com/dry-run/pull/1', title: `[DRY-RUN] fix(${selectedIssue.key}): ${selectedIssue.message}` };
          logger.info('Verifier', '[DRY-RUN] Simulated pull request creation.');
        }

        markIssueCompleted(cp, selectedIssue.key, prInfo);
        checkoutDefaultBranch(config.targetRepoPath);
      }
    }

    // Step 5: Reporter
    cp.currentStep = 'report';
    saveCheckpointAtomic(cp);
    logger.info('Reporter', 'Generating Morning Handover Dashboard reports...');
    generateMorningReport(cp);

    cp.status = 'completed';
    cp.currentIssueKey = null;
    cp.currentStep = 'idle';
    saveCheckpointAtomic(cp);
    logger.info('Workflow', 'NightGuard shift completed successfully.');
    return { success: true, message: 'Shift completed successfully.' };

  } catch (e) {
    logger.error('Workflow', `Workflow execution error: ${e.message}`);
    cp.status = 'interrupted';
    saveCheckpointAtomic(cp);
    return { success: false, error: e.message };
  }
}
