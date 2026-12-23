// Runs when the agent wants to stop. Changed code must be reviewed, verified, committed, and pushed first.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  commitFingerprint, currentBranch, fingerprint, isDefaultBranch, isPublished, isReviewed, loadConfig, loadState,
  projectRoot, resetProgress, saveState, tryGit,
} from './lib/state.mjs';

const MAX_NUDGES = 3;
const cli = `node "${fileURLToPath(new URL('../bin/groundwork.mjs', import.meta.url))}"`;

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = projectRoot(input.cwd);
if (!root) process.exit(0);

const state = loadState(root);
const current = fingerprint(root);

function allow(message) {
  saveState(root, state);
  if (message) process.stdout.write(JSON.stringify({ systemMessage: message }));
  process.exit(0);
}

// Sends the agent back. Gives up after a few identical reminders, so a session can never get stuck.
function sendBack(step, reason, limit = MAX_NUDGES) {
  const key = `${step}:${current}`;
  const count = state.nudge.key === key ? state.nudge.count : 0;
  if (count >= limit) {
    if (step === 'publish') allow();
    resetProgress(state);
    allow('Groundwork: the agent stopped with code that is not reviewed and verified.');
  }
  state.nudge = { key, count: count + 1 };
  saveState(root, state);
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

if (state.paused) {
  state.paused = false;
  allow();
}
// Claude Code lists running subagents and wakes the agent when one is done, so there is nothing to do until then.
if (input.background_tasks?.some((task) => task.type === 'subagent' && task.status === 'running')) allow();
if (state.handedBack === current) {
  resetProgress(state);
  allow('Groundwork: the change is not verified. The agent needs your decision.');
}

if (state.verified.includes(current)) {
  const remote = tryGit(root, ['remote']);
  const committed = commitFingerprint(root, 'HEAD') === current;
  if (committed && (!remote || isPublished(root, current))) allow();
  const branch = remote && isDefaultBranch(root, currentBranch(root)) ? 'Create a new branch, then commit' : 'Commit';
  sendBack('publish', `Checks passed. ${branch} only the files of this task${remote ? ' and push. When everything is pushed, ask the user whether to open a pull request' : ''}. If this is already done, or the user asked you not to, just stop.`, 1);
}

const baseline = state.sessions[input.session_id] ?? commitFingerprint(root, 'HEAD');
if (current === baseline || isPublished(root, current)) allow();

const waiting = `If the work is not finished because you need the user, run \`${cli} pause\` and ask.`;
if (!isReviewed(state, current)) {
  sendBack('review', `The code changed and is not reviewed. When the work is complete, follow the review skill: run the reviewer agent on the whole change, fix its findings, then run \`${cli} reviewed --blocking <n>\`. ${waiting}`);
}
if (!loadConfig(root).checks.length) {
  sendBack('checks', `No checks are saved for this project. Find the lint, type check, build, test, and security scan commands it already has, run \`${cli} pause\`, and ask the user to approve them. After approval, save them with \`${cli} checks --set "<command>"\`, using one --set for each command.`);
}
sendBack('verify', `The change is reviewed but its checks have not passed. Run \`${cli} verify\`. ${waiting}`);
