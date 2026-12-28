// Runs after an edit. Only in projects with a .saddlebag.json, it runs the checkers named there
// on the edited files. Silent when everything passes. Findings go back to the agent with exit code 2.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECKS } from './checks/index.mjs';
import { CONFIG_FILE, projectFile, projectRoot } from './lib/project.mjs';
import { missing } from './lib/run.mjs';

const BUDGET_MS = 170_000;
const MAX_CHARS = 6000;

// Same parsing as Groundwork's hooks. Copied, because saddlebag installs on its own.
function patchedFiles(patch) {
  return [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)].map((match) => (match[1] ?? match[2]).trim());
}

// A note that a check did not run is shown once in a session.
function firstTime(session, root, text) {
  const id = createHash('sha256').update(`${session}\n${root}\n${text}`).digest('hex').slice(0, 24);
  try {
    writeFileSync(join(tmpdir(), `saddlebag-note-${id}`), '', { flag: 'wx' });
    return true;
  } catch (error) {
    return error.code !== 'EEXIST';
  }
}

function main() {
  const { tool_name: tool, tool_input: args = {}, cwd, session_id: session } = JSON.parse(readFileSync(0, 'utf8'));
  const root = projectRoot(cwd);
  const configPath = join(root, CONFIG_FILE);
  if (!existsSync(configPath)) return;
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  if (!Array.isArray(config.checks)) throw new Error(`${CONFIG_FILE} needs a "checks" list`);

  const paths = tool === 'apply_patch' ? patchedFiles(String(args.command ?? args.input ?? '')) : [args.file_path];
  const files = [...new Set(paths.filter(Boolean).map((path) => projectFile(root, cwd, path)).filter(Boolean))];
  if (!files.length) return;

  const context = { root, config, deadline: Date.now() + BUDGET_MS };
  const results = CHECKS.filter(({ name }) => config.checks.includes(name)).flatMap(({ name, check }) => {
    try {
      return check(files, context).filter(Boolean);
    } catch (error) {
      return [missing(name, error.message)];
    }
  });

  const findings = results.filter(({ status }) => status === 'findings').map(({ check, text }) => `${check}:\n${text}`);
  const notes = [...new Set(results.filter(({ status }) => status === 'skipped').map(({ text }) => text))]
    .filter((text) => firstTime(session, root, text)).map((text) => `saddlebag: ${text.slice(0, 300)}`);

  if (findings.length) {
    let report = `saddlebag found problems after this edit:\n${findings.join('\n')}`;
    if (report.length > MAX_CHARS) report = `${report.slice(0, MAX_CHARS)}\n... (cut)`;
    process.stderr.write(`${[report, ...notes].join('\n')}\n`);
    process.exitCode = 2;
  } else if (notes.length) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: notes.join('\n') } }));
  }
}

try {
  main();
} catch (error) {
  // A bug or a broken config must not stop the work. Exit code 1 warns without blocking.
  console.error(`saddlebag hook did not run: ${error.message}`);
  process.exitCode = 1;
}
