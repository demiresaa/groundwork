// Connects Antigravity to the hooks the other tools use. It has its own names for events, tools, and answers.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const input = JSON.parse(readFileSync(0, 'utf8'));
const { conversationId, rootConversationId = conversationId, cwd, toolCall } = input;

function runHook(name, extra = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL(`${name}.mjs`, import.meta.url))], {
    input: JSON.stringify({ session_id: rootConversationId, cwd: cwd || process.cwd(), ...extra }), encoding: 'utf8',
  });
  if (status !== 0 && status !== 2) console.error(stderr);
  return { status, stdout, stderr: stderr.trim() };
}

// Gives a tool call the shape the guard knows from the other tools.
function guardInput({ name, args = {} }) {
  if (name === 'run_command') return { tool_name: 'Bash', tool_input: { command: args.CommandLine, workdir: args.Cwd } };
  if (name === 'call_mcp_tool') return { tool_name: String(args.ToolName), tool_input: {} };
  return { tool_name: name === 'edit_file' ? 'Edit' : name, tool_input: { file_path: args.Path } };
}

const events = {
  SessionStart() {
    const { status, stdout } = runHook('session-start');
    if (status !== 0) return {};
    return { injectSteps: [{ systemMessage: { systemMessage: JSON.parse(stdout).hookSpecificOutput.additionalContext } }] };
  },
  PreToolUse() {
    const { status, stderr } = runHook('guard', guardInput(toolCall));
    return status === 2 ? { decision: 'deny', reason: stderr } : {};
  },
  Stop() {
    // The user stopped the agent or the model failed, so a reminder would not help.
    if (input.terminationReason !== 'NO_TOOL_CALL') return {};
    // Background work wakes the agent when it is done.
    if (!input.fullyIdle) return {};
    const { stdout } = runHook('finish');
    const { decision, reason } = stdout ? JSON.parse(stdout) : {};
    return decision === 'block' ? { decision: 'continue', reason } : {};
  },
};

// Subagents have their own instructions and never finish the work themselves, but the guard holds for them too.
const skipped = conversationId !== rootConversationId && input.hookEventName !== 'PreToolUse';
process.stdout.write(JSON.stringify(skipped ? {} : events[input.hookEventName]()));
