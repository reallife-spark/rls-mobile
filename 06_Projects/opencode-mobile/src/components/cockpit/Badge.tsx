import { View, Text, StyleSheet } from "react-native"
import { badgeStyle, ghColors, typography } from "../../lib/cockpit/tokens"

interface BadgeProps {
  label: string
  tone?: "accent" | "green" | "muted" | "amber"
  testID?: string
  numberOfLines?: number
}

export function Badge({ label, tone = "muted", testID, numberOfLines }: BadgeProps) {
  const color = tone === "accent" ? ghColors.accent : tone === "green" ? ghColors.green : tone === "amber" ? ghColors.amber : ghColors.muted
  return (
    <View style={[s.badge, { borderColor: color }]} testID={testID}>
      <Text style={[s.text, { color }]} numberOfLines={numberOfLines}>{label}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  badge: {
    paddingHorizontal: badgeStyle.paddingHorizontal,
    paddingVertical: badgeStyle.paddingVertical,
    borderWidth: badgeStyle.borderWidth,
    borderRadius: badgeStyle.borderRadius,
    backgroundColor: ghColors.bg,
  },
  text: {
    fontFamily: typography.mono,
    fontSize: badgeStyle.fontSize,
  },
})
