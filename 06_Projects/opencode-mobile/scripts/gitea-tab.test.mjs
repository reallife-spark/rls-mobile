import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");

test("Gitea URL is the public HTTPS path and carries no secret", () => {
  const source = read("src/lib/gitea.ts");
  assert.match(source, /export const GITEA_URL = "https:\/\/real-life\.dev\/gitea\/"/);
  assert.ok(!source.includes("http://"), source);
});

test("webview dependency and tab registration are present", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.dependencies["react-native-webview"], "missing react-native-webview");
  assert.match(read("app/(tabs)/_layout.tsx"), /name="gitea"/);
  assert.match(read("app/(tabs)/_layout.tsx"), /t\("nav\.giteaTab"\)/);
});

test("Gitea screen embeds only the public origin and offers a browser escape", () => {
  const source = read("app/(tabs)/gitea.tsx");
  for (const needle of [
    'from "react-native-webview"', "GITEA_URL", "javaScriptEnabled", "domStorageEnabled",
    "sharedCookiesEnabled", "originWhitelist",
    "onShouldStartLoadWithRequest", "Linking.openURL", 'testID="gitea-webview"',
  ]) {
    assert.ok(source.includes(needle), `gitea screen missing ${needle}`);
  }
});

test("origin whitelist admits Gitea navigation and the handler rejects lookalikes", () => {
  const source = read("app/(tabs)/gitea.tsx");
  const declared = source.match(/originWhitelist=\{\[([^\]]+)\]\}/);
  assert.ok(declared, "originWhitelist missing");
  const patterns = [...declared[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(patterns.length > 0, "no whitelist patterns declared");

  // react-native-webview 13 tests patterns against extractOrigin(url), not the
  // full URL: https://real-life.dev/gitea/ becomes https://real-life.dev.
  const extractOrigin = (url) => (url.match(/^[A-Za-z][A-Za-z0-9+\-.]+:(\/\/)?[^/]*/) || [""])[0];
  const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const passes = (url) => patterns.some((pattern) =>
    new RegExp("^" + escapeRegex(pattern).replace(/\\\*/g, ".*")).test(extractOrigin(url)));

  assert.ok(passes("https://real-life.dev/gitea/"), "same-origin Gitea URL must be framed");
  assert.ok(passes("https://real-life.dev/gitea/user/issues"), "in-app navigation must stay framed");
  // The library only calls the app handler when the whitelist passes, and the
  // prefix pattern also matches lookalike hosts. The handler is the real guard.
  const allowed = source.match(/url\.startsWith\("([^"]+)"\)/);
  assert.ok(allowed, "app origin guard missing");
  assert.ok(!"https://real-life.dev.evil.example/gitea/".startsWith(allowed[1]),
    "lookalike host must be rejected by the app handler");
});

test("root layout keeps AuthGate around the tab navigator", () => {
  const source = read("app/_layout.tsx");
  assert.match(source, /<AuthGate>/);
  assert.match(source, /requireBiometric/);
});

test("nav.giteaTab is present and non-empty in every catalog", () => {
  for (const locale of ["en", "ru", "zh-Hans"]) {
    const catalog = JSON.parse(read(`src/lib/i18n/${locale}.json`));
    const label = catalog.nav?.giteaTab;
    assert.equal(typeof label, "string", `${locale}.json missing nav.giteaTab`);
    assert.ok(label.length > 0, `${locale}.json has an empty nav.giteaTab`);
  }
});
