// Finding the project, its files, its tool configs, and the tools themselves.
import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const CONFIG_FILE = '.saddlebag.json';

export function tryGit(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

// The git top level, or the folder itself outside a repository.
export const projectRoot = (cwd) => realpathSync(tryGit(cwd, ['rev-parse', '--show-toplevel']) || cwd);

export const isInside = (root, path) => {
  const rel = relative(root, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

// The real path of an existing file inside the project, or null. A link that leads outside does not count.
export function projectFile(root, cwd, path) {
  try {
    const real = realpathSync(resolve(cwd, path));
    return statSync(real).isFile() && isInside(root, real) ? real : null;
  } catch {
    return null;
  }
}

export const posixPath = (root, path) => relative(root, path).split(sep).join('/');

// The closest folder, from the file up to the project root, that has one of these files.
export function findUp(root, file, names) {
  for (let dir = dirname(file); dir === root || isInside(root, dir); dir = dirname(dir)) {
    const found = names.find((name) => existsSync(join(dir, name)));
    if (found) return { dir, path: join(dir, found) };
  }
  return null;
}

// Relative PATH entries are skipped, so that a project cannot slip in its own program.
export function onPath(name) {
  const names = process.platform === 'win32' ? [`${name}.exe`] : [name];
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
    for (const candidate of names) {
      const path = join(dir, candidate);
      try {
        accessSync(path, constants.X_OK);
        if (statSync(path).isFile()) return path;
      } catch { /* not here */ }
    }
  }
  return null;
}

// Supports *, ** and ?, which is what migration globs need.
export function globToRegExp(glob) {
  const source = glob.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, (part) => {
    if (part === '**/') return '(?:[^/]*/)*';
    if (part === '**') return '.*';
    if (part === '*') return '[^/]*';
    if (part === '?') return '[^/]';
    return `\\${part}`;
  });
  return new RegExp(`^${source}$`);
}
