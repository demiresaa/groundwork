// Rules for commands and files the agent must not touch. Each rule returns a reason, or nothing.
import { existsSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { databases } from './databases.mjs';
import { baseName, readCommands } from './shell.mjs';

const has = (args, ...wanted) => args.some((arg) => wanted.includes(arg));
// Matches a short flag on its own or combined, such as -f in "-fd".
const short = (args, letter) => args.some((arg) => new RegExp(`^-[A-Za-z]*${letter}`).test(arg));
const operands = (args) => args.filter((arg) => !arg.startsWith('-'));

// Resolves links even when the last part does not exist yet.
function real(path) {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(real(parent), basename(path));
}
const inside = (parent, child) => {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};
const expandHome = (path) => path.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, homedir());

// --- Secrets ---

const SECRET_NAMES = [
  /^\.env(\.(?!(example|sample|template|dist|defaults)$).+|\*.*)?$/i,
  /^\.envrc$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?$/,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /^\.(netrc|pgpass)$/,
];
const SAFE_IN_SSH = /(\.pub|\/config|\/known_hosts)$/;

export function isSecret(rawPath, cwd) {
  if (!rawPath || /[\n]/.test(rawPath)) return false;
  const path = resolve(cwd, expandHome(rawPath));
  const name = basename(path);
  if (SECRET_NAMES.some((pattern) => pattern.test(name))) return true;
  if (inside(join(homedir(), '.aws'), path)) return true;
  const ssh = join(homedir(), '.ssh');
  return path !== ssh && inside(ssh, path) && !SAFE_IN_SSH.test(path);
}

const stateHome = () => process.env.GROUNDWORK_HOME || join(homedir(), '.groundwork');
// Plans are documents the agent writes itself. Everything else there is settings and progress.
const isPlan = (path) => inside(join(stateHome(), 'plans'), path) && path.endsWith('.md');
const SECRET_REASON = 'This may expose or overwrite secrets. Use an example file, or ask the user for the setting you need.';
const STATE_REASON = 'Groundwork settings are changed only through its own command, with the user\'s approval.';

export function checkFile(path, cwd, writing) {
  if (isSecret(path, cwd)) return SECRET_REASON;
  const target = resolve(cwd, expandHome(path));
  if (writing && inside(stateHome(), target) && !isPlan(target)) return STATE_REASON;
  return null;
}

// These commands only look at a file's name or attributes.
const NAME_ONLY = new Set(['ls', 'test', '[', '[[', 'stat', 'touch']);

function secrets({ name, args }, { cwd }) {
  if (NAME_ONLY.has(name) || (name === 'git' && args.includes('check-ignore'))) return null;
  const exposed = args.some((arg, i) => {
    // These options pass the file on or leave it out, without showing it.
    if (/^--(env-file|exclude)/.test(arg) || /^--(env-file|exclude)$/.test(args[i - 1])) return false;
    return isSecret(arg.replace(/^(-[\w-]+=|@)/, ''), cwd);
  });
  return exposed ? SECRET_REASON : null;
}

// --- Git ---

const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

export function readGit({ name, args }, cwd) {
  if (name !== 'git') return null;
  let i = 0;
  let dir = cwd;
  const config = [];
  while (args[i]?.startsWith('-')) {
    if (args[i] === '-C') dir = resolve(dir, expandHome(args[i + 1] ?? '.'));
    if (args[i] === '-c') config.push(args[i + 1] ?? '');
    i += GIT_VALUE_OPTIONS.has(args[i]) ? 2 : 1;
  }
  return { sub: args[i], rest: args.slice(i + 1), dir, config };
}

function gitRules(command, { cwd }) {
  const call = readGit(command, cwd);
  if (!call) return null;
  const { sub, rest, config } = call;
  const lost = (what) => `${what} can permanently discard work. Ask the user to run it if it is needed.`;

  if (config.some((entry) => /^core\.hookspath/i.test(entry)) || (sub === 'config' && rest.some((arg) => /^core\.hookspath$/i.test(arg)) && operands(rest).filter((arg) => arg !== 'set').length > 1)) {
    return 'Changing core.hooksPath can switch off the project\'s own checks.';
  }
  if (has(rest, '--no-verify') || (sub === 'commit' && rest.some((arg) => /^-[aqsv]*n/.test(arg)))) {
    return '--no-verify skips the project\'s checks. Fix the failing check instead.';
  }
  if (sub === 'push') {
    if (short(rest, 'f') || rest.some((arg) => arg.startsWith('--force') || arg === '--mirror' || /^\+/.test(arg))) return lost('A force push');
    if (short(rest, 'd') || has(rest, '--delete') || rest.some((arg) => /^:./.test(arg))) return lost('Deleting a remote branch');
  }
  if (sub === 'reset' && has(rest, '--hard')) return lost('git reset --hard');
  if (sub === 'clean' && (short(rest, 'f') || has(rest, '--force')) && !short(rest, 'n') && !has(rest, '--dry-run')) return lost('git clean');
  if (sub === 'branch' && (short(rest, 'D') || (has(rest, '--force') && (short(rest, 'd') || has(rest, '--delete'))))) return lost('Force-deleting a branch');
  if (sub === 'checkout' && has(rest, '.', './', '-f', '--force')) return lost('git checkout of all files');
  if (sub === 'restore' && has(rest, '.', './') && (!has(rest, '--staged', '-S') || has(rest, '--worktree', '-W'))) return lost('git restore of all files');
  if (sub === 'switch' && has(rest, '-f', '--force', '--discard-changes')) return lost('git switch with discarded changes');
  if (sub === 'worktree' && rest[0] === 'remove' && (short(rest, 'f') || has(rest, '--force'))) return lost('Force-removing a worktree');
  if (sub === 'stash' && has(rest, 'drop', 'clear')) return lost('Deleting a stash');
  if (sub === 'filter-branch' || sub === 'filter-repo' || (sub === 'reflog' && has(rest, 'expire', 'delete'))) return lost('Rewriting git history');
  return null;
}

function bypass({ assignments, name, args }, { cwd }) {
  if (assignments.some((entry) => /^(HUSKY=0|SKIP=|HUSKY_SKIP_HOOKS=|LEFTHOOK=(0|false))/.test(entry))) {
    return 'This switches off the project\'s own git hooks. Fix the failing check instead.';
  }
  const settings = [...assignments, ...args].some((arg) => /^GROUNDWORK_HOME=/.test(arg) || (/(^|[/~=])\.groundwork(\/|$)/.test(arg) && !isPlan(resolve(cwd, expandHome(arg)))));
  return settings && name !== 'ls' ? STATE_REASON : null;
}

// --- Files and disks ---

function deletes({ name, args }, { cwd, root }) {
  const recursive = short(args, 'r') || short(args, 'R') || has(args, '--recursive');
  let targets = [];
  // Without recursion only single files go, so an empty variable is harmless and a link is removed, not followed.
  const singleFiles = (name === 'rm' && !recursive) || name === 'unlink';
  if (['rm', 'unlink', 'shred'].includes(name)) targets = operands(args);
  if (name === 'rsync' && args.some((arg) => arg.startsWith('--delete')) && !short(args, 'n') && !has(args, '--dry-run')) {
    targets = operands(args).slice(-1);
    if (/^[^/]+:/.test(targets[0] ?? '')) return 'This can delete files on another machine. Ask the user to run it.';
  }
  if (name === 'find' && (has(args, '-delete') || args.some((arg, i) => /^-(exec|execdir|ok)$/.test(arg) && baseName(args[i + 1]) === 'rm'))) {
    const first = args.findIndex((arg) => /^[-(!]/.test(arg));
    targets = args.slice(0, first);
    if (!targets.length) targets = ['.'];
    // A filtered search inside the project is ordinary cleanup.
    if (args.some((arg) => /^-(i?name|i?path|i?regex)$/.test(arg)) && targets.every((target) => inside(root, resolve(cwd, expandHome(target))))) return null;
  }
  const temps = [tmpdir(), '/tmp'].map(real);
  for (const target of targets) {
    const expanded = expandHome(target).replace(/\/?\*+$/, '') || (target.startsWith('/') ? '/' : '.');
    if (/^\$/.test(expanded)) {
      if (singleFiles) continue;
      return `"${target}" depends on a variable that may be empty. Use an explicit path.`;
    }
    const full = resolve(cwd, expanded);
    const path = singleFiles ? join(real(dirname(full)), basename(full)) : real(full);
    const inTemp = temps.some((temp) => path !== temp && inside(temp, path));
    const project = real(root);
    if (inside(path, project) || inside(path, homedir()) || path === join(project, '.git')) return `Deleting "${target}" would remove the project, the home folder, or a parent of them.`;
    if (!inside(project, path) && !inTemp) return `"${target}" is outside the project.`;
  }
  return null;
}

function system({ name, args }) {
  if (name === 'sudo' || name === 'doas') return 'Elevated rights are reserved for the user.';
  if (name === 'chmod' && (short(args, 'R') || has(args, '--recursive')) && args.some((arg) => /^0?777$|^a\+rwx$/.test(arg))) return 'chmod -R 777 opens every file to everyone.';
  if (/^mkfs/.test(name) || (name === 'dd' && args.some((arg) => arg.startsWith('of=/dev/') && arg !== 'of=/dev/null')) || (name === 'diskutil' && args.some((arg) => /^(erase|partition|secureErase)/i.test(arg)))) {
    return 'This can destroy a whole disk.';
  }
  return null;
}

// --- Infrastructure ---

function infrastructure({ name, args }) {
  const words = operands(args);
  const reason = 'This can change or delete live infrastructure. Show the user the plan and let them run it.';
  if (['terraform', 'tofu', 'terragrunt'].includes(name) && (has(args, 'apply', 'destroy', '-destroy') || (words[0] === 'state' && words[1] === 'rm'))) return reason;
  if (['pulumi', 'cdk', 'sst', 'serverless'].includes(name) && has(words, 'destroy', 'remove')) return reason;
  if (name === 'kubectl' && has(words, 'delete', 'drain')) return reason;
  if (name === 'helm' && has(words, 'uninstall', 'delete')) return reason;
  if (name === 'aws' && (words.some((word) => /^(delete|terminate|remove|purge|destroy)-/.test(word)) || (words[0] === 's3' && has(words, 'rm', 'rb')) || (words[0] === 's3' && has(args, '--delete')))) return reason;
  if (['gcloud', 'az', 'doctl'].includes(name) && has(words, 'delete')) return reason;
  if (['gsutil', 'railway', 'fly', 'flyctl', 'vercel', 'heroku', 'netlify'].includes(name) && words.some((word) => /(^|:)(destroy|delete|remove|rm)$/.test(word))) return reason;
  if (name === 'docker' && (has(words, 'prune') || (words[0] === 'volume' && has(words, 'rm', 'remove')) || (words[0] === 'compose' && has(words, 'down') && has(args, '-v', '--volumes')))) return 'This can delete container data. Ask the user to run it.';
  return null;
}

// --- Downloads and publishing ---

const RUNS_CODE = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'eval', 'source', '.', 'python', 'python3', 'node', 'ruby', 'perl']);
const downloads = (text) => readCommands(text).some(({ name }) => name === 'curl' || name === 'wget');

function remoteScripts({ name, nested, pipedFrom }) {
  if (!RUNS_CODE.has(name)) return null;
  let source = pipedFrom;
  while (source && !['curl', 'wget'].includes(source.name)) source = source.pipedFrom;
  return source || nested.some(downloads) ? 'This runs a script straight from the internet. Download it, read it, and ask the user first.' : null;
}

function publishing({ name, args }) {
  if (has(args, '--dry-run')) return null;
  const words = operands(args);
  const publishes = (['npm', 'pnpm', 'yarn', 'bun', 'cargo', 'poetry', 'uv'].includes(name) && has(words.slice(0, 2), 'publish'))
    || (name === 'twine' && words[0] === 'upload')
    || (name === 'gem' && words[0] === 'push')
    || (name === 'gh' && ((words[0] === 'release' && words[1] === 'create') || (words[0] === 'repo' && words[1] === 'delete')));
  return publishes ? 'Publishing and deleting repositories are up to the user.' : null;
}

export const MERGE_REASON = 'Only the user merges pull requests.';

function merging({ name, args, stdin }) {
  const words = operands(args);
  if ((name === 'gh' && words[0] === 'pr' && words[1] === 'merge') || (name === 'glab' && words[0] === 'mr' && ['merge', 'accept'].includes(words[1]))) return MERGE_REASON;
  const request = [...args, stdin].join(' ');
  const viaApi = (name === 'gh' && words[0] === 'api') || name === 'curl';
  return viaApi && /\/pulls\/[^/\s]+\/merge\b|\/merge_requests\/\d+\/merge\b|\/repos\/[^\s]+\/merges\b|mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest/.test(request) ? MERGE_REASON : null;
}

const RULES = [system, bypass, gitRules, secrets, deletes, databases, infrastructure, remoteScripts, publishing, merging];

// Returns the first reason to refuse a shell command, and every git call with the folder it runs in.
export function checkShell(text, cwd, root) {
  let folder = cwd;
  const gitCalls = [];
  for (const command of readCommands(text)) {
    for (const rule of RULES) {
      const reason = rule(command, { cwd: folder, root });
      if (reason) return { reason, gitCalls };
    }
    const call = readGit(command, folder);
    if (call) gitCalls.push(call);
    if (command.name === 'cd' && command.args[0]) folder = resolve(folder, expandHome(command.args[0]));
  }
  return { reason: null, gitCalls };
}
