import { useEffect, useMemo, useRef, useState } from "react"
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useTranslation } from "react-i18next"
import { useSessions } from "../../stores/sessions"
import type { Message, Part } from "../../lib/sdk"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import { daemonFetch } from "../../lib/cockpit/daemon-client"
import { PaneHeader } from "./PaneHeader"
import { Badge } from "./Badge"
import {
  absoluteAddress,
  contextSnapshot,
  dataUrlText,
  displayAddress,
  formatBytes,
  formatTokenCount,
  isTextMime,
  withTokenCounts,
  type ContextEntry,
} from "../../lib/cockpit/context-ledger"
import {
  deriveContextEntries,
  fetchDaemonRepos,
  fetchTextFile,
  repoForDirectory,
  toRepoRelativePath,
} from "../../lib/cockpit/context-source"
import { createExactTokenCounter } from "../../lib/cockpit/context-tokenize"
import { capabilitiesFromPayload, capabilitiesUrl, type DaemonCapabilities } from "../../lib/cockpit/daemon"
import { filesRepoForSession } from "../../lib/cockpit/files"
import type { StudioRepo } from "../../lib/cockpit/studio"
import { useDaemonUrl } from "../../lib/cockpit/use-daemon-url"

function groupEntries(entries: ContextEntry[]): { folders: ContextEntry[]; files: ContextEntry[] } {
  return {
    folders: entries.filter((entry) => entry.kind === "folder"),
    files: entries.filter((entry) => entry.kind === "file"),
  }
}

function sourceTone(source: ContextEntry["source"]): "accent" | "green" | "amber" | "muted" {
  if (source === "prompt") return "green"
  if (source === "tool" || source === "studio") return "accent"
  if (source === "instruction" || source === "config") return "amber"
  return "muted"
}

export function ContextLeaf({
  sessionId,
  directory,
  daemonUrl,
  onOpenFile,
  data,
  selectable = false,
  excluded,
  onToggle,
  onPreview,
  title,
}: {
  sessionId?: string
  directory?: string
  daemonUrl?: string
  onOpenFile?: (path: string) => void
  data?: { messages: Message[]; parts: Record<string, Part[]> }
  selectable?: boolean
  excluded?: ReadonlySet<string>
  onToggle?: (entry: ContextEntry) => void
  onPreview?: (entry: ContextEntry) => void
  title?: string
}) {
  const { t } = useTranslation()
  const storeMessages = useSessions((state) => state.messages)
  const storeParts = useSessions((state) => state.parts)
  const currentSession = useSessions((state) => state.currentSession)
  const messages = data?.messages ?? storeMessages
  const parts = data?.parts ?? storeParts
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [capabilities, setCapabilities] = useState<DaemonCapabilities | null>(null)
  const [repos, setRepos] = useState<StudioRepo[]>([])
  const [tokenized, setTokenized] = useState<Record<string, ContextEntry>>({})
  const attempted = useRef(new Set<string>())

  const activeSessionId = sessionId ?? currentSession?.id
  const activeDirectory = directory ?? currentSession?.directory
  // Studio only knows its daemon URL once a file has focus; the connection
  // already derives the same proxy, so the ledger can still resolve absolute
  // addresses before a file is opened.
  const fallbackDaemonUrl = useDaemonUrl()
  const contextDaemonUrl = daemonUrl || fallbackDaemonUrl
  const model = useMemo(() => {
    if (currentSession?.model) return `${currentSession.model.providerID}/${currentSession.model.modelID}`
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]
      if (message?.model) return `${message.model.providerID}/${message.model.modelID}`
      if (message?.modelID && message?.providerID) return `${message.providerID}/${message.modelID}`
    }
    return ""
  }, [currentSession?.model, messages])

  const snapshot = useMemo(() => {
    const scopedMessages: Message[] = activeSessionId ? messages.filter((message) => message.sessionID === activeSessionId) : messages
    const scopedParts: Record<string, Part[]> = {}
    for (const message of scopedMessages) scopedParts[message.id] = parts[message.id] || []
    const repo = repoForDirectory(activeDirectory, repos)
    const entries = deriveContextEntries({
      sessionId: activeSessionId,
      directory: activeDirectory,
      messages: scopedMessages,
      parts: scopedParts,
      repoRoot: repo?.root,
    })
    return contextSnapshot(activeSessionId, entries, false)
  }, [activeSessionId, activeDirectory, messages, parts, repos])

  const tokenCounter = useMemo(() => createExactTokenCounter({
    daemonUrl: contextDaemonUrl,
    canTokenize: () => capabilities?.tokenize === true,
    model: () => model,
    fetch: (url, init) => daemonFetch(url, init).then(({ response }) => response),
  }), [contextDaemonUrl, capabilities?.tokenize, model])

  const visibleEntries = useMemo(
    () => withTokenCounts(snapshot.entries, tokenized),
    [snapshot.entries, tokenized],
  )

  useEffect(() => {
    // expand top-level folders by default
    setExpanded((current) => {
      let changed = false
      const next = { ...current }
      for (const entry of visibleEntries) {
        if (entry.kind === "folder" && !(entry.path in next)) {
          next[entry.path] = entry.parentPath === "" || entry.parentPath === "/"
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [visibleEntries])

  const visible = useMemo(() => {
    const out: ContextEntry[] = []
    for (const entry of visibleEntries) {
      if (entry.kind === "folder") {
        if (entry.parentPath && !expanded[entry.parentPath]) continue
        out.push(entry)
        continue
      }
      if (entry.parentPath && !expanded[entry.parentPath]) continue
      out.push(entry)
    }
    return out
  }, [visibleEntries, expanded])

  useEffect(() => {
    if (!contextDaemonUrl) return
    let cancelled = false
    void daemonFetch(capabilitiesUrl(contextDaemonUrl)).then(async ({ response }) => {
      if (!response.ok || cancelled) return
      const payload = await response.json().catch(() => null)
      if (!cancelled) setCapabilities(capabilitiesFromPayload(payload))
    }).catch(() => undefined)
    void fetchDaemonRepos(contextDaemonUrl).then((next) => {
      if (!cancelled) setRepos(next)
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [contextDaemonUrl])

  useEffect(() => {
    setTokenized({})
    attempted.current.clear()
  }, [activeSessionId])

  useEffect(() => {
    if (!contextDaemonUrl || !capabilities?.tokenize || !model) return
    let cancelled = false
    void (async () => {
      const files = snapshot.entries.filter((entry) => entry.kind === "file" && entry.tokenBasis !== "exact" && !attempted.current.has(entry.id))
      for (const entry of files) {
        if (cancelled) return
        attempted.current.add(entry.id)
        let content: string | undefined
        if (entry.url?.startsWith("data:") && isTextMime(entry.mime)) {
          content = dataUrlText(entry.url)
        } else if (entry.url && !entry.url.startsWith("data:")) {
          try {
            const { response } = await daemonFetch(entry.url)
            if (response.ok && isTextMime(entry.mime)) content = await response.text()
          } catch { content = undefined }
        } else {
          const address = absoluteAddress(entry)
          const target = address ? repoForDirectory(address, repos) : undefined
          const repoId = target?.id ?? filesRepoForSession(activeDirectory, repos)
          const relative = address ? toRepoRelativePath(address, target) : entry.path
          if (repoId && relative) {
            const file = await fetchTextFile(contextDaemonUrl, repoId, relative)
            content = file?.content
          }
        }
        if (content === undefined) continue
        const result = await tokenCounter.count(entry, content)
        if (cancelled) return
        if (result.result.ok) {
          setTokenized((current) => ({ ...current, [entry.id]: result.entry }))
        }
      }
    })()
    return () => { cancelled = true }
  }, [activeDirectory, capabilities?.tokenize, contextDaemonUrl, model, repos, snapshot.entries, tokenCounter])

  const totals = contextSnapshot(activeSessionId, visibleEntries, false).totals

  return (
    <View style={s.root} testID="context-leaf">
      <PaneHeader
        title={title ?? t("cockpit.studio.context.title")}
        subtitle={activeSessionId ? activeSessionId.slice(0, 8) : t("cockpit.studio.context.noSession")}
        right={<Badge label={t("cockpit.studio.context.observed", { count: totals.observed })} tone="accent" />}
        testID="context-header"
      />
      <View style={s.summary} testID="context-summary">
        <Badge label={t("cockpit.studio.context.files", { count: totals.files })} tone="muted" />
        <Badge label={t("cockpit.studio.context.folders", { count: totals.folders })} tone="muted" />
        <Badge label={t("cockpit.studio.context.bytes", { value: formatBytes(totals.bytes) })} tone="muted" />
        <Badge
          label={t("cockpit.studio.context.tokens", { value: totals.tokenizedFiles > 0 ? String(totals.exactTokens) : "—" })}
          tone={totals.tokenizedFiles > 0 ? "green" : "amber"}
        />
      </View>
      <View style={s.notice}>
        <Text style={s.noticeText}>{t("cockpit.studio.context.notice")}</Text>
      </View>
      {!activeSessionId && !messages.length ? (
        <View style={s.center}>
          <ActivityIndicator size="small" color={ghColors.accent} />
          <Text style={s.muted}>{t("cockpit.studio.context.loading")}</Text>
        </View>
      ) : (
        <ScrollView style={s.list} contentContainerStyle={s.listContent}>
          {visible.length === 0 ? (
            <Text style={s.muted}>{t("cockpit.studio.context.empty")}</Text>
          ) : visible.map((entry) => {
            const depth = entry.path === "/" ? 0 : entry.path.split("/").filter(Boolean).length - (entry.kind === "folder" ? 1 : 1)
            const indent = Math.max(0, depth) * 12
            if (entry.kind === "folder") {
              const open = expanded[entry.path] ?? false
              return (
                <Pressable key={entry.id} style={[s.row, { paddingLeft: 10 + indent }]} onPress={() => setExpanded((c) => ({ ...c, [entry.path]: !open }))}>
                  <Text style={s.folderIcon}>{open ? "▾" : "▸"}</Text>
                  <Text style={s.folderName} numberOfLines={1}>{entry.name || entry.path}</Text>
                  <Badge label={entry.source} tone={sourceTone(entry.source)} />
                </Pressable>
              )
            }
            const address = displayAddress(entry)
            const isExcluded = excluded?.has(address) ?? false
            return (
              <Pressable
                key={entry.id}
                style={[s.row, isExcluded && s.rowExcluded, { paddingLeft: 24 + indent }]}
                onPress={() => {
                  if (onPreview) {
                    onPreview(entry)
                    return
                  }
                  if (!selectable) onOpenFile?.(entry.path)
                }}
              >
                {selectable ? (
                  <Pressable
                    onPress={() => onToggle?.(entry)}
                    hitSlop={10}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: !isExcluded }}
                    testID={`context-toggle-${entry.id}`}
                  >
                    <Text style={s.fileIcon}>{isExcluded ? "☐" : "☑"}</Text>
                  </Pressable>
                ) : (
                  <Text style={s.fileIcon}>·</Text>
                )}
                <View style={s.fileMain}>
                  <Text style={s.fileName} numberOfLines={1}>{entry.name}</Text>
                  <Text style={s.fileMeta} numberOfLines={1}>
                    {address} · {entry.confidence} · {formatBytes(entry.sizeBytes)} · {formatTokenCount(entry)}
                    {entry.tokenBasis === "exact" ? ` tok · ${entry.tokenizer ?? "daemon"}` : ` (${t("cockpit.studio.context.exactUnavailable")})`}
                  </Text>
                </View>
                <Badge
                  label={isExcluded ? t("cockpit.studio.context.excluded") : entry.source}
                  tone={isExcluded ? "amber" : sourceTone(entry.source)}
                />
              </Pressable>
            )
          })}
        </ScrollView>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, minHeight: 0, backgroundColor: ghColors.bg },
  summary: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: ghColors.border, backgroundColor: ghColors.panel },
  notice: { paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: ghColors.border },
  noticeText: { color: ghColors.muted, fontFamily: typography.sans, fontSize: 10 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  list: { flex: 1 },
  listContent: { paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: ghColors.border + "55" },
  rowExcluded: { opacity: 0.55 },
  folderIcon: { width: 12, color: ghColors.muted, fontFamily: typography.mono, fontSize: 12 },
  folderName: { flex: 1, color: ghColors.text, fontFamily: typography.mono, fontSize: 11 },
  fileIcon: { width: 12, color: ghColors.accent, fontFamily: typography.mono, fontSize: 14 },
  fileMain: { flex: 1, minWidth: 0 },
  fileName: { color: ghColors.text, fontFamily: typography.sans, fontSize: 12, fontWeight: "600" },
  fileMeta: { color: ghColors.muted, fontFamily: typography.mono, fontSize: 10, marginTop: 2 },
  muted: { color: ghColors.muted, fontFamily: typography.sans, fontSize: 12 },
})
