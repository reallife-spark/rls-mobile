import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const exists = (file) => existsSync(join(root, file));

const MODULE = "modules/conversation-overlay";

test("the overlay module is a complete local Expo module", () => {
  for (const file of [
    `${MODULE}/package.json`,
    `${MODULE}/expo-module.config.json`,
    `${MODULE}/index.ts`,
    `${MODULE}/android/build.gradle`,
    `${MODULE}/android/src/main/AndroidManifest.xml`,
    `${MODULE}/android/src/main/java/expo/modules/conversationoverlay/ConversationOverlayModule.kt`,
    `${MODULE}/android/src/main/java/expo/modules/conversationoverlay/ConversationOverlayService.kt`,
    `${MODULE}/android/src/main/java/expo/modules/conversationoverlay/OverlayView.kt`,
  ]) {
    assert.ok(exists(file), `${file} is missing`);
  }
  const config = JSON.parse(read(`${MODULE}/expo-module.config.json`));
  assert.deepEqual(config.android.modules, ["expo.modules.conversationoverlay.ConversationOverlayModule"]);
});

test("the manifest declares the overlay, mic foreground service and post notifications", () => {
  const manifest = read(`${MODULE}/android/src/main/AndroidManifest.xml`);
  for (const permission of [
    "android.permission.SYSTEM_ALERT_WINDOW",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MICROPHONE",
    "android.permission.POST_NOTIFICATIONS",
  ]) {
    assert.ok(manifest.includes(permission), `missing ${permission}`);
  }
  assert.match(manifest, /foregroundServiceType="microphone"/);
});

test("the bubble supports tap, drag, long-press arm and second-press close", () => {
  const view = read(`${MODULE}/android/src/main/java/expo/modules/conversationoverlay/OverlayView.kt`);
  assert.match(view, /LONG_PRESS_MS/);
  assert.match(view, /ARM_MS/);
  assert.match(view, /onDrag/);
  assert.match(view, /onTap/);
  assert.match(view, /onClose/);
  assert.match(view, /onArmed/);
  const module = read(`${MODULE}/android/src/main/java/expo/modules/conversationoverlay/ConversationOverlayModule.kt`);
  for (const event of ["onTap", "onArm", "onClose"]) {
    assert.ok(module.includes(event), `module must forward ${event}`);
  }
});

test("the pane drives the bubble and gates the loop on pause and silence", () => {
  const pane = read("src/components/cockpit/OpenCodePane.tsx");
  assert.match(pane, /updateConversationOverlay\("listening", speech\.level\(\)\)/);
  assert.match(pane, /conversationSilenceMs/);
  assert.match(pane, /conversationListenMs/);
  assert.match(pane, /setConversationPaused/);
  assert.match(pane, /onOverlayTap/);
  assert.match(pane, /onOverlayClose/);
  assert.match(pane, /silenceElapsed/);
});

test("settings expose the two windows, the bubble and the overlay permission", () => {
  const settings = read("app/(tabs)/settings.tsx");
  for (const needle of [
    "conversationSilence",
    "conversationListen",
    "conversation-bubble",
    "requestOverlayPermission",
    "overlayGranted",
  ]) {
    assert.ok(settings.includes(needle), `settings missing ${needle}`);
  }
});

test("conversation copy exists in every catalog", () => {
  for (const locale of ["en", "ru", "zh-Hans"]) {
    const catalog = JSON.parse(read(`src/lib/i18n/${locale}.json`));
    for (const key of [
      "conversationSilence",
      "conversationListen",
      "conversationBubble",
      "overlayPermission",
    ]) {
      assert.ok(catalog.cockpit.settings[key]?.label, `${locale}.json missing ${key}`);
    }
    assert.ok(catalog.cockpit.conversation?.bubblePermissionTitle, `${locale}.json missing permission title`);
  }
});
