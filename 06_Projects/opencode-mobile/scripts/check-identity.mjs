#!/usr/bin/env node
// Identity guard for RLS Mobile.
//
// app.json is the single source of truth for the app identity. This script
// asserts the rest of the repo agrees, and that the upstream operator's
// identity cannot creep back into anything that ships or runs.
//
// Run: npm run check:identity  (also asserted by scripts/check-identity.test.mjs)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const errors = [];

const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const id = {
  name: app.expo.name,
  slug: app.expo.slug,
  scheme: app.expo.scheme,
  pkg: app.expo.android.package,
  bundle: app.expo.ios.bundleIdentifier,
  versionCode: app.expo.android.versionCode,
  version: app.expo.version,
};

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const expect = (label, actual, wanted) => {
  if (actual !== wanted) errors.push(`${label}: expected ${JSON.stringify(wanted)}, found ${JSON.stringify(actual)}`);
};

// --- cross-file identity ---------------------------------------------------
const gradle = read('android/app/build.gradle');
expect('build.gradle namespace', gradle.match(/^\s*namespace\s+'([^']+)'/m)?.[1], id.pkg);
expect('build.gradle applicationId', gradle.match(/^\s*applicationId\s+'([^']+)'/m)?.[1], id.pkg);
expect('build.gradle versionCode', Number(gradle.match(/^\s*versionCode\s+(\d+)/m)?.[1]), id.versionCode);
expect('build.gradle versionName', gradle.match(/^\s*versionName\s+"([^"]+)"/m)?.[1], id.version);
expect('package.json version', pkg.version, id.version);
expect('ios bundleIdentifier', id.bundle, id.pkg);

const strings = read('android/app/src/main/res/values/strings.xml');
expect('strings.xml app_name', strings.match(/<string name="app_name">([^<]+)<\/string>/)?.[1], id.name);

const manifest = read('android/app/src/main/AndroidManifest.xml');
const schemes = [...manifest.matchAll(/<data android:scheme="([^"]+)"/g)].map((m) => m[1]);
if (!schemes.includes(id.scheme)) errors.push(`AndroidManifest.xml: deep-link scheme ${id.scheme} missing (found ${schemes.join(', ')})`);

const flows = readdirSync(join(ROOT, '.maestro/flows')).filter((f) => f.endsWith('.yaml'));
for (const flow of flows) {
  const appIds = [...read(`.maestro/flows/${flow}`).matchAll(/^appId:\s*(\S+)/gm)].map((m) => m[1]);
  if (appIds.length === 0) errors.push(`.maestro/flows/${flow}: no appId line`);
  for (const value of appIds) expect(`.maestro/flows/${flow} appId`, value, id.pkg);
}

expect(
  'deploy-s24.sh default package',
  read('scripts/deploy-s24.sh').match(/S24_PACKAGE:-([^}]+)\}/)?.[1],
  id.pkg,
);
expect(
  'android-cua-smoke.py APP_PACKAGE',
  read('scripts/android-cua-smoke.py').match(/^APP_PACKAGE\s*=\s*"([^"]+)"/m)?.[1],
  id.pkg,
);

// --- forbidden upstream identity -------------------------------------------
// HARD markers: an old package id, a live upstream endpoint, a store listing
// or removed Sentry config — never allowed outside explicit history files.
const HARD = [
  [/cc\.agentlabs\.opencode/, 'old package id'],
  [/ai\.opencode\.mobile/, 'old package id'],
  [/support(?:@|\.)agentlabs\.cc|opencode\.agentlabs\.cc|support\.agentlabs\.cc/i, 'upstream endpoint'],
  [/play\.google\.com\/store/, 'Play Store listing'],
  [/SENTRY_[A-Z0-9_]+/, 'removed Sentry env/config'],
];
// LEGACY authorship markers: allowed for attribution (credits, licence,
// properties, forks) but not as the product identity.
const LEGACY = [
  [/dzianisv/i, 'upstream GitHub owner'],
  [/vibe ?technologies|vibetechnologies|vibe-technologies/i, 'upstream operator'],
];
const OLD_NAME = /\bOpenCode Mobile\b/;
const ATTRIBUTION_LINE = /\bupstream\b|\bfork\b|\blicen[cs]e\b|\bauthors?\b|\bcopyright\b|\bre-identified\b/i;
const ATTRIBUTION_FILE = /^(README\.md|CONTRIBUTING\.md|distribution\/privacy-policy\.(md|html))$/;
// Explicit historical records keep the old identity on purpose.
const HISTORY_FILE = /^distribution\/(changelogs\/\d+\.txt|SIGNING-KEY-FINGERPRINTS\.md)$/;
const SELF = /^scripts\/check-identity\.mjs$/;

const SCAN_DIRS = ['src', 'app', 'android', 'scripts', '.github', 'fastlane'];
const SCAN_FILES = ['README.md', 'CONTRIBUTING.md', 'distribution/privacy-policy.md', 'distribution/privacy-policy.html', 'distribution/guide.html'];
const SKIP = /node_modules|\/build\/|\.cxx|\/\.gradle\/|\/assets\/index\.android\.bundle$|\.png$|\.jpg$|\.webp$|\.gif$|\.apk$|\.jks$|\.jar$|\.so$|__pycache__/;

function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === 'node_modules' || name === '.git' || name === 'build' || name === '.cxx' || name === '.gradle' || name === '__pycache__') continue;
      walk(path, visit);
      continue;
    }
    visit(path);
  }
}

const files = [...SCAN_FILES.filter((f) => existsSync(join(ROOT, f)))];
for (const dir of SCAN_DIRS) {
  if (!existsSync(join(ROOT, dir))) continue;
  walk(join(ROOT, dir), (path) => files.push(relative(ROOT, path)));
}

for (const rel of files) {
  if (SKIP.test(`/${rel}`) || SELF.test(rel) || HISTORY_FILE.test(rel)) continue;
  const text = readFileSync(join(ROOT, rel), 'utf8');
  if (text.includes('\u0000')) continue; // binary
  const attributedFile = ATTRIBUTION_FILE.test(rel);
  text.split('\n').forEach((line, i) => {
    for (const [pattern, why] of HARD) {
      if (pattern.test(line)) errors.push(`${rel}:${i + 1}: forbidden upstream marker (${why}): ${line.trim().slice(0, 120)}`);
    }
    const attribution = attributedFile || ATTRIBUTION_LINE.test(line);
    if (attribution) return;
    for (const [pattern, why] of LEGACY) {
      if (pattern.test(line)) errors.push(`${rel}:${i + 1}: upstream authorship marker outside attribution (${why}): ${line.trim().slice(0, 120)}`);
    }
    if (OLD_NAME.test(line)) {
      errors.push(`${rel}:${i + 1}: old product name "OpenCode Mobile" (only allowed in attribution lines/files or changelogs): ${line.trim().slice(0, 120)}`);
    }
  });
}

if (errors.length) {
  console.error(`identity check failed (${errors.length}):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`identity check ok: ${id.name} (${id.pkg}), ${files.length} files scanned`);
