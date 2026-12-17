import { openDaemonSocket } from "../../rls/session"
import { daemonFetch } from "../../lib/cockpit/daemon-client"
import { useLayoutEffect, useRef, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { useTranslation } from "react-i18next"
import {
  createStudioDrafts,
  createStudioWatcher,
  STUDIO_DEBOUNCE_MS,
  studioChangeUrl,
  studioFileFromPayload,
  studioFileKey,
  studioFileUrl,
  studioPreviewKind,
  studioTextFile,
  studioWriteResultFromPayload,
  type StudioBinding,
  type StudioFile,
  type StudioFocus,
  type StudioRepo,
  type StudioWatcherState,
} from "../../lib/cockpit/studio"
import { studioEditMatches, subscribeStudioFileEdits } from "../../lib/cockpit/studio-events"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import { Markdown } from "../markdown/Markdown"
import { Badge } from "./Badge"
import { PaneHeader } from "./PaneHeader"
import { ContextLeaf } from "./ContextLeaf"
import {
  studioAgentDiff, studioInitialReadDecision, studioViewDescriptor, studioWatcherDecision,
  type StudioExternalSnapshot, type StudioPendingDiff,
} from "./studio-view"

// Memory only: survive editor/cockpit remounts, but never write drafts to storage.
const drafts = createStudioDrafts()

type StudioMode = "context" | "editor"

export function StudioLeaf({ live, focus, repos, onBrowse, sessionId, directory, onOpenPath }: {
  live: boolean
  focus: StudioFocus | null
  repos: readonly StudioRepo[]
  onBrowse?: () => void
  sessionId?: string
  directory?: string
  onOpenPath?: (path: string) => void
}) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<StudioMode>("context")
  const unsupported = focus !== null && !studioTextFile(focus.path)

  // If a file is focused from Files pane, jump to editor.
  useLayoutEffect(() => {
    if (focus && !unsupported) setMode("editor")
  }, [focus?.daemonUrl, focus?.repo, focus?.path, unsupported])

  return (
    <View style={s.leaf} testID="studio-leaf">
      <View style={s.modeRow} testID="studio-mode-switcher">
        <Pressable
          testID="studio-tab-context"
          accessibilityRole="button"
          onPress={() => setMode("context")}
          style={[s.modeTab, mode === "context" && s.modeTabActive]}
        >
          <Text style={[s.modeText, mode === "context" && s.modeTextActive]}>{t("cockpit.studio.context.tab")}</Text>
        </Pressable>
        <Pressable
          testID="studio-tab-editor"
          accessibilityRole="button"
          onPress={() => setMode("editor")}
          style={[s.modeTab, mode === "editor" && s.modeTabActive]}
        >
          <Text style={[s.modeText, mode === "editor" && s.modeTextActive]}>{t("cockpit.studio.context.editorTab")}</Text>
        </Pressable>
      </View>

      {mode === "context" ? (
        <ContextLeaf sessionId={sessionId} directory={directory} daemonUrl={focus?.daemonUrl} onOpenFile={onOpenPath} />
      ) : !live || !focus || unsupported ? (
        <>
          <PaneHeader
            title={t("cockpit.workspace.studio")}
            subtitle={focus?.path}
            right={!live || unsupported ? (
              <Badge label={t(!live ? "cockpit.studio.offline" : "cockpit.studio.unsupported")} />
            ) : undefined}
          />
          {live && !unsupported && <Text style={s.note}>{t("cockpit.studio.empty")}</Text>}
          {live && !focus && onBrowse && (
            <Pressable style={s.browse} onPress={onBrowse} accessibilityRole="button" testID="studio-browse">
              <Text style={s.browseText}>{t("cockpit.studio.browse")}</Text>
            </Pressable>
          )}
        </>
      ) : (
        <BoundStudio key={studioFileKey(focus.daemonUrl, focus.repo, focus.path)} focus={focus} repos={repos} />
      )}
    </View>
  )
}

type ReadKind = "initial" | "watcher" | "agent" | "reload"
type WriteKind = "save" | "keep" | "accept" | "revert"

interface StudioActions {
  edit: (content: string) => void
  reload: () => void
  retryWatcher: () => void
  write: (kind: WriteKind) => void
}

function BoundStudio({ focus, repos }: { focus: StudioFocus; repos: readonly StudioRepo[] }) {
  const { t } = useTranslation()
  const { daemonUrl, repo, path } = focus
  const [binding, setBinding] = useState(() => drafts.restore(daemonUrl, repo, path))
  const latest = useRef(binding)
  const actions = useRef<StudioActions | null>(null)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState<StudioFile | null>(null)
  const [pendingDiff, setPendingDiff] = useState<StudioPendingDiff | null>(null)
  const [diffRefused, setDiffRefused] = useState(false)
  const [error, setError] = useState("")
  const [watcherState, setWatcherState] = useState<StudioWatcherState>("connecting")

  // One lifecycle per live daemon/repo/path, not per keystroke or save result.
  useLayoutEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const url = studioFileUrl(daemonUrl, repo, path)
    const preview = studioPreviewKind(path)
    let timer: ReturnType<typeof setTimeout> | undefined
    let saveDue = false
    let ready = false
    let reading = false
    let inFlight = false
    let conflict: StudioFile | null = null
    let pending: StudioPendingDiff | null = null
    let writeEpoch = 0
    // A watcher refresh can win the race against the agent's SSE notification.
    let lastExternal: StudioExternalSnapshot | null = null
    const deferredReads = new Set<ReadKind>()
    const bound = { repo, path }

    const cancelSave = () => {
      clearTimeout(timer)
      timer = undefined
      saveDue = false
    }
    const scheduleSave = () => {
      cancelSave()
      timer = setTimeout(() => {
        timer = undefined
        saveDue = true
        void write("save")
      }, STUDIO_DEBOUNCE_MS)
    }
    const publish = (next: StudioBinding) => {
      // Record before React schedules a render: switching targets can cancel pending I/O.
      drafts.remember(daemonUrl, next)
      latest.current = next
      setBinding(next)
    }
    const updateConflict = (file: StudioFile | null) => {
      conflict = file
      setConflict(file)
      if (file) cancelSave()
    }
    const updateDiff = (diff: StudioPendingDiff | null) => {
      pending = diff
      setPendingDiff(diff)
    }
    const adopt = (file: StudioFile) => {
      cancelSave()
      publish({ repo, path, version: file.version, content: file.content, dirty: false })
      updateConflict(null)
      setDiffRefused(false)
    }
    const sameFile = (file: StudioFile | undefined | null): file is StudioFile =>
      !!file && file.repo === repo && file.path === path

    function queueRead(kind: ReadKind) {
      if (signal.aborted) return
      if (kind === "agent" && latest.current.dirty) {
        setDiffRefused(true)
        return
      }
      deferredReads.add(kind)
      drainReads()
    }

    function drainReads() {
      if (signal.aborted || reading || inFlight) return
      const kind = deferredReads.values().next().value
      if (kind === undefined) return
      deferredReads.delete(kind)
      void read(kind)
    }

    async function read(kind: ReadKind) {
      const atStart = latest.current
      if (kind === "agent" && atStart.dirty) {
        setDiffRefused(true)
        drainReads()
        return
      }
      reading = true
      const epoch = writeEpoch
      try {
        const { response } = await daemonFetch(url, { signal })
        if (!response.ok) throw new Error(`daemon responded ${response.status}`)
        const file = studioFileFromPayload(await response.json())
        if (!sameFile(file)) throw new Error("Invalid daemon file response")
        if (signal.aborted) return
        if (epoch !== writeEpoch) {
          if (kind === "watcher" || kind === "agent") deferredReads.add(kind)
          return
        }
        const current = latest.current
        setError("")
        if (!ready) {
          ready = true
          setReady(true)
          const decision = studioInitialReadDecision(current, file)
          if (decision === "adopt") adopt(file)
          if (decision === "resume-save") scheduleSave()
          if (decision === "conflict") updateConflict(file)
          return
        }
        if (kind === "agent") {
          if (current.dirty) {
            setDiffRefused(true)
            return
          }
          const next = studioAgentDiff(current, file, pending, lastExternal)
          if (next && !(pending && pending.version === next.version && pending.after === next.after && pending.before === next.before)) {
            updateDiff(next)
          }
          return
        }
        if (kind === "reload" && current === atStart) {
          lastExternal = null
          updateDiff(null)
          adopt(file)
          return
        }
        const decision = studioWatcherDecision(current, conflict, file)
        if (decision === "ignore") return
        if (decision === "conflict") {
          updateConflict(file)
          return
        }
        lastExternal = { before: current.content, version: file.version }
        adopt(file)
      } catch (cause) {
        if (!signal.aborted && epoch === writeEpoch) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      } finally {
        reading = false
        drainReads()
      }
    }

    async function write(kind: WriteKind) {
      if (signal.aborted || !ready || inFlight) return
      const current = latest.current
      const view = studioViewDescriptor({ capability: true, binding: current, conflict, pendingDiff: pending, preview, saving: inFlight })
      const allowed = kind === "keep" ? view.canKeepLocal
        : kind === "save" ? view.canSave && !conflict
        : !conflict && (kind === "accept" ? view.canAccept : view.canRevert)
      if (!allowed) return
      const content = kind === "accept" ? pending?.after : kind === "revert" ? pending?.before : current.content
      const baseVersion = kind === "keep" ? conflict?.version : kind === "save" ? current.version : pending?.version
      if (content === undefined) return
      if (!baseVersion || !/^[a-f0-9]{64}$/i.test(baseVersion)) {
        setError("Invalid daemon file version")
        return
      }
      cancelSave()
      inFlight = true
      writeEpoch += 1
      setSaving(true)
      setError("")
      try {
        const { response } = await daemonFetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content, baseVersion }),
          signal,
        })
        const result = studioWriteResultFromPayload(await response.json().catch(() => null), response.status)
        if (signal.aborted) return
        if (result.conflict && sameFile(result.current)) {
          updateConflict(result.current)
        } else if (response.ok && result.ok && sameFile(result.file)) {
          const draft = latest.current
          lastExternal = null
          updateDiff(null)
          if (draft !== current && draft.dirty) {
            // An edit made during the POST is still unsaved, but now bases on our write.
            publish({ ...draft, version: result.file.version })
            updateConflict(null)
          } else {
            adopt(result.file)
          }
        } else {
          setError(result.error || `daemon responded ${response.status}`)
        }
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        inFlight = false
        if (!signal.aborted) {
          setSaving(false)
          if (saveDue) void write("save")
          drainReads()
        }
      }
    }

    const watcher = createStudioWatcher(
      repo,
      () => openDaemonSocket(studioChangeUrl(daemonUrl).replace(/^http(?=s?:)/i, "ws")),
      setWatcherState,
      () => queueRead("watcher"),
    )
    actions.current = {
      edit(content) {
        if (signal.aborted || !ready || content === latest.current.content) return
        lastExternal = null
        publish({ ...latest.current, content, dirty: true })
        scheduleSave()
      },
      retryWatcher: watcher.connect,
      reload() {
        if (!conflict || inFlight) return
        cancelSave()
        queueRead("reload")
      },
      write(kind) { void write(kind) },
    }

    queueRead("initial")
    watcher.connect()
    const unsubscribe = subscribeStudioFileEdits((edit) => {
      // Delivery is synchronous; the Studio subscriber must not disrupt the SSE stream.
      try {
        if (studioEditMatches(edit, bound, repos, bound)) queueRead("agent")
      } catch {
        // A Studio notification must never escape into the SSE reconnect path.
      }
    })
    return () => {
      controller.abort()
      cancelSave()
      unsubscribe()
      actions.current = null
      watcher.dispose()
    }
  }, [daemonUrl, repo, path, repos])

  const preview = studioPreviewKind(path)
  const view = studioViewDescriptor({ capability: true, binding: ready ? binding : null, conflict, pendingDiff, preview, saving })
  const statusKey = saving ? "saving" : binding.dirty && ready ? "dirty" : view.status
  const previewKey = preview === "markdown" ? "previewMarkdown" : preview === "html-source" ? "previewHtmlSource" : "previewSource"

  return (
    <>
      <PaneHeader title={t("cockpit.workspace.studio")} subtitle={path} right={
        <Badge label={t(`cockpit.studio.${statusKey}`)} tone={saving || binding.dirty ? "amber" : ready ? "green" : "muted"} />
      } />
      {error !== "" && <Text style={s.note} accessibilityRole="alert">{error}</Text>}
      {watcherState === "disconnected" && (
        <View style={s.banner}>
          <Text style={s.detail} accessibilityRole="alert">{t("cockpit.studio.watcherDisconnected")}</Text>
          <Action label={t("common.retry")} enabled onPress={() => actions.current?.retryWatcher()} />
        </View>
      )}
      {view.banner === "conflict" && (
        <View style={s.banner}>
          <Text style={s.title}>{t("cockpit.studio.conflictTitle")}</Text>
          <Text style={s.detail}>{t("cockpit.studio.conflictMessage")}</Text>
          <View style={s.row}>
            <Action label={t("cockpit.studio.reloadFromDisk")} enabled={view.canReload && !saving} onPress={() => actions.current?.reload()} />
            <Action label={t("cockpit.studio.keepLocal")} enabled={view.canKeepLocal && !saving} onPress={() => actions.current?.write("keep")} />
          </View>
        </View>
      )}
      {view.banner === "diff" && pendingDiff && (
        <View style={s.banner}>
          <Text style={s.title}>{t("cockpit.studio.diffTitle")} · {view.diffSummary}</Text>
          {pendingDiff.diff.lines.map(({ kind, text }, index) => (
            <Text key={index} numberOfLines={1} style={[s.source, { color: kind === "add" ? ghColors.green : ghColors.coral }]}>
              {kind === "add" ? "+" : "−"} {text}
            </Text>
          ))}
          <View style={s.row}>
            <Action label={t("cockpit.studio.diffAccept")} enabled={view.canAccept && !saving} onPress={() => actions.current?.write("accept")} />
            <Action label={t("cockpit.studio.diffRevert")} enabled={view.canRevert && !saving} onPress={() => actions.current?.write("revert")} />
          </View>
        </View>
      )}
      {diffRefused && <Text style={s.note}>{t("cockpit.studio.diffRefused")}</Text>}
      {view.status === "live" && (
        <>
          <TextInput
            accessibilityLabel={path}
            style={[s.source, s.editor]}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            value={binding.content}
            onChangeText={(content) => actions.current?.edit(content)}
          />
          <View style={s.previewLabel}><Badge label={t(`cockpit.studio.${previewKey}`)} /></View>
          <ScrollView style={s.preview} contentContainerStyle={s.previewContent}>
            {preview === "markdown" ? <Markdown>{binding.content}</Markdown> : (
              // Native Text displays HTML as literal source; it does not parse markup.
              <Text style={s.source}>{binding.content}</Text>
            )}
          </ScrollView>
        </>
      )}
    </>
  )
}

function Action({ label, enabled, onPress }: { label: string; enabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !enabled }} disabled={!enabled} onPress={onPress}>
      <Badge label={label} tone={enabled ? "accent" : "muted"} />
    </Pressable>
  )
}

const s = StyleSheet.create({
  modeRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: ghColors.border, backgroundColor: ghColors.panel },
  modeTab: { flex: 1, paddingVertical: 8, alignItems: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  modeTabActive: { borderBottomColor: ghColors.accent },
  modeText: { color: ghColors.muted, fontFamily: typography.sans, fontSize: 11, fontWeight: "600" },
  modeTextActive: { color: ghColors.text },
  browse: {
    alignSelf: "flex-start",
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: ghColors.accent,
    borderRadius: 6,
    backgroundColor: "rgba(88,166,255,0.10)",
  },
  browseText: { fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.accent },
  leaf: { flex: 1, backgroundColor: ghColors.bg },
  note: { marginHorizontal: 12, marginVertical: 6, color: ghColors.muted, fontFamily: typography.sans, fontSize: typography.detail },
  title: { color: ghColors.text, fontFamily: typography.sans, fontSize: typography.paneTitle, fontWeight: "600" },
  detail: { color: ghColors.muted, fontFamily: typography.sans, fontSize: typography.detail },
  source: { color: ghColors.text, fontFamily: typography.mono, fontSize: typography.detail },
  banner: { paddingHorizontal: 12, paddingVertical: 6, gap: 4, backgroundColor: ghColors.panel, borderBottomWidth: 1, borderBottomColor: ghColors.border },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  editor: { flex: 1, minHeight: 0, paddingHorizontal: 12, paddingVertical: 8, textAlignVertical: "top", borderBottomWidth: 1, borderBottomColor: ghColors.border },
  preview: { flex: 1 },
  previewLabel: { alignSelf: "flex-start", marginHorizontal: 12, marginTop: 8 },
  previewContent: { paddingHorizontal: 12, paddingVertical: 8 },
})
