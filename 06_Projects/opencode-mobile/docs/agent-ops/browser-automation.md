# Browser automation (VibeBrowser CLI)

Moved from the nested `AGENTS.md`.

## VibeBrowser CLI (Browser Automation)

Use `@vibebrowser/cli` against the authenticated remote browser relay. Do not
register or use the retired `chrome-devtools` MCP server in Copilot.

Keep the relay URL outside the repository:

```bash
export VIBEBROWSER_REMOTE_URL='wss://relay.api.vibebrowser.app/<session-id>'
npx -y @vibebrowser/cli@0.2.12 \
  --remote "$VIBEBROWSER_REMOTE_URL" --json status
```

List tabs first, then pass `--page-id` on every command so automation does not
switch or disturb the user's active tab:

```bash
npx -y @vibebrowser/cli@0.2.12 \
  --remote "$VIBEBROWSER_REMOTE_URL" --json tabs
npx -y @vibebrowser/cli@0.2.12 \
  --remote "$VIBEBROWSER_REMOTE_URL" --page-id <id> --json snapshot
```

