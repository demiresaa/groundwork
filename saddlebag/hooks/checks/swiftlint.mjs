// Lints edited Swift files.
import { findUp, onPath } from '../lib/project.mjs';
import { missing, run } from '../lib/run.mjs';

export const name = 'swiftlint';

export const tool = () => onPath('swiftlint');

export function check(files, { root, deadline }) {
  return files.filter((file) => file.endsWith('.swift')).map((file) => {
    const config = findUp(root, file, ['.swiftlint.yml']);
    if (!config) return missing(name, 'the project has no .swiftlint.yml');
    const command = tool();
    if (!command) return missing(name, 'swiftlint is not installed');
    // The path is absolute, so it cannot be read as a flag.
    return run(name, command, ['lint', '--quiet', '--force-exclude', file], { cwd: config.dir, deadline, findings: [2, 3] });
  });
}
