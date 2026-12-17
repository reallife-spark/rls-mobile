// Reproducible host gate: runs every `src/**/*.test.ts`.
//
// Node cannot load `.ts` on every build: the local node here is compiled
// without TypeScript support (`process.features.typescript === false`), so
// the common tests are transformed to CommonJS with Sucrase and run with
// `node --test` from a scratch tree (`.opencode-pure-tests`). The transform
// walks `src/` and `tests/fixtures/`, copies JSON, and rewrites relative
// `.ts`/`.tsx` import specifiers to `.js`.
//
// A second family — SELF_HOSTED — uses `import.meta`, `register()` module
// hooks or dynamic `.ts` imports and is written to run natively under Node's
// TypeScript type-stripping (official Node >= 23.6). Those are run natively
// when the runtime supports it (`process.features.typescript`), and reported
// as SKIPPED (never silently dropped) when it does not.
//
// Do not reintroduce a curated list: discovery is the contract.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { transform } from 'sucrase';

const ROOT = process.cwd();
const OUT = join(ROOT, '.opencode-pure-tests');
const SRC_DIRS = ['src', 'tests/fixtures'];
const SELF_HOSTED = /import\.meta|\bregister\(|await import\(['"][^'"]+\.ts['"]/;

function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path, visit);
      continue;
    }
    visit(path);
  }
}

rmSync(OUT, { recursive: true, force: true });
const transformedTests = [];
const selfHostedTests = [];

for (const dir of SRC_DIRS) {
  walk(join(ROOT, dir), (path) => {
    const rel = relative(ROOT, path);
    if (path.endsWith('.json')) {
      const target = join(OUT, rel);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, readFileSync(path));
      return;
    }
    if (!/\.(ts|tsx)$/.test(path) || path.endsWith('.d.ts')) return;
    if (/\.test\.tsx?$/.test(path)) {
      if (SELF_HOSTED.test(readFileSync(path, 'utf8'))) {
        selfHostedTests.push(rel);
        return;
      }
      transformedTests.push(rel);
    }
    const target = join(OUT, rel.replace(/\.(ts|tsx)$/, '.js'));
    mkdirSync(dirname(target), { recursive: true });
    let code = transform(readFileSync(path, 'utf8'), {
      transforms: ['typescript', 'imports', 'jsx'],
      filePath: path,
    }).code;
    code = code.replace(/(["'])(\.{1,2}\/[^"']+)\.(ts|tsx)\1/g, '$1$2.js$1');
    writeFileSync(target, code);
  });
}

let failed = false;

if (transformedTests.length) {
  const result = spawnSync(
    process.execPath,
    ['--test', ...transformedTests.map((t) => join(OUT, t.replace(/\.(ts|tsx)$/, '.js')))],
    { stdio: 'inherit' },
  );
  failed = (result.status ?? 1) !== 0;
}

if (selfHostedTests.length) {
  if (process.features.typescript) {
    const result = spawnSync(process.execPath, ['--test', ...selfHostedTests], { stdio: 'inherit' });
    if ((result.status ?? 1) !== 0) failed = true;
  } else {
    // Loud, never silent: these need official Node with type-stripping.
    console.log(
      `\nSKIPPED ${selfHostedTests.length} self-hosted test file(s) — this node has no TypeScript ` +
        `type-stripping (process.features.typescript=false); run them on a Node with it:\n  ` +
        selfHostedTests.join('\n  '),
    );
  }
}

console.log(
  `\ntest-pure: ${transformedTests.length} transformed test file(s)` +
    (selfHostedTests.length
      ? ` + ${selfHostedTests.length} self-hosted (${process.features.typescript ? 'ran natively' : 'skipped: no TS support'})`
      : ''),
);

rmSync(OUT, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
