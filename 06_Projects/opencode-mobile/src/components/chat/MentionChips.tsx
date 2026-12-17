import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useTranslation } from "react-i18next"
import type { MentionChip } from "../../lib/skills"

interface Props {
  chips: MentionChip[]
  isDark: boolean
  onRemove: (index: number) => void
}

const ICONS: Record<MentionChip["kind"], string> = {
  skill: "sparkles-outline",
  agent: "person-outline",
  file: "document-outline",
}

/** Attachments selected from the `@` menu, shown above the composer until the
 *  message is sent. Removing one leaves its text in place; the prompt resolves
 *  mentions from the chips, so a removed chip simply stops being attached. */
export function MentionChips({ chips, isDark, onRemove }: Props) {
  const { t } = useTranslation()
  if (chips.length === 0) return null

  return (
    <View style={[s.container, isDark && s.containerDark]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.scroll}>
        {chips.map((chip, index) => (
          <TouchableOpacity
            key={`${chip.kind}-${chip.value}-${index}`}
            style={[s.chip, isDark && s.chipDark]}
            onPress={() => onRemove(index)}
            accessibilityRole="button"
            accessibilityLabel={t("chat.mentionPopover.remove", { name: chip.label })}
          >
            <Ionicons name={ICONS[chip.kind] as any} size={12} color={isDark ? "#c4b5fd" : "#7c3aed"} />
            <Text style={[s.chipText, isDark && s.chipTextDark]} numberOfLines={1}>
              @{chip.label}
            </Text>
            <Ionicons name="close" size={12} color={isDark ? "#888888" : "#999999"} />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  container: {
    paddingHorizontal: 12,
    paddingBottom: 6,
    backgroundColor: "#ffffff",
  },
  containerDark: { backgroundColor: "#0a0a0a" },
  scroll: { gap: 6 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: 220,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ddd6fe",
    backgroundColor: "#f5f3ff",
  },
  chipDark: { borderColor: "#3b2a5e", backgroundColor: "#1e1630" },
  chipText: { fontSize: 12, color: "#4c1d95", flexShrink: 1 },
  chipTextDark: { color: "#c4b5fd" },
})
