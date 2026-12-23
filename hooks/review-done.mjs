// Runs when a subagent finishes. Remembers which code the reviewer agent has seen.
import { readFileSync } from 'node:fs';
import { fingerprint, loadState, projectRoot, saveState } from './lib/state.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = /(^|:)reviewer$/.test(input.agent_type ?? '') ? projectRoot(input.cwd) : null;
if (root) {
  const seen = fingerprint(root);
  const state = loadState(root);
  state.seenByReviewer = seen;
  saveState(root, state);
}
