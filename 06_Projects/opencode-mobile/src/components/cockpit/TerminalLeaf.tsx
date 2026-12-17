import { useCallback, useEffect, useState } from "react"
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native"
import { WebView } from "react-native-webview"
import { useTranslation } from "react-i18next"
import { capabilitiesFromPayload, capabilitiesUrl } from "../../lib/cockpit/daemon"
import { ptyCwdForSession, ptyWebSocketUrl } from "../../lib/cockpit/terminal"
import type { StudioRepo } from "../../lib/cockpit/studio"
import { XTERM_CSS, XTERM_JS } from "../../lib/cockpit/xterm-bundle"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import { daemonFetch } from "../../lib/cockpit/daemon-client"
import { fetchWsTicket } from "../../rls/session"
import { Badge } from "./Badge"
import { PaneHeader } from "./PaneHeader"

interface TerminalLeafProps {
  daemonUrl?: string
  repos: readonly StudioRepo[]
  directory?: string
  testID?: string
}

function terminalHtml(websocketUrl: string, cwd: string): string {
  const ws = JSON.stringify(websocketUrl)
  const dir = JSON.stringify(cwd)
  const js = XTERM_JS.replace(/<\/script/gi, "<\\/script")
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" /><style>${XTERM_CSS}
html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#05070d}
#term{position:absolute;inset:0;padding:4px}
.xterm .xterm-viewport{background:#05070d!important}
</style></head><body><div id="term"></div>
<script>${js}</script>
<script>
(() => {
  const term = new window.Xterm.Terminal({
    cursorBlink: true,
    fontSize: 12,
    fontFamily: "monospace",
    scrollback: 2000,
    theme: { background: "#05070d", foreground: "#c9d1d9", cursor: "#58a6ff" },
  });
  const fit = new window.Xterm.FitAddon();
  term.loadAddon(fit);
  term.open(document.getElementById("term"));
  const ws = new WebSocket(${ws});
  const enc = new TextEncoder();
  const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); };
  const unb64 = (str) => { const bin = atob(str); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  ws.onopen = () => {
    fit.fit();
    send({ type: "start", cwd: ${dir}, cols: term.cols, rows: term.rows });
    term.onData((data) => send({ type: "data", data: b64(enc.encode(data)) }));
    term.onResize(({ cols, rows }) => send({ type: "resize", cols, rows }));
  };
  ws.onmessage = (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch (error) { return; }
    if (message.type === "data" && message.data) term.write(unb64(message.data));
    else if (message.type === "error") term.write("\\r\\n\\x1b[31m" + message.error + "\\x1b[0m\\r\\n");
    else if (message.type === "exit") term.write("\\r\\n[exit " + (message.code ?? 0) + "]\\r\\n");
  };
  ws.onclose = () => term.write("\\r\\n\\x1b[33m[connection closed]\\x1b[0m\\r\\n");
  const refit = () => { fit.fit(); };
  setTimeout(refit, 300);
  window.addEventListener("resize", refit);
})();
</script>
</body></html>`
}

/** Terminal workspace: a real PTY over the daemon's /ws/pty, gated on the
 *  daemon's pty capability. The shell starts in the deepest served repo root. */
export function TerminalLeaf({ daemonUrl, repos, directory, testID }: TerminalLeafProps) {
  const { t } = useTranslation()
  const [websocketUrl, setWebsocketUrl] = useState<string | null>(null)
  const [cwd, setCwd] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const load = useCallback(async () => {
    if (!daemonUrl) {
      setWebsocketUrl(null)
      setError(t("cockpit.terminal.noConnection"))
      return
    }
    setLoading(true)
    setError("")
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12000)
    try {
      const { response } = await daemonFetch(capabilitiesUrl(daemonUrl), { signal: controller.signal })
      if (!response.ok) throw new Error(`health ${response.status}`)
      if (!capabilitiesFromPayload(await response.json()).pty) throw new Error(t("cockpit.terminal.unavailable"))
      const start = ptyCwdForSession(directory, repos)
      if (!start) throw new Error(t("cockpit.terminal.noRoot"))
      const ws = ptyWebSocketUrl(daemonUrl)
      if (!ws) throw new Error(t("cockpit.terminal.unavailable"))
      // The terminal runs in a WebView, which cannot set a handshake header;
      // redeem a single-use ticket on the URL instead.
      const ticket = await fetchWsTicket()
      setCwd(start)
      setWebsocketUrl(ticket ? `${ws}?ticket=${encodeURIComponent(ticket)}` : ws)
    } catch (cause) {
      setWebsocketUrl(null)
      setError(cause instanceof Error ? cause.message : t("cockpit.terminal.offline"))
    } finally {
      clearTimeout(timer)
      setLoading(false)
    }
  }, [daemonUrl, directory, repos, t])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  return (
    <View style={s.leaf} testID={testID ?? "terminal-leaf"}>
      <PaneHeader
        title={t("cockpit.workspace.terminal")}
        subtitle={cwd ? cwd.split("/").filter(Boolean).pop() ?? "shell" : "bash"}
        right={
          <View style={s.headerRight}>
            <Badge label={websocketUrl ? t("cockpit.terminal.live") : t("cockpit.terminal.offline")} tone={websocketUrl ? "green" : "muted"} />
            <TouchableOpacity
              onPress={() => setReloadKey((value) => value + 1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("cockpit.terminal.retry")}
              testID="terminal-retry"
            >
              <Text style={s.retryText}>{t("cockpit.terminal.retry")}</Text>
            </TouchableOpacity>
          </View>
        }
      />
      {websocketUrl ? (
        <WebView
          key={websocketUrl}
          testID="terminal-webview"
          source={{ html: terminalHtml(websocketUrl, cwd), baseUrl: websocketUrl.replace(/^ws/, "http") }}
          style={s.web}
          originWhitelist={["*"]}
          javaScriptEnabled
          domStorageEnabled
          allowFileAccess
          mixedContentMode="always"
          setSupportMultipleWindows={false}
          onError={() => {
            setWebsocketUrl(null)
            setError(t("cockpit.terminal.offline"))
          }}
        />
      ) : (
        <View style={s.state}>
          {loading ? <ActivityIndicator size="small" color={ghColors.muted} /> : null}
          <Text style={s.hint} numberOfLines={3}>{loading ? t("cockpit.terminal.loading") : error || t("cockpit.terminal.offline")}</Text>
          {!loading && (
            <TouchableOpacity style={s.retry} onPress={() => setReloadKey((value) => value + 1)} accessibilityRole="button" testID="terminal-retry-state">
              <Text style={s.retryText}>{t("cockpit.terminal.retry")}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  leaf: { flex: 1, backgroundColor: ghColors.bg },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  web: { flex: 1, backgroundColor: "#05070d" },
  state: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  hint: { maxWidth: 360, textAlign: "center", fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.muted },
  retry: {
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: ghColors.border,
    borderRadius: 6,
    backgroundColor: ghColors.elevated,
  },
  retryText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.accent },
})
