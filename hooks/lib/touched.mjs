// Which files each session changed, so that nobody answers for another session's work in the same folder.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { DOCS, git, home, tryGit } from './state.mjs';

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const folder = () => join(home(), 'touched');
const record = (session) => join(folder(), `${sha(String(session))}.log`);
const snapshotPath = (session, call) => join(folder(), `${sha(String(session))}.${sha(String(call))}.before`);

// A link and the file behind it, because a session may change either one. A deleted file keeps its name.
function names(path) {
  const found = [() => join(realpathSync(dirname(path)), basename(path)), () => realpathSync(path)].flatMap((attempt) => {
    try {
      return [attempt()];
    } catch {
      return [];
    }
  });
  return found.length ? [...new Set(found)] : [path];
}

function content(path) {
  try {
    const stat = lstatSync(path);
    return stat.isFile() ? sha(readFileSync(path)) : `other ${stat.mtimeMs}`;
  } catch {
    return 'gone';
  }
}

// Every file that differs from the last commit, with what it holds now.
function dirty(root) {
  const entries = git(root, ['--no-optional-locks', 'status', '--porcelain', '-z', '-uall', '--no-renames']);
  // git() trims the output, which can eat the leading space of the first status code.
  const names = entries.split('\0').filter(Boolean).map((entry) => entry.replace(/^.{1,2} /, ''));
  return new Map(names.map((name) => [join(realpathSync(root), name), content(join(root, name))]));
}

// Files in commits that no remote has. With a base, only the commits made after it.
function unpushed(root, base) {
  const range = base ? [`${base}..HEAD`] : ['HEAD'];
  const names = tryGit(root, ['log', '-z', '--name-only', '--no-renames', '--pretty=format:', ...range, '--not', '--remotes']) ?? '';
  return names.split('\0').map((name) => name.trim()).filter(Boolean).map((name) => join(realpathSync(root), name));
}

export function startRecord(session) {
  mkdirSync(folder(), { recursive: true });
  for (const name of readdirSync(folder())) {
    const path = join(folder(), name);
    try {
      if (Date.now() - statSync(path).mtimeMs > MAX_AGE_MS) rmSync(path);
    } catch { /* another session removed it */ }
  }
  appendFileSync(record(session), '');
}

// A session without a record started before tracking, or runs in a tool that does not report its calls.
export const isTracked = (session) => existsSync(record(session));

// Appending keeps parallel tool calls from overwriting each other.
export function addFiles(session, cwd, paths) {
  if (!isTracked(session) || !paths.length) return;
  appendFileSync(record(session), paths.flatMap((path) => names(resolve(cwd, path))).map((path) => `${path}\n`).join(''));
}

export function snapshot(session, call, root) {
  if (!isTracked(session)) return;
  const before = { root, head: tryGit(root, ['rev-parse', '--verify', '-q', 'HEAD']), files: [...dirty(root)] };
  writeFileSync(snapshotPath(session, call), JSON.stringify(before));
}

// Compares with the folder the command started in, which need not be the one it ended in.
export function addChangesSince(session, call) {
  const path = snapshotPath(session, call);
  if (!existsSync(path)) return;
  const { root, head, files } = JSON.parse(readFileSync(path, 'utf8'));
  rmSync(path, { force: true });
  const before = new Map(files);
  const after = dirty(root);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file));
  // A command may also commit what it changed, which leaves nothing to compare.
  addFiles(session, root, [...changed, ...(head ? unpushed(root, head) : [])]);
}

// A line that starts with "-" takes a file off the record.
function recorded(session) {
  const own = new Set();
  for (const line of readFileSync(record(session), 'utf8').split('\n').filter(Boolean)) {
    if (line.startsWith('-')) own.delete(line.slice(1));
    else own.add(line);
  }
  return [...own];
}

// The session's code files that are still uncommitted or not pushed, with what they hold now.
// Pushed files leave the record. Without a remote, a commit counts only once it is verified.
export function ownWork(session, root, verified, passed = {}) {
  const prefix = `${realpathSync(root)}/`;
  const own = recorded(session).filter((path) => path.startsWith(prefix) && !DOCS.test(path));
  if (!own.length) return [];
  const changed = dirty(root);
  const remote = Boolean(tryGit(root, ['remote']));
  const waiting = new Set(remote ? unpushed(root) : []);
  const settled = own.filter((path) => !changed.has(path) && (remote ? !waiting.has(path) : verified || passed[path] === content(path)));
  if (settled.length) appendFileSync(record(session), settled.map((path) => `-${path}\n`).join(''));
  return own.filter((path) => !settled.includes(path)).map((path) => [path, content(path)]);
}

// What the changed files held when they passed a review or the checks.
export const changedFiles = (root) => Object.fromEntries(dirty(root));

export const allPassed = (work, passed = {}) => work.every(([path, held]) => passed[path] === held);
