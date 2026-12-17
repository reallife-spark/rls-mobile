import { useMemo, useState } from "react"
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTranslation } from "react-i18next"
import type { Session } from "../../lib/sdk"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import {
  findLibrarySession,
  groupSessionLibrary,
  libraryStatus,
  relativeSessionTime,
  type LibraryConnection,
  type LibraryConnectionEntry,
} from "../../lib/session-library"

export interface SessionLibrarySheetProps {
  visible: boolean
  sessions: Session[]
  connection: LibraryConnection | null
  activeSessionId?: string
  loading: boolean
  onClose: () => void
  onSelect: (session: Session) => void
  onBrowseAll: () => void
  onDelete: (session: Session) => Promise<boolean>
}

function timeLabel(session: Session, t: (key: string, options?: Record<string, unknown>) => string): string {
  const bucket = relativeSessionTime(session.time?.updated, Date.now())
  switch (bucket.unit) {
    case "now":
      return t("sessionsList.time.justNow")
    case "minutes":
      return t("sessionsList.time.minutesAgo", { count: bucket.count })
    case "hours":
      return t("sessionsList.time.hoursAgo", { count: bucket.count })
    case "days":
      return t("sessionsList.time.daysAgo", { count: bucket.count })
    case "date":
      return new Date(session.time?.updated ?? 0).toLocaleDateString()
    default:
      return ""
  }
}

/** Compact session/library switcher for the cockpit OpenCode leaf. The full
 *  library lives at /sessions; this sheet reuses the same sessions store, only
 *  changes which session the leaf is bound to, and can delete a session after
 *  an explicit hold + confirmation sequence. */
export function SessionLibrarySheet({
  visible,
  sessions,
  connection,
  activeSessionId,
  loading,
  onClose,
  onSelect,
  onBrowseAll,
  onDelete,
}: SessionLibrarySheetProps) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const colorScheme = useColorScheme()
  const isDark = colorScheme === "dark"
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const entries = useMemo<LibraryConnectionEntry<Session>[]>(
    () => (connection ? [{ connection, sessions }] : []),
    [connection, sessions],
  )
  const groups = useMemo(() => groupSessionLibrary(entries), [entries])
  const status = libraryStatus(entries, loading)
  const active = findLibrarySession(entries, activeSessionId)

  const remove = async (session: Session) => {
    setDeletingId(session.id)
    try {
      const ok = await onDelete(session)
      if (!ok) Alert.alert(t("sessionsList.alerts.deleteFailedTitle"), t("sessionsList.alerts.deleteFailedMessage"))
    } finally {
      setDeletingId(null)
    }
  }

  const confirmDelete = (session: Session) => {
    Alert.alert(
      t("sessionsList.alerts.deleteTitle"),
      t("sessionsList.alerts.deleteMessage", { title: session.title || t("sessionsList.untitledSession") }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.delete"),
          style: "destructive",
          onPress: () => {
            void remove(session)
          },
        },
      ],
    )
  }

  const holdSession = (session: Session) => {
    Alert.alert(session.title || t("sessionsList.untitledSession"), undefined, [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("common.delete"), style: "destructive", onPress: () => confirmDelete(session) },
    ])
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay} testID="session-library-overlay">
        <TouchableOpacity
          style={styles.dismiss}
          activeOpacity={1}
          onPress={onClose}
          accessibilityLabel={t("cockpit.library.close")}
        />
        <View
          style={[styles.sheet, isDark && styles.sheetDark, { paddingBottom: insets.bottom + 12 }]}
          testID="session-library-sheet"
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={[styles.title, isDark && styles.textDark]}>{t("cockpit.library.title")}</Text>
              <Text style={[styles.subtitle, isDark && styles.metaDark]} numberOfLines={1}>
                {connection?.name || t("cockpit.library.noConnection")}
              </Text>
            </View>
            <View style={styles.headerActions}>
              <TouchableOpacity
                onPress={onBrowseAll}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t("cockpit.library.browse")}
                testID="session-library-browse"
                style={styles.headerAction}
              >
                <Ionicons name="albums-outline" size={20} color={isDark ? ghColors.accent : "#0969da"} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t("cockpit.library.close")}
                testID="session-library-close"
                style={styles.headerAction}
              >
                <Ionicons name="close" size={22} color={isDark ? ghColors.muted : "#666666"} />
              </TouchableOpacity>
            </View>
          </View>

          {status === "loading" ? (
            <View style={styles.state} testID="session-library-loading">
              <ActivityIndicator size="small" color={isDark ? ghColors.muted : "#666666"} />
              <Text style={[styles.stateText, isDark && styles.metaDark]}>{t("cockpit.library.loading")}</Text>
            </View>
          ) : status === "empty" ? (
            <View style={styles.state} testID="session-library-empty">
              <Ionicons name="chatbubbles-outline" size={28} color={isDark ? "#444444" : "#cccccc"} />
              <Text style={[styles.emptyTitle, isDark && styles.textDark]}>{t("cockpit.library.empty")}</Text>
              <Text style={[styles.stateText, isDark && styles.metaDark]}>{t("cockpit.library.emptyHint")}</Text>
            </View>
          ) : (
            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
              {groups.map((group) => (
                <View key={group.connectionId} testID={`session-library-connection-${group.connectionId}`}>
                  <View style={styles.connectionRow}>
                    <Ionicons name="server-outline" size={13} color={ghColors.accent} />
                    <Text style={[styles.connectionName, isDark && styles.textDark]} numberOfLines={1}>
                      {group.connectionName}
                    </Text>
                  </View>
                  {group.projects.map((project) => (
                    <View key={project.directory}>
                      <View style={styles.projectRow}>
                        <Ionicons name="folder-outline" size={13} color={isDark ? ghColors.purple : "#8250df"} />
                        <Text style={[styles.projectName, isDark && styles.metaDark]} numberOfLines={1}>
                          {project.label}
                        </Text>
                        <Text style={[styles.projectCount, isDark && styles.metaDark]}>{project.sessions.length}</Text>
                      </View>
                      {project.sessions.map((session) => {
                        const selected = active?.session.id === session.id
                        const deleting = deletingId === session.id
                        return (
                          <TouchableOpacity
                            key={session.id}
                            style={[styles.row, isDark && styles.rowDark, selected && styles.rowSelected]}
                            onPress={() => onSelect(session)}
                            onLongPress={() => holdSession(session)}
                            delayLongPress={450}
                            disabled={deleting}
                            accessibilityRole="button"
                            accessibilityState={{ selected, busy: deleting }}
                            accessibilityHint={t("cockpit.library.holdHint")}
                            accessibilityActions={[{ name: "delete", label: t("common.delete") }]}
                            onAccessibilityAction={(event) => {
                              if (event.nativeEvent.actionName === "delete") confirmDelete(session)
                            }}
                            testID={`session-library-row-${session.id}`}
                          >
                            <View style={styles.rowText}>
                              <Text style={[styles.rowTitle, isDark && styles.textDark]} numberOfLines={1}>
                                {session.title || t("sessionsList.untitledSession")}
                              </Text>
                              <Text style={[styles.rowMeta, isDark && styles.metaDark]} numberOfLines={1}>
                                {timeLabel(session, t)}
                              </Text>
                            </View>
                            {deleting ? (
                              <ActivityIndicator size="small" color={isDark ? ghColors.muted : "#666666"} />
                            ) : selected ? (
                              <Ionicons name="checkmark" size={16} color={ghColors.green} />
                            ) : null}
                          </TouchableOpacity>
                        )
                      })}
                    </View>
                  ))}
                </View>
              ))}
            </ScrollView>
          )}

          <TouchableOpacity
            style={[styles.browseRow, isDark && styles.browseRowDark]}
            onPress={onBrowseAll}
            accessibilityRole="button"
            accessibilityLabel={t("cockpit.library.browse")}
            testID="session-library-browse-all"
          >
            <Ionicons name="albums-outline" size={15} color={ghColors.accent} />
            <Text style={styles.browseText}>{t("cockpit.library.browse")}</Text>
            <Ionicons name="chevron-forward" size={14} color={ghColors.muted} />
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  dismiss: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    maxHeight: "78%",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: "#e0e0e0",
    backgroundColor: "#ffffff",
    paddingTop: 14,
    paddingHorizontal: 16,
  },
  sheetDark: {
    borderColor: ghColors.border,
    backgroundColor: ghColors.panel,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  headerText: { flex: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerAction: { padding: 2 },
  title: {
    fontFamily: typography.sans,
    fontSize: 15,
    fontWeight: "600",
    color: "#0a0a0a",
  },
  subtitle: {
    marginTop: 2,
    fontFamily: typography.mono,
    fontSize: typography.badge,
    color: "#666666",
  },
  textDark: { color: ghColors.text },
  metaDark: { color: ghColors.muted },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingVertical: 8 },
  connectionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
  },
  connectionName: {
    flex: 1,
    fontFamily: typography.sans,
    fontSize: typography.detail,
    fontWeight: "600",
    color: "#0a0a0a",
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 8,
    paddingBottom: 4,
  },
  projectName: {
    flex: 1,
    fontFamily: typography.mono,
    fontSize: typography.badge,
    color: "#666666",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  projectCount: {
    fontFamily: typography.mono,
    fontSize: typography.badge,
    color: "#666666",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginBottom: 2,
  },
  rowDark: { backgroundColor: ghColors.elevated },
  rowSelected: { backgroundColor: "rgba(63,185,80,0.10)" },
  rowText: { flex: 1 },
  rowTitle: {
    fontFamily: typography.sans,
    fontSize: 13,
    color: "#0a0a0a",
  },
  rowMeta: {
    marginTop: 2,
    fontFamily: typography.mono,
    fontSize: typography.badge,
    color: "#666666",
  },
  state: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 28,
  },
  emptyTitle: {
    fontFamily: typography.sans,
    fontSize: 13,
    fontWeight: "600",
    color: "#0a0a0a",
  },
  stateText: {
    fontFamily: typography.sans,
    fontSize: typography.detail,
    color: "#666666",
    textAlign: "center",
  },
  browseRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#e0e0e0",
  },
  browseRowDark: { borderTopColor: ghColors.border },
  browseText: {
    flex: 1,
    fontFamily: typography.sans,
    fontSize: 13,
    color: ghColors.accent,
    fontWeight: "600",
  },
})
