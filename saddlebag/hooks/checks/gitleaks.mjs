// Looks for secrets in every edited file.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { onPath, posixPath } from '../lib/project.mjs';
import { missing, run } from '../lib/run.mjs';

export const name = 'gitleaks';
const LEAKS = 3;

export const tool = () => onPath('gitleaks');

export function check(files, { root, deadline }) {
  const command = tool();
  if (!command) return [missing(name, 'gitleaks is not installed')];
  const settings = join(root, '.gitleaks.toml');
  const config = existsSync(settings) ? [`--config=${settings}`] : [];
  // --redact keeps the secret itself out of the output. A code of its own tells leaks from errors.
  const args = ['dir', '--no-banner', '--redact', '--verbose', `--exit-code=${LEAKS}`, ...config];
  // The path is relative to the root, because .gitleaksignore entries and path allowlists are written that way.
  return files.map((file) => run(name, command, [...args, '--', posixPath(root, file)], { cwd: root, deadline, findings: [LEAKS] }));
}
