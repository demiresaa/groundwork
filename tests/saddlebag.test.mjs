import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { check } from '../saddlebag/hooks/checks/biome.mjs';

// Stands in for Biome: prints the report it is given and exits 1, as Biome does for findings and for a broken config.
function checkWithReport(context, report) {
  const root = mkdtempSync(join(tmpdir(), 'saddlebag-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const files = {
    'biome.json': '{}',
    'a.js': 'debugger;\n',
    'node_modules/@biomejs/biome/bin/biome': `process.stderr.write(${JSON.stringify(report)}); process.exitCode = 1;`,
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return check([join(root, 'a.js')], { root, deadline: Date.now() + 30_000 })[0];
}

const padding = '  i detail\n'.repeat(60);
const reports = {
  'a broken config': [`/p/biome.json:1:3 parse ━━━\n${padding}configuration ━━━\n  × Biome exited\n`, 'skipped'],
  'a missing extended config': ['/p/missing.json configuration ━━━\n  × No such file\n', 'skipped'],
  'a plugin that does not load': ['plugin ━━━\n\n  × Error(s) during loading of plugins:\n', 'skipped'],
  'a plugin finding': ['a.js:1:1 plugin ━━━\n  × found by plugin\n', 'findings'],
  'a lint finding': ['a.js:1:1 lint/suspicious/noDebugger ━━━\n  > 1 │ // configuration ━━━\n', 'findings'],
};

for (const [name, [report, status]] of Object.entries(reports)) {
  test(`biome reports ${name} as ${status}`, (context) => {
    assert.equal(checkWithReport(context, report).status, status);
  });
}
