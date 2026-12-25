// Lints edited proto files with buf.
import { findUp, onPath, posixPath } from '../lib/project.mjs';
import { missing, run } from '../lib/run.mjs';

export const name = 'buf';

export const tool = () => onPath('buf');

export function check(files, { root, deadline }) {
  return files.filter((file) => file.endsWith('.proto')).map((file) => {
    const config = findUp(root, file, ['buf.yaml']);
    if (!config) return missing(name, 'the project has no buf.yaml');
    const command = tool();
    if (!command) return missing(name, 'buf is not installed');
    // buf exits with 100 when it finds lint problems.
    return run(name, command, ['lint', `--path=${posixPath(config.dir, file)}`], { cwd: config.dir, deadline, findings: [100] });
  });
}
