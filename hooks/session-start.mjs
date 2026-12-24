// Loads the mindset into every session and remembers what the code looked like at the start.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fingerprint, loadState, projectRoot, saveState } from './lib/state.mjs';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const input = JSON.parse(readFileSync(0, 'utf8'));

let off = '';
try {
  const root = projectRoot(input.cwd);
  if (root) {
    const state = loadState(root);
    if (state.remindersOff) off = '\nGroundwork reminders are off in this folder because of "pause --keep". "resume" turns them on.';
    // A resumed or compacted session keeps its first baseline, so unfinished work is not forgotten.
    if (!state.sessions[input.session_id]) {
      state.sessions[input.session_id] = fingerprint(root);
      saveState(root, state);
    }
  }
} catch (error) {
  console.error(`groundwork: could not record the starting point: ${error.message}`);
}

// Gemini CLI loads core.md itself, as the context file of the extension.
const core = process.env.GEMINI_SESSION_ID ? '' : `${readFileSync(path('../core.md'), 'utf8').trim()}\n\n`;
const cli = `Groundwork command: node "${path('../bin/groundwork.mjs')}" <status | checks | reviewed --blocking <n> | verify | pause [--keep] | resume | plan <short-name>>\nUse "pause --keep" only when the user asks to turn reminders off.`;
process.stdout.write(JSON.stringify({
  hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${core}${cli}${off}` },
}));
