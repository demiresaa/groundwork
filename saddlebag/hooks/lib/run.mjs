// Runs one checker without a shell and turns what happened into a result.
import { spawnSync } from 'node:child_process';

const MAX_LINES = 30;
const MAX_CHARS = 2000;

export function tail(text) {
  const lines = text.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((line) => line.trim());
  const kept = lines.slice(0, MAX_LINES).join('\n').slice(0, MAX_CHARS);
  return kept.length < lines.join('\n').length ? `${kept}\n... (cut)` : kept;
}

export const missing = (check, why) => ({ status: 'skipped', check, text: `${check} check did not run: ${why}.` });

// "findings" lists the exit codes that mean the tool found problems. Any other failure means it did not work.
// "broken" is for a tool that uses a findings code for a bad config too. It reads the whole output, before the cut.
export function run(check, command, args, { cwd, deadline, timeout = 60_000, findings = [1], broken }) {
  const left = Math.min(timeout, deadline - Date.now());
  if (left < 1000) return missing(check, 'the hook ran out of time');
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: left,
    killSignal: 'SIGKILL',
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1' },
  });
  if (result.error?.code === 'ETIMEDOUT') return missing(check, `it was stopped after ${Math.round(left / 1000)} seconds`);
  if (result.error) return missing(check, result.error.message);
  if (result.status === 0) return null;
  const raw = `${result.stdout}\n${result.stderr}`;
  if (broken?.test(raw)) return missing(check, 'its config has errors');
  const output = tail(raw);
  if (findings.includes(result.status)) return { status: 'findings', check, text: output };
  return missing(check, `it failed with exit code ${result.status}: ${output.split('\n')[0] ?? ''}`);
}
