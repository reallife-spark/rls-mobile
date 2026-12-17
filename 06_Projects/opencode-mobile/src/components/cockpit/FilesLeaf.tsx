import { daemonFetch, daemonSocket } from "../../lib/cockpit/daemon-client"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useTranslation } from "react-i18next"
import { router, useFocusEffect } from "expo-router"
import {
  buildDirUrl,
  dirListingFromPayload,
  mergeDirectoryEntries,
  offlineFileTree,
  visibleFileEntries,
  type DirListing,
  type FileEntry,
} from "../../lib/cockpit/files"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import { Badge } from "./Badge"
import { PaneHeader } from "./PaneHeader"

interface FilesLeafProps {
  displayRepo: string
  liveRepo?: string
  daemonUrl: string
  discoveryPhase?: "idle" | "probing" | "live" | "failed"
  discoveryStatus?: number
  onRetry?: () => void
  onFileFocus?: (path: string) => void
  testID?: string
}

function websocketUrl(daemonUrl: string): string {
  return `${daemonUrl.replace(/^http:/, "ws:").replace(/^https:/, "wss:")}/ws/files`
}

/** Live repo tree for the active session's project. The daemon is the source of
 *  truth; each folder is fetched on demand so deep trees stay cheap. The offline
 *  tree is only a labelled fallback. */
export function FilesLeaf({ displayRepo, liveRepo, daemonUrl, discoveryPhase, discoveryStatus, onRetry, onFileFocus, testID }: FilesLeafProps) {
  const { t } = useTranslation()
  // Only a repo id confirmed by daemon discovery is requested. The session
  // basename is a label, never a repo id: unknown ids return 404 and would
  // replace a perfectly good offline fallback with an error banner.
  const repo = liveRepo ?? ""
  const [entries, setEntries] = useState<FileEntry[]>(() => offlineFileTree(displayRepo))
  const [fromDaemon, setFromDaemon] = useState(false)
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")
  // Latched: once the daemon says 401/403 the banner must survive the next
  // probe, or the button disappears while the user reaches for it.
  const [authRequired, setAuthRequired] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set())
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(() => new Set())
  const [failedPaths, setFailedPaths] = useState<Set<string>>(() => new Set())
  const [truncatedPaths, setTruncatedPaths] = useState<Set<string>>(() => new Set())
  const generation = useRef(0)
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded

  const fetchDir = useCallback(async (path: string, signal: AbortSignal): Promise<DirListing> => {
    // The one daemon path: session attached, timeout bounded, 401 classified.
    const { response } = await daemonFetch(buildDirUrl(daemonUrl, repo, path), { signal })
    if (!response.ok) {
      // A plain 404 means the daemon predates /dir; a JSON 404 is a missing
      // directory, which the folder row already marks as failed.
      if (response.status === 404 && !(response.headers.get("content-type") ?? "").includes("application/json")) {
        throw new Error("daemon update required")
      }
      throw new Error(`daemon ${response.status}`)
    }
    return dirListingFromPayload(await response.json())
  }, [daemonUrl, repo])

  const loadDirectory = useCallback(async (path: string, gen: number): Promise<boolean> => {
    setLoadingPaths((current) => new Set(current).add(path))
    setFailedPaths((current) => {
      if (!current.has(path)) return current
      const next = new Set(current)
      next.delete(path)
      return next
    })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const listing = await fetchDir(path, controller.signal)
      if (gen !== generation.current) return false
      setEntries((current) => mergeDirectoryEntries(current, path, listing.entries))
      setLoaded((current) => new Set(current).add(path))
      setTruncatedPaths((current) => {
        const next = new Set(current)
        if (listing.truncated) next.add(path)
        else next.delete(path)
        return next
      })
      return true
    } catch (cause) {
      if (gen !== generation.current) return false
      setFailedPaths((current) => new Set(current).add(path))
      // Surface the reason once: a silent alert icon is what made this look
      // like "files are broken" instead of a diagnosable failure.
      const message = cause instanceof Error && cause.name === "AbortError"
        ? "timeout"
        : cause instanceof Error
          ? cause.message
          : "daemon unavailable"
      setError(path ? `${path}: ${message}` : message)
      return false
    } finally {
      clearTimeout(timer)
      if (gen === generation.current) {
        setLoadingPaths((current) => {
          if (!current.has(path)) return current
          const next = new Set(current)
          next.delete(path)
          return next
        })
      }
    }
  }, [fetchDir])

  const loadRoot = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    if (!daemonUrl || !repo) {
      setEntries(offlineFileTree(displayRepo))
      setFromDaemon(false)
      setError("")
      setLoading(false)
      setRefreshing(false)
      setLoaded(new Set())
      setLoadingPaths(new Set())
      setFailedPaths(new Set())
      setTruncatedPaths(new Set())
      return
    }
    const gen = ++generation.current
    if (mode === "refresh") setRefreshing(true)
    else setLoading(true)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const listing = await fetchDir("", controller.signal)
      if (gen !== generation.current) return
      setEntries(listing.entries)
      setFromDaemon(true)
      setAuthRequired(false)
      setError("")
      setLoaded(new Set([""]))
      setLoadingPaths(new Set())
      setFailedPaths(new Set())
      setTruncatedPaths(listing.truncated ? new Set([""]) : new Set())
      // Keep already-open folders open across a refresh, parents first.
      const paths = [...expandedRef.current]
        .filter((path) => path !== "")
        .sort((a, b) => a.split("/").length - b.split("/").length)
      for (const path of paths) {
        if (gen !== generation.current) return
        await loadDirectory(path, gen)
      }
    } catch (cause) {
      if (gen !== generation.current) return
      setError(cause instanceof Error ? cause.message : "daemon unavailable")
    } finally {
      clearTimeout(timer)
      if (gen === generation.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [daemonUrl, displayRepo, fetchDir, loadDirectory, repo])

  useEffect(() => {
    const empty = new Set<string>()
    expandedRef.current = empty
    setExpanded(empty)
    setLoaded(new Set())
    setLoadingPaths(new Set())
    setFailedPaths(new Set())
    setTruncatedPaths(new Set())
    setEntries(offlineFileTree(displayRepo))
    setFromDaemon(false)
    setError("")
    void loadRoot("initial")
  }, [displayRepo, loadRoot])

  // The daemon's files websocket is loopback-only; the phone proxy rewrites the
  // Origin. A dropped watcher is non-fatal; the manual refresh still works.
  useEffect(() => {
    if (!daemonUrl || !fromDaemon) return
    let closed = false
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | null = null
    let debounce: ReturnType<typeof setTimeout> | null = null
    const scheduleRefresh = () => {
      if (debounce) clearTimeout(debounce)
      debounce = setTimeout(() => {
        if (!closed) void loadRoot("refresh")
      }, 300)
    }
    const schedule = () => {
      if (closed) return
      retry = setTimeout(connect, 3000)
    }
    const connect = () => {
      if (closed) return
      void (async () => {
        let ws: WebSocket
        try {
          // Ticket when signed in, plain when not: the caller degrades to the
          // manual refresh either way.
          ws = await daemonSocket(websocketUrl(daemonUrl))
        } catch {
          schedule()
          return
        }
        if (closed) {
          ws.close()
          return
        }
        socket = ws
        attach(ws)
      })()
    }
    const attach = (ws: WebSocket) => {
      ws.onmessage = (event) => {
        try {
          const change = JSON.parse(String(event.data)) as { type?: string; repo?: string }
          if (change.type !== "repo:changed" && change.type !== "tree:updated") return
          if (change.repo && change.repo !== repo) return
          scheduleRefresh()
        } catch {
          // Ignore malformed watcher frames; the next event can refresh.
        }
      }
      ws.onclose = () => {
        socket = null
        schedule()
      }
    }
    connect()
    return () => {
      closed = true
      if (retry) clearTimeout(retry)
      if (debounce) clearTimeout(debounce)
      socket?.close()
    }
  }, [daemonUrl, fromDaemon, loadRoot, repo])

  const visible = useMemo(() => visibleFileEntries(entries, expanded), [entries, expanded])
  // FlatList only re-renders rows when data or extraData change; the row icons
  // depend on these sets, not on the row data itself.
  const rowState = useMemo(
    () => ({ expanded, loadingPaths, failedPaths, fromDaemon }),
    [expanded, loadingPaths, failedPaths, fromDaemon],
  )
  // 401/403 from the daemon is not a broken tree, it is a missing cockpit
  // session: Files, Graph and Terminal ride that session while the OpenCode
  // pane does not, which is why the tree can fail while chat keeps working.
  useEffect(() => {
    if (discoveryStatus === 401 || discoveryStatus === 403) setAuthRequired(true)
    if (discoveryPhase === "live") setAuthRequired(false)
  }, [discoveryStatus, discoveryPhase])
  useEffect(() => {
    if (error === "daemon 401" || error === "daemon 403") setAuthRequired(true)
  }, [error])

  const failed = authRequired || error !== "" || (!fromDaemon && discoveryPhase === "failed")
  const errorLabel = error === "daemon update required" ? t("cockpit.files.daemonUpdate") : error
  const retry = () => {
    onRetry?.()
    void loadRoot("refresh")
  }
  // Without a live daemon the header refresh has to re-probe discovery too;
  // reloading the tree alone cannot recover from a missing session.
  const refresh = () => {
    if (!fromDaemon) onRetry?.()
    void loadRoot("refresh")
  }

  // Returning from the sign-in screen must re-probe on its own: the discovery
  // backoff has usually given up by the time the password is typed, and a dead
  // pane after a successful sign-in reads as "still broken".
  // Register once per focus. Depending on discoveryPhase re-ran the effect on
  // every phase change, which made failed -> retry -> probing -> failed spin
  // (observed: ~70 /api/repos probes in 18 s).
  const discoveryFailedRef = useRef(false)
  // Retry on focus when discovery failed *or* the pane is waiting for a
  // sign-in: after signing in, the probe has to run again to go live.
  discoveryFailedRef.current = discoveryPhase === "failed" || authRequired
  // Read the callback through a ref: the parent recreates it on every render,
  // and depending on it made the focus effect re-run per render, which turned
  // discovery into a probe storm.
  const onRetryRef = useRef(onRetry)
  onRetryRef.current = onRetry
  useFocusEffect(
    useCallback(() => {
      if (discoveryFailedRef.current) onRetryRef.current?.()
    }, []),
  )
  const toggle = (path: string) => {
    const isOpen = expandedRef.current.has(path)
    if (!isOpen && fromDaemon && !loaded.has(path) && !loadingPaths.has(path)) {
      void loadDirectory(path, generation.current)
    }
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      expandedRef.current = next
      return next
    })
  }

  return (
    <View style={s.leaf} testID={testID ?? "files-leaf"}>
      <PaneHeader
        title={t("cockpit.panes.files")}
        subtitle={repo || displayRepo}
        right={
          <View style={s.headerRight}>
            <Badge
              label={fromDaemon ? t("cockpit.files.live") : t("cockpit.files.offline")}
              tone={fromDaemon ? "green" : "muted"}
            />
            <TouchableOpacity
              onPress={refresh}
              disabled={!daemonUrl || loading}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("cockpit.files.refresh")}
              testID="files-refresh"
            >
              <Ionicons name="refresh-outline" size={15} color={ghColors.accent} />
            </TouchableOpacity>
          </View>
        }
      />
      {failed && (
        <View style={s.errorRow} testID="files-error">
          <Text style={s.errorText} numberOfLines={2}>
            {authRequired ? t("cockpit.files.signInRequired") : t("cockpit.files.error", { error: errorLabel || t("cockpit.files.offline") })}
          </Text>
          {authRequired ? (
            <TouchableOpacity
              onPress={() => router.push("/rls/signin")}
              accessibilityRole="button"
              testID="files-sign-in"
            >
              <Text style={s.retryText}>{t("settings.cockpit.signIn")}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={retry} accessibilityRole="button" testID="files-retry">
              <Text style={s.retryText}>{t("common.retry")}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      <FlatList
        data={visible}
        extraData={rowState}
        keyExtractor={(item) => item.path}
        renderItem={({ item }) => item.kind === "directory" ? (
          <TouchableOpacity
            style={[s.row, { paddingLeft: 10 + item.depth * 13 }]}
            onPress={() => toggle(item.path)}
            accessibilityRole="button"
            accessibilityState={{ expanded: expanded.has(item.path), busy: loadingPaths.has(item.path) }}
            testID={`files-dir-${item.path}`}
          >
            <View style={s.chevronSlot}>
              {loadingPaths.has(item.path) ? (
                <ActivityIndicator size="small" color={ghColors.muted} style={s.rowSpinner} />
              ) : (
                <Ionicons
                  name={failedPaths.has(item.path) ? "alert-circle-outline" : expanded.has(item.path) ? "chevron-down" : "chevron-forward"}
                  size={12}
                  color={failedPaths.has(item.path) ? ghColors.coral : ghColors.muted}
                />
              )}
            </View>
            <Ionicons name="folder-outline" size={14} color={ghColors.purple} />
            <Text style={[s.name, s.dir]} numberOfLines={1}>{item.name}</Text>
            {item.link ? (
              <Text style={s.link} numberOfLines={1} ellipsizeMode="middle">→ {item.link}</Text>
            ) : null}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[s.row, { paddingLeft: 10 + item.depth * 13 }]}
            onPress={() => onFileFocus?.(item.path)}
            disabled={!fromDaemon || !onFileFocus}
            accessibilityRole="button"
            accessibilityLabel={item.link ? `${item.path}, link to ${item.link}` : item.path}
            testID={`files-file-${item.path}`}
          >
            <View style={s.chevronSpacer} />
            <Ionicons name="document-text-outline" size={14} color={ghColors.muted} />
            <Text style={s.name} numberOfLines={1}>{item.name}</Text>
            {item.link ? (
              <Text style={s.link} numberOfLines={1} ellipsizeMode="middle">→ {item.link}</Text>
            ) : null}
          </TouchableOpacity>
        )}
        contentContainerStyle={s.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={ghColors.muted}
          />
        }
        ListFooterComponent={
          <>
            {loading ? (
              <View style={s.loading}>
                <ActivityIndicator size="small" color={ghColors.muted} />
                <Text style={s.loadingText}>{t("cockpit.files.loading")}</Text>
              </View>
            ) : null}
            {truncatedPaths.size > 0 ? (
              <View style={s.notice} testID="files-truncated">
                <Text style={s.noticeText}>{t("cockpit.files.truncated")}</Text>
              </View>
            ) : null}
          </>
        }
      />
    </View>
  )
}

const s = StyleSheet.create({
  leaf: { flex: 1, backgroundColor: ghColors.bg },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  list: { paddingHorizontal: 4, paddingVertical: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 30,
    paddingRight: 8,
    borderRadius: 4,
  },
  chevronSlot: { width: 12, alignItems: "center", justifyContent: "center" },
  rowSpinner: { transform: [{ scale: 0.55 }] },
  chevronSpacer: { width: 12 },
  name: { flexShrink: 1, fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.text },
  dir: { color: ghColors.accent },
  link: {
    marginLeft: "auto",
    paddingLeft: 8,
    flexShrink: 1,
    fontFamily: typography.mono,
    fontSize: typography.badge,
    color: ghColors.muted,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: ghColors.border,
    backgroundColor: ghColors.elevated,
  },
  errorText: { flex: 1, fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.coral },
  retryText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.accent },
  loading: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 10 },
  loadingText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted },
  notice: { paddingVertical: 8, paddingHorizontal: 6 },
  noticeText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted },
})
