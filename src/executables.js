import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

export function getNodeExecutable() {
  return process.execPath;
}

export function getGitExecutable() {
  if (process.env.GIT_BIN) {
    return process.env.GIT_BIN;
  }

  const potentialPaths = os.platform() === 'win32'
    ? [
        'C:\\Program Files\\Git\\cmd\\git.exe',
        'C:\\Program Files\\Git\\bin\\git.exe'
      ]
    : [
        '/usr/bin/git',
        '/usr/local/bin/git',
        '/opt/homebrew/bin/git'
      ];

  for (const p of potentialPaths) {
    if (fs.existsSync(p)) {
      return p;
    }
  }

  throw new Error('Could not find git executable. Please set GIT_BIN environment variable.');
}
