#!/usr/bin/env node
// Sets up saddlebag in a project and shows what it will check.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIGS as BIOME_CONFIGS } from '../hooks/checks/biome.mjs';
import { CONFIGS as ESLINT_CONFIGS } from '../hooks/checks/eslint.mjs';
import { CHECKS } from '../hooks/checks/index.mjs';
import { CONFIG_FILE, posixPath, projectRoot, tryGit } from '../hooks/lib/project.mjs';

const USAGE = `Usage: saddlebag <command>
  init [--local]   Detect the stack and write .saddlebag.json, and .squawk.toml for SQL migrations.
                   Existing files are never overwritten. --local keeps both out of git on this machine.
  status           Show the enabled checks and which tools are missing`;

const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', 'target', 'Pods', '.build', 'DerivedData', '.next']);
const MAX_ENTRIES = 50_000;

function finish(message, code = 0) {
  console.log(message);
  process.exit(code);
}

function projectFiles(root) {
  const files = [];
  const folders = [root];
  let seen = 0;
  while (folders.length && seen < MAX_ENTRIES) {
    const folder = folders.pop();
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      continue;
    }
    seen += entries.length;
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory() && !SKIP.has(entry.name)) folders.push(path);
      else if (entry.isFile()) files.push(posixPath(root, path));
    }
  }
  return files;
}

function detect(root) {
  const files = projectFiles(root);
  const names = new Set(files.map((file) => file.split('/').pop()));
  const some = (pattern) => files.some((file) => pattern.test(file));
  // Each folder called migrations, migration, or migrate that holds SQL becomes a glob.
  const migrations = [...new Set(files.flatMap((file) => {
    const folder = file.endsWith('.sql') && file.match(/^(?:.*?\/)??(?:migrations?|migrate)\//i)?.[0];
    return folder ? [`${folder}**/*.sql`] : [];
  }))].sort();
  const found = {
    squawk: migrations.length > 0,
    'golangci-lint': names.has('go.mod'),
    biome: BIOME_CONFIGS.some((name) => names.has(name)),
    eslint: ESLINT_CONFIGS.some((name) => names.has(name)),
    swiftlint: some(/\.swift$/),
    buf: some(/\.proto$/),
    actionlint: some(/^\.github\/workflows\/[^/]+\.ya?ml$/),
    gitleaks: true,
  };
  return { checks: CHECKS.map(({ name }) => name).filter((name) => found[name]), migrations };
}

// Never overwrites: "wx" fails when the file is already there.
function create(path, content) {
  try {
    writeFileSync(path, content, { flag: 'wx' });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

function excludeLocally(root) {
  const gitPath = tryGit(root, ['rev-parse', '--git-path', 'info/exclude']);
  if (!gitPath) return 'Not a git repository, so --local did nothing.';
  const path = resolve(root, gitPath);
  const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const lines = [`/${CONFIG_FILE}`, '/.squawk.toml'].filter((line) => !text.split('\n').includes(line));
  if (!lines.length) return 'Already listed in .git/info/exclude.';
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${text && !text.endsWith('\n') ? '\n' : ''}${lines.join('\n')}\n`);
  return `Added to .git/info/exclude: ${lines.join(', ')}. Files git already tracks are not affected.`;
}

function init(root, local) {
  const { checks, migrations } = detect(root);
  const config = migrations.length ? { checks, migrations } : { checks };
  const report = [create(join(root, CONFIG_FILE), `${JSON.stringify(config, null, 2)}\n`)
    ? `Wrote ${CONFIG_FILE}.`
    : `${CONFIG_FILE} already exists. It was not changed.`];
  if (migrations.length) {
    const defaults = readFileSync(fileURLToPath(new URL('../defaults/squawk.toml', import.meta.url)), 'utf8');
    report.push(create(join(root, '.squawk.toml'), defaults) ? 'Wrote .squawk.toml.' : '.squawk.toml already exists. It was not changed.');
  }
  if (local) report.push(excludeLocally(root));
  console.log(report.join('\n'));
  status(root);
}

function status(root) {
  const path = join(root, CONFIG_FILE);
  if (!existsSync(path)) finish(`No ${CONFIG_FILE} in ${root}. The hooks do nothing here. Run "init" to add one.`);
  let checks;
  try {
    ({ checks } = JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    finish(`${CONFIG_FILE} is not valid JSON: ${error.message}`, 1);
  }
  if (!Array.isArray(checks)) finish(`${CONFIG_FILE} needs a "checks" list.`, 1);
  const lines = checks.map((wanted) => {
    const found = CHECKS.find(({ name }) => name === wanted);
    if (!found) return `  ${wanted}: unknown check`;
    return `  ${wanted}: ${found.tool(root) ? 'tool found' : 'tool MISSING'}`;
  });
  finish(`Enabled checks in ${root}:\n${lines.join('\n') || '  (none)'}\nA check also needs its tool's config file, except actionlint and gitleaks.`);
}

const [command, ...args] = process.argv.slice(2);
const root = projectRoot(process.cwd());

if (command === 'init' && args.every((arg) => arg === '--local')) init(root, args.length > 0);
else if (command === 'status' && !args.length) status(root);
else finish(USAGE, command ? 1 : 0);
