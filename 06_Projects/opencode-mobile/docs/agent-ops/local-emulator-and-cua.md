# Local Android emulator and CUA smoke test

Moved from the nested `AGENTS.md`. Host-specific paths here are from the original dev Mac and may be stale; verify before use.

## Android Emulator (local dev)

**IMPORTANT: Do NOT install SDK/AVD on the system disk. Use the external disk.**

```bash
export ANDROID_HOME=/Volumes/Dzianis-3/macbook2020/android-sdk
export ANDROID_AVD_HOME=/Volumes/Dzianis-3/macbook2020/android-avd
export GRADLE_USER_HOME=/Volumes/Dzianis-3/macbook2020/gradle-cache
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

emulator -avd test -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -no-snapshot -port 5554
adb wait-for-device
# Wait for boot:
timeout 120 bash -c 'while [ "$(adb shell getprop sys.boot_completed 2>/dev/null)" != "1" ]; do sleep 2; done'
```

SDK location: `/Volumes/Dzianis-3/macbook2020/android-sdk` (API 34, arm64-v8a system image).
AVD location: `/Volumes/Dzianis-3/macbook2020/android-avd`.
Gradle cache: `/Volumes/Dzianis-3/macbook2020/gradle-cache` (or symlink from `/Volumes/GradleCache/gradle-home`).

## CUA Smoke Test (E2E via Vision LLM)

The script `scripts/android-cua-smoke.py` drives the emulator via ADB using a vision model loop (screenshot → LLM → action → repeat).

### Run modes

**`--showcase` (default, regression guard)**
```bash
source ~/.env.d/azure-openai.env
python3 scripts/android-cua-smoke.py --model gpt-5.4 --include-xml
```
Runs: connect → sessions load (pre-created session MUST appear) → new session → sessions reload → TypeScript task → settings.

**`--e2e` (full coding task, project dir, model picker)**
```bash
source ~/.env.d/azure-openai.env
python3 scripts/android-cua-smoke.py --e2e \
  --opencode-url http://100.108.64.76:4096 \
  --e2e-project-dir ~/workspace/opencode-mobile \
  --e2e-model-hint deepseek \
  --e2e-task "Write a hello_world.py file that prints 'Hello World' to stdout." \
  --e2e-filename hello_world.py
```
Phases: connect → long-press FAB → enter project dir → select deepseek model → submit task → **DETERMINISTIC** API poll for idle → **DETERMINISTIC** API scan for filename → **DETERMINISTIC** ADB uiautomator check.

**`--query` (natural-language test description)**
```bash
source ~/.env.d/azure-openai.env
python3 scripts/android-cua-smoke.py \
  --opencode-url http://100.108.64.76:4096 \
  --query "Open android app. Setup against remote opencode server. Go to sessions. \
           Open a new project inside ~/workspace/opencode-mobile. \
           Choose opencode/deepseek model. Start a new session. \
           Ask to write hello_world.py. Validate that agent completed task." \
  --eval-output /tmp/eval-report.json
```
The LLM plans phases from the query, executes them, runs deterministic checks, and prints a scored evaluation report (overall/score/phases/recommendations).

### Available models on dev server (100.108.64.76:4096)

Key models: `deepseek-v4-flash-free` (opencode), `claude-fable-5` (anthropic), `gpt-5.4` (github-copilot), `gemini-3.5-flash` (github-copilot)

Use `--e2e-model-hint deepseek` to select `deepseek-v4-flash-free` (free quota, good for coding tasks).

### Azure OpenAI credentials

The correct Azure AI Services endpoint (with actual deployments) is:
- **Endpoint**: `https://info-mjnxtt51-eastus2.cognitiveservices.azure.com`
- **Env file**: `~/.env.d/azure-openai.env`
- **Available vision models**: `gpt-5.4`, `gpt-5.2`, `gpt-5.1`, `gpt-4.1`

> **WARNING**: The `vibe-dev-ai.cognitiveservices.azure.com` resource has NO deployments (only a model catalog). Do NOT use it for inference. Always use `info-mjnxtt51-eastus2`.

### API notes for gpt-5.x models

- Use `max_completion_tokens` (NOT `max_tokens`) — the older param is rejected.
- Use `AzureOpenAI` client from the `openai` Python SDK with `api_version="2024-08-01-preview"`.
- Vision works: pass `image_url` with `data:image/png;base64,...` in user message content array.

### When to run CUA test

**REMOVED 2026-11-13 (owner order, no credits to run it):** the CUA smoke-test workflow (`.github/workflows/cua-smoke.yml`) was deleted (commit e8444931). The CUA smoke test is no longer required before merge or release, and it no longer runs in CI. The script can still be run locally for UI debugging.
