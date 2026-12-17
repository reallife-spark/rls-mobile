import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('repo identity is consistent and free of upstream operator markers', () => {
  const result = spawnSync(process.execPath, ['scripts/check-identity.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
