// Runs when the agent wants to stop. Changed code must be reviewed, verified, committed, and pushed first.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  commitFingerprint, currentBranch, fingerprint, isDefaultBranch, isPublished, isReviewed, loadConfig, loadState,
  projectRoot, resetProgress, saveState, sha, tryGit,
} from './lib/state.mjs';
import { allPassed, isTracked, ownWork } from './lib/touched.mjs';

const MAX_NUDGES = 3;
const cli = `node "${fileURLToPath(new URL('../bin/groundwork.mjs', import.meta.url))}"`;

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = projectRoot(input.cwd);
if (!root) process.exit(0);

const state = loadState(root);
const current = fingerprint(root);
// Null where tool calls are not reported. There the whole folder is the session's work.
const work = isTracked(input.session_id) ? ownWork(input.session_id, root, state.verified.includes(current), state.verifiedFiles) : null;

function allow(message) {
  saveState(root, state);
  if (message) process.stdout.write(JSON.stringify({ systemMessage: message }));
  process.exit(0);
}

// Sends the agent back. Gives up after a few identical reminders, so a session can never get stuck.
function sendBack(step, reason, limit = MAX_NUDGES) {
  // Counted against the session's own files, so that edits by others do not restart the count.
  const key = `${step}:${work ? sha(JSON.stringify(work)) : current}`;
  // Each session has its own count, so that two of them cannot restart each other's.
  const nudge = state.nudges[input.session_id];
  const count = nudge?.key === key ? nudge.count : 0;
  if (count >= limit) {
    if (step === 'publish') allow();
    // A tracked session gives up only for itself, as the review may be another session's. Either way, a
    // failed check no longer keeps a review open for code written afterwards.
    if (work) state.attempts = 0;
    else resetProgress(state);
    allow('Groundwork: the agent stopped with code that is not reviewed and verified.');
  }
  state.nudges[input.session_id] = { key, count: count + 1 };
  saveState(root, state);
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

if (state.remindersOff) allow();
if (state.paused) {
  state.paused = false;
  allow();
}
// Claude Code lists running subagents and wakes the agent when one is done, so there is nothing to do until then.
if (input.background_tasks?.some((task) => task.type === 'subagent' && task.status === 'running')) allow();
// Another session or person may be changing the same folder. Those changes are theirs to review.
if (work && !work.length) allow();
if (state.handedBack === current) {
  resetProgress(state);
  allow('Groundwork: the change is not verified. The agent needs your decision.');
}

// Other changes in the folder lock it, and this session can do nothing about them.
if (work && !state.verified.includes(current) && allPassed(work, state.verifiedFiles)) {
  allow('Groundwork: the checks passed on the files of this session, but they cannot be committed while the folder holds other unverified changes.');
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
if (!isReviewed(state, current) && work && allPassed(work, state.reviewedFiles)) {
  allow('Groundwork: the files of this session are reviewed but not verified, because the folder holds other unreviewed changes.');
}
if (!isReviewed(state, current)) {
  sendBack('review', `The code changed and is not reviewed. When the work is complete, follow the review skill: run the reviewer agent on the whole change, fix its findings, then run \`${cli} reviewed --blocking <n>\`. ${waiting}`);
}
if (!loadConfig(root).checks.length) {
  sendBack('checks', `No checks are saved for this project. Find the lint, type check, build, test, and security scan commands it already has, run \`${cli} pause\`, and ask the user to approve them. After approval, save them with \`${cli} checks --set "<command>"\`, using one --set for each command.`);
}
sendBack('verify', `The change is reviewed but its checks have not passed. Run \`${cli} verify\`. ${waiting}`);
