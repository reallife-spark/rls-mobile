import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");

test("hideNativeHeader is a stored setting that defaults to off", () => {
  const source = read("src/stores/settings.ts");
  assert.match(source, /hideNativeHeader: boolean/, "settings type missing hideNativeHeader");
  assert.match(source, /hideNativeHeader: false/, "default must keep native headers visible");
  // snapshot() enumerates fields explicitly; without the entry the value is
  // dropped on every persist.
  const snapshot = source.match(/function snapshot\([\s\S]*?\n}/);
  assert.ok(snapshot, "snapshot() not found");
  assert.match(snapshot[0], /hideNativeHeader: state\.hideNativeHeader/);
  assert.match(source, /setHideNativeHeader: \(hidden: boolean\) => Promise<void>/);
  assert.match(source, /setHideNativeHeader: async \(hidden\) => \{[\s\S]*?persist\(/);
});

test("the tab navigator hides the native header for every tab", () => {
  const source = read("app/(tabs)/_layout.tsx");
  assert.match(source, /useSettings\(\(s\) => s\.hideNativeHeader\)/);
  assert.match(source, /headerShown: !hideNativeHeader/);
});

test("screens without their own bar use the shared top inset hook", () => {
  for (const file of [
    "app/(tabs)/graph.tsx",
    "app/(tabs)/local-ai.tsx",
    "app/(tabs)/settings.tsx",
    "app/(tabs)/gitea.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /useTabTopInset/, `${file} must import the hook`);
    assert.match(source, /topInset\b/, `${file} must apply the inset`);
  }
  const hook = read("src/lib/use-tab-top-inset.ts");
  assert.match(hook, /useSafeAreaInsets\(\)/);
  assert.match(hook, /hideNativeHeader \? \{ paddingTop: insets\.top, backgroundColor: ghColors\.bg \} : null/);
});

test("the cockpit bar becomes the top bar only while the header is hidden", () => {
  const source = read("src/components/cockpit/CockpitView.tsx");
  assert.match(source, /useSafeAreaInsets\(\)/);
  assert.match(source, /hideNativeHeader && \{ paddingTop: insets\.top \}/);
  // The existing bar contents stay: title, repo subtitle and three actions.
  assert.match(source, /testID="cockpit-header"/);
  assert.match(source, /subtitle=\{repo \|\| undefined\}/);
  for (const id of ["cockpit-session-cycle", "cockpit-sessions", "cockpit-display-switch"]) {
    assert.ok(source.includes(`testID="${id}"`), `cockpit bar lost ${id}`);
  }
});

test("the Settings screen exposes the Appearance switch", () => {
  const source = read("app/(tabs)/settings.tsx");
  assert.match(source, /settings\.sections\.appearance/);
  assert.match(source, /testID="settings-hide-native-header"/);
  assert.match(source, /setHideNativeHeader\(value\)/);
  // The inset must sit on a wrapping View: padding on the ScrollView style
  // lets scrolled rows draw under the status bar (seen on the S24).
  assert.match(source, /<View style=\{\[styles\.container, isDark && styles\.containerDark, topInset\]\}>/);
  assert.match(source, /<ScrollView contentContainerStyle=\{styles\.content\}>/);
});

test("the new copy exists in every catalog", () => {
  for (const locale of ["en", "ru", "zh-Hans"]) {
    const catalog = JSON.parse(read(`src/lib/i18n/${locale}.json`));
    assert.equal(typeof catalog.settings?.sections?.appearance, "string", `${locale}.json missing settings.sections.appearance`);
    const header = catalog.settings?.appearance?.hideNativeHeader;
    assert.equal(typeof header?.label, "string", `${locale}.json missing label`);
    assert.equal(typeof header?.description, "string", `${locale}.json missing description`);
    assert.ok(header.label.length > 0 && header.description.length > 0, `${locale}.json has empty copy`);
  }
});
