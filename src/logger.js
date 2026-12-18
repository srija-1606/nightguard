import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

class Logger {
  constructor() {
    this.ensureDirs();
    this.logFile = path.join(config.runsDir, `night-shift-${new Date().toISOString().slice(0, 10)}.log`);
    this.jsonlFile = path.join(config.runsDir, 'events.jsonl');
  }

  ensureDirs() {
    if (!fs.existsSync(config.runsDir)) {
      fs.mkdirSync(config.runsDir, { recursive: true });
    }
  }

  getLogFilePath() {
    return this.logFile;
  }

  writeLine(level, agent, message) {
    const timestamp = new Date().toISOString();
    const line = `[${timestamp}] [${level}] [${agent}] ${message}\n`;
    try {
      fs.appendFileSync(this.logFile, line, 'utf8');
    } catch (e) {
      // fallback
    }
    console.log(line.trim());
  }

  writeJsonl(eventObj) {
    const record = {
      timestamp: new Date().toISOString(),
      ...eventObj,
    };
    try {
      fs.appendFileSync(this.jsonlFile, JSON.stringify(record) + '\n', 'utf8');
    } catch (e) {
      // fallback
    }
  }

  info(agent, message) {
    this.writeLine('INFO', agent, message);
  }

  warn(agent, message) {
    this.writeLine('WARN', agent, message);
  }

  error(agent, message) {
    this.writeLine('ERROR', agent, message);
  }

  event(type, data = {}, agent = 'NightGuard') {
    this.writeJsonl({ type, agent, ...data });
    this.info(agent, `EVENT: ${type} ${JSON.stringify(data)}`);
  }

  getRecentEvents(limit = 50) {
    try {
      if (!fs.existsSync(this.jsonlFile)) return [];
      const content = fs.readFileSync(this.jsonlFile, 'utf8');
      const lines = content.trim().split('\n').filter(Boolean);
      const parsed = lines.map(l => {
        try { return JSON.parse(l); } catch (e) { return null; }
      }).filter(Boolean);
      return parsed.slice(-limit);
    } catch (e) {
      return [];
    }
  }
}

export const logger = new Logger();