import { useCallback, useMemo, useState } from "react"
import { StyleSheet, Text, TouchableOpacity, View } from "react-native"
import { router } from "expo-router"
import { useTranslation } from "react-i18next"
import { ContextLeaf } from "../../src/components/cockpit/ContextLeaf"
import { FilePreviewSheet } from "../../src/components/cockpit/FilePreviewSheet"
import { useDaemonUrl } from "../../src/lib/cockpit/use-daemon-url"
import { displayAddress, type ContextEntry } from "../../src/lib/cockpit/context-ledger"
import { loadContextFile } from "../../src/lib/local-ai/workplace-context-loader"
import { ghColors, typography } from "../../src/lib/cockpit/tokens"
import { useLocalAi } from "../../src/stores/local-ai"
import { useSessions } from "../../src/stores/sessions"

const EMPTY_PATHS: string[] = []

interface PreviewState {
  address: string
  content: string
  loading: boolean
  error: string | null
}

/** The full workspace context for the active session. Reuses the cockpit's
 *  ContextLeaf so Studio and Local AI show the same ledger; ticking a file off
 *  removes it from the prompt the local model receives. */
export default function LocalAiContextScreen() {
  const { t } = useTranslation()
  const daemonUrl = useDaemonUrl()
  const session = useSessions((state) => state.currentSession)
  const messages = useSessions((state) => state.messages)
  const parts = useSessions((state) => state.parts)
  const excludedContext = useLocalAi((state) => state.excludedContext)
  const excludedList = useMemo(
    () => (session ? excludedContext[session.id] ?? EMPTY_PATHS : EMPTY_PATHS),
    [excludedContext, session],
  )
  const toggleExcluded = useLocalAi((state) => state.toggleContextExcluded)
  const clearExclusions = useLocalAi((state) => state.clearContextExclusions)
  const budget = useLocalAi((state) => state.contextBudget)
  const [preview, setPreview] = useState<PreviewState | null>(null)

  const excluded = useMemo(() => new Set(excludedList), [excludedList])

  const openPreview = useCallback(async (entry: ContextEntry) => {
    const address = displayAddress(entry)
    setPreview({ address, content: "", loading: true, error: null })
    const file = await loadContextFile(entry, daemonUrl, session?.directory)
    setPreview((current) => {
      if (!current || current.address !== address) return current
      if (!file) return { address, content: "", loading: false, error: t("localAi.context.previewUnavailable") }
      return { address: file.absolutePath, content: file.content, loading: false, error: null }
    })
  }, [daemonUrl, session?.directory, t])

  if (!session) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>{t("localAi.context.noSession")}</Text>
        <TouchableOpacity style={styles.action} onPress={() => router.push("/sessions")} accessibilityRole="button">
          <Text style={styles.actionText}>{t("localAi.context.choose")}</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={styles.root}>
      <View style={styles.summary}>
        <View style={styles.summaryMain}>
          <Text style={styles.sessionTitle} numberOfLines={1}>{session.title || session.id.slice(0, 8)}</Text>
          <Text style={styles.meta} numberOfLines={1}>
            {t("localAi.context.budget", { tokens: budget })} · {t("localAi.context.excludedCount", { count: excluded.size })}
          </Text>
        </View>
        {excluded.size > 0 ? (
          <TouchableOpacity onPress={() => void clearExclusions(session.id)} accessibilityRole="button" testID="context-clear-exclusions">
            <Text style={styles.reset}>{t("localAi.context.clearExclusions")}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <Text style={styles.notice}>{t("localAi.context.notice")}</Text>
      <ContextLeaf
        title={t("localAi.context.title")}
        sessionId={session.id}
        directory={session.directory}
        daemonUrl={daemonUrl}
        data={{ messages, parts }}
        selectable
        excluded={excluded}
        onToggle={(entry) => void toggleExcluded(session.id, displayAddress(entry))}
        onPreview={(entry) => void openPreview(entry)}
      />
      <FilePreviewSheet
        visible={preview !== null}
        address={preview?.address ?? ""}
        content={preview?.content ?? ""}
        loading={preview?.loading ?? false}
        error={preview?.error ?? null}
        onClose={() => setPreview(null)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ghColors.bg },
  summary: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 },
  summaryMain: { flex: 1, minWidth: 0 },
  sessionTitle: { color: ghColors.text, fontFamily: typography.sans, fontSize: 14, fontWeight: "700" },
  meta: { color: ghColors.muted, fontFamily: typography.mono, fontSize: 10, marginTop: 2 },
  reset: { color: ghColors.accent, fontFamily: typography.sans, fontSize: 12 },
  notice: { color: ghColors.muted, fontFamily: typography.sans, fontSize: 11, paddingHorizontal: 12, paddingBottom: 8 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24, backgroundColor: ghColors.bg },
  emptyText: { color: ghColors.muted, fontFamily: typography.sans, fontSize: 13, textAlign: "center" },
  action: { borderWidth: 1, borderColor: ghColors.border, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  actionText: { color: ghColors.text, fontFamily: typography.sans, fontSize: 13 },
})
