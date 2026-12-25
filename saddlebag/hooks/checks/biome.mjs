// Checks edited web files with the project's Biome.
import { checkWithNodeTool, nodeToolPath } from '../lib/node-tool.mjs';

export const name = 'biome';
export const CONFIGS = ['biome.json', 'biome.jsonc'];
const ENTRY = 'node_modules/@biomejs/biome/bin/biome';

export const tool = (root) => nodeToolPath(root, ENTRY);

export const check = (files, context) => checkWithNodeTool(files, context, {
  name,
  extensions: /\.([cm]?[jt]s|[jt]sx|jsonc?|css)$/,
  configs: CONFIGS,
  entry: ENTRY,
  args: ['check', '--colors=off', '--no-errors-on-unmatched'],
});
