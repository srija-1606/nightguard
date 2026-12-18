#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { config, validateConfig } from './config.js';
import { logger } from './logger.js';
import { loadCheckpoint, saveCheckpointAtomic, recordRecovery } from './checkpoint.js';
import { runNightGuardWorkflow } from './workflow.js';
import { generateMorningReport } from './report.js';

const { values } = parseArgs({
  options: {
    once: { type: 'boolean', default: false },
    hours: { type: 'string', default: '6' },
    'dry-run': { type: 'boolean', default: false },
    'report-only': { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
  strict: true,
});

if (values.help) {
  console.log(`
NightGuard CLI Usage:
  node src/index.js [options]

Options:
  --once          Run 1 cycle and exit
  --hours <n>     Run unattended for n hours (default: 6)
  --dry-run       Safe mode without pushing or modifying remote
  --report-only   Regenerate Morning Report from current state and exit
  --help          Show help
  `);
  process.exit(0);
}

const configErrors = validateConfig(config);
if (configErrors.length > 0) {
  logger.error('CLI', `Configuration errors: ${configErrors.join(', ')}`);
  process.exit(1);
}

// Checkpoint crash recovery startup check
const cp = loadCheckpoint();
if (cp.status === 'running' || cp.workflowCheckpoint) {
  recordRecovery(cp, `Resumed from interrupted state at step '${cp.currentStep}' (cycle ${cp.cycleCount})`);
}
cp.status = 'running';
saveCheckpointAtomic(cp);

// Handle report-only mode
if (values['report-only']) {
  logger.info('CLI', 'Generating morning report from current checkpoint state...');
  generateMorningReport(cp);
  console.log('Morning report generated successfully.');
  process.exit(0);
}

// Graceful shutdown handling
let isShuttingDown = false;
function handleShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.warn('CLI', `Received ${signal}. Persisting checkpoint state as interrupted...`);
  const currentCp = loadCheckpoint();
  currentCp.status = 'interrupted';
  saveCheckpointAtomic(currentCp);
  process.exit(0);
}

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));

async function main() {
  const dryRun = values['dry-run'] || config.dryRun;
  const once = values.once;
  const hours = Number(values.hours || config.shiftDurationHours);

  logger.info('CLI', `NightGuard starting shift. Duration: ${hours}h, Once: ${once}, DryRun: ${dryRun}`);

  if (once) {
    const res = await runNightGuardWorkflow({ once: true, dryRun });
    if (!res.success) {
      logger.error('CLI', `Workflow run failed: ${res.error}`);
      process.exit(1);
    }
    process.exit(0);
  }

  // Continuous loop for shift duration
  const startTime = Date.now();
  const shiftDurationMs = hours * 3600 * 1000;

  while (Date.now() - startTime < shiftDurationMs && !isShuttingDown) {
    logger.info('CLI', `Starting shift cycle at ${new Date().toISOString()}`);
    const res = await runNightGuardWorkflow({ once: false, dryRun });
    if (!res.success) {
      logger.warn('CLI', `Cycle finished with error/interrupted: ${res.error}`);
    }

    if (Date.now() - startTime >= shiftDurationMs) {
      break;
    }

    logger.info('CLI', `Waiting ${config.cycleIntervalMs}ms before next cycle...`);
    await new Promise(resolve => setTimeout(resolve, config.cycleIntervalMs));
  }

  logger.info('CLI', 'NightGuard shift duration completed.');
  const finalCp = loadCheckpoint();
  finalCp.status = 'completed';
  saveCheckpointAtomic(finalCp);
  generateMorningReport(finalCp);
  process.exit(0);
}

main().catch(err => {
  logger.error('CLI', `Unhandled error in main: ${err.message}`);
  const currentCp = loadCheckpoint();
  currentCp.status = 'interrupted';
  saveCheckpointAtomic(currentCp);
  process.exit(1);
});