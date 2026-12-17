# Local AI runtime

The [Local AI](../help/user/local-ai.md) tab runs models on the phone itself. The runtime is an Expo module in
`06_Projects/opencode-mobile/modules/local-ai`, wrapping LiteRT-LM
(`com.google.ai.edge.litertlm:litertlm-android:0.18.1`). Google AI Edge Gallery is the
reference for model metadata and behaviour; it is never a dependency or a fork.
Decision record: `docs/adr/0007-local-ai-runtime.md` (including the 2026-12-08 amendment).

## Backends: CPU by default, GPU opt-in

- **CPU** is the shipped default for every model. Measured on the S24 Ultra with Gemma 4
  E2B (`gemma-4-E2B-it.litertlm`, 2,588,147,712 B, the current pinned HF revision): cold
  load 4.3 s, then 46 tokens in 1.1 s in the tab self-test (~42 tok/s), first self-test
  including the load 23 tokens in 5.6 s.
- **GPU** is an explicit switch in the Local AI tab ("Use GPU (experimental)", off by
  default). On this phone the Adreno Vulkan driver faults
  (`SIGSEGV`/`SEGV_MAPERR` in `qglinternal::vkCreateComputePipelines`) one to two seconds
  *after* `Engine.initialize()` returns, on the engine thread. No Kotlin `try` can catch
  that, so it cannot be an automatic retry. Retested on 2026-12-08 with the current HF
  bundle (2,588,147,712 B): same fault, `Fatal signal 11 ... tid (local-ai-engine)`, so
  the verdict holds for both bundle revisions.
- **Crash guard.** Before a GPU engine is created the module writes
  `local-ai-gpu.pending` into the app's external files directory. Only an explicit unload
  clears it. If the process dies with a GPU engine alive, the next start skips the GPU and
  reports why. "Retry on GPU" clears the guard for a deliberate retry.
- **NPU** is out of scope (ADR 0007).

## Image and audio input

- **Images** come from the photo library or the camera
  (`expo-image-picker`) and go to the engine as 32-bit BGRA TGA bytes, the same
  encoding Gallery's vision adapter consumes (`modules/local-ai/.../TgaImage.kt`).
  The longer edge is capped at 1024 px before encoding: a 12 MP photo would spend a
  large share of the 8 K window for no benefit. A selected image must therefore be
  decoded and re-encoded natively, which is why the URIs cross the bridge instead of
  base64 payloads.
- **Audio** is recorded in the native module (`WavRecorder.kt`): 16 kHz mono, 16-bit PCM,
  written as a WAV with a patched header on stop. Recording directly to PCM avoids an
  AAC -> PCM transcoder dependency. The WAV path and byte count go back to JS and are
  passed to `sendMessageAsync` with the prompt.
- Attachments are sent ahead of the text (Gallery's ordering) and are labelled in the
  transcript (`Image`, `Audio 3.2 s`), including after a restart.

## Conversations

The Local AI entry point is a conversation list (`app/local-ai/index.tsx`), newest first:
title from the first user message, model, relative time, message count, and a delete
action with confirmation. `app/local-ai/chat.tsx` takes `?id=`; a deep link without an id
creates a conversation and puts the id in the URL.

Storage is AsyncStorage under `opencode_local_ai_conversations`, written once per finished
turn (not per token), capped at 40 conversations and 200 messages each, and repaired on
read (`normalizeConversations` drops entries that cannot render). A turn that fails is
still saved with the error text so the transcript reads honestly. Pure helpers and their
tests live in `src/lib/local-ai/conversations.ts`.

## Transfers and the screen

A transfer runs while the app is in the foreground. When the screen turns off the
activity stops, Android freezes the app, and the HTTP socket is aborted
(`java.net.SocketException: Software caused connection abort`). The partial file is kept
and the next "Download" resumes with `Range`; this was exercised on 2026-12-08 (773 MB ->
1.88 GB after an abort, then to the exact 2,588,147,712 B). Keeping the warning screen on
during a download is the current workaround; a foreground service that survives screen
off is a follow-up.

## Returning to the screen you left

Android recreates the activity when the screen turns off/on or after it reclaims memory,
and Expo Router then starts at "/" -> "/cockpit". `src/lib/last-route.ts` saves the last
Local AI / session / connections route and restores it once on a cold start, unless the
launch came from a deep link (the explicit destination wins). The restore pushes the
saved route instead of replacing the root, so the tab shell stays underneath and the
native back gesture still has somewhere to go.

## Back out of a Local AI screen

`local-ai/index`, `local-ai/chat` and `local-ai/context` are the only Local AI stack
screens; a deep link or a cold-start restore can make any of them the first route in the
stack, where the native header draws no back arrow. Each screen therefore sets
`headerBackVisible: false` and its own `headerLeft` (`src/components/HeaderBackButton.tsx`):
it pops when there is history and otherwise replaces to a fixed fallback — the
conversation list falls back to the Local AI tab (`/(tabs)/local-ai`), chat to `/local-ai`,
and the context screen to the tab. The group-qualified tab href is deliberate: plain
`/local-ai` resolves to the conversation list.

## Model storage and seeding

Models live in `getExternalFilesDir(null)/models/<catalog-id>/<bundle>.litertlm` on the
phone:

```
/sdcard/Android/data/com.reallifespark.opencode/files/models/gemma-4-e2b/gemma-4-E2B-it.litertlm
```

This directory is chosen because it does not count against the app's internal quota and
`adb` can seed multi-gigabyte files without any runtime permission. The engine maps the
file in place; nothing is copied at load time.

### Seed from Gallery's store (this phone)

Gallery keeps its bundles in `/sdcard/Android/data/com.google.ai.edge.gallery/files/`.
The five catalog models can be copied on-device — same filesystem, no download, no
Hugging Face account. Copy, never link: Gallery prunes its own store.

```bash
D=10.66.0.5:37751
G=/sdcard/Android/data/com.google.ai.edge.gallery/files
A=/sdcard/Android/data/com.reallifespark.opencode/files/models

adb -s $D shell "mkdir -p $A/gemma-4-e2b $A/gemma-4-e4b $A/gemma-3n-e2b $A/gemma3-1b $A/qwen2.5-1.5b
cp -f $G/Gemma_4_E2B_it/20260325/gemma4_2b_v09_obfus_fix_all_modalities_thinking.litertlm $A/gemma-4-e2b/gemma-4-E2B-it.litertlm
cp -f $G/Gemma_4_E4B_it/20260325/gemma4_4b_v09_obfus_fix_all_modalities_thinking.litertlm $A/gemma-4-e4b/gemma-4-E4B-it.litertlm
cp -f $G/Gemma_3n_E2B_it/20260218/gemma-3n-E2B-it-int4.litertlm $A/gemma-3n-e2b/
cp -f $G/Gemma3_1B_IT/20260217/gemma3-1b-it-int4.litertlm $A/gemma3-1b/
cp -f $G/Qwen2_5_1_5B_Instruct/19edb84c69a0212f29a6ef17ba0d6f278b6a1614/Qwen2.5-1.5B-Instruct_multi-prefill-seq_q8_ekv4096.litertlm $A/qwen2.5-1.5b/"
```

### Downloads and imports

- **Public bundles** (Gemma 4 E2B/E4B, Qwen2.5 1.5B) download from a pinned Hugging Face
  revision: `.part` + HTTP `Range` resume, free-space floor, exact size check, progress
  events, cancel.
- **Gated bundles** (Gemma 3n E2B/E4B, Gemma 3 1B, FunctionGemma) are not offered as
  downloads. Their Hugging Face repos need an account, so the tab offers **Import model
  file** instead: the system document picker, a copy into the model directory, and a
  `LITE` magic check. No token is ever requested.
- Gallery's own allowlist points the gated models at `dl.google.com` URLs to avoid
  Hugging Face entirely. Those paths 404 today; the bytes on the phone are the only
  remaining source, which is why seeding is a first-class path.

## Workplace context

The model receives the active OpenCode session's workspace as its system instruction
(ADR 0008). `src/lib/local-ai/workplace-context.ts` is the pure builder and
`workplace-context-loader.ts` does the daemon reads.

- **Source.** `useSessions.currentSession` + its messages/parts. Files come from the cockpit
  context ledger: prompt attachments, tool/studio reads, and the inferred workspace spine
  (`AGENTS.md`, `CONTEXT.md`, `05_Knowledge/MEMORY.md`, `02_Daily/PLAN.md`,
  `02_Daily/hot.md`).
- **Addresses.** Entries carry `absolutePath` on the OpenCode host; the prompt manifest and
  the `/local-ai/context` rows show that address. Repo-relative paths are only used for
  daemon reads.
- **Budget.** 4 K estimated tokens of the 8 K shipped window, with room for the
  conversation. Priority: instructions → memory/plan → transcript (35 % / 1 500 token cap) →
  prompt files → tool reads → inferred. A file that does not fit is truncated with a marker;
  one below the 120-token floor is dropped. Counts are `chars / 3` estimates because the
  daemon tokenizer is Qwen3-Coder, not Gemma.
- **Exclusions.** The `/local-ai/context` screen reuses `ContextLeaf` in selectable mode.
  Unticked absolute paths persist per session in `opencode_local_ai` and are never rendered.
- **Online only.** Content is fetched through the daemon at inference time; with no daemon
  or no selected session the chat header says "no workspace context" and the model runs
  without it.
- **Reload semantics.** The system instruction is fixed when the engine loads, so changing
  the session, exclusions, budget or daemon URL rebuilds the instruction and starts a new
  conversation. The chat header shows `context: N files · ~M tokens`.

Checks: `src/lib/local-ai/workplace-context.test.ts`, `workplace-context-loader.test.ts`,
and the ledger/source tests. The device pass is the same as ADR 0008's verification list.

## Module surface

`modules/local-ai/index.ts` exports the typed native module (null when the build does not
include it). `src/lib/local-ai/runtime.ts` is the app-facing facade and the only place
that decides what "available" means.

| Function | Purpose |
| --- | --- |
| `getDeviceProfileAsync` | ABIs, Android, RAM, cores, free space, `supported` |
| `getRuntimeStateAsync` | available / loaded / backend / modelId / error |
| `listInstalledAsync` | files present with real byte counts |
| `downloadModelAsync` | HTTPS with resume, size check, progress event |
| `cancelTransferAsync` | stops a download or import |
| `importModelAsync` | SAF picker + copy + `LITE` magic check |
| `deleteModelAsync` | removes a model directory |
| `loadModelAsync` | engine + conversation, `preferGpu` flag |
| `unloadModelAsync` | closes the engine, clears the GPU guard |
| `sendMessageAsync` | one turn; resolves at the end, tokens via `onToken` |
| `cancelGenerationAsync` | `cancelProcess()`; a stop resolves as `cancelled: true` |
| `resetGpuGuardAsync` | clears the GPU crash guard for a retry |

Events: `onModelProgress`, `onToken`, `onRuntimeState`.

## Toolchain constraints

- `litertlm-android` 0.18.1 is compiled with Kotlin metadata 2.4; the app toolchain is
  2.1.20. `modules/local-ai/android/build.gradle` adds
  `-Xskip-metadata-version-check`, and `android/build.gradle` pins
  `kotlin-stdlib`/`kotlin-reflect` to 2.1.20 for **every** project — without the pin, the
  2.4 stdlib leaks into unrelated modules and the app build fails with an internal
  compiler error. Remove both when Expo moves to a newer Kotlin.
- The AAR ships `arm64-v8a` and `x86_64` only. `getDeviceProfileAsync().supported` is false
  on other ABIs so the UI says so instead of crashing in JNI.
- Release builds stay `-PreactNativeArchitectures=arm64-v8a`; the APK grows to ~61.7 MB.

## Verification

1. Tab shows `Ready` only after a successful load; the backend row names the accelerator.
2. `Test the model` loads the selected model, sends a fixed prompt and shows the reply
   with token count and elapsed time.
3. `Open chat` streams tokens, `Stop` cancels, the transcript stays on device.
4. Kill the app and reopen: the model reloads without any transfer.
5. Toggle "Use GPU": on this phone the app can die in the Adreno driver; the guard then
   makes the next start use the CPU and the tab says why.
