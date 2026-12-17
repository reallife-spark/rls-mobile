import { useState } from "react"
import { View, Text, TouchableOpacity, StyleSheet } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useTranslation } from "react-i18next"
import { flattenPreview } from "../../lib/scroll-preview"
import { MarqueeText } from "./MarqueeText"

interface Props {
  text: string
  isDark: boolean
  active?: boolean
}

export function ReasoningBlock({ text, isDark, active = true }: Props) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const preview = expanded ? "" : flattenPreview(text)

  return (
    <TouchableOpacity
      style={[s.block, isDark && s.blockDark]}
      onPress={() => setExpanded(!expanded)}
      activeOpacity={0.7}
    >
      <View style={s.header}>
        <Ionicons name="bulb-outline" size={14} color="#f59e0b" />
        <Text style={[s.label, isDark && s.labelDark]}>{t("chat.reasoningBlock.label")}</Text>
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={14} color={isDark ? "#666666" : "#999999"} />
      </View>
      {!expanded && preview ? (
        <View style={s.previewRow}>
          <MarqueeText text={preview} active={active} style={[s.preview, isDark && s.previewDark]} testID="reasoning-preview" />
        </View>
      ) : null}
      {expanded && (
        <Text style={[s.text, isDark && s.textDark]} selectable>
          {text}
        </Text>
      )}
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  block: {
    backgroundColor: "#fffbeb",
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#fef3c7",
  },
  blockDark: { backgroundColor: "#1a1a0a", borderColor: "#333300" },
  header: { flexDirection: "row", alignItems: "center", gap: 6 },
  label: { fontSize: 12, fontWeight: "600", color: "#92400e", flex: 1 },
  labelDark: { color: "#f59e0b" },
  previewRow: { marginTop: 6 },
  preview: { fontSize: 12, color: "#a16207" },
  previewDark: { color: "#a16207" },
  text: { fontSize: 13, lineHeight: 20, color: "#78350f", marginTop: 8 },
  textDark: { color: "#d4a574" },
})
