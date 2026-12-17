import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('generated help corpus matches docs/help', () => {
  const result = spawnSync(process.execPath, ['scripts/build-help.mjs', '--check'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('mobile help stays about RLS Mobile only', () => {
  const generated = readFileSync('src/lib/help/content.generated.ts', 'utf8');
  assert.match(generated, /Quick help/);
  assert.match(generated, /Local AI/);
  assert.doesNotMatch(generated, /rls-ui chat mode|Using RLS UI/i);
});
