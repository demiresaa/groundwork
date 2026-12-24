// Runs the real hooks and command against temporary repositories.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

// Claude Code and Codex report every tool call, so there each session answers only for what it changed.
const track = (event, extra = {}) => {
  const result = hook('track', { hook_event_name: event, ...extra });
  assert.equal(result.status, 0, result.stderr);
};
const startTracking = () => track('SessionStart', { source: 'startup' });
const edit = (name, text, tool = 'Edit') => {
  write(name, text);
  track('PostToolUse', { tool_name: tool, tool_input: { file_path: join(repo, name) } });
};
const bash = (change, event = 'PostToolUse') => {
  const call = { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'x' } };
  track('PreToolUse', call);
  change();
  track(event, call);
};

test('changes made by someone else in the same folder do not block a session', () => {
  startTracking();
  assert.deepEqual(stop(), {});
  write('app.js', 'another agent\n');
  write('other.js', 'another agent\n');
  bash(() => {});
  assert.deepEqual(stop(), {});
  assert.equal(shell('git commit -am x'), 2);
});

test('what the session changes itself still needs a review', () => {
  for (const change of [
    () => edit('app.js', 'edit tool\n'),
    () => bash(() => write('new.js', 'shell\n')),
    () => bash(() => rmSync(join(repo, 'app.js')), 'PostToolUseFailure'),
    () => {
      write('patched.js', 'patch\n');
      track('PostToolUse', { tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: patched.js\n+x\n*** End Patch' } });
    },
  ]) {
    git('reset', '-q', '--hard');
    git('clean', '-qfd');
    startTracking();
    assert.deepEqual(stop(), {});
    change();
    assert.match(stop().reason, /not reviewed/);
  }
});

test('a session is done when its own changes are pushed, whatever else is in the folder', () => {
  startTracking();
  edit('app.js', 'two\n');
  git('commit', '-qam', 'two');
  assert.match(stop().reason, /not reviewed/);
  git('push', '-qu', 'origin', 'work');
  write('other.js', 'another agent\n');
  assert.deepEqual(stop(), {});
});

test('a resumed session without a record is still checked as a whole', () => {
  track('SessionStart', { source: 'resume' });
  write('app.js', 'two\n');
  assert.match(stop().reason, /not reviewed/);
});

test('pause --keep holds until resume, and commits stay locked', () => {
  write('app.js', 'two\n');
  assert.equal(cli('pause', '--keep').status, 0);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(stop(), {});
  cli('pause');
  assert.deepEqual(stop(), {});
  assert.deepEqual(stop(), {});
  assert.equal(shell('git commit -am x'), 2);
  assert.match(cli('status').stdout, /"remindersOff": true/);
  assert.match(JSON.parse(hook('session-start').stdout).hookSpecificOutput.additionalContext, /reminders are off/i);
  assert.equal(cli('resume').status, 0);
  assert.match(stop().reason, /not reviewed/);
  assert.equal(cli('pause', '--kepe').status, 1);
});

test('a command that changes and commits at once is still charged to the session', () => {
  startTracking();
  bash(() => {
    write('app.js', 'two\n');
    git('commit', '-qam', 'two');
  });
  assert.match(stop().reason, /not reviewed/);
  git('remote', 'remove', 'origin');
  assert.match(stop().reason, /not reviewed/);
});

test('a session whose own files passed is not sent back over edits by others', () => {
  cli('checks', '--set', 'exit 0');
  startTracking();
  edit('mine.js', 'mine\n');
  cli('reviewed', '--blocking', '0');
  write('other.js', 'another agent\n');
  // "verify" would refuse here, so the session must not be told to run it.
  const reviewed = stop();
  assert.equal(reviewed.decision, undefined);
  assert.match(reviewed.systemMessage, /reviewed but not verified/);
  cli('reviewed', '--blocking', '0');
  assert.equal(cli('verify').status, 0);
  write('other.js', 'and again\n');
  const verified = stop();
  assert.equal(verified.decision, undefined);
  assert.match(verified.systemMessage, /cannot be committed/);
  assert.equal(shell('git commit -am x'), 2);
  edit('mine.js', 'changed after the review\n');
  assert.match(stop().reason, /not reviewed/);
});

test('two sessions in one folder are each released after their own reminders', () => {
  const as = (session) => JSON.parse(hook('finish', { session_id: session }).stdout || '{}');
  for (const session of ['s1', 's2']) {
    track('SessionStart', { session_id: session, source: 'startup' });
    write(`${session}.js`, 'x\n');
    track('PostToolUse', { session_id: session, tool_name: 'Write', tool_input: { file_path: join(repo, `${session}.js`) } });
  }
  for (let i = 0; i < 3; i += 1) for (const session of ['s1', 's2']) assert.equal(as(session).decision, 'block');
  for (const session of ['s1', 's2']) assert.match(as(session).systemMessage, /not reviewed and verified/);
});

test('a link the session creates is its own work', () => {
  startTracking();
  bash(() => symlinkSync('app.js', join(repo, 'link.js')));
  assert.match(stop().reason, /not reviewed/);
});

test('without a remote, verified and committed files leave the record although others still edit', () => {
  git('remote', 'remove', 'origin');
  cli('checks', '--set', 'exit 0');
  startTracking();
  edit('mine.js', 'mine\n');
  cli('reviewed', '--blocking', '0');
  assert.equal(cli('verify').status, 0);
  git('add', 'mine.js');
  git('commit', '-qm', 'mine');
  write('other.js', 'another agent\n');
  assert.deepEqual(stop(), {});
  write('mine.js', 'another agent\n');
  assert.deepEqual(stop(), {});
});

test('reminders end even while someone else keeps editing', () => {
  startTracking();
  edit('mine.js', 'mine\n');
  for (let i = 0; i < 3; i += 1) {
    write('other.js', `edit ${i}\n`);
    assert.equal(stop().decision, 'block');
  }
  write('other.js', 'edit 3\n');
  assert.equal(stop().decision, undefined);
});

test('pushed files are no longer the session\'s, whoever changes them next', () => {
  startTracking();
  edit('app.js', 'two\n');
  git('commit', '-qam', 'two');
  git('push', '-qu', 'origin', 'work');
  assert.deepEqual(stop(), {});
  write('app.js', 'another agent\n');
  assert.deepEqual(stop(), {});
  edit('app.js', 'mine again\n');
  assert.match(stop().reason, /not reviewed/);
});

test('an edit through a link and a command that ends in another repository are attributed correctly', () => {
  symlinkSync('app.js', join(repo, 'link.js'));
  git('add', '-A');
  git('commit', '-qm', 'link');
  git('push', '-qu', 'origin', 'work');
  startTracking();
  edit('link.js', 'through the link\n');
  assert.match(stop().reason, /not reviewed/);

  git('reset', '-q', '--hard');
  startTracking();
  write('other.js', 'another agent\n');
  const inner = join(temp, 'inner');
  execFileSync('git', ['init', '-q', inner]);
  const call = { tool_name: 'Bash', tool_use_id: 't2', tool_input: { command: 'x' } };
  track('PreToolUse', call);
  assert.equal(hook('track', { hook_event_name: 'PostToolUse', ...call }, inner).status, 0);
  assert.deepEqual(stop(), {});
});

test('giving up after a failed check does not leave later code covered by the old review', () => {
  cli('checks', '--set', 'exit 1');
  startTracking();
  edit('app.js', 'two\n');
  cli('reviewed', '--blocking', '0');
  cli('verify');
  for (let i = 0; i < 4; i += 1) stop();
  cli('checks', '--set', 'exit 0');
  edit('brandnew.js', 'never reviewed\n');
  assert.match(cli('verify').stdout, /Not reviewed/);
  assert.equal(shell('git add brandnew.js app.js && git commit -m x'), 2);
});
