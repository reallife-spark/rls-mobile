import { useEffect, useState } from "react"
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTranslation } from "react-i18next"
import { ghColors, typography, type GhColorName } from "../../lib/cockpit/tokens"
import {
  TOKEN_CHOICES,
  resolveGraphStyle,
  resolveStarmapStyle,
  tokenColor,
  type GraphStyle,
  type GraphStyleConfig,
  type StarmapStyle,
} from "../../lib/cockpit/graph-style"

interface Props {
  visible: boolean
  repo: string
  config: GraphStyleConfig
  onClose: () => void
  onSetGraph: (patch: Partial<GraphStyle>, repo: string | null) => void
  onSetStarmap: (patch: Partial<StarmapStyle>, repo: string | null) => void
  onResetScope: (repo: string | null) => void
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  isDark,
}: {
  options: Array<{ value: T; label: string }>
  value: T
  onChange: (value: T) => void
  isDark: boolean
}) {
  return (
    <View style={[s.segment, isDark && s.segmentDark]}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <TouchableOpacity
            key={option.value}
            style={[s.segmentItem, active && s.segmentItemActive]}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[s.segmentText, isDark && s.metaDark, active && s.segmentTextActive]}>
              {option.label}
            </Text>
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

function Stepper({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  isDark,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange: (value: number) => void
  isDark: boolean
}) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, isDark && s.metaDark]}>{label}</Text>
      <View style={s.stepper}>
        <TouchableOpacity
          style={[s.stepButton, isDark && s.stepButtonDark]}
          onPress={() => onChange(Math.max(min, Math.round((value - step) * 10) / 10))}
          accessibilityRole="button"
          accessibilityLabel={`${label} −`}
        >
          <Text style={[s.stepText, isDark && s.textDark]}>−</Text>
        </TouchableOpacity>
        <Text style={[s.stepValue, isDark && s.accentDark]}>{format(value)}</Text>
        <TouchableOpacity
          style={[s.stepButton, isDark && s.stepButtonDark]}
          onPress={() => onChange(Math.min(max, Math.round((value + step) * 10) / 10))}
          accessibilityRole="button"
          accessibilityLabel={`${label} +`}
        >
          <Text style={[s.stepText, isDark && s.textDark]}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

function Toggle({
  label,
  value,
  onChange,
  isDark,
}: {
  label: string
  value: boolean
  onChange: (value: boolean) => void
  isDark: boolean
}) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, isDark && s.metaDark]}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: isDark ? "#30363d" : "#d0d7de", true: ghColors.accent }}
        thumbColor={isDark ? "#c9d1d9" : "#ffffff"}
      />
    </View>
  )
}

function ColorRow({
  label,
  field,
  value,
  onChange,
}: {
  label: string
  field: keyof typeof TOKEN_CHOICES
  value: GhColorName
  onChange: (value: GhColorName) => void
}) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <View style={s.swatches}>
        {(TOKEN_CHOICES[field] || []).map((choice) => {
          const active = choice === value
          return (
            <TouchableOpacity
              key={choice}
              onPress={() => onChange(choice)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${choice}`}
              accessibilityState={{ selected: active }}
              style={[s.swatchShell, active && s.swatchActive]}
            >
              <View style={[s.swatch, { backgroundColor: tokenColor(choice) }]} />
            </TouchableOpacity>
          )
        })}
      </View>
    </View>
  )
}

/** Bottom panel for the graph appearance. Scope follows rls-ui: global
 *  defaults plus an optional per-repo override layer. */
export function GraphStyleSheet({ visible, repo, config, onClose, onSetGraph, onSetStarmap, onResetScope }: Props) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const colorScheme = useColorScheme()
  const isDark = colorScheme === "dark"
  const [scope, setScope] = useState<string | null>(repo)

  useEffect(() => {
    if (visible) setScope(repo)
  }, [repo, visible])

  const graph = scope === null ? config.defaults : resolveGraphStyle(config, scope)
  const starmap = scope === null ? config.starmap.defaults : resolveStarmapStyle(config, scope)

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay} testID="graph-style-overlay">
        <TouchableOpacity style={s.dismiss} activeOpacity={1} onPress={onClose} accessibilityLabel={t("common.close")} />
        <View
          style={[s.sheet, isDark && s.sheetDark, { paddingBottom: insets.bottom + 10 }]}
          testID="graph-style-sheet"
        >
          <View style={s.header}>
            <View style={s.headerText}>
              <Text style={[s.title, isDark && s.textDark]}>{t("cockpit.graph.styleTitle")}</Text>
              <Text style={[s.subtitle, isDark && s.metaDark]} numberOfLines={1}>
                {repo}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("common.close")}>
              <Ionicons name="close" size={22} color={isDark ? ghColors.muted : "#666666"} />
            </TouchableOpacity>
          </View>

          <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <Text style={[s.sectionTitle, isDark && s.metaDark]}>{t("cockpit.graph.scope")}</Text>
            <Segmented
              isDark={isDark}
              value={scope === null ? "global" : "repo"}
              options={[
                { value: "global", label: t("cockpit.graph.scopeGlobal") },
                { value: "repo", label: t("cockpit.graph.scopeRepo") },
              ]}
              onChange={(value) => setScope(value === "global" ? null : repo)}
            />
            <TouchableOpacity
              style={[s.reset, isDark && s.resetDark]}
              onPress={() => onResetScope(scope)}
              accessibilityRole="button"
            >
              <Ionicons name="refresh-outline" size={14} color={ghColors.coral} />
              <Text style={s.resetText}>{t("cockpit.graph.resetScope")}</Text>
            </TouchableOpacity>

            <Text style={[s.sectionTitle, isDark && s.metaDark]}>{t("cockpit.graph.starmapSection")}</Text>
            <Text style={[s.fieldLabel, isDark && s.metaDark]}>{t("cockpit.graph.palette")}</Text>
            <Segmented
              isDark={isDark}
              value={starmap.palette}
              options={[
                { value: "wayfinder", label: t("cockpit.graph.paletteWayfinder") },
                { value: "token", label: t("cockpit.graph.paletteToken") },
              ]}
              onChange={(value) => onSetStarmap({ palette: value }, scope)}
            />
            <Text style={[s.fieldLabel, isDark && s.metaDark]}>{t("cockpit.graph.layout")}</Text>
            <Segmented
              isDark={isDark}
              value={starmap.layout}
              options={[
                { value: "rank", label: t("cockpit.graph.layoutRank") },
                { value: "physics", label: t("cockpit.graph.layoutPhysics") },
              ]}
              onChange={(value) => onSetStarmap({ layout: value }, scope)}
            />
            <Text style={[s.fieldLabel, isDark && s.metaDark]}>{t("cockpit.graph.mode")}</Text>
            <Segmented
              isDark={isDark}
              value={graph.mode}
              options={[
                { value: "2d", label: t("cockpit.graph.modeStarmap") },
                { value: "3d", label: t("cockpit.graph.mode3d") },
              ]}
              onChange={(value) => onSetGraph({ mode: value }, scope)}
            />
            <Stepper
              isDark={isDark}
              label={t("cockpit.graph.density")}
              value={starmap.density}
              min={0.4}
              max={1.6}
              step={0.1}
              format={(value) => value.toFixed(1)}
              onChange={(value) => onSetStarmap({ density: value }, scope)}
            />
            <Toggle
              isDark={isDark}
              label={t("cockpit.graph.motion")}
              value={starmap.motion}
              onChange={(value) => onSetStarmap({ motion: value }, scope)}
            />
            <Toggle
              isDark={isDark}
              label={t("cockpit.graph.starLabels")}
              value={starmap.labels}
              onChange={(value) => onSetStarmap({ labels: value }, scope)}
            />
            <Toggle
              isDark={isDark}
              label={t("cockpit.graph.flow")}
              value={starmap.flow}
              onChange={(value) => onSetStarmap({ flow: value }, scope)}
            />
            <Toggle
              isDark={isDark}
              label={t("cockpit.graph.isolate")}
              value={graph.isolate}
              onChange={(value) => onSetGraph({ isolate: value }, scope)}
            />

            <Text style={[s.sectionTitle, isDark && s.metaDark]}>{t("cockpit.graph.classicSection")}</Text>
            <ColorRow label={t("cockpit.graph.nodeColor")} field="nodeColor" value={graph.nodeColor} onChange={(value) => onSetGraph({ nodeColor: value }, scope)} />
            <ColorRow label={t("cockpit.graph.selectedColor")} field="selectedColor" value={graph.selectedColor} onChange={(value) => onSetGraph({ selectedColor: value }, scope)} />
            <ColorRow label={t("cockpit.graph.mutedColor")} field="mutedColor" value={graph.mutedColor} onChange={(value) => onSetGraph({ mutedColor: value }, scope)} />
            <ColorRow label={t("cockpit.graph.edgeColor")} field="edgeColor" value={graph.edgeColor} onChange={(value) => onSetGraph({ edgeColor: value }, scope)} />
            <ColorRow label={t("cockpit.graph.edgeHighlight")} field="edgeHighlight" value={graph.edgeHighlight} onChange={(value) => onSetGraph({ edgeHighlight: value }, scope)} />
            <ColorRow label={t("cockpit.graph.labelColor")} field="labelColor" value={graph.labelColor} onChange={(value) => onSetGraph({ labelColor: value }, scope)} />
            <ColorRow label={t("cockpit.graph.background")} field="background" value={graph.background} onChange={(value) => onSetGraph({ background: value }, scope)} />
            <ColorRow label={t("cockpit.graph.nodeFill")} field="nodeFill" value={graph.nodeFill} onChange={(value) => onSetGraph({ nodeFill: value }, scope)} />
            <ColorRow label={t("cockpit.graph.border")} field="border" value={graph.border} onChange={(value) => onSetGraph({ border: value }, scope)} />
            <Stepper
              isDark={isDark}
              label={t("cockpit.graph.nodeSize")}
              value={graph.nodeSize}
              min={3}
              max={12}
              step={0.5}
              format={(value) => String(value)}
              onChange={(value) => onSetGraph({ nodeSize: value }, scope)}
            />
            <Stepper
              isDark={isDark}
              label={t("cockpit.graph.edgeWidth")}
              value={graph.edgeWidth}
              min={0.4}
              max={3}
              step={0.1}
              format={(value) => value.toFixed(1)}
              onChange={(value) => onSetGraph({ edgeWidth: value }, scope)}
            />
            <Stepper
              isDark={isDark}
              label={t("cockpit.graph.labelSize")}
              value={graph.labelSize}
              min={8}
              max={16}
              step={1}
              format={(value) => String(value)}
              onChange={(value) => onSetGraph({ labelSize: value }, scope)}
            />
            <Toggle
              isDark={isDark}
              label={t("cockpit.graph.classicLabels")}
              value={graph.labels}
              onChange={(value) => onSetGraph({ labels: value }, scope)}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  dismiss: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: "#e0e0e0",
    backgroundColor: "#ffffff",
    paddingTop: 12,
    paddingHorizontal: 14,
  },
  sheetDark: { borderColor: ghColors.border, backgroundColor: ghColors.panel },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  headerText: { flex: 1 },
  title: { fontFamily: typography.sans, fontSize: 15, fontWeight: "600", color: "#0a0a0a" },
  subtitle: { marginTop: 2, fontFamily: typography.mono, fontSize: typography.badge, color: "#666666" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingVertical: 10, gap: 8 },
  sectionTitle: {
    marginTop: 8,
    fontFamily: typography.mono,
    fontSize: typography.badge,
    color: "#666666",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  fieldLabel: { fontFamily: typography.sans, fontSize: 12, color: "#666666" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 34 },
  rowLabel: { flexShrink: 1, fontFamily: typography.sans, fontSize: 13, color: "#0a0a0a" },
  segment: { flexDirection: "row", borderWidth: 1, borderColor: "#d0d7de", borderRadius: 6, overflow: "hidden", alignSelf: "flex-start" },
  segmentDark: { borderColor: ghColors.border },
  segmentItem: { paddingHorizontal: 10, paddingVertical: 5 },
  segmentItemActive: { backgroundColor: ghColors.accent },
  segmentText: { fontFamily: typography.mono, fontSize: 11, color: "#666666" },
  segmentTextActive: { color: "#0d1117", fontWeight: "700" },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepButton: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#d0d7de",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f6f8fa",
  },
  stepButtonDark: { borderColor: ghColors.border, backgroundColor: ghColors.elevated },
  stepText: { fontFamily: typography.mono, fontSize: 15, color: "#0a0a0a" },
  stepValue: { minWidth: 38, textAlign: "center", fontFamily: typography.mono, fontSize: 12, color: "#0969da" },
  accentDark: { color: ghColors.accent },
  swatches: { flexDirection: "row", gap: 6 },
  swatchShell: { padding: 3, borderRadius: 999, borderWidth: 1, borderColor: "transparent" },
  swatchActive: { borderColor: ghColors.accent },
  swatch: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: "rgba(0,0,0,0.18)" },
  reset: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "#f0b5a8",
    borderRadius: 6,
    backgroundColor: "#fff5f2",
  },
  resetDark: { borderColor: "rgba(247,129,102,0.4)", backgroundColor: "rgba(247,129,102,0.10)" },
  resetText: { fontFamily: typography.mono, fontSize: 11, color: ghColors.coral },
  textDark: { color: ghColors.text },
  metaDark: { color: ghColors.muted },
})
