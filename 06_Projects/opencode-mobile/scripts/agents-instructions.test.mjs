// Guards the always-loaded agent instruction file: it must stay short, keep the
// durable rules inline, and every relative link it carries must resolve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const agentsPath = join(root, 'AGENTS.md');
const text = readFileSync(agentsPath, 'utf8');
const lines = text.split('\n');

test('AGENTS.md targets 80 lines or fewer', () => {
  assert.ok(lines.length <= 80, `AGENTS.md has ${lines.length} lines; limit is 80`);
});

test('AGENTS.md keeps the durable rules inline', () => {
  assert.match(text, /## Agent Operating Rules/);
  assert.match(text, /\*\*Failure taxonomy/);
  assert.match(text, /transient/);
  assert.match(text, /human-gated/);
  assert.match(text, /Voice|voice/);
  assert.match(text, /cockpit/i);
  assert.match(text, /offline/i);
  assert.match(text, /device/i);
  assert.match(text, /docs\/agents\/issue-tracker\.md|issue tracker/i);
  assert.match(text, /docs\/agents\/domain\.md|GLOSSARY/);
});

test('AGENTS.md relative links resolve to files in the repo', () => {
  const linkPattern = /\]\((?!https?:|#|mailto:)([^)\s]+)\)/g;
  const missing = [];
  for (const match of text.matchAll(linkPattern)) {
    const target = match[1].split('#')[0];
    if (!target) continue;
    if (!existsSync(join(root, target))) missing.push(target);
  }
  assert.deepEqual(missing, []);
});
