// Shared state: what the code looks like now, and what has been reviewed and verified.
// Everything is stored outside the project, in ~/.groundwork.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

export const MAX_ATTEMPTS = 3;
export const MAX_REVIEW_ROUNDS = 2;
export const DEFAULT_TIMEOUT_MINUTES = 10;

export const DOCS = /\.(md|rst|adoc)$/i;
const MAX_VERIFIED = 50;
const MAX_SESSIONS = 20;

export const sha = (text) => createHash('sha256').update(text).digest('hex');

export function git(cwd, args, env = {}) {
  return execFileSync('git', args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

export function tryGit(cwd, args) {
  try {
    return git(cwd, args);
  } catch {
    return null;
  }
}

export function projectRoot(cwd) {
  return tryGit(cwd, ['rev-parse', '--show-toplevel']);
}

export const currentBranch = (root) => tryGit(root, ['symbolic-ref', '--short', '-q', 'HEAD']);

// main, master, and whatever the remote calls its default branch.
export function isDefaultBranch(root, branch) {
  const remote = tryGit(root, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']);
  return ['main', 'master', remote?.replace(/^origin\//, '')].includes(branch);
}

// Hash of all tracked code in a tree. Documentation is left out, so a docs-only change does not count.
function hashListing(listing) {
  const code = listing.split('\0').filter((entry) => entry && !DOCS.test(entry));
  return sha(code.join('\0'));
}

// Fingerprint of a commit, or null when it does not exist.
export function commitFingerprint(root, ref) {
  const listing = tryGit(root, ['ls-tree', '-r', '-z', '--full-tree', ref]);
  return listing === null ? null : hashListing(listing);
}

// Fingerprint of the working tree, including untracked files that are not ignored.
// Committing does not change it. A temporary index and object store keep the project untouched.
export function fingerprint(root) {
  const temp = mkdtempSync(join(tmpdir(), 'groundwork-'));
  try {
    const at = (path) => resolve(root, git(root, ['rev-parse', '--git-path', path]));
    const index = join(temp, 'index');
    const objects = join(temp, 'objects');
    mkdirSync(objects);
    if (existsSync(at('index'))) {
      copyFileSync(at('index'), index);
      // Git compares this time with each file's to notice edits made right after the index was written.
      const { atime, mtime } = statSync(at('index'));
      utimesSync(index, atime, mtime);
    }
    const env = {
      GIT_INDEX_FILE: index,
      GIT_OBJECT_DIRECTORY: objects,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: at('objects'),
    };
    git(root, ['add', '-A'], env);
    const tree = git(root, ['write-tree'], env);
    return hashListing(git(root, ['ls-tree', '-r', '-z', '--full-tree', tree], env));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export const home = () => process.env.GROUNDWORK_HOME || join(homedir(), '.groundwork');
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

function readJson(path, fallback) {
  try {
    return { ...fallback, ...JSON.parse(readFileSync(path, 'utf8')) };
  } catch {
    return fallback;
  }
}

function writeJson(path, value) {
  mkdirSync(resolve(path, '..'), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temp, path);
}

// Checks and plans are shared by all worktrees of a repository. Progress belongs to one worktree.
function repositoryId(root) {
  const common = resolve(root, git(root, ['rev-parse', '--git-common-dir']));
  return sha(real(common)).slice(0, 16);
}
const configPath = (root) => join(home(), 'projects', `${repositoryId(root)}.json`);
const statePath = (root) => join(home(), 'state', `${sha(real(root)).slice(0, 16)}.json`);

export const loadConfig = (root) => readJson(configPath(root), { root, checks: [], timeoutMinutes: DEFAULT_TIMEOUT_MINUTES });
export const saveConfig = (root, config) => writeJson(configPath(root), config);

const emptyProgress = () => ({
  review: { rounds: 0, approved: null },
  attempts: 0,
  paused: false,
  handedBack: null,
  nudges: {},
});

export const loadState = (root) => readJson(statePath(root), { root, verified: [], sessions: {}, ...emptyProgress() });

export function saveState(root, state) {
  state.verified = state.verified.slice(-MAX_VERIFIED);
  state.sessions = Object.fromEntries(Object.entries(state.sessions).slice(-MAX_SESSIONS));
  state.nudges = Object.fromEntries(Object.entries(state.nudges).slice(-MAX_SESSIONS));
  writeJson(statePath(root), state);
}

// Creates a new folder for one plan and its research. Never reuses an existing one.
export function createPlanFolder(root, slug) {
  const parent = join(home(), 'plans', `${basename(root)}-${repositoryId(root).slice(0, 8)}`);
  const name = `${new Date().toISOString().slice(0, 10)}-${slug}`;
  let folder = join(parent, name);
  for (let n = 2; existsSync(folder); n += 1) folder = join(parent, `${name}-${n}`);
  mkdirSync(join(folder, 'research'), { recursive: true });
  return folder;
}

export const resetProgress = (state) => Object.assign(state, emptyProgress());

// Review approval covers the exact code that was reviewed, plus fixes for checks that failed afterwards.
export function isReviewed(state, current) {
  return Boolean(state.review.approved) && (state.review.approved === current || state.attempts > 0);
}

// Code that is already committed and on a remote has nothing left to verify here.
export function isPublished(root, current) {
  return commitFingerprint(root, 'HEAD') === current && Boolean(tryGit(root, ['branch', '-r', '--contains', 'HEAD']));
}
