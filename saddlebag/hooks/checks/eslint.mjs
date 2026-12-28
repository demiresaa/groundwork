// Checks edited web files with the project's ESLint.
import { checkWithNodeTool, nodeToolPath } from '../lib/node-tool.mjs';

export const name = 'eslint';
export const CONFIGS = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((ext) => `eslint.config.${ext}`)
  .concat(['.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml']);
const ENTRY = 'node_modules/eslint/bin/eslint.js';

export const tool = (root) => nodeToolPath(root, ENTRY);

export const check = (files, context) => checkWithNodeTool(files, context, {
  name,
  extensions: /\.([cm]?[jt]s|[jt]sx)$/,
  configs: CONFIGS,
  entry: ENTRY,
  args: ['--no-color', '--'],
});
