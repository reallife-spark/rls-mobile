import { View, Text, StyleSheet } from "react-native"
import { ghColors, paneHeader, typography } from "../../lib/cockpit/tokens"

interface PaneHeaderProps {
  title: string
  subtitle?: string
  right?: React.ReactNode
  testID?: string
}

/** Same chrome as rls-ui's `.pane-header` (h-8 px-3, panel background). */
export function PaneHeader({ title, subtitle, right, testID }: PaneHeaderProps) {
  return (
    <View style={s.header} testID={testID}>
      <Text style={s.title} numberOfLines={1}>
        {title}
      </Text>
      {subtitle && (
        <Text style={s.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      )}
      <View style={s.spacer} />
      {right}
    </View>
  )
}

const s = StyleSheet.create({
  header: {
    height: paneHeader.height,
    paddingHorizontal: paneHeader.paddingHorizontal,
    flexDirection: "row",
    alignItems: "center",
    gap: paneHeader.gap,
    borderBottomWidth: paneHeader.borderWidth,
    borderBottomColor: ghColors.border,
    backgroundColor: ghColors.panel,
  },
  title: {
    fontFamily: typography.sans,
    fontSize: typography.paneTitle,
    fontWeight: "600",
    color: ghColors.text,
  },
  subtitle: {
    flexShrink: 1,
    fontFamily: typography.mono,
    fontSize: typography.badge,
    color: ghColors.muted,
  },
  spacer: { flex: 1 },
})
