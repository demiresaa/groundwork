import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Groundwork } from '../opencode/plugin.mjs';

const kit = fileURLToPath(new URL('..', import.meta.url));
const json = (path) => JSON.parse(readFileSync(join(kit, path), 'utf8'));
const temp = () => realpathSync(mkdtempSync(join(tmpdir(), 'groundwork-package-')));

function project() {
  const root = temp();
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root, stdio: 'ignore' });
  git('init', '-b', 'work');
  writeFileSync(join(root, 'a.mjs'), 'export const a = 1;\n');
  git('add', '.');
  git('commit', '-m', 'first');
  return root;
}

test('every manifest has the same name, version, and description', () => {
  const [first, ...rest] = ['package.json', 'plugin.json', '.claude-plugin/plugin.json', 'gemini-extension.json'].map(json);
  for (const manifest of rest) {
    for (const field of ['name', 'version', 'description']) assert.equal(manifest[field], first[field]);
  }
});

test('every file a manifest or a hook points to exists', () => {
  const claude = json('.claude-plugin/plugin.json');
  const paths = [
    ...claude.agents, ...claude.hooks, ...json('plugin.json').extensions['com.openai'].hooks,
    json('gemini-extension.json').contextFileName, json('package.json').main,
  ];
  const commands = JSON.stringify([json('hooks/hooks.json'), json('hooks/claude-codex.json'), json('hooks/claude.json'), json('hooks.json')]).match(/hooks\/[\w-]+\.mjs/g);
  assert.equal(commands.length, 13);
  for (const path of [...paths, ...commands]) assert.ok(existsSync(join(kit, path)), path);
});

test('links inside the skills lead to real files', () => {
  for (const skill of ['frame', 'design', 'debug', 'review', 'ship', 'plan']) {
    const folder = join(kit, 'skills', skill);
    for (const [, link] of readFileSync(join(folder, 'SKILL.md'), 'utf8').matchAll(/\]\((\.\.[^)]+)\)/g)) assert.ok(existsSync(join(folder, link)), link);
  }
});

test('Gemini CLI gets refusals as an answer and loads the mindset only once', () => {
  const root = project();
  const env = { ...process.env, GEMINI_SESSION_ID: 's', GROUNDWORK_HOME: temp() };
  const run = (hook, input) => spawnSync('node', [join(kit, 'hooks', `${hook}.mjs`)], { env, input: JSON.stringify({ session_id: 's', cwd: root, ...input }), encoding: 'utf8' });
  const refused = run('guard', { tool_name: 'run_shell_command', tool_input: { command: 'cat .env' } });
  assert.equal(refused.status, 0);
  assert.equal(JSON.parse(refused.stdout).decision, 'deny');
  assert.equal(run('guard', { tool_name: 'run_shell_command', tool_input: { command: 'ls' } }).stdout, '');
  // The folder a command runs in decides what it deletes.
  assert.equal(JSON.parse(run('guard', { tool_name: 'run_shell_command', tool_input: { command: 'rm notes.txt', dir_path: '/' } }).stdout).decision, 'deny');
  assert.match(JSON.parse(run('session-start', {}).stdout).hookSpecificOutput.additionalContext, /^Groundwork command/);
});

test('OpenCode gets the mindset, the guard, and the finish reminder', async () => {
  process.env.GROUNDWORK_HOME = temp();
  const root = project();
  const prompts = [];
  const client = {
    app: { log: async () => {} },
    tui: { showToast: async () => {} },
    session: {
      get: async ({ path }) => ({ data: { id: path.id, parentID: path.id === 'child' ? 'main' : undefined } }),
      promptAsync: async (prompt) => prompts.push(prompt),
    },
  };
  const hooks = await Groundwork({ client, directory: root });
  const idle = (sessionID) => hooks.event({ event: { type: 'session.idle', properties: { sessionID } } });
  const system = async (sessionID) => {
    const output = { system: [] };
    await hooks['experimental.chat.system.transform']({ sessionID }, output);
    return output.system;
  };

  const config = { agent: { reviewer: { description: 'mine' } } };
  await hooks.config(config);
  assert.equal(config.agent.reviewer.description, 'mine');
  assert.match(config.agent.planner.prompt, /plan\.md/);
  assert.match(config.command['groundwork:plan'].template, /\$ARGUMENTS/);
  assert.ok(existsSync(join(config.skills.paths[0], 'frame', 'SKILL.md')));

  const model = { providerID: 'p', modelID: 'm' };
  await hooks['chat.message']({ sessionID: 'main', agent: 'build', model });
  await hooks['chat.message']({ sessionID: 'child' });
  assert.match((await system('main'))[0], /# Groundwork/);
  assert.deepEqual(await system('child'), []);

  const call = (tool, args) => hooks['tool.execute.before']({ tool }, { args });
  await assert.rejects(call('bash', { command: 'cat .env' }), /Blocked by Groundwork/);
  await assert.rejects(call('read', { filePath: join(root, '.env') }), /Blocked by Groundwork/);
  await assert.rejects(call('apply_patch', { patchText: '*** Begin Patch\n*** Add File: .env\n+A=1\n*** End Patch' }), /Blocked by Groundwork/);
  await call('edit', { filePath: join(root, 'a.mjs') });

  await idle('main');
  assert.equal(prompts.length, 0);
  writeFileSync(join(root, 'a.mjs'), 'export const a = 2;\n');
  await idle('child');
  assert.equal(prompts.length, 0);
  await hooks.event({ event: { type: 'session.error', properties: { sessionID: 'main' } } });
  await idle('main');
  assert.equal(prompts.length, 0, 'an interrupted agent is left alone');
  await idle('main');
  assert.equal(prompts.length, 1);
  assert.deepEqual([prompts[0].path.id, prompts[0].body.agent, prompts[0].body.model], ['main', 'build', model]);
  assert.match(prompts[0].body.parts[0].text, /not reviewed/);
});

test('Antigravity gets the mindset, the guard, and the finish reminder', () => {
  const root = project();
  const env = { ...process.env, GROUNDWORK_HOME: temp() };
  const run = (hookEventName, extra = {}) => {
    const input = { hookEventName, conversationId: 'main', rootConversationId: 'main', cwd: root, ...extra };
    const { status, stdout } = spawnSync('node', [join(kit, 'hooks', 'antigravity.mjs')], { env, input: JSON.stringify(input), encoding: 'utf8' });
    assert.equal(status, 0);
    return JSON.parse(stdout);
  };
  const call = (name, args, extra) => run('PreToolUse', { toolCall: { name, args }, ...extra });
  const child = { conversationId: 'child' };

  assert.match(run('SessionStart').injectSteps[0].systemMessage.systemMessage, /# Groundwork/);
  assert.deepEqual(run('SessionStart', child), {});

  const refused = call('run_command', { CommandLine: 'cat .env' });
  assert.equal(refused.decision, 'deny');
  assert.match(refused.reason, /Blocked by Groundwork/);
  assert.equal(call('run_command', { CommandLine: 'cat .env' }, child).decision, 'deny', 'the guard holds for subagents');
  assert.equal(call('run_command', { CommandLine: 'rm notes.txt', Cwd: '/' }).decision, 'deny');
  assert.deepEqual(call('run_command', { CommandLine: 'ls' }), {});
  for (const tool of ['read_file', 'write_file', 'edit_file']) {
    assert.equal(call(tool, { Path: join(root, '.env') }).decision, 'deny', tool);
    assert.deepEqual(call(tool, { Path: join(root, 'a.mjs') }), {}, tool);
  }
  assert.equal(call('call_mcp_tool', { ToolName: 'merge_pull_request' }).decision, 'deny');

  const done = { terminationReason: 'NO_TOOL_CALL', fullyIdle: true };
  assert.deepEqual(run('Stop', done), {});
  writeFileSync(join(root, 'a.mjs'), 'export const a = 2;\n');
  assert.deepEqual(run('Stop', { ...done, ...child }), {});
  assert.deepEqual(run('Stop', { ...done, terminationReason: 'USER_CANCELED' }), {}, 'an interrupted agent is left alone');
  assert.deepEqual(run('Stop', { ...done, fullyIdle: false }), {}, 'background work is still running');
  const reminder = run('Stop', done);
  assert.equal(reminder.decision, 'continue');
  assert.match(reminder.reason, /not reviewed/);
});
