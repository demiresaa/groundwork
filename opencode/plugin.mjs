// Connects OpenCode to the same hooks, skills, and agents the other tools use.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

// OpenCode runs plugins inside its own program, so the hooks need a separate Node.js.
function runHook(name, input) {
  return new Promise((done) => {
    const child = spawn('node', [path(`../hooks/${name}.mjs`)]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => done({ code: -1, stdout, stderr: error.message }));
    child.on('close', (code) => done({ code, stdout, stderr: stderr.trim() }));
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}

// Splits a Markdown file into its description and its text.
function readMarkdown(relative) {
  const [, header, body] = readFileSync(path(relative), 'utf8').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  return { description: header.match(/^description: (.+)$/m)[1], body: body.trim() };
}

const agent = (name, permission) => {
  const { description, body } = readMarkdown(`../roles/${name}.md`);
  return { description, prompt: body, mode: 'subagent', ...(permission && { permission }) };
};

// Gives a tool call the shape the guard knows from the other tools.
function toolCall(tool, args, directory) {
  if (tool === 'apply_patch') return { tool_name: 'apply_patch', tool_input: { command: args.patchText }, cwd: directory };
  const writes = ['edit', 'write', 'multiedit'].includes(tool);
  return { tool_name: writes ? 'Write' : tool, tool_input: { ...args, file_path: args.filePath }, cwd: directory };
}

export const Groundwork = async ({ client, directory }) => {
  const contexts = new Map(); // The mindset text, per main session.
  const latest = new Map(); // The agent and model of the user's last message, per session.
  const interrupted = new Set();
  const children = new Map();

  const log = (message) => client.app.log({ body: { service: 'groundwork', level: 'warn', message } }).catch(() => {});

  // Subagents have their own instructions and never finish the work themselves.
  async function isChild(sessionID) {
    if (!children.has(sessionID)) {
      const { data } = await client.session.get({ path: { id: sessionID } });
      if (!data) return false;
      children.set(sessionID, Boolean(data.parentID));
    }
    return children.get(sessionID);
  }

  async function start(sessionID) {
    if (contexts.has(sessionID) || await isChild(sessionID)) return;
    const { code, stdout, stderr } = await runHook('session-start', { session_id: sessionID, cwd: directory });
    if (code !== 0) {
      await log(`The start hook failed: ${stderr}`);
      return;
    }
    contexts.set(sessionID, JSON.parse(stdout).hookSpecificOutput.additionalContext);
  }

  async function finish(sessionID) {
    if (interrupted.delete(sessionID) || !contexts.has(sessionID)) return;
    const { code, stdout, stderr } = await runHook('finish', { session_id: sessionID, cwd: directory });
    if (code !== 0) {
      await log(`The finish hook failed: ${stderr}`);
      return;
    }
    if (!stdout) return;
    const { decision, reason, systemMessage } = JSON.parse(stdout);
    if (systemMessage) await client.tui.showToast({ body: { message: systemMessage, variant: 'warning' } }).catch(() => {});
    if (decision === 'block') {
      await client.session.promptAsync({ path: { id: sessionID }, body: { ...latest.get(sessionID), parts: [{ type: 'text', text: reason }] } });
    }
  }

  return {
    config: async (config) => {
      config.skills = { ...config.skills, paths: [...(config.skills?.paths ?? []), path('../skills')] };
      config.agent = {
        reviewer: agent('reviewer', { edit: 'deny' }),
        researcher: agent('researcher'),
        planner: agent('planner'),
        ...config.agent,
      };
      const plan = readMarkdown('../skills/plan/SKILL.md');
      config.command = { 'groundwork:plan': { description: plan.description, template: `${plan.body}\n\nRequest: $ARGUMENTS` }, ...config.command };
    },
    'chat.message': async ({ sessionID, agent: name, model }) => {
      interrupted.delete(sessionID);
      latest.set(sessionID, { ...(name && { agent: name }), ...(model && { model }) });
      await start(sessionID);
    },
    'experimental.chat.system.transform': async ({ sessionID }, output) => {
      if (contexts.has(sessionID)) output.system.push(contexts.get(sessionID));
    },
    'tool.execute.before': async ({ tool }, { args }) => {
      const { code, stderr } = await runHook('guard', toolCall(tool, args ?? {}, directory));
      if (code === 2) throw new Error(stderr);
      if (code !== 0) await log(stderr);
    },
    event: async ({ event }) => {
      const { sessionID } = event.properties ?? {};
      // The user stopped the agent or the model failed, so a reminder would not help.
      if (event.type === 'session.error') interrupted.add(sessionID);
      if (event.type === 'session.idle') await finish(sessionID);
    },
  };
};

export default Groundwork;
