import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Alert, AppState, Text, TouchableOpacity, useWindowDimensions, View, StyleSheet } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { useTranslation } from "react-i18next"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  getCurrentDisplayIdAsync,
  getExternalDisplaysAsync,
  requestDisplaySwitchAsync,
  type ExternalDisplayInfo,
} from "../../../modules/external-display"
import { useSettings } from "../../stores/settings"
import { useDaemonUrl } from "../../lib/cockpit/use-daemon-url"
import { useConnections } from "../../stores/connections"
import { useSessions } from "../../stores/sessions"
import { useEvents } from "../../stores/events"
import { decideDisplaySwitch, displayOfferKey, shouldOfferDisplaySwitch } from "../../lib/cockpit/display"
import { createDiscoveryController, initialDiscoveryState, type DiscoveryState } from "../../lib/cockpit/daemon-discovery"
import { daemonFetch } from "../../lib/cockpit/daemon-client"
import {
  focusStudioFile,
  studioFocusForScope,
  type StudioFocus, type StudioRepo,
} from "../../lib/cockpit/studio"
import { filesRepoForSession } from "../../lib/cockpit/files"
import { ghColors, typography, workspaceNames, type WorkspaceName } from "../../lib/cockpit/tokens"
import { touchActivity } from "../../rls/session"
import { cockpitLayout, paneFlex, selectPane, type PaneKey } from "./cockpit-layout"
import { Badge } from "./Badge"
import { FilesLeaf } from "./FilesLeaf"
import { OpenCodePane } from "./OpenCodePane"
import { PaneHeader } from "./PaneHeader"
import { StudioLeaf } from "./StudioLeaf"
import { TelemetryStrip } from "./TelemetryStrip"
import { WorkspaceLeaf } from "./WorkspaceLeaf"
import { studioPaneDescriptor } from "./studio-view"

const noRepos: readonly StudioRepo[] = []

/** Phone-controller cockpit surface. The same React Native component tree is
 *  used on an external display; no native menu rewrite happens. */
export function CockpitView({ testID }: { testID?: string }) {
  const { width, height } = useWindowDimensions()
  const { t } = useTranslation()
  const router = useRouter()
  const sessions = useSessions((s) => s.sessions)
  const loadSessions = useSessions((s) => s.loadSessions)
  const activeConnectionId = useConnections((s) => s.activeConnection?.id)
  const displayMode = useSettings((s) => s.displaySwitchMode)
  const hideNativeHeader = useSettings((s) => s.hideNativeHeader)
  const daemonUrl = useDaemonUrl()
  const insets = useSafeAreaInsets()
  const [appState, setAppState] = useState(AppState.currentState)
  const [layout, setLayout] = useState(() => cockpitLayout({ width, height }))
  const [workspace, setWorkspace] = useState<WorkspaceName>("studio")
  const [studioFocus, setStudioFocus] = useState<StudioFocus | null>(null)
  const [discovery, setDiscovery] = useState<DiscoveryState>(() => initialDiscoveryState(daemonUrl))
  const [sessionId, setSessionId] = useState<string | undefined>(undefined)
  const offeredDisplay = useRef<string | null>(null)
  const sseConnected = useEvents((s) => s.connected)
  const daemonUrlRef = useRef(daemonUrl)
  daemonUrlRef.current = daemonUrl
  const discoveryRef = useRef<ReturnType<typeof createDiscoveryController> | null>(null)
  if (!discoveryRef.current) {
    discoveryRef.current = createDiscoveryController({
      getDaemonUrl: () => daemonUrlRef.current,
      deps: { fetch: (url, init) => daemonFetch(url, init).then(({ response }) => response), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) },
      onState: setDiscovery,
    })
  }

  useEffect(() => {
    setLayout(cockpitLayout({ width, height }))
  }, [width, height])

  // Populate the leaf library without replacing the transcript with the
  // list-load spinner; the Sessions tab still loads normally.
  useEffect(() => {
    void loadSessions({ silent: true })
  }, [loadSessions, activeConnectionId])

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      setAppState(next)
      if (next === "active") discoveryRef.current?.start("foreground")
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    discoveryRef.current?.start("daemon-change", daemonUrl)
  }, [daemonUrl])

  useEffect(() => {
    // Only a stream that is actually back should re-probe; a rejected stream
    // retried in a loop used to launch a probe per attempt.
    if (sseConnected) discoveryRef.current?.start("reconnect")
  }, [sseConnected])

  useEffect(() => () => discoveryRef.current?.dispose(), [])

  // Stable identity and "retry" semantics: "initial" reset the attempt counter,
  // so every retry started a fresh backoff instead of backing off.
  const retryDiscovery = useCallback(() => {
    discoveryRef.current?.start("retry", daemonUrlRef.current)
  }, [])

  const selectedSession = useMemo(
    () => sessions.find((session) => session.id === sessionId) ?? sessions[0],
    [sessions, sessionId],
  )
  const directory = selectedSession?.directory
  const repo = directory ? directory.split("/").filter(Boolean).pop() ?? "" : ""
  const displayRepo = repo || "home"

  const repos = discovery.phase === "live" && discovery.daemonUrl === daemonUrl ? discovery.repos : noRepos
  const liveRepo = filesRepoForSession(directory, repos)
  const studioRepo = liveRepo ?? displayRepo
  const focus = studioFocusForScope(studioFocus, daemonUrl, studioRepo)
  useEffect(() => {
    setStudioFocus(current => studioFocusForScope(current, daemonUrl, studioRepo))
  }, [daemonUrl, studioRepo])

  const offerDisplaySwitch = useCallback(async (displays: ExternalDisplayInfo[], currentId: number) => {
    const decision = decideDisplaySwitch(displayMode, {
      foreground: appState === "active",
      secondaryDisplays: displays.length,
      activeOnSecondary: currentId !== 0,
    })

    if (decision === "prompt") {
      Alert.alert(t("cockpit.display.promptTitle"), t("cockpit.display.promptMessage"), [
        { text: t("cockpit.display.cancel"), style: "cancel" },
        {
          text: t("cockpit.display.switch"),
          onPress: () => {
            const target = displays[0]
            if (!target) {
              Alert.alert(t("cockpit.display.unavailable"))
              return
            }
            void requestDisplaySwitchAsync(target.id).then((ok) => {
              if (!ok) Alert.alert(t("cockpit.display.unavailable"))
            })
          },
        },
      ])
      return
    }
    if (decision === "switch") {
      const ok = displays[0] ? await requestDisplaySwitchAsync(displays[0].id) : false
      if (!ok) Alert.alert(t("cockpit.display.unavailable"))
    }
  }, [appState, displayMode, t])

  const handleDisplay = useCallback(async () => {
    const displays = await getExternalDisplaysAsync()
    const currentId = await getCurrentDisplayIdAsync()
    const context = { foreground: appState === "active", secondaryDisplays: displays.length, activeOnSecondary: currentId !== 0 }
    if (decideDisplaySwitch(displayMode, context) === "none") {
      Alert.alert(t("cockpit.display.unavailable"))
      return
    }
    await offerDisplaySwitch(displays, currentId)
  }, [appState, displayMode, offerDisplaySwitch, t])

  // A plugged-in presentation display is offered once while the cockpit is in
  // the foreground. `ask` still needs an explicit answer; `off` stays quiet.
  useEffect(() => {
    if (appState !== "active") return
    let cancelled = false
    const check = async () => {
      const displays = await getExternalDisplaysAsync()
      if (cancelled) return
      if (!displays.length) {
        offeredDisplay.current = null
        return
      }
      const currentId = await getCurrentDisplayIdAsync()
      const key = displayOfferKey(displays)
      if (cancelled || !key) return
      const context = { foreground: true, secondaryDisplays: displays.length, activeOnSecondary: currentId !== 0 }
      if (!shouldOfferDisplaySwitch(displayMode, context, offeredDisplay.current, key)) return
      offeredDisplay.current = key
      await offerDisplaySwitch(displays, currentId)
    }
    void check()
    const timer = setInterval(() => { void check() }, 3000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [appState, displayMode, offerDisplaySwitch])

  const headerRight = (
    <View style={s.headerActions}>
      <TouchableOpacity
        testID="cockpit-session-cycle"
        accessibilityRole="button"
        accessibilityLabel={selectedSession?.title ?? t("session.titleFallback")}
        onPress={() => {
          if (sessions.length < 2) return
          const index = sessions.findIndex((session) => session.id === selectedSession?.id)
          setSessionId(sessions[(index + 1) % sessions.length]?.id)
        }}
        style={s.headerButton}
      >
        <View style={s.headerSession}>
          <Badge label={selectedSession?.title ?? t("session.titleFallback")} tone="accent" numberOfLines={1} />
        </View>
      </TouchableOpacity>
      <TouchableOpacity
        testID="cockpit-sessions"
        accessibilityRole="button"
        accessibilityLabel={t("nav.sessionsTab")}
        onPress={() => router.push("/sessions")}
        style={s.headerButton}
      >
        <Ionicons name="albums-outline" size={16} color={ghColors.accent} />
      </TouchableOpacity>
      <TouchableOpacity
        testID="cockpit-display-switch"
        accessibilityRole="button"
        accessibilityLabel={t("cockpit.settings.displaySwitchMode.label")}
        onPress={() => void handleDisplay()}
        style={s.headerButton}
      >
        <Ionicons name="desktop-outline" size={16} color={ghColors.accent} />
      </TouchableOpacity>
    </View>
  )

  const wide = layout.mode === "three-pane"
  const showWorkspace = wide || layout.activePane === "workspace"
  const studio = studioPaneDescriptor(layout, workspace, focus !== null)
  const openStudioFile = daemonUrl && liveRepo
    ? (path: string) => {
        const target = liveRepo
        setStudioFocus(current => focusStudioFile(current, daemonUrl, target, path))
        setWorkspace("studio")
        void touchActivity()
        setLayout(current => selectPane(current, "workspace"))
      }
    : undefined
  const filesLeaf = (
    <FilesLeaf
      key={JSON.stringify([daemonUrl, liveRepo, displayRepo, discovery.phase])}
      displayRepo={displayRepo}
      liveRepo={liveRepo}
      daemonUrl={daemonUrl}
      discoveryPhase={discovery.daemonUrl === daemonUrl ? discovery.phase : "idle"}
      discoveryStatus={discovery.daemonUrl === daemonUrl ? discovery.status : undefined}
      onRetry={retryDiscovery}
      onFileFocus={openStudioFile}
      testID="files-leaf"
    />
  )
  const workspaceLeaf = (
    <View style={s.workspaceColumn}>
      {showWorkspace && <View style={s.workspaceSwitcher} testID="workspace-switcher">
        {workspaceNames.map((name) => (
          <TouchableOpacity
            key={name}
            testID={`workspace-${name}`}
            accessibilityRole="button"
            onPress={() => { setWorkspace(name); void touchActivity() }}
            style={[s.workspaceButton, workspace === name && s.workspaceButtonActive]}
          >
            <Badge label={t(`cockpit.workspace.${name}`)} tone={workspace === name ? "accent" : "muted"} />
          </TouchableOpacity>
        ))}
      </View>}
      {showWorkspace && workspace !== "studio" &&
        <WorkspaceLeaf workspace={workspace} daemonUrl={daemonUrl} repos={repos} directory={directory} testID="workspace-leaf" />}
      {studio.mounted && (
        <View style={studio.visible ? s.workspaceColumn : s.hidden} accessibilityElementsHidden={!studio.visible}
          importantForAccessibility={studio.visible ? "auto" : "no-hide-descendants"}>
          <StudioLeaf
            live={Boolean(daemonUrl && liveRepo)}
            focus={focus}
            repos={repos}
            sessionId={selectedSession?.id}
            directory={directory}
            onBrowse={() => setLayout(current => selectPane(current, "files"))}
            onOpenPath={openStudioFile}
          />
        </View>
      )}
    </View>
  )
  const opencodeLeaf = (
    <OpenCodePane
      sessionId={selectedSession?.id}
      directory={directory}
      embedded
      onSelectSession={(session) => setSessionId(session.id)}
      testID="opencode-leaf"
    />
  )

  return (
    <View style={s.root} testID={testID ?? "cockpit-view"}>
      <View style={[s.topBar, hideNativeHeader && { paddingTop: insets.top }]}>
        <PaneHeader
          title={t("cockpit.title")}
          subtitle={repo || undefined}
          right={headerRight}
          testID="cockpit-header"
        />
      </View>
      <TelemetryStrip daemonUrl={daemonUrl} testID="telemetry-strip" />
      <View style={s.phone} testID={wide ? "cockpit-three-pane" : "cockpit-phone"}>
        {!wide && (
          <View style={s.paneSwitcher} testID="pane-switcher">
            {(["files", "workspace", "opencode"] as const).map((pane) => {
              const active = layout.activePane === pane
              return (
                <TouchableOpacity
                  key={pane}
                  testID={`pane-tab-${pane}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={t(`cockpit.panes.${pane}`)}
                  onPress={() => { setLayout((current) => selectPane(current, pane)); void touchActivity() }}
                  style={[s.paneTab, active && s.paneTabActive]}
                >
                  <Text numberOfLines={1} style={[s.paneTabLabel, active && s.paneTabLabelActive]}>
                    {t(`cockpit.panes.${pane}`)}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
        )}
        <View style={wide ? s.threePane : s.phoneBody}>
          {(wide || layout.activePane === "files") &&
            <View style={wide ? [s.pane, { flex: paneFlex("files") }] : s.phoneBody}>{filesLeaf}</View>}
          <View style={wide ? [s.pane, { flex: paneFlex("workspace") }] : showWorkspace ? s.phoneBody : s.hidden}
            accessibilityElementsHidden={!showWorkspace}
            importantForAccessibility={showWorkspace ? "auto" : "no-hide-descendants"}>
            {workspaceLeaf}
          </View>
          {(wide || layout.activePane === "opencode") &&
            <View key={layout.mode} style={wide ? [s.pane, { flex: paneFlex("opencode") }] : s.phoneBody}>{opencodeLeaf}</View>}
        </View>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: ghColors.bg },
  topBar: { backgroundColor: ghColors.panel },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerButton: { paddingHorizontal: 4, paddingVertical: 2 },
  headerSession: { maxWidth: 132 },
  threePane: { flex: 1, flexDirection: "row", minHeight: 0 },
  pane: { minWidth: 0, minHeight: 0, borderRightWidth: 1, borderRightColor: ghColors.border },
  workspaceColumn: { flex: 1, minHeight: 0 },
  workspaceSwitcher: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 4 },
  workspaceButton: { paddingHorizontal: 2 },
  workspaceButtonActive: { opacity: 1 },
  phone: { flex: 1, minHeight: 0 },
  paneSwitcher: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: ghColors.border },
  paneTab: { flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, paddingVertical: 7 },
  paneTabActive: { backgroundColor: ghColors.elevated, borderBottomWidth: 2, borderBottomColor: ghColors.accent },
  paneTabLabel: { fontFamily: typography.sans, fontSize: typography.paneTitle, color: ghColors.muted },
  paneTabLabelActive: { color: ghColors.text, fontWeight: "600" },
  phoneBody: { flex: 1, minHeight: 0 },
  hidden: { display: "none" },
})
