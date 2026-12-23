// Runs the real hooks and command against temporary repositories.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const kit = fileURLToPath(new URL('..', import.meta.url));
let temp;
let repo;

const run = (script, args, input, cwd = repo, env = {}) => spawnSync(process.execPath, [join(kit, script), ...args], {
  cwd, input, encoding: 'utf8', env: { ...process.env, GROUNDWORK_HOME: join(temp, 'home'), DATABASE_URL: '', CLAUDECODE: '', ...env },
});
const cli = (...args) => run('bin/groundwork.mjs', args);
const hook = (name, extra = {}, cwd = repo) => run(`hooks/${name}.mjs`, [], JSON.stringify({ session_id: 's1', cwd, ...extra }), cwd);
const stop = () => {
  const result = hook('finish');
  assert.equal(result.status, 0, result.stderr);
  return result.stdout ? JSON.parse(result.stdout) : {};
};
const shell = (command) => hook('guard', { tool_name: 'Bash', tool_input: { command } }).status;
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (name, text) => writeFileSync(join(repo, name), text);

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'groundwork-test-'));
  repo = join(temp, 'repo');
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('app.js', 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'start');
  execFileSync('git', ['init', '-q', '--bare', join(temp, 'remote.git')]);
  git('remote', 'add', 'origin', join(temp, 'remote.git'));
  git('push', '-qu', 'origin', 'main');
  git('switch', '-qc', 'work');
  assert.equal(hook('session-start').status, 0);
});
afterEach(() => rmSync(temp, { recursive: true, force: true }));

test('session start loads the mindset', () => {
  const { hookSpecificOutput } = JSON.parse(hook('session-start').stdout);
  assert.match(hookSpecificOutput.additionalContext, /# Groundwork/);
});

test('questions and documentation changes do not trigger the gate', () => {
  assert.deepEqual(stop(), {});
  write('README.md', 'docs\n');
  assert.deepEqual(stop(), {});
  assert.equal(shell('git add -A && git commit -m docs'), 0);
});

test('full flow: review, checks, commit, push', () => {
  write('app.js', 'two\n');
  assert.match(stop().reason, /not reviewed/);
  assert.equal(shell('git commit -am x'), 2);
  assert.equal(cli('verify').status, 1);

  cli('reviewed', '--blocking', '0');
  assert.match(stop().reason, /No checks are saved/);
  cli('checks', '--set', 'exit 0');
  assert.match(stop().reason, /checks have not passed/);
  assert.equal(shell('git commit -am x'), 2);

  assert.equal(cli('verify').status, 0);
  assert.equal(shell('git commit -am x && git push'), 0);
  assert.match(stop().reason, /Commit only the files/);
  git('commit', '-qam', 'two');
  assert.equal(shell('git push -u origin work'), 0);
  git('push', '-qu', 'origin', 'work');
  assert.deepEqual(stop(), {});
});

test('code changed after the review needs a new review', () => {
  cli('checks', '--set', 'exit 0');
  write('app.js', 'two\n');
  cli('reviewed', '--blocking', '0');
  write('app.js', 'three\n');
  assert.match(stop().reason, /not reviewed/);
  assert.match(cli('verify').stdout, /Not reviewed/);
});

test('three failed attempts hand the work back to the user', () => {
  cli('checks', '--set', 'echo broken-detail; exit 1');
  write('app.js', 'two\n');
  cli('reviewed', '--blocking', '0');
  assert.match(cli('verify').stdout, /broken-detail[\s\S]*Attempt 1 of 3/);
  write('app.js', 'fix one\n');
  assert.match(stop().reason, /checks have not passed/);
  assert.match(cli('verify').stdout, /Attempt 2 of 3/);
  assert.match(cli('verify').stdout, /Attempt 3 of 3[\s\S]*Stop now/);
  assert.match(stop().systemMessage, /not verified/);
  assert.equal(shell('git commit -am x'), 2);
});

test('two review rounds with blocking findings hand the work back', () => {
  write('app.js', 'two\n');
  assert.match(cli('reviewed', '--blocking', '2').stdout, /Fix the blocking/);
  write('app.js', 'three\n');
  assert.match(cli('reviewed', '--blocking', '1').stdout, /Stop now/);
  assert.match(stop().systemMessage, /not verified/);
});

test('a slow check is a failure, not a pass', () => {
  cli('checks', '--set', 'sleep 30', '--timeout', '0.01');
  write('app.js', 'two\n');
  cli('reviewed', '--blocking', '0');
  assert.match(cli('verify').stdout, /not a pass/);
});

test('pause lets the agent ask once, but does not unlock commits', () => {
  write('app.js', 'two\n');
  cli('pause');
  assert.deepEqual(stop(), {});
  assert.equal(shell('git commit -am x'), 2);
  assert.match(stop().reason, /not reviewed/);
});

test('pause keeps a review of the same code, and only of that code', () => {
  cli('checks', '--set', 'exit 0');
  write('app.js', 'two\n');
  cli('reviewed', '--blocking', '0');
  cli('pause');
  assert.deepEqual(stop(), {});
  write('app.js', 'three\n');
  assert.match(cli('verify').stdout, /Not reviewed/);
  write('app.js', 'two\n');
  assert.equal(cli('verify').status, 0);
});

test('a check that would be dropped is an error, and nothing is saved', () => {
  cli('checks', '--set', 'exit 0');
  for (const args of [['--set', 'npm run lint', 'npm test'], ['npm test'], ['--set', 'a', '--set'], ['--set', '--timeout', '5'], ['--sett', 'a']]) {
    const result = cli('checks', ...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stdout, /--set "<cmd>" \[--set "<cmd>"\]/);
  }
  assert.match(cli('checks').stdout, /Checks:\n  exit 0\n/);
  assert.match(cli('checks', '--set', 'a', '--set', 'b', '--timeout', '5').stdout, /  a\n  b\nTimeout: 5 /);
});

test('no reminder while a subagent still works, but a running server does not count', () => {
  const during = (...background_tasks) => JSON.parse(hook('finish', { background_tasks }).stdout || '{}');
  write('app.js', 'two\n');
  const reviewer = { type: 'subagent', status: 'running', agent_type: 'groundwork:reviewer' };
  for (let i = 0; i < 5; i += 1) assert.deepEqual(during(reviewer), {});
  assert.equal(shell('git commit -am x'), 2);
  assert.match(during({ ...reviewer, status: 'completed' }).reason, /not reviewed/);
  assert.match(during({ type: 'shell', status: 'running' }).reason, /not reviewed/);
  assert.match(during().reason, /not reviewed/);
});

test('repeated reminders end instead of looping forever', () => {
  write('app.js', 'two\n');
  for (let i = 0; i < 3; i += 1) assert.equal(stop().decision, 'block');
  assert.match(stop().systemMessage, /not reviewed and verified/);
});

test('work present before the session does not block a question', () => {
  write('app.js', 'user work\n');
  hook('session-start', { session_id: 's1' });
  hook('session-start', { session_id: 's2' });
  assert.deepEqual(JSON.parse(hook('finish', { session_id: 's2' }).stdout || '{}'), {});
  assert.match(JSON.parse(hook('finish', { session_id: 's1' }).stdout).reason, /not reviewed/);
});

test('works without git and leaves the project untouched', () => {
  assert.equal(hook('finish', {}, temp).stdout, '');
  assert.equal(hook('session-start', {}, temp).status, 0);
  write('app.js', 'two\n');
  const objects = git('count-objects');
  stop();
  assert.equal(git('count-objects'), objects);
  assert.equal(git('diff', '--cached', '--name-only'), '');
});

test('the default branch is protected', () => {
  write('app.js', 'two\n');
  cli('checks', '--set', 'exit 0');
  cli('reviewed', '--blocking', '0');
  cli('verify');
  for (const command of ['git push origin main', 'git push origin HEAD:main', 'git push origin work:refs/heads/main', 'git push --all', 'git switch main && git push']) {
    assert.equal(shell(command), 2, command);
  }
  assert.equal(shell('git commit -am x && git push -u origin work'), 0);
  assert.equal(shell('git push origin HEAD'), 0);

  git('switch', '-q', 'main');
  assert.equal(shell('git commit -am x'), 2);
  assert.equal(shell('git push'), 2);
  assert.match(stop().reason, /Create a new branch/);
  assert.equal(shell('git switch -c fix && git commit -am x && git push -u origin fix'), 0);
});

test('a new project may commit to its default branch until it has a remote', () => {
  git('switch', '-q', 'main');
  git('remote', 'remove', 'origin');
  write('README.md', 'docs\n');
  assert.equal(shell('git add -A && git commit -m docs'), 0);
});

test('reads the database host from the project settings', () => {
  write('.env', 'DATABASE_URL="postgres://u:p@prod.example.com/app"\n');
  assert.equal(shell('npx prisma migrate deploy'), 2);
  write('.env', 'DATABASE_URL="postgres://u:p@localhost/app"\n');
  assert.equal(shell('npx prisma migrate reset --force'), 0);
});

test('in Claude Code a review counts only after the reviewer agent saw the code', () => {
  const record = () => run('bin/groundwork.mjs', ['reviewed', '--blocking', '0'], undefined, repo, { CLAUDECODE: '1' }).status;
  write('app.js', 'two\n');
  assert.equal(record(), 1);
  hook('review-done', { agent_type: 'general-purpose' });
  assert.equal(record(), 1);
  hook('review-done', { agent_type: 'groundwork:reviewer' });
  assert.equal(record(), 0);
  write('app.js', 'fixed\n');
  assert.equal(record(), 1);
  hook('review-done', { agent_type: 'groundwork:reviewer' });
  assert.equal(record(), 0);
});

test('every plan gets its own folder that the agent may write to', () => {
  const first = cli('plan', 'Refund flow').stdout.trim();
  const second = cli('plan', 'Refund flow').stdout.trim();
  assert.match(first, /plans\/repo-[0-9a-f]{8}\/\d{4}-\d\d-\d\d-refund-flow$/);
  assert.notEqual(first, second);
  assert.ok(existsSync(join(first, 'research')));
  const writes = (path) => hook('guard', { tool_name: 'Write', tool_input: { file_path: path } }).status;
  assert.equal(writes(join(first, 'plan.md')), 0);
  assert.equal(writes(join(temp, 'home/state/a.json')), 2);
  assert.equal(cli('plan').status, 1);
  assert.deepEqual(stop(), {});
});

const token = `ghp_${'a1B2'.repeat(9)}`;

test('git add and commit never take secrets along', () => {
  write('.env', 'X=1\n');
  for (const command of ['git add -A', 'git add .', 'git add *', 'git add -A && git commit -m x']) assert.equal(shell(command), 2, command);
  assert.equal(shell('git add app.js'), 0);
  mkdirSync(join(repo, 'sub'));
  write('sub/config.js', `export const key = '${token}';\n`);
  assert.equal(shell('git add sub'), 2);
  assert.equal(shell('cd sub && git add .'), 2);
  write('.gitignore', '.env\nsub\n');
  assert.equal(shell('git add -A'), 0);
  assert.equal(shell('git add -f sub'), 2);
});

test('a secret is found in staged, tracked, and already committed work, and is not shown', () => {
  write('README.md', 'docs\n');
  git('add', '-A');
  git('commit', '-qm', 'docs');
  write('README.md', `${token}\n`);
  assert.equal(shell('git commit -am docs'), 2);
  assert.equal(shell('git commit -m docs README.md'), 2);
  git('add', '-A');
  const result = hook('guard', { tool_name: 'Bash', tool_input: { command: 'git commit -m docs' } });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /README\.md.*GitHub token/);
  assert.ok(!result.stderr.includes(token));
  git('commit', '-qm', 'docs');
  write('README.md', 'clean\n');
  git('commit', '-qam', 'clean');
  assert.equal(shell('git push -u origin work'), 2);
});

test('removing a secret and naming a key format are allowed', () => {
  write('.env', 'X=1\n');
  write('README.md', '-----BEGIN PRIVATE KEY----- starts a key. AKIAIOSFODNN7EXAMPLE and ghp_xxx are examples.\n');
  git('add', '-A');
  git('commit', '-qm', 'old');
  git('push', '-qu', 'origin', 'work');
  git('rm', '-q', '--cached', '.env');
  write('.gitignore', '.env\n');
  assert.equal(shell('git add -A'), 0);
});

test('weakened checks need an explanation that reaches the user', () => {
  cli('checks', '--set', 'exit 0');
  const verify = (...args) => {
    cli('reviewed', '--blocking', '0');
    return cli('verify', ...args);
  };
  mkdirSync(join(repo, 'test'));
  mkdirSync(join(repo, '.github/workflows'), { recursive: true });
  write('test/a.test.js', "test('a', f);\ntest('b', f);\n");
  write('test/b.test.js', "test('c', f);\n");
  write('.github/workflows/ci.yml', 'run: npm test\n');
  assert.equal(verify().status, 0);
  git('add', '-A');
  git('commit', '-qm', 'tests');

  write('test/a.test.js', "test.skip('a', f);\n");
  rmSync(join(repo, 'test/b.test.js'));
  write('.github/workflows/ci.yml', 'run: true\n');
  write('app.js', '// eslint-disable-next-line\n');
  const refused = verify();
  assert.equal(refused.status, 1);
  for (const note of [/a\.test\.js: 1 fewer test/, /a\.test\.js: a test is skipped/, /b\.test\.js: test file deleted/, /ci\.yml: check settings changed/, /app\.js: a warning is switched off/]) assert.match(refused.stdout, note);
  assert.equal(shell('git commit -am x'), 2);
  const passed = verify('--explain', 'feature b was removed');
  assert.equal(passed.status, 0);
  assert.match(passed.stdout, /Tell the user[\s\S]*feature b was removed[\s\S]*b\.test\.js/);
});

test('editing, moving, and adding tests needs no explanation', () => {
  cli('checks', '--set', 'exit 0');
  mkdirSync(join(repo, 'test'));
  write('test/a.test.js', "test('a', f);\ntest('b', f);\nconst x = 1;\nconst y = 2;\n");
  git('add', '-A');
  git('commit', '-qm', 'tests');
  git('mv', 'test/a.test.js', 'test/z.test.js');
  write('test/z.test.js', "test('renamed', f);\ntest('b', f);\nconst x = 1;\nconst y = 2;\ntest('new', f);\n");
  cli('reviewed', '--blocking', '0');
  assert.equal(cli('verify').status, 0);
});

test('merging through a connector is refused', () => {
  assert.equal(hook('guard', { tool_name: 'mcp__github__merge_pull_request', tool_input: {} }).status, 2);
});
