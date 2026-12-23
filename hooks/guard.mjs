// Runs before a tool call. Refuses dangerous commands, secret files, commits of unverified code,
// and changes to the default branch.
// It catches known patterns and accidents. It is not a sandbox.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { secretInGit } from './lib/changes.mjs';
import { checkFile, checkShell, MERGE_REASON } from './lib/rules.mjs';
import { commitFingerprint, currentBranch, fingerprint, isDefaultBranch, loadState, projectRoot, tryGit } from './lib/state.mjs';

const WRITERS = /^(Edit|MultiEdit|Write|NotebookEdit|write_file|replace)$/;

// A commit or push needs the current code to be verified. Documentation-only changes pass.
function unverified({ sub, dir }) {
  if (sub !== 'commit' && sub !== 'push') return null;
  const root = projectRoot(dir);
  if (!root) return null;
  const current = fingerprint(root);
  if (loadState(root).verified.includes(current)) return null;
  const head = commitFingerprint(root, 'HEAD');
  if (sub === 'commit' && current === head) return null;
  if (sub === 'push') {
    const base = ['@{upstream}', 'origin/HEAD', 'origin/main', 'origin/master'].find((ref) => tryGit(root, ['rev-parse', '--verify', '--quiet', ref]));
    if (base && commitFingerprint(root, base) === head) return null;
  }
  return `This code is not verified, so it cannot be ${sub === 'commit' ? 'committed' : 'pushed'} yet. Order: review, fix findings, run the checks, then commit and push.`;
}

function leakedSecret(call) {
  const root = projectRoot(call.dir);
  const found = root && secretInGit(call, root);
  return found ? `${found} Leave it out of git, for example with .gitignore. If it is not a real secret, ask the user to run this command.` : null;
}

const PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
const USE_BRANCH = 'Create a new branch first, for example with "git switch -c <name>". Changes reach the default branch only through the user.';

// Branches a push would update, given the branch that is checked out.
function pushedBranches(rest, branch) {
  const operands = rest.filter((arg, i) => !arg.startsWith('-') && !PUSH_VALUE_OPTIONS.has(rest[i - 1]));
  const refs = operands.slice(1).filter((ref) => !ref.startsWith('refs/tags/'));
  if (!refs.length) return rest.includes('--tags') ? [] : [branch];
  return refs.map((ref) => ref.split(':').pop().replace(/^refs\/heads\//, '')).map((ref) => (ref === 'HEAD' || ref === '@' ? branch : ref));
}

// Refuses commits and pushes on the default branch. Follows branch switches within one command line.
function defaultBranch(calls) {
  const branches = new Map();
  for (const { sub, rest, dir } of calls) {
    const root = projectRoot(dir);
    if (!root) continue;
    const branch = branches.get(root) ?? currentBranch(root);
    if (sub === 'switch' || sub === 'checkout') {
      const created = rest.findIndex((arg) => /^(-[cCbB]|--create|--force-create|--orphan)$/.test(arg));
      const target = created === -1 ? rest.find((arg) => !arg.startsWith('-')) : rest[created + 1];
      const exists = created !== -1 || (target && tryGit(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${target}`]));
      if (exists) branches.set(root, target);
    }
    // A new project without a remote or a first commit still needs a place to start.
    if (sub === 'commit' && isDefaultBranch(root, branch) && tryGit(root, ['remote']) && tryGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD'])) {
      return `"${branch}" is the default branch. ${USE_BRANCH}`;
    }
    if (sub === 'push') {
      if (rest.includes('--all') || rest.includes('--branches')) return `This also pushes the default branch. Push one branch by name.`;
      const target = pushedBranches(rest, branch).find((name) => isDefaultBranch(root, name));
      if (target) return `Direct pushes to "${target}" are not allowed. ${USE_BRANCH}`;
    }
  }
  return null;
}

function patchedFiles(patch) {
  return [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)].map((match) => (match[1] ?? match[2]).trim());
}

function check({ tool_name: tool, tool_input: args = {}, cwd }) {
  if (/merge_pull_request/.test(tool)) return MERGE_REASON;
  if (tool === 'apply_patch') {
    return patchedFiles(String(args.command ?? args.input ?? '')).map((path) => checkFile(path, cwd, true)).find(Boolean);
  }
  if (typeof args.command === 'string') {
    // Some tools can run a command in another folder.
    const folder = resolve(cwd, args.dir_path ?? args.workdir ?? '.');
    const { reason, gitCalls } = checkShell(args.command, folder, projectRoot(cwd) ?? cwd);
    return reason ?? gitCalls.map(leakedSecret).find(Boolean) ?? defaultBranch(gitCalls) ?? gitCalls.map(unverified).find(Boolean);
  }
  const path = args.file_path ?? args.absolute_path ?? args.notebook_path ?? args.path;
  return typeof path === 'string' ? checkFile(path, cwd, WRITERS.test(tool)) : null;
}

let reason;
try {
  reason = check(JSON.parse(readFileSync(0, 'utf8')));
} catch (error) {
  // A bug here must not stop all work, so the call continues with a visible warning.
  console.error(`groundwork guard failed: ${error.message}`);
  process.exit(1);
}
if (reason) {
  const message = `Blocked by Groundwork: ${reason} Do not look for another way to do the same thing.`;
  if (process.env.GEMINI_SESSION_ID) {
    // Gemini CLI reports any other exit code to the user as a broken hook.
    process.stdout.write(JSON.stringify({ decision: 'deny', reason: message }));
    process.exit(0);
  }
  console.error(message);
  process.exit(2);
}
