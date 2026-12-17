import { useEffect, useMemo, useState } from "react"
import {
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
import { DiffView } from "../chat/DiffView"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import {
  reviewFileLabel,
  reviewSummary,
  selectReviewChange,
  type ReviewChange,
} from "../../lib/session-review"

const mono = "monospace"

export interface ReviewSheetProps {
  visible: boolean
  changes: ReviewChange[]
  onClose: () => void
}

function changeIcon(change: ReviewChange): keyof typeof Ionicons.glyphMap {
  if (change.kind === "write") return "create-outline"
  if (change.kind === "patch") return "git-merge-outline"
  return "code-slash-outline"
}

/** Per-tool review overlay for the cockpit leaf. The server does not expose
 *  turn/uncommitted/branch groups, so the sheet labels that limitation and
 *  reuses DiffView for edit/write pairs and the raw patch for apply_patch. */
export function ReviewSheet({ visible, changes, onClose }: ReviewSheetProps) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const colorScheme = useColorScheme()
  const isDark = colorScheme === "dark"
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const summary = useMemo(() => reviewSummary(changes), [changes])
  const selected = selectReviewChange(changes, selectedId)

  useEffect(() => {
    if (!visible) return
    setSelectedId((current) =>
      current && changes.some((change) => change.id === current) ? current : changes[0]?.id ?? null,
    )
  }, [visible, changes])

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.dismiss}
          activeOpacity={1}
          onPress={onClose}
          accessibilityLabel={t("cockpit.review.close")}
        />
        <View
          style={[styles.sheet, isDark && styles.sheetDark, { paddingBottom: insets.bottom + 12 }]}
          testID="review-sheet"
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={[styles.title, isDark && styles.textDark]}>{t("cockpit.review.title")}</Text>
              {summary.changes > 0 && (
                <Text style={[styles.subtitle, isDark && styles.metaDark]} numberOfLines={1}>
                  {t("cockpit.review.summary", { changes: summary.changes, files: summary.files })}
                </Text>
              )}
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("cockpit.review.close")}
              testID="review-close"
            >
              <Ionicons name="close" size={22} color={isDark ? ghColors.muted : "#666666"} />
            </TouchableOpacity>
          </View>

          {summary.changes === 0 || !selected ? (
            <View style={styles.state} testID="review-empty">
              <Ionicons name="git-compare-outline" size={28} color={isDark ? "#444444" : "#cccccc"} />
              <Text style={[styles.emptyTitle, isDark && styles.textDark]}>{t("cockpit.review.empty")}</Text>
              <Text style={[styles.stateText, isDark && styles.metaDark]}>{t("cockpit.review.emptyHint")}</Text>
            </View>
          ) : (
            <>
              <Text style={[styles.limitation, isDark && styles.limitationDark]} testID="review-limitation">
                {t("cockpit.review.limitation")}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chips}
                contentContainerStyle={styles.chipsContent}
                testID="review-chips"
              >
                {changes.map((change) => {
                  const active = change.id === selected.id
                  return (
                    <TouchableOpacity
                      key={change.id}
                      style={[styles.chip, isDark && styles.chipDark, active && styles.chipActive]}
                      onPress={() => setSelectedId(change.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      testID={`review-chip-${change.id}`}
                    >
                      <Ionicons
                        name={changeIcon(change)}
                        size={12}
                        color={active ? ghColors.accent : isDark ? ghColors.muted : "#666666"}
                      />
                      <Text
                        style={[styles.chipText, isDark && styles.metaDark, active && styles.chipTextActive]}
                        numberOfLines={1}
                      >
                        {reviewFileLabel(change.file) || t("cockpit.review.unknownFile")}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </ScrollView>

              <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} testID="review-body">
                <View style={styles.changeHeader}>
                  <Text style={[styles.file, isDark && styles.fileDark]} numberOfLines={2} selectable>
                    {selected.file || t("cockpit.review.unknownFile")}
                  </Text>
                  <Text style={[styles.tool, isDark && styles.metaDark]}>{selected.tool}</Text>
                </View>
                {selected.kind === "write" && (
                  <Text style={[styles.note, isDark && styles.metaDark]}>{t("cockpit.review.writeLimitation")}</Text>
                )}
                {selected.kind === "patch" ? (
                  <>
                    <Text style={[styles.note, isDark && styles.metaDark]}>{t("cockpit.review.patchLimitation")}</Text>
                    <View style={[styles.patch, isDark && styles.patchDark]}>
                      <Text style={[styles.patchText, isDark && styles.patchTextDark]} selectable>
                        {selected.patch ?? ""}
                      </Text>
                    </View>
                  </>
                ) : (
                  <DiffView before={selected.before} after={selected.after} isDark={isDark} />
                )}
              </ScrollView>
            </>
          )}
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  dismiss: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: {
    maxHeight: "84%",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: "#e0e0e0",
    backgroundColor: "#ffffff",
    paddingTop: 14,
    paddingHorizontal: 16,
  },
  sheetDark: { borderColor: ghColors.border, backgroundColor: ghColors.panel },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  headerText: { flex: 1 },
  title: { fontFamily: typography.sans, fontSize: 15, fontWeight: "600", color: "#0a0a0a" },
  subtitle: { marginTop: 2, fontFamily: typography.mono, fontSize: typography.badge, color: "#666666" },
  textDark: { color: ghColors.text },
  metaDark: { color: ghColors.muted },
  limitation: {
    marginTop: 8,
    fontFamily: typography.sans,
    fontSize: 10,
    lineHeight: 14,
    color: "#92400e",
  },
  limitationDark: { color: ghColors.amber },
  chips: { flexGrow: 0, marginTop: 8 },
  chipsContent: { gap: 6, paddingBottom: 2 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: 170,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e0e0e0",
    backgroundColor: "#f5f5f5",
  },
  chipDark: { borderColor: ghColors.border, backgroundColor: ghColors.elevated },
  chipActive: { borderColor: ghColors.accent, backgroundColor: "rgba(88,166,255,0.12)" },
  chipText: { flexShrink: 1, fontFamily: typography.mono, fontSize: 10, color: "#666666" },
  chipTextActive: { color: ghColors.accent },
  body: { flexShrink: 1 },
  bodyContent: { paddingTop: 8, paddingBottom: 4 },
  changeHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  file: { flex: 1, fontFamily: typography.mono, fontSize: 12, color: "#0a0a0a" },
  fileDark: { color: ghColors.text },
  tool: { fontFamily: typography.mono, fontSize: 10, color: "#666666" },
  note: {
    marginTop: 4,
    marginBottom: 2,
    fontFamily: typography.sans,
    fontSize: 10,
    lineHeight: 14,
    color: "#666666",
  },
  patch: {
    marginTop: 6,
    borderRadius: 6,
    backgroundColor: "#f8f8f8",
    padding: 8,
  },
  patchDark: { backgroundColor: "#1a1a1a" },
  patchText: { fontFamily: mono, fontSize: 11, lineHeight: 17, color: "#0a0a0a" },
  patchTextDark: { color: ghColors.text },
  state: { alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 30 },
  emptyTitle: { fontFamily: typography.sans, fontSize: 13, fontWeight: "600", color: "#0a0a0a" },
  stateText: {
    fontFamily: typography.sans,
    fontSize: typography.detail,
    color: "#666666",
    textAlign: "center",
  },
})
