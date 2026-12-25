// Lints an edited SQL migration with squawk. Migrations already on the default branch are left alone.
import { join } from 'node:path';
import { findUp, globToRegExp, onPath, posixPath, tryGit } from '../lib/project.mjs';
import { missing, run } from '../lib/run.mjs';

export const name = 'squawk';
export const DEFAULT_MIGRATIONS = ['**/migrations/**/*.sql', '**/migration/**/*.sql', '**/migrate/**/*.sql'];

// The search starts at the migration, so that a workspace package of a monorepo is found too.
export const tool = (root, file = join(root, 'package.json')) => {
  const local = process.platform !== 'win32' && findUp(root, file, ['node_modules/.bin/squawk']);
  return local ? local.path : onPath('squawk');
};

// An applied migration must not change, so there is nothing to ask the agent to fix in it.
function onDefaultBranch(root, file) {
  const ref = ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master']
    .find((candidate) => tryGit(root, ['rev-parse', '--verify', '--quiet', candidate]));
  return Boolean(ref) && tryGit(root, ['cat-file', '-e', `${ref}:./${posixPath(root, file)}`]) !== null;
}

export function check(files, { root, config, deadline }) {
  const globs = (config.migrations ?? DEFAULT_MIGRATIONS).map(globToRegExp);
  const migrations = files
    .filter((file) => file.endsWith('.sql') && globs.some((glob) => glob.test(posixPath(root, file))))
    .filter((file) => !onDefaultBranch(root, file));
  return migrations.map((file) => {
    const settings = findUp(root, file, ['.squawk.toml']);
    if (!settings) return missing(name, 'the project has no .squawk.toml');
    const command = tool(root, file);
    if (!command) return missing(name, 'squawk is not installed');
    const result = run(name, command, [`--config=${settings.path}`, '--reporter=gcc', '--', file], { cwd: root, deadline });
    // A broken config, a missing file or a broken install also exits with 1. Only gcc report lines are findings.
    if (result?.status === 'findings' && !/:\d+:\d+: (?:warning|error): /.test(result.text)) return missing(name, result.text.split('\n')[0]);
    if (result?.status === 'findings') {
      result.text += '\nFix the migration. If the destructive change is intended, ask the user first. Only after they approve, add "-- squawk-ignore <rule>" on the line above that statement.';
    }
    return result;
  });
}
