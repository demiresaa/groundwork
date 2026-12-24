// Runs around tool calls in Claude Code and Codex. Records which files the session changed.
import { readFileSync } from 'node:fs';
import { patchedFiles } from './lib/changes.mjs';
import { projectRoot } from './lib/state.mjs';
import { addChangesSince, addFiles, snapshot, startRecord } from './lib/touched.mjs';

const { hook_event_name: event, session_id: session, source, cwd, tool_name: tool, tool_use_id: call, tool_input: args = {} } =
  JSON.parse(readFileSync(0, 'utf8'));

if (event === 'SessionStart') {
  // A resumed session may have changed files before anything was recorded, so it gets no new record.
  if (source !== 'resume' && source !== 'compact') startRecord(session);
} else if (tool === 'Bash') {
  const root = event === 'PreToolUse' && projectRoot(cwd);
  if (root) snapshot(session, call, root);
  else if (event !== 'PreToolUse') addChangesSince(session, call);
} else if (event !== 'PreToolUse') {
  const path = args.file_path ?? args.notebook_path;
  addFiles(session, cwd, tool === 'apply_patch' ? patchedFiles(String(args.command ?? args.input ?? '')) : path ? [path] : []);
}
