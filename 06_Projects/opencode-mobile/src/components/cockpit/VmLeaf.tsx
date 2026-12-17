import { useCallback, useEffect, useMemo, useState } from "react"
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native"
import { WebView } from "react-native-webview"
import { useTranslation } from "react-i18next"
import { useDaemonUrl } from "../../lib/cockpit/use-daemon-url"
import {
  connectDesktopSandbox,
  detachDesktopSandbox,
  fetchDesktopSandboxes,
  setDesktopDriver,
  vncWebSocketUrl,
  type DesktopSandbox,
} from "../../lib/cockpit/desktop"
import { NOVNC_JS } from "../../lib/cockpit/novnc-bundle"
import { createVmConnection, defaultPurpose, sortVmConnections, type VmConnectionKind } from "../../lib/cockpit/vm-connections"
import { useVmConnections } from "../../stores/vm-connections"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import { Badge } from "./Badge"
import { PaneHeader } from "./PaneHeader"

function vncHtml(websocketUrl: string): string {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" /><style>
html,body,#screen{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#05070d}
#screen{outline:none;width:100%;height:100%}
#screen canvas{width:100%!important;height:auto!important;display:block}
</style></head><body><div id="screen" tabindex="0"></div>
<script>window.__VNC_URL__=${JSON.stringify(websocketUrl)};</script>
<script type="module">${NOVNC_JS.replace(/<\/script/gi, "<\\/script")}</script>
</body></html>`
}

const KINDS: VmConnectionKind[] = ["docker", "vm", "vnc"]

function kindLabel(kind: VmConnectionKind): string {
  if (kind === "docker") return "Docker"
  if (kind === "vm") return "VM"
  return "VNC"
}

function injectionNote(kind: VmConnectionKind): string {
  if (kind === "docker") return "Managed container: repo/workdir and env profile can be injected by daemon."
  if (kind === "vm") return "Managed VM: context injection depends on daemon VM adapter."
  return "VNC control (visual): display/control only; context is scoped for AI/computer-use, not guaranteed in-guest env injection."
}

/** VM workspace: connection menu + noVNC sandbox/desktop monitor/control. */
export function VmLeaf({ testID }: { testID?: string }) {
  const { t } = useTranslation()
  const daemonUrl = useDaemonUrl()
  const { loaded, connections, activeId, profiles, load, saveConnection, removeConnection, selectConnection, markUsed } = useVmConnections()
  const [kind, setKind] = useState<VmConnectionKind>("docker")
  const [label, setLabel] = useState("")
  const [purpose, setPurpose] = useState("")
  const [workdir, setWorkdir] = useState("")
  const [sandbox, setSandbox] = useState<DesktopSandbox | null>(null)
  const [error, setError] = useState("")
  const [loadingConn, setLoadingConn] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [controlMode, setControlMode] = useState<"view" | "control">("control")

  useEffect(() => { void load() }, [load])

  const sorted = useMemo(() => sortVmConnections(connections), [connections])
  const active = useMemo(() => sorted.find((c) => c.id === activeId) ?? sorted[0] ?? null, [sorted, activeId])

  useEffect(() => {
    if (!active) return
    setKind(active.kind)
    setLabel(active.label)
    setPurpose(active.purpose)
    setWorkdir(active.workdir ?? "")
  }, [active?.id])

  const loadSandbox = useCallback(async (connect: boolean) => {
    if (!daemonUrl) {
      setSandbox(null)
      setError(t("cockpit.vm.noConnection"))
      return
    }
    setLoadingConn(true)
    setError("")
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12000)
    try {
      const selected = active
      const envProfile = selected?.envProfileId ? profiles.find((p) => p.id === selected.envProfileId)?.values : undefined
      const next = connect && selected
        ? await connectDesktopSandbox(daemonUrl, {
            connectionId: selected.id,
            kind: selected.kind,
            purpose: selected.purpose,
            ...(selected.workdir ? { directory: selected.workdir } : {}),
            workspace: "vm",
            ...(envProfile ? { envProfile } : {}),
          }, controller.signal)
        : (await fetchDesktopSandboxes(daemonUrl, selected?.id, controller.signal))[0] ?? null
      if (!next) throw new Error(t("cockpit.vm.noSandbox"))
      setSandbox(next)
      if (connect && selected) await markUsed(selected.id)
    } catch (cause) {
      setSandbox(null)
      setError(cause instanceof Error ? cause.message : t("cockpit.vm.offline"))
    } finally {
      clearTimeout(timer)
      setLoadingConn(false)
    }
  }, [active, daemonUrl, markUsed, profiles, t])

  useEffect(() => { void loadSandbox(false) }, [loadSandbox])

  const websocketUrl = sandbox ? vncWebSocketUrl(sandbox.proxyUrl) : null
  const driver = sandbox?.driver === "ai"
    ? t("cockpit.vm.driverAi")
    : sandbox?.driver === "human"
      ? t("cockpit.vm.driverHuman")
      : t("cockpit.vm.driverNone")

  const onSave = async () => {
    const conn = await saveConnection({
      id: active?.id,
      label: label || `${kindLabel(kind)} connection`,
      kind,
      purpose: purpose || defaultPurpose(kind),
      workdir: workdir || undefined,
    })
    if (conn) await selectConnection(conn.id)
    setShowForm(false)
  }

  const onNew = () => {
    setKind("docker")
    setLabel("")
    setPurpose(defaultPurpose("docker"))
    setWorkdir("")
    void selectConnection(null)
    setShowForm(true)
  }

  const onConnect = async () => {
    if (!active && !showForm) {
      setShowForm(true)
      return
    }
    if (showForm) await onSave()
    await loadSandbox(true)
  }

  const onDetach = async () => {
    if (!sandbox || !daemonUrl) return
    setLoadingConn(true)
    const ok = await detachDesktopSandbox(daemonUrl, sandbox.id)
    if (ok) setSandbox(null)
    else setError(t("cockpit.vm.offline"))
    setLoadingConn(false)
  }

  const onToggleDriver = async () => {
    if (!sandbox || !daemonUrl) return
    const next = sandbox.driver === "ai" ? "human" : "ai"
    const ok = await setDesktopDriver(daemonUrl, sandbox.id, next)
    if (ok) setSandbox({ ...sandbox, driver: next })
  }

  return (
    <View style={s.leaf} testID={testID ?? "vm-leaf"}>
      <PaneHeader
        title={t("cockpit.workspace.vm")}
        subtitle={sandbox ? `${kindLabel(active?.kind ?? "docker")} · ${sandbox.seat}` : "connections"}
        right={
          <View style={s.headerRight}>
            <Badge label={websocketUrl ? t("cockpit.vm.live") : t("cockpit.vm.offline")} tone={websocketUrl ? "green" : "muted"} />
            <TouchableOpacity onPress={() => void loadSandbox(false)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("cockpit.vm.retry")} testID="vm-retry">
              <Text style={s.retryText}>{t("cockpit.vm.retry")}</Text>
            </TouchableOpacity>
          </View>
        }
      />

      <View style={s.menu} testID="vm-menu">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.kindRow}>
          {KINDS.map((k) => (
            <TouchableOpacity key={k} onPress={() => { setKind(k); if (!active) setPurpose(defaultPurpose(k)) }} style={[s.kindChip, kind === k && s.kindChipActive]} testID={`vm-kind-${k}`} accessibilityRole="button">
              <Text style={[s.kindText, kind === k && s.kindTextActive]}>{kindLabel(k)}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity onPress={onNew} style={s.kindChip} testID="vm-new" accessibilityRole="button"><Text style={s.kindText}>+ New</Text></TouchableOpacity>
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.connRow}>
          {sorted.filter((c) => c.kind === kind).map((c) => (
            <TouchableOpacity key={c.id} onPress={() => void selectConnection(c.id)} style={[s.kindChip, active?.id === c.id && s.kindChipActive]} testID={`vm-connection-${c.id}`} accessibilityRole="button">
              <Text style={[s.kindText, active?.id === c.id && s.kindTextActive]} numberOfLines={1}>{c.label}</Text>
            </TouchableOpacity>
          ))}
          {!sorted.some((c) => c.kind === kind) && <Text style={s.hintSmall}>No saved {kindLabel(kind)} connections</Text>}
        </ScrollView>

        {(showForm || !active) && (
          <View style={s.form}>
            <TextInput value={label} onChangeText={setLabel} placeholder={`${kindLabel(kind)} name`} placeholderTextColor={ghColors.muted} style={s.input} testID="vm-label" />
            <TextInput value={purpose} onChangeText={setPurpose} placeholder="Purpose / profile" placeholderTextColor={ghColors.muted} style={s.input} testID="vm-purpose" />
            <TextInput value={workdir} onChangeText={setWorkdir} placeholder="Working dir / repo path (optional)" placeholderTextColor={ghColors.muted} style={s.input} testID="vm-workdir" />
            <Text style={s.hintSmall}>{injectionNote(kind)}</Text>
          </View>
        )}

        <View style={s.actions}>
          <TouchableOpacity style={s.actionBtn} onPress={() => void onConnect()} testID="vm-connect" accessibilityRole="button">
            <Text style={s.retryText}>{showForm ? "Save & Connect" : "Connect"}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.actionBtn} onPress={() => setShowForm((v) => !v)} testID="vm-edit" accessibilityRole="button">
            <Text style={s.retryText}>{showForm ? "Close" : "Edit"}</Text>
          </TouchableOpacity>
          {active && <TouchableOpacity style={s.actionBtn} onPress={() => void removeConnection(active.id)} testID="vm-delete" accessibilityRole="button"><Text style={s.dangerText}>Delete</Text></TouchableOpacity>}
          {sandbox && <TouchableOpacity style={s.actionBtn} onPress={() => void onDetach()} testID="vm-detach" accessibilityRole="button"><Text style={s.retryText}>Detach</Text></TouchableOpacity>}
          {sandbox && <TouchableOpacity style={s.actionBtn} onPress={() => void onToggleDriver()} testID="vm-driver-toggle" accessibilityRole="button"><Text style={s.retryText}>{sandbox.driver === "ai" ? "Take control" : "Let AI drive"}</Text></TouchableOpacity>}
          <TouchableOpacity style={s.actionBtn} onPress={() => setControlMode((m) => m === "control" ? "view" : "control")} testID="vm-control-mode" accessibilityRole="button"><Text style={s.retryText}>{controlMode === "control" ? "View only" : "Control"}</Text></TouchableOpacity>
        </View>
      </View>

      {(sandbox || active) && (
        <View style={s.owner} testID="vm-owner">
          <Text style={s.ownerText} numberOfLines={2}>
            {`${active?.label ?? sandbox?.seat ?? "VM"} · ${kindLabel(active?.kind ?? sandbox?.kind ?? "docker")} · ${driver} · ${t("cockpit.vm.humanPriority")}`}
          </Text>
          {active?.purpose ? <Text style={s.ownerText} numberOfLines={1}>{active.purpose}{active.workdir ? ` · ${active.workdir}` : ""}</Text> : null}
        </View>
      )}

      {websocketUrl ? (
        <View style={s.webWrap}>
          <WebView
            key={websocketUrl}
            testID="vm-webview"
            source={{ html: vncHtml(websocketUrl), baseUrl: websocketUrl.replace(/^ws/, "http") }}
            style={s.web}
            originWhitelist={["*"]}
            javaScriptEnabled
            domStorageEnabled
            allowFileAccess
            mixedContentMode="always"
            setSupportMultipleWindows={false}
            pointerEvents={controlMode === "control" ? "auto" : "none"}
            onError={() => { setSandbox(null); setError(t("cockpit.vm.offline")) }}
          />
          {controlMode === "view" && <View style={s.viewOnly}><Text style={s.viewOnlyText}>View only — tap Control to interact</Text></View>}
        </View>
      ) : (
        <View style={s.state}>
          {loadingConn ? <ActivityIndicator size="small" color={ghColors.muted} /> : null}
          <Text style={s.hint} numberOfLines={4}>{loadingConn ? t("cockpit.vm.loading") : error || t("cockpit.vm.offline")}</Text>
          {!loadingConn && <TouchableOpacity style={s.retry} onPress={() => void loadSandbox(true)} accessibilityRole="button" testID="vm-retry-state"><Text style={s.retryText}>{active ? "Connect" : t("cockpit.vm.retry")}</Text></TouchableOpacity>}
        </View>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  leaf: { flex: 1, backgroundColor: ghColors.bg },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  menu: { borderBottomWidth: 1, borderBottomColor: ghColors.border, backgroundColor: ghColors.panel, paddingHorizontal: 8, paddingVertical: 6, gap: 6 },
  kindRow: { gap: 6, alignItems: "center" },
  connRow: { gap: 6, alignItems: "center", minHeight: 28 },
  kindChip: { paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: ghColors.border, borderRadius: 6, backgroundColor: ghColors.bg },
  kindChipActive: { borderColor: ghColors.accent, backgroundColor: ghColors.elevated },
  kindText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted },
  kindTextActive: { color: ghColors.accent },
  form: { gap: 6 },
  input: { borderWidth: 1, borderColor: ghColors.border, borderRadius: 6, backgroundColor: ghColors.bg, color: ghColors.text, paddingHorizontal: 10, paddingVertical: 7, fontFamily: typography.mono, fontSize: typography.detail },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  actionBtn: { paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: ghColors.border, borderRadius: 6, backgroundColor: ghColors.elevated },
  owner: { paddingHorizontal: 12, paddingVertical: 4, backgroundColor: ghColors.panel, borderBottomWidth: 1, borderBottomColor: ghColors.border, gap: 2 },
  ownerText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted },
  webWrap: { flex: 1 },
  web: { flex: 1, backgroundColor: "#05070d" },
  viewOnly: { position: "absolute", bottom: 8, alignSelf: "center", backgroundColor: "rgba(0,0,0,0.7)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  viewOnlyText: { color: ghColors.text, fontFamily: typography.mono, fontSize: typography.badge },
  state: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  hint: { maxWidth: 360, textAlign: "center", fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.muted },
  hintSmall: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted, paddingVertical: 4 },
  retry: { marginTop: 4, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: ghColors.border, borderRadius: 6, backgroundColor: ghColors.elevated },
  retryText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.accent },
  dangerText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.coral },
})
