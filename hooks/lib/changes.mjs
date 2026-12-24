// Reads what a change contains, and finds secrets and weakened checks in it.
// Both searches look for known patterns. They catch accidents, not every case.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { isSecret } from './rules.mjs';
import { tryGit } from './state.mjs';

const MAX_FILE_BYTES = 1024 * 1024;
const DIFF = ['-U0', '-M', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];
const git = (dir, args) => tryGit(dir, ['-c', 'core.quotePath=false', ...args]) ?? '';

function readText(path) {
  try {
    if (statSync(path).size > MAX_FILE_BYTES) return '';
    const text = readFileSync(path, 'utf8');
    return text.includes('\0') ? '' : text;
  } catch {
    return '';
  }
}

function parseDiff(text) {
  const files = [];
  let file;
  let inHunk = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      file = { path: line.match(/ b\/(.+)$/)?.[1] ?? '', created: false, deleted: false, added: [], removed: [] };
      files.push(file);
      inHunk = false;
    } else if (!file) continue;
    else if (line.startsWith('@@')) inHunk = true;
    else if (!inHunk) {
      if (line.startsWith('deleted file')) file.deleted = true;
      if (line.startsWith('new file')) file.created = true;
      if (line.startsWith('+++ b/')) file.path = line.slice(6).replace(/\t$/, '');
    } else if (line.startsWith('+')) file.added.push(line.slice(1));
    else if (line.startsWith('-')) file.removed.push(line.slice(1));
  }
  return files;
}

const trackedChanges = (root) => parseDiff(git(root, ['diff', ...DIFF, 'HEAD']));

function untrackedFiles(root) {
  return git(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean)
    .map((path) => ({ path, created: true, deleted: false, added: readText(resolve(root, path)).split('\n'), removed: [] }));
}

// --- Secrets ---

const SECRET_TEXT = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----(?:\\n|\s)+(?:Proc-Type|Version:|[A-Za-z0-9+/=]{40})/],
  ['an AWS access key', /\b(?:AKIA|ASIA)(?![A-Z0-9]*EXAMPLE)[A-Z0-9]{16}\b/],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{50,})/],
  ['a GitLab token', /\bglpat-[\w-]{20,}/],
  ['a live payment key', /\b[sr]k_live_[A-Za-z0-9]{20,}/],
  ['an AI provider key', /\bsk-(?:ant|proj)-[\w-]{30,}/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ['a Google API key', /\bAIza[\w-]{35}/],
  ['an npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
];

function secretIn(files, root) {
  for (const { path, deleted, added } of files) {
    if (deleted) continue;
    if (isSecret(path, root)) return `"${path}" is a file that usually holds secrets.`;
    const text = added.join('\n');
    const found = SECRET_TEXT.find(([, pattern]) => pattern.test(text));
    if (found) return `"${path}" seems to contain ${found[0]}.`;
  }
  return null;
}

// Files that "git add" would stage, including ignored ones when it is forced.
function filesToAdd(root, dir, rest) {
  const known = new Map([...trackedChanges(root), ...untrackedFiles(root)].map((file) => [file.path, file]));
  return git(dir, ['add', '--dry-run', ...rest]).split('\n').flatMap((line) => {
    const path = line.match(/^add '(.+)'$/)?.[1];
    if (!path) return [];
    return [known.get(path) ?? { path, deleted: false, added: readText(resolve(root, path)).split('\n') }];
  });
}

function filesToCommit(root, dir, rest) {
  const staged = parseDiff(git(root, ['diff', '--cached', ...DIFF]));
  const all = rest.some((arg) => arg === '--all' || /^-[A-Za-z]*a/.test(arg));
  const operands = rest.filter((arg) => !arg.startsWith('-'));
  const named = new Set(operands.length ? git(dir, ['ls-files', '-z', '--full-name', '--', ...operands]).split('\0') : []);
  return [...staged, ...trackedChanges(root).filter(({ path }) => all || named.has(path))];
}

const filesToPush = (root) => parseDiff(git(root, ['log', '-p', '--format=', ...DIFF, 'HEAD', '--not', '--remotes']));

// Says which secret a git add, commit, or push would take along, without showing it.
export function secretInGit({ sub, rest, dir }, root) {
  if (sub === 'add') return secretIn(filesToAdd(root, dir, rest), root);
  if (sub === 'commit') return secretIn(filesToCommit(root, dir, rest), root);
  if (sub === 'push') return secretIn(filesToPush(root), root);
  return null;
}

// --- Weakened checks ---

const TEST_FILE = /(^|\/)(tests?|specs?|__tests__|e2e)\/|[._-](test|spec)s?\.[^/]+$|(^|\/)test_[^/]+$|(Test|Tests|Spec)\.\w+$/;
const TEST_START = /^\s*(?:(?:it|test|specify)(?:\.\w+)*\s*\(|(?:async )?def test|func Test|@(?:Parameterized)?Test\b|#\[(?:\w+::)?test\]|\[(?:Fact|Theory|Test|TestMethod)\b|(?:it|test)\s+["'])/;
const SKIPPED = new RegExp([
  /\b(?:it|test|describe|context|suite|specify)\.(?:skip|only|todo|fixme)\b/, /\bx(?:it|describe|test|context)\s*[("']/, /\bskip:\s*(?:true|["'`])/,
  /@(?:Disabled|Ignore)\b/, /@?pytest\.(?:mark\.)?(?:skip|skipif|xfail)\b/, /@unittest\.(?:skip|expectedFailure)/, /\.skipTest\(/,
  /\bt\.Skip(?:f|Now)?\(/, /#\[ignore/, /\[Ignore\b/, /\bSkip\s*=\s*"/, /\bmarkTest(?:Skipped|Incomplete)\(/,
].map((pattern) => pattern.source).join('|'));
const SUPPRESSED = /eslint-disable|biome-ignore|@ts-(?:ignore|nocheck|expect-error)|#\s*noqa|#\s*type:\s*ignore|pylint:\s*disable|\/\/\s*nolint|@SuppressWarnings|rubocop:disable|#!?\[allow\(|phpstan-ignore|NOSONAR/;
const CHECK_SETTINGS = new RegExp([
  /^\.github\/workflows\//, /^\.circleci\//, /^\.buildkite\//, /(^|\/)(?:\.gitlab-ci\.yml|Jenkinsfile|azure-pipelines\.yml|bitbucket-pipelines\.yml)$/,
  /(^|\/)(?:\.?eslint(?:rc|\.config)?|biome|jest\.config|vitest\.config|playwright\.config|tsconfig|\.nycrc|stryker\.config|codecov|\.codecov)[^/]*\.(?:[cm]?[jt]s|jsonc?|ya?ml)$/,
  /(^|\/)(?:\.eslintrc|\.eslintignore|\.pre-commit-config\.yaml|lefthook\.yml|\.coveragerc|\.flake8|mypy\.ini|pytest\.ini|tox\.ini|\.?ruff\.toml|\.pylintrc|\.golangci\.ya?ml|\.rubocop\.yml|\.?clippy\.toml|phpunit\.xml(?:\.dist)?|phpstan\.neon(?:\.dist)?)$/,
  /^\.husky\//,
].map((pattern) => pattern.source).join('|'));

const count = (lines, pattern) => lines.filter((line) => pattern.test(line)).length;

// Lists changes since the last commit that can make checks pass without the code being right.
export function weakenedChecks(root) {
  return [...trackedChanges(root), ...untrackedFiles(root)].flatMap(({ path, created, deleted, added, removed }) => {
    const notes = [];
    const isTest = TEST_FILE.test(path);
    if (isTest && deleted) return [`${path}: test file deleted`];
    if (isTest) {
      const fewer = count(removed, TEST_START) - count(added, TEST_START);
      if (fewer > 0) notes.push(`${path}: ${fewer} fewer test${fewer > 1 ? 's' : ''}`);
      if (count(added, SKIPPED) > count(removed, SKIPPED)) notes.push(`${path}: a test is skipped or runs alone`);
    }
    if (count(added, SUPPRESSED) > count(removed, SUPPRESSED)) notes.push(`${path}: a warning is switched off`);
    if (!created && CHECK_SETTINGS.test(path)) notes.push(`${path}: check settings ${deleted ? 'deleted' : 'changed'}`);
    return notes;
  });
}

export function patchedFiles(patch) {
  return [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)].map((match) => (match[1] ?? match[2]).trim());
}
