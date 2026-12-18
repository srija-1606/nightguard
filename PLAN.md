# NightGuard Architecture Plan

NightGuard is an autonomous overnight multi-agent developer system for the WeMakeDevs Night Shift Hackathon.

## Architecture
- **src/config.js**: Loads environment settings.
- **src/logger.js**: Timestamped logs and structured JSONL event logging.
- **src/checkpoint.js**: Atomic Omega workflow state persistence.
- **src/sonarqube.js**: SonarQube API interaction.
- **src/tirion-worker.js**: Wrapper for Tirion CLI in isolated git branches using `CommandSubagentRunner` and `LocalSandbox`.
- **src/workflow.js**: Defines the 6-role multi-agent workflow using `defineWorkflow` and `FileMemoryStore`.
- **src/report.js**: Generates the `morning-report.html` and `morning-report.md`.
- **src/index.js**: CLI entrypoint with support for `--once`, `--hours`, and `--report-only`.

## Deliverables
- [ ] Initial project setup (`package.json`, `.gitignore`, `.env.example`, `README.md`)
- [ ] Implement `src/config.js` and `src/logger.js`
- [ ] Implement `src/checkpoint.js`
- [ ] Implement `src/sonarqube.js`
- [ ] Implement `src/tirion-worker.js`
- [ ] Implement `src/workflow.js`
- [ ] Implement `src/report.js`
- [ ] Implement `src/index.js`
- [ ] Add `test/nightguard.test.js`
- [ ] Verify functionality

I will start by setting up the project files.
