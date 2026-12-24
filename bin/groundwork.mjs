#!/usr/bin/env node
// The agent uses this command to record a review, run the project's checks, or wait for the user.
import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { weakenedChecks } from '../hooks/lib/changes.mjs';
import { changedFiles } from '../hooks/lib/touched.mjs';
import {
  DEFAULT_TIMEOUT_MINUTES, MAX_ATTEMPTS, MAX_REVIEW_ROUNDS,
  createPlanFolder, fingerprint, isReviewed, loadConfig, loadState, projectRoot, resetProgress, saveConfig, saveState,
} from '../hooks/lib/state.mjs';

const TAIL_LINES = 40;
const TAIL_CHARS = 4000;

const USAGE = `Usage: groundwork <command>
  status                                   Show the current progress
  checks                                   Show the project's checks
  checks --set "<cmd>" [--set "<cmd>"] [--timeout <minutes>]
                                           Save checks the user approved
  reviewed --blocking <n>                  Record a review and its number of blocking findings
  verify [--explain "<reason>"]            Run the checks. Explain it if the change removes or weakens a check
  plan <short-name>                        Create a folder for a plan and its research
  pause                                    Stop with unfinished work to wait for the user
  pause --keep                             No reminders in this folder until "resume". Only when the user asks
  resume                                   Turn the reminders on again`;

function finish(message, code = 0) {
  console.log(message);
  process.exit(code);
}

// Collects the values of each flag. Anything unexpected is an error, so that no check is dropped unnoticed.
function options(args, ...flags) {
  const found = Object.fromEntries(flags.map((flag) => [flag, []]));
  for (let i = 0; i < args.length; i += 2) {
    if (!flags.includes(args[i])) finish(`Unexpected "${args[i]}". Nothing was done.\n${USAGE}`, 1);
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) finish(`${args[i]} needs a value. Nothing was done.\n${USAGE}`, 1);
    found[args[i]].push(args[i + 1]);
  }
  return found;
}

function runCheck(command, root, timeoutMs) {
  const temp = mkdtempSync(join(tmpdir(), 'groundwork-check-'));
  const log = join(temp, 'output.log');
  const fd = openSync(log, 'w');
  const posix = process.platform !== 'win32';
  return new Promise((done) => {
    // CI=1 stops test runners from entering watch mode.
    const child = spawn(command, { cwd: root, shell: true, detached: posix, stdio: ['ignore', fd, fd], env: { ...process.env, CI: '1' } });
    let timedOut = false;
    const kill = () => {
      try {
        if (posix) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch { /* already gone */ }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    const end = (code) => {
      clearTimeout(timer);
      closeSync(fd);
      const output = readFileSync(log, 'utf8').trimEnd().split('\n').slice(-TAIL_LINES).join('\n').slice(-TAIL_CHARS);
      rmSync(temp, { recursive: true, force: true });
      done({ ok: code === 0 && !timedOut, timedOut, code, output });
    };
    child.on('error', () => end(-1));
    child.on('exit', end);
  });
}

function setChecks(root, args) {
  const config = loadConfig(root);
  const { '--set': set, '--timeout': [timeout] } = options(args, '--set', '--timeout');
  const checks = set.map((check) => check.trim()).filter(Boolean);
  if (timeout !== undefined) {
    if (!(Number(timeout) > 0)) finish('--timeout must be a positive number of minutes.', 1);
    config.timeoutMinutes = Number(timeout);
  }
  if (checks.length) config.checks = checks;
  if (checks.length || timeout !== undefined) saveConfig(root, config);
  const list = config.checks.map((check) => `  ${check}`).join('\n') || '  (none)';
  finish(`Checks:\n${list}\nTimeout: ${config.timeoutMinutes ?? DEFAULT_TIMEOUT_MINUTES} minutes in total`);
}

function recordReview(root, args) {
  const [raw] = options(args, '--blocking')['--blocking'];
  const blocking = Number(raw);
  if (raw === undefined || !Number.isInteger(blocking) || blocking < 0) finish('Pass --blocking <n>, the number of blocking findings.', 1);
  const state = loadState(root);
  const current = fingerprint(root);
  if (blocking === 0) {
    // Claude Code reports finished agents, so the review can be confirmed there.
    if (process.env.CLAUDECODE && state.seenByReviewer !== current) {
      finish('The "reviewer" agent has not seen the current code. Run it on the whole change, or on the fixes if it already reviewed the rest, then record the review again.', 1);
    }
    state.review = { rounds: 0, approved: current };
    state.reviewedFiles = changedFiles(root);
    state.attempts = 0;
    saveState(root, state);
    finish('Review passed. Next: run "verify".');
  }
  const rounds = state.review.rounds + 1;
  state.review = { rounds, approved: null };
  state.reviewedFiles = {};
  if (rounds >= MAX_REVIEW_ROUNDS) {
    state.handedBack = current;
    saveState(root, state);
    finish(`Blocking findings remain after ${rounds} review rounds. Stop now. Explain them to the user and ask how to continue.`);
  }
  saveState(root, state);
  finish('Fix the blocking findings, have the reviewer check only the fixes, then record the review again.');
}

function newPlan(root, args) {
  const slug = args.join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  if (!slug) finish('Pass a short name in plain English letters, for example: plan refund-flow', 1);
  finish(createPlanFolder(root, slug));
}

async function verify(root, args) {
  const [reason] = options(args, '--explain')['--explain'].map((text) => text.trim()).filter(Boolean);
  const config = loadConfig(root);
  const state = loadState(root);
  const before = fingerprint(root);
  if (!isReviewed(state, before)) finish('Not reviewed yet. Review the whole change and record it with "reviewed" first.', 1);
  if (!config.checks.length) finish('No checks saved. Find the lint, type check, build, test, and security scan commands the project already has, ask the user to approve them, and wait for the answer. Then save them with "checks", using one --set for each command.', 1);

  const weakened = weakenedChecks(root);
  const list = weakened.map((note) => `  - ${note}`).join('\n');
  if (weakened.length && !reason) {
    finish(`This change may weaken the project's checks:\n${list}\nUndo that unless the task needs it. If it does, run "verify --explain" with the reason.`, 1);
  }

  const deadline = Date.now() + config.timeoutMinutes * 60_000;
  let failure = null;
  for (const check of config.checks) {
    console.log(`$ ${check}`);
    const result = await runCheck(check, root, Math.max(1, deadline - Date.now()));
    if (!result.ok) {
      const why = result.timedOut ? `hit the ${config.timeoutMinutes} minute limit, which is not a pass` : `failed with exit code ${result.code}`;
      failure = `"${check}" ${why}.\n${result.output}`;
      break;
    }
    console.log('passed');
  }
  if (!failure && fingerprint(root) !== before) failure = 'The checks passed but changed code files. Inspect those changes and verify again.';

  // The checks can take minutes, so read the state again to keep what changed meanwhile, such as "pause --keep".
  const fresh = loadState(root);
  if (!failure) {
    resetProgress(fresh);
    fresh.verified.push(before);
    fresh.verifiedFiles = changedFiles(root);
    saveState(root, fresh);
    finish('All checks passed. Next: commit only the files of this task and push. Use a separate branch, never the default one. When everything is pushed, ask the user whether to open a pull request.'
      + (weakened.length ? `\nTell the user about these changes to the checks, and why (${reason}):\n${list}` : ''));
  }
  fresh.attempts += 1;
  const exhausted = fresh.attempts >= MAX_ATTEMPTS;
  if (exhausted) fresh.handedBack = before;
  saveState(root, fresh);
  finish(`${failure}\n\nAttempt ${fresh.attempts} of ${MAX_ATTEMPTS}. ${exhausted
    ? 'Stop now. Report the failure, what you tried, and your best explanation to the user.'
    : 'Fix the cause, not the check, then verify again.'}`, 1);
}

const [command, ...args] = process.argv.slice(2);
const root = projectRoot(process.cwd());
if (!root) finish('Not a git repository. Groundwork cannot track or verify changes here.', 1);

if (command === 'checks') setChecks(root, args);
else if (command === 'reviewed') recordReview(root, args);
else if (command === 'verify') await verify(root, args);
else if (command === 'plan') newPlan(root, args);
else if (command === 'pause' && args.join(' ') === '--keep') {
  const state = loadState(root);
  state.remindersOff = true;
  saveState(root, state);
  finish('Reminders are off in this folder until "resume". Commits and pushes still need a review and passing checks.');
} else if (command === 'resume' && !args.length) {
  const state = loadState(root);
  state.remindersOff = false;
  state.paused = false;
  saveState(root, state);
  finish('Reminders are on.');
} else if (command === 'pause' && !args.length) {
  const state = loadState(root);
  const { approved } = state.review;
  resetProgress(state);
  // The approval names the exact code it covers, so it stays true while the user answers.
  state.review.approved = approved;
  state.paused = true;
  saveState(root, state);
  finish('Paused. Ask the user now. The change cannot be committed until it is reviewed and its checks pass.');
} else if (command === 'status') {
  const state = loadState(root);
  const current = fingerprint(root);
  finish(JSON.stringify({ reviewed: isReviewed(state, current), verified: state.verified.includes(current), remindersOff: Boolean(state.remindersOff), failedAttempts: state.attempts, checks: loadConfig(root).checks }, null, 2));
} else finish(USAGE, command ? 1 : 0);
