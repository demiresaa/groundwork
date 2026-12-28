// Lints the Go packages that hold edited files.
import { dirname } from 'node:path';
import { findUp, onPath, posixPath } from '../lib/project.mjs';
import { missing, run } from '../lib/run.mjs';

export const name = 'golangci-lint';
const CONFIGS = ['.golangci.yml', '.golangci.yaml', '.golangci.toml', '.golangci.json'];

export const tool = () => onPath('golangci-lint');

export function check(files, { root, deadline }) {
  const packages = new Map(files.filter((file) => file.endsWith('.go')).map((file) => [dirname(file), file]));
  return [...packages].map(([dir, file]) => {
    if (!findUp(root, file, CONFIGS)) return missing(name, 'the project has no .golangci config');
    const module = findUp(root, file, ['go.mod']);
    if (!module) return missing(name, 'no go.mod was found');
    const command = tool();
    if (!command) return missing(name, 'golangci-lint is not installed');
    // The leading "./" keeps a folder name from being read as a flag.
    const target = `./${posixPath(module.dir, dir)}`;
    return run(name, command, ['run', target], { cwd: module.dir, deadline, timeout: 120_000 });
  });
}
