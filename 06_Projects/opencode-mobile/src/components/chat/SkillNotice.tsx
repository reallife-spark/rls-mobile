import { View, Text, TouchableOpacity, StyleSheet } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useTranslation } from "react-i18next"
import type { SkillMarker } from "../../lib/sdk"

interface Props {
  marker: SkillMarker
  isDark: boolean
  /** Opens the skill body; omitted when the server sent no content. */
  onPress?: () => void
}

/**
 * Inline notice for a v2 `type:"skill"` timeline entry: a skill activated for
 * the session outside a composed message (the desktop/TUI `/skill`, or the
 * experimental activation route). It is deliberately not a chat bubble — it has
 * no role and no transcript content, only the fact that the skill is loaded.
 */
export function SkillNotice({ marker, isDark, onPress }: Props) {
  const { t } = useTranslation()
  const name = marker.name || marker.id
  const body = (
    <>
      <Ionicons name="sparkles-outline" size={13} color={isDark ? "#c4b5fd" : "#7c3aed"} />
      <Text style={[s.text, isDark && s.textDark]} numberOfLines={1}>
        {t("session.skillNotice", { name })}
      </Text>
      {onPress && <Ionicons name="chevron-forward" size={12} color={isDark ? "#666666" : "#999999"} />}
    </>
  )

  if (!onPress) {
    return <View style={[s.row, isDark && s.rowDark]}>{body}</View>
  }
  return (
    <TouchableOpacity
      style={[s.row, isDark && s.rowDark]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t("session.skillNoticeOpen", { name })}
    >
      {body}
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 6,
    maxWidth: "90%",
    marginVertical: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ddd6fe",
    backgroundColor: "#f5f3ff",
  },
  rowDark: { borderColor: "#3b2a5e", backgroundColor: "#1a1428" },
  text: { fontSize: 12, fontWeight: "600", color: "#4c1d95", flexShrink: 1 },
  textDark: { color: "#c4b5fd" },
})
