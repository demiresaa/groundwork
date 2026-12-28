// Checkers installed in the project's node_modules. They are started with node, so no shell is needed.
import { join } from 'node:path';
import { findUp } from './project.mjs';
import { missing, run } from './run.mjs';

export function checkWithNodeTool(files, { root, deadline }, { name, extensions, configs, entry, args, broken }) {
  // One run for each folder that has its own config, which is how monorepos are laid out.
  const groups = new Map();
  const results = [];
  for (const file of files.filter((path) => extensions.test(path))) {
    const config = findUp(root, file, configs);
    if (!config) results.push(missing(name, `the project has no ${name} config`));
    else groups.set(config.dir, [...(groups.get(config.dir) ?? []), file]);
  }
  for (const [dir, group] of groups) {
    const script = findUp(root, join(dir, 'package.json'), [entry]);
    results.push(script
      ? run(name, process.execPath, [script.path, ...args, ...group], { cwd: dir, deadline, broken })
      : missing(name, `${name} is not installed in node_modules`));
  }
  return results;
}

export const nodeToolPath = (root, entry) => findUp(root, join(root, 'package.json'), [entry])?.path ?? null;
