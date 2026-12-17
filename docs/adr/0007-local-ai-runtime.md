# ADR 0007: Local AI runs on an owned LiteRT-LM module, GPU first, no NPU

- Status: Accepted
- Date: 2026-12-08
- Relates to: ADR 0006 (navigation), `06_Projects/opencode-mobile/src/lib/local-ai/`,
  `06_Projects/opencode-mobile/modules/local-ai/`
- Reference: <https://github.com/google-ai-edge/gallery>, <https://github.com/google-ai-edge/LiteRT-LM>

## Context

The request was to integrate Google AI Edge Gallery as a [local AI](../../06_Projects/opencode-mobile/docs/help/user/local-ai.md) distribution on the S24:
a model that runs on the phone, with access to local files and context. Three facts constrain
the design, and all three were verified on the device and in the sources rather than assumed.

1. **The device is an S24 Ultra** (`SM-S928U1`), SoC `SM8650` (Snapdragon 8 Gen 3), 11.1 GB RAM,
   Android 17 — not the base S24, so the Exynos question is moot. The GPU is an Adreno 750.
2. **Gallery exposes no inference API and no file access.** It is a Flutter-free Kotlin/Compose
   consumer app: deep links (task/model entry), an MCP *client* for its Agent Skills task, and
   SAF import. There is no exported service, no share target and no way to hand it a document.
   Embedding it would mean forking a ~1,000-file app that ships weekly.
3. **Gallery's shipped catalog has no NPU entry.** Every model's `accelerators` is `gpu,cpu`.
   LiteRT-LM does support Qualcomm AI Engine Direct, but the `litertlm-android` AAR contains
   only `liblitertlm_jni.so` (no dispatch libraries), and the published SM8650 NPU bundle is
   Gemma3-1B with a 1280-token window. On this phone the NPU path is slower *and* smaller than
   the GPU path, so it cannot be the acceptance criterion.

The owner's answers: own the runtime and mirror Gallery's ideas and functions; drop NPU;
give the model the Workplace Context plus an opt-in full-phone permission.

## Decision

- **Own the runtime.** A local Expo module, `modules/local-ai`, wraps
  `com.google.ai.edge.litertlm:litertlm-android`. Gallery is a reference implementation and a
  source of model metadata, never a dependency and never a fork.
- **GPU first, CPU fallback.** Model initialization tries the GPU accelerator and falls back to
  CPU on failure. The active backend is reported in the UI; a fallback is visible, not silent.
- **NPU is out of scope.** No QAIRT bundling, no NPU model import, no promise of NPU execution.
  Revisit only if upstream publishes NPU bundles that beat the GPU path on this exact SoC.
- **Model catalog is copied from Gallery's allowlist** (ids, bundle names, byte sizes,
  `minDeviceMemoryInGb`, context length, modalities) so the "fits this device" badge is a
  computed fact. Default recommendation on the S24 Ultra: **Gemma-4-E2B-it** (2.41 GiB,
  8 GB floor, 32 K context, text/image/audio). Gemma-4-E4B is rejected by its 12 GB floor.
- **Workplace Context is the context source.** It is the active connection's workspace
  (instruction, memory, plan and daily files, current project files, selected session
  transcripts), read through the daemon at inference time. It is a permission with a Settings
  toggle, default on, and it never leaves the device.
- **Full phone access is a separate permission**, default off. It grants device documents and
  media through the platform picker (SAF / photo picker), not raw filesystem traversal.
- **No MCP requirement.** Gallery's MCP client is a way to reach external tools; this app
  already owns its tools, so tool calling is implemented against the app's own function
  surface. MCP can be added later as interop without changing this decision.
- **Context starts small.** First shipped context window is 8 K tokens even though the model
  supports 32 K; the 11.1 GB of shared RAM and sustained-decode heat are the constraints, and
  raising the window requires measurements on the device.

## Consequences

- The app owns model download, storage, lifecycle, streaming and cancellation. That is more
  code than a deep link, and it is the only way to give the model files and context.
- The APK grows by the LiteRT-LM native library (~21 MB AAR, arm64 slice).
- Model weights are multi-gigabyte and are never bundled in the APK; they are downloaded with
  the user's consent and their own licence acceptance.
- NPU benchmarks quoted elsewhere do not apply to this build. Performance claims must be
  measured on the S24 and recorded in the repo.
- If Gallery later ships an inference API, this decision can be revisited; today it does not.

## Amendment 2026-12-08: CPU is the default, GPU is opt-in

Slice 2 (`06_Projects/opencode-mobile/modules/local-ai`) landed and was measured on the
S24 Ultra. The GPU path does not survive initialization on this device with the Gemma 4
bundles that are installed:

- `Engine.initialize()` with `Backend.GPU()` returns successfully; the module logs
  `engine ready on gpu`.
- One to two seconds later the process dies with `SIGSEGV` / `SEGV_MAPERR` at address
  `0x0`, on the `local-ai-engine` thread, inside
  `qglinternal::vkCreateComputePipelines` in the vendor driver
  (`/vendor/lib64/libllvm-qgl.so` + `/vendor/lib64/hw/vulkan.adreno.so`).
- The CPU path loads the same bundle in ~0.4 s and answers prompts.

A native fault in the vendor driver cannot be caught by Kotlin, so "GPU first, CPU
fallback" cannot be an in-process retry. This ADR is amended:

- **CPU is the default** for every model.
- **GPU is an explicit, experimental opt-in** (Settings switch, off by default).
- A crash guard (`local-ai-gpu.pending` in the app's external files dir) is written
  before a GPU engine is created and cleared only by an explicit unload. Because the
  observed crash happens *after* a successful init, the guard is deliberately not
  cleared on success — otherwise every cold start would crash again.
- The UI reports the backend that actually ran and offers "Retry on GPU", which clears
  the guard for a deliberate retry.

Retested on 2026-12-08 with the current Hugging Face bundle (`gemma-4-E2B-it.litertlm`,
2,588,147,712 B): same `SIGSEGV` in `vkCreateComputePipelines`, so this is the driver, not
the March bundle. Revisit when a newer `litertlm-android` or a newer Adreno driver stops
faulting. The acceptance test is a 10-minute GPU chat session with no crash.

Model bytes on this device come from Gallery's own store (seed) plus public Hugging Face
downloads; see `docs/agent-ops/local-ai-runtime.md`.
