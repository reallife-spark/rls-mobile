import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import * as Clipboard from "expo-clipboard"
import { useTranslation } from "react-i18next"
import { useConnections } from "../../stores/connections"
import { useGraphStyle } from "../../stores/graph-style"
import { useDaemonUrl } from "../../lib/cockpit/use-daemon-url"
import { capabilitiesFromPayload, capabilitiesUrl } from "../../lib/cockpit/daemon"
import { daemonFetch } from "../../lib/cockpit/daemon-client"
import {
  CAMERA_DEFAULT,
  MAX_3D_NODES,
  MAX_PHYSICS_NODES,
  buildGraphModel,
  clusterGraph,
  fitGraphCamera,
  graphFromPayload,
  graphRelationships,
  graphUrl,
  mockGraphForFiles,
  type GraphCamera,
  type GraphData,
} from "../../lib/cockpit/graph"
import {
  clampZoom,
  formatZoom,
  resolveGraphStyle,
  resolveStarmapStyle,
  starmapColor,
  type GraphMode,
} from "../../lib/cockpit/graph-style"
import { useDaemonDiscovery } from "../../lib/cockpit/use-daemon-discovery"
import { resolveStudioRepo } from "../../lib/cockpit/studio"
import { nameOf } from "../../lib/path-utils"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import { GraphCanvas } from "./GraphCanvas"
import { GraphStyleSheet } from "./GraphStyleSheet"

const LEGEND_GROUPS = ["md", "ts", "go", "py", "other"] as const
const noRepos: { id: string; root: string }[] = []

/** The Graph tab. Owns repo selection, daemon fetch, camera and appearance;
 *  the canvas stays a pure renderer/gesture surface. */
export function GraphScreen() {
  const { t } = useTranslation()
  const colorScheme = useColorScheme()
  const isDark = colorScheme === "dark"
  const daemonUrl = useDaemonUrl()
  const currentProject = useConnections((state) => state.currentProject)
  const { discovery, retry } = useDaemonDiscovery(daemonUrl)
  const config = useGraphStyle((state) => state.config)
  const setGraphStyle = useGraphStyle((state) => state.setGraph)
  const setStarmapStyle = useGraphStyle((state) => state.setStarmap)
  const resetScope = useGraphStyle((state) => state.resetScope)

  const repos = discovery.phase === "live" && discovery.daemonUrl === daemonUrl ? discovery.repos : noRepos
  const [repoChoice, setRepoChoice] = useState<string | null>(null)
  const fallbackRepo = useMemo(() => {
    const directory = currentProject?.path?.absolute
    return resolveStudioRepo(directory, repos)?.id ?? (repos[0]?.id ?? (nameOf(directory ?? "") || "home"))
  }, [currentProject, repos])
  const repo = repoChoice && (!repos.length || repos.some((candidate) => candidate.id === repoChoice))
    ? repoChoice
    : fallbackRepo
  const repoIds = useMemo(
    () => Array.from(new Set([repo, ...repos.map((candidate) => candidate.id)])),
    [repo, repos],
  )

  const [graph, setGraph] = useState<GraphData>(() => mockGraphForFiles(repo))
  const [fromDaemon, setFromDaemon] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [camera, setCamera] = useState<GraphCamera>({ ...CAMERA_DEFAULT })
  const [canvas, setCanvas] = useState({ width: 0, height: 0 })
  const [styleOpen, setStyleOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const style = resolveGraphStyle(config, repo)
  const starmap = resolveStarmapStyle(config, repo)
  // 3D simulates physics on every node, so above the cap the render model
  // collapses link communities into cluster nodes instead of dropping nodes.
  const clustered = useMemo(() => clusterGraph(graph, MAX_3D_NODES), [graph])
  const displayGraph = style.mode === "3d" ? clustered.graph : graph
  const model = useMemo(() => buildGraphModel(displayGraph), [displayGraph])

  useEffect(() => {
    setGraph(mockGraphForFiles(repo))
    setFromDaemon(false)
    setSelectedPath(null)
    if (!daemonUrl) return
    let cancelled = false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    setLoading(true)
    void (async () => {
      try {
        const { response: probe } = await daemonFetch(capabilitiesUrl(daemonUrl), { signal: controller.signal })
        if (!probe.ok || cancelled) return
        if (!capabilitiesFromPayload(await probe.json()).graph) return
        const { response } = await daemonFetch(graphUrl(daemonUrl, repo), { signal: controller.signal })
        if (!response.ok || cancelled) return
        const parsed = graphFromPayload(await response.json())
        if (cancelled || !parsed.nodes.length) return
        setGraph(parsed)
        setFromDaemon(true)
      } catch {
        // A stopped or slow daemon keeps the explicitly labelled mock graph.
      } finally {
        clearTimeout(timer)
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [daemonUrl, refreshKey, repo])

  useEffect(() => {
    if (!canvas.width || !canvas.height) return
    setCamera(fitGraphCamera(model.nodes, canvas.width, canvas.height, style.mode, starmap.layout))
  }, [canvas.height, canvas.width, model, starmap.layout, style.mode])

  const relationships = selectedPath ? graphRelationships(graph, selectedPath) : { outgoing: [], backlinks: [] }
  const selectedNode = selectedPath ? graph.nodes.find((node) => node.path === selectedPath) : undefined
  const cappedCount =
    style.mode === "2d" && starmap.layout === "physics" && graph.nodes.length > MAX_PHYSICS_NODES
      ? MAX_PHYSICS_NODES
      : null
  const clusterNote = clustered.clustered && style.mode === "3d"
    ? t("cockpit.graph.clustered", { nodes: displayGraph.nodes.length, total: graph.nodes.length })
    : null

  const setMode = (mode: GraphMode) => {
    void setGraphStyle({ mode }, repo)
  }

  const selectRepo = (id: string) => {
    setRepoChoice(id)
    setSelectedPath(null)
  }

  const copyPath = useCallback(async () => {
    if (!selectedPath) return
    try {
      await Clipboard.setStringAsync(selectedPath)
      setCopied(true)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard unavailable; leave the label unchanged.
    }
  }, [selectedPath])

  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current)
  }, [])

  const zoom = (factor: number) => {
    setCamera((current) => ({ ...current, zoom: clampZoom(current.zoom * factor) }))
  }

  const recenter = () => {
    if (!canvas.width || !canvas.height) return
    setCamera(fitGraphCamera(model.nodes, canvas.width, canvas.height, style.mode, starmap.layout))
  }

  return (
    <View style={s.root} testID="graph-screen">
      <View style={s.repoRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.repoScroll} contentContainerStyle={s.repoContent}>
          {(repos.length ? repoIds : [repo]).map((id) => {
            const active = id === repo
            return (
              <TouchableOpacity
                key={id}
                onPress={() => selectRepo(id)}
                style={[s.repoChip, isDark && s.repoChipDark, active && s.repoChipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`graph-repo-${id}`}
              >
                <Ionicons name="git-branch-outline" size={12} color={active ? ghColors.accent : ghColors.muted} />
                <Text style={[s.repoText, isDark && s.metaDark, active && s.repoTextActive]} numberOfLines={1}>
                  {id}
                </Text>
              </TouchableOpacity>
            )
          })}
          {discovery.phase === "failed" && daemonUrl ? (
            <TouchableOpacity style={s.retry} onPress={retry} accessibilityRole="button" testID="graph-retry">
              <Ionicons name="refresh-outline" size={12} color={ghColors.amber} />
              <Text style={s.retryText}>{t("common.retry")}</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
        <View style={[s.badge, fromDaemon ? s.badgeLive : s.badgeMock]}>
          <Text style={[s.badgeText, fromDaemon ? s.badgeTextLive : s.badgeTextMock]}>
            {fromDaemon ? t("cockpit.graph.daemon") : t("cockpit.graph.offline")}
          </Text>
        </View>
      </View>

      <View style={s.statsRow}>
        <Text style={[s.stats, isDark && s.metaDark]} testID="graph-stats">
          {t("cockpit.graph.stats", { nodes: graph.nodes.length, edges: graph.links.length })}
        </Text>
        {cappedCount ? (
          <Text style={s.capped}>{t("cockpit.graph.capped", { count: cappedCount })}</Text>
        ) : null}
        {clusterNote ? <Text style={s.capped} testID="graph-cluster-note">{clusterNote}</Text> : null}
        {loading ? <ActivityIndicator size="small" color={ghColors.muted} /> : null}
        <TouchableOpacity
          style={[s.control, isDark && s.controlDark]}
          onPress={() => setRefreshKey((value) => value + 1)}
          accessibilityRole="button"
          accessibilityLabel={t("cockpit.graph.refresh")}
          testID="graph-refresh"
        >
          <Ionicons name="refresh-outline" size={14} color={ghColors.muted} />
        </TouchableOpacity>
      </View>

      <View style={s.controls}>
        <TouchableOpacity style={[s.control, isDark && s.controlDark]} onPress={() => zoom(1 / 1.18)} accessibilityRole="button" accessibilityLabel={t("cockpit.graph.zoomOut")} testID="graph-zoom-out">
          <Ionicons name="remove" size={16} color={ghColors.text} />
        </TouchableOpacity>
        <Text style={s.zoomText}>{formatZoom(camera.zoom)}</Text>
        <TouchableOpacity style={[s.control, isDark && s.controlDark]} onPress={() => zoom(1.18)} accessibilityRole="button" accessibilityLabel={t("cockpit.graph.zoomIn")} testID="graph-zoom-in">
          <Ionicons name="add" size={16} color={ghColors.text} />
        </TouchableOpacity>
        <View style={s.divider} />
        <TouchableOpacity
          style={[s.control, isDark && s.controlDark, style.isolate && s.controlActive]}
          onPress={() => void setGraphStyle({ isolate: !style.isolate }, repo)}
          accessibilityRole="button"
          accessibilityState={{ selected: style.isolate }}
          accessibilityLabel={t("cockpit.graph.isolate")}
          testID="graph-isolate-button"
        >
          <Ionicons name="funnel-outline" size={14} color={style.isolate ? ghColors.accent : ghColors.muted} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.control, isDark && s.controlDark, style.mode === "3d" && s.controlActive]}
          onPress={() => setMode(style.mode === "3d" ? "2d" : "3d")}
          accessibilityRole="button"
          accessibilityLabel={style.mode === "3d" ? t("cockpit.graph.modeStarmap") : t("cockpit.graph.mode3d")}
          testID="graph-mode-toggle"
        >
          <Text style={[s.controlText, isDark && s.metaDark]}>{style.mode === "3d" ? "3D" : "2D"}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.control, isDark && s.controlDark]} onPress={recenter} accessibilityRole="button" accessibilityLabel={t("cockpit.graph.recenter")} testID="graph-recenter">
          <Ionicons name="scan-outline" size={14} color={ghColors.muted} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.control, isDark && s.controlDark, s.styleButton]}
          onPress={() => setStyleOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t("cockpit.graph.style")}
          testID="graph-style-button"
        >
          <Ionicons name="options-outline" size={14} color={ghColors.accent} />
          <Text style={[s.controlText, isDark && s.metaDark]}>{t("cockpit.graph.style")}</Text>
        </TouchableOpacity>
      </View>

      <View
        style={s.canvasWrap}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout
          if (width !== canvas.width || height !== canvas.height) setCanvas({ width, height })
        }}
      >
        {canvas.width > 1 && canvas.height > 1 ? (
          <GraphCanvas
            model={model}
            style={style}
            starmap={starmap}
            camera={camera}
            selectedPath={selectedPath}
            width={canvas.width}
            height={canvas.height}
            onCameraChange={setCamera}
            onSelect={setSelectedPath}
          />
        ) : null}

        <View style={[s.legend, isDark && s.legendDark]} pointerEvents="none">
          {LEGEND_GROUPS.map((group) => (
            <View key={group} style={s.legendItem}>
              <View style={[s.legendDot, { backgroundColor: starmapColor(starmap.palette, group).core }]} />
              <Text style={s.legendText}>{group}</Text>
            </View>
          ))}
        </View>

        {!graph.nodes.length ? (
          <View style={s.emptyOverlay} pointerEvents="none">
            <Ionicons name="git-network-outline" size={42} color={ghColors.muted} />
            <Text style={s.emptyText}>{t("cockpit.graph.noData")}</Text>
          </View>
        ) : null}

        {selectedNode ? (
          <View style={[s.inspector, isDark && s.inspectorDark]} testID="graph-inspector">
            <View style={s.inspectorHeader}>
              <View style={s.inspectorTitleRow}>
                <View style={[s.legendDot, { backgroundColor: starmapColor(starmap.palette, selectedNode.group).core }]} />
                <Text style={[s.inspectorTitle, isDark && s.textDark]} numberOfLines={1}>
                  {selectedNode.label}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedPath(null)} hitSlop={8} accessibilityLabel={t("common.close")}>
                <Ionicons name="close" size={16} color={ghColors.muted} />
              </TouchableOpacity>
            </View>
            <Text style={s.inspectorPath} numberOfLines={1}>
              {selectedNode.path}
            </Text>
            <View style={s.inspectorMeta}>
              <Text style={s.inspectorMetaText}>
                {t("cockpit.graph.outgoing")}: {relationships.outgoing.length}
              </Text>
              <Text style={s.inspectorMetaText}>
                {t("cockpit.graph.backlinks")}: {relationships.backlinks.length}
              </Text>
              <TouchableOpacity onPress={() => void copyPath()} style={s.copyButton} accessibilityRole="button">
                <Ionicons name={copied ? "checkmark" : "copy-outline"} size={12} color={ghColors.accent} />
                <Text style={s.copyText}>{copied ? t("cockpit.graph.copied") : t("cockpit.graph.copyPath")}</Text>
              </TouchableOpacity>
            </View>
            {relationships.outgoing.length > 0 || relationships.backlinks.length > 0 ? (
              <ScrollView style={s.inspectorLinksScroll} nestedScrollEnabled>
                {relationships.outgoing.map((node) => (
                  <Text key={`out-${node.path}`} style={s.inspectorLink} numberOfLines={1}>
                    → {node.label}
                  </Text>
                ))}
                {relationships.backlinks.map((node) => (
                  <Text key={`in-${node.path}`} style={s.inspectorLink} numberOfLines={1}>
                    ← {node.label}
                  </Text>
                ))}
              </ScrollView>
            ) : null}
          </View>
        ) : null}

        <View style={s.hint} pointerEvents="none">
          <Text style={s.hintText}>{t("cockpit.graph.hint")}</Text>
        </View>
      </View>

      <GraphStyleSheet
        visible={styleOpen}
        repo={repo}
        config={config}
        onClose={() => setStyleOpen(false)}
        onSetGraph={(patch, scope) => void setGraphStyle(patch, scope)}
        onSetStarmap={(patch, scope) => void setStarmapStyle(patch, scope)}
        onResetScope={(scope) => void resetScope(scope)}
      />
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: ghColors.bg },
  repoRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 6, gap: 6 },
  repoScroll: { flex: 1 },
  repoContent: { gap: 6, alignItems: "center", paddingRight: 4 },
  repoChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#30363d",
    backgroundColor: "#161b22",
  },
  repoChipDark: { borderColor: ghColors.border, backgroundColor: ghColors.panel },
  repoChipActive: { borderColor: ghColors.accent, backgroundColor: "rgba(88,166,255,0.12)" },
  repoText: { maxWidth: 140, fontFamily: typography.mono, fontSize: 10, color: "#8b949e" },
  repoTextActive: { color: ghColors.accent },
  retry: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 4 },
  retryText: { fontFamily: typography.mono, fontSize: 10, color: ghColors.amber },
  badge: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, borderWidth: 1 },
  badgeLive: { borderColor: "rgba(63,185,80,0.5)", backgroundColor: "rgba(63,185,80,0.12)" },
  badgeMock: { borderColor: ghColors.border, backgroundColor: ghColors.elevated },
  badgeText: { fontFamily: typography.mono, fontSize: 9 },
  badgeTextLive: { color: ghColors.green },
  badgeTextMock: { color: ghColors.muted },
  statsRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingTop: 4 },
  stats: { flex: 1, fontFamily: typography.mono, fontSize: 10, color: ghColors.muted },
  capped: { fontFamily: typography.mono, fontSize: 9, color: ghColors.amber },
  controls: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, paddingHorizontal: 8, paddingVertical: 6 },
  control: {
    minWidth: 30,
    height: 30,
    paddingHorizontal: 7,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#30363d",
    backgroundColor: "#161b22",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  controlDark: { borderColor: ghColors.border, backgroundColor: ghColors.panel },
  controlActive: { borderColor: ghColors.accent, backgroundColor: "rgba(88,166,255,0.12)" },
  controlText: { fontFamily: typography.mono, fontSize: 10, color: ghColors.muted },
  zoomText: { minWidth: 38, textAlign: "center", fontFamily: typography.mono, fontSize: 10, color: ghColors.accent },
  divider: { width: 1, height: 18, backgroundColor: ghColors.border, marginHorizontal: 2 },
  styleButton: { paddingHorizontal: 9 },
  canvasWrap: { flex: 1, minHeight: 0 },
  legend: {
    position: "absolute",
    left: 8,
    bottom: 8,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "rgba(48,54,61,0.8)",
    backgroundColor: "rgba(13,17,23,0.82)",
  },
  legendDark: { borderColor: ghColors.border, backgroundColor: "rgba(13,17,23,0.82)" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { fontFamily: typography.mono, fontSize: 9, color: ghColors.muted },
  emptyOverlay: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", gap: 8 },
  emptyText: { fontFamily: typography.sans, fontSize: 13, color: ghColors.muted },
  inspector: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 38,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#30363d",
    backgroundColor: "rgba(22,27,34,0.96)",
  },
  inspectorDark: { borderColor: ghColors.border, backgroundColor: "rgba(22,27,34,0.96)" },
  inspectorHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  inspectorTitleRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  inspectorTitle: { flexShrink: 1, fontFamily: typography.sans, fontSize: 13, fontWeight: "600", color: "#c9d1d9" },
  inspectorPath: { marginTop: 2, fontFamily: typography.mono, fontSize: 9, color: ghColors.muted },
  inspectorMeta: { marginTop: 6, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 },
  inspectorMetaText: { fontFamily: typography.mono, fontSize: 9, color: ghColors.muted },
  inspectorLinksScroll: { marginTop: 5, maxHeight: 84 },
  inspectorLink: { fontFamily: typography.mono, fontSize: 9, color: ghColors.text },
  copyButton: { flexDirection: "row", alignItems: "center", gap: 3, marginLeft: "auto" },
  copyText: { fontFamily: typography.mono, fontSize: 9, color: ghColors.accent },
  hint: { position: "absolute", right: 8, top: 8, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 4, backgroundColor: "rgba(13,17,23,0.72)" },
  hintText: { fontFamily: typography.mono, fontSize: 8, color: ghColors.muted },
  textDark: { color: ghColors.text },
  metaDark: { color: ghColors.muted },
})
