// Lints edited GitHub Actions workflows. actionlint needs no config, so none is asked for.
import { onPath, posixPath } from '../lib/project.mjs';
import { missing, run } from '../lib/run.mjs';

export const name = 'actionlint';

export const tool = () => onPath('actionlint');

export function check(files, { root, deadline }) {
  const workflows = files.filter((file) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(posixPath(root, file)));
  if (!workflows.length) return [];
  const command = tool();
  if (!command) return [missing(name, 'actionlint is not installed')];
  return [run(name, command, ['-no-color', '-oneline', '--', ...workflows], { cwd: root, deadline })];
}
