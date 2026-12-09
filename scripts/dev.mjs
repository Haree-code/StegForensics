import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const procs = [
  spawn(npmCmd, ['--prefix', 'backend', 'run', 'dev'], { cwd: root, stdio: 'inherit', shell: isWin }),
  spawn(npmCmd, ['--prefix', 'project', 'run', 'dev'], { cwd: root, stdio: 'inherit', shell: isWin }),
];

function shutdown(signal) {
  for (const p of procs) {
    if (!p.killed) p.kill(signal);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

for (const p of procs) {
  p.on('exit', (code) => {
    if (code && code !== 0) {
      shutdown('SIGTERM');
      process.exit(code);
    }
  });
}
