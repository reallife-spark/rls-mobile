import { useMemo } from "react"
import { View, Text, TouchableOpacity, StyleSheet } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import BottomSheet, { BottomSheetBackdrop, BottomSheetFlatList } from "@gorhom/bottom-sheet"
import { useTranslation } from "react-i18next"
import { useLocalAi } from "../../stores/local-ai"
import {
  CAG_MODES,
  FUSION_MODES,
  RAG_MODES,
  RETRIEVAL_SCOPES,
  RETRIEVAL_SOURCES,
  type RetrievalSettings,
  type RetrievalSource,
} from "../../lib/local-ai/context-mode"

/** The retrieval settings that open a choice submenu. */
export type RetrievalField = "rag" | "cag" | "fusion" | "scope" | "sources"

interface OptionRow {
  value: string
  label: string
  description: string
}

interface Props {
  sheetRef: React.RefObject<BottomSheet | null>
  field: RetrievalField | null
  isDark: boolean
}

const SNAP_POINTS = ["70%"]

/**
 * Choice submenu for one retrieval setting. Single-choice fields (RAG, CAG,
 * fusion, scope) pick a value and close; sources is multi-select and stays
 * open so several sources can be combined. The store normalises every write
 * (including keeping at least one source), so this sheet only renders state.
 */
export function RetrievalSheet({ sheetRef, field, isDark }: Props) {
  const { t } = useTranslation()
  const retrieval = useLocalAi((state) => state.retrieval)
  const setRetrieval = useLocalAi((state) => state.setRetrieval)
  const toggleRetrievalSource = useLocalAi((state) => state.toggleRetrievalSource)

  const isSources = field === "sources"
  const title = field ? t(`settings.retrieval.${field}.label`) : ""

  const options = useMemo<OptionRow[]>(() => {
    if (!field) return []
    if (field === "sources") {
      return RETRIEVAL_SOURCES.map((source) => ({
        value: source,
        label: t(`settings.retrieval.sources.${source}.label`),
        description: t(`settings.retrieval.sources.${source}.description`),
      }))
    }
    const values =
      field === "rag"
        ? RAG_MODES
        : field === "cag"
          ? CAG_MODES
          : field === "fusion"
            ? FUSION_MODES
            : RETRIEVAL_SCOPES
    return values.map((value) => ({
      value,
      label: t(`settings.retrieval.${field}.${value}`),
      description: t(`settings.retrieval.${field}.${value}Hint`),
    }))
  }, [field, t])

  const isSelected = (value: string): boolean => {
    if (!field) return false
    if (field === "sources") return retrieval.sources.includes(value as RetrievalSource)
    return retrieval[field] === value
  }

  const handleSelect = (value: string) => {
    if (!field) return
    if (field === "sources") {
      const source = value as RetrievalSource
      void toggleRetrievalSource(source, !retrieval.sources.includes(source))
      return
    }
    void setRetrieval({ [field]: value } as Partial<RetrievalSettings>)
    sheetRef.current?.close()
  }

  return (
    <BottomSheet
      ref={sheetRef}
      index={-1}
      snapPoints={SNAP_POINTS}
      enableDynamicSizing={false}
      enablePanDownToClose
      backgroundStyle={isDark ? s.sheetDark : s.sheet}
      handleIndicatorStyle={{ backgroundColor: isDark ? "#666666" : "#cccccc" }}
      backdropComponent={(props) => (
        <BottomSheetBackdrop {...props} disappearsOnIndex={-1} appearsOnIndex={0} opacity={0.5} />
      )}
    >
      <View style={s.header}>
        <Text style={[s.title, isDark && s.textWhite]}>{title}</Text>
        {isSources ? (
          <Text style={[s.subtitle, isDark && s.metaDark]}>
            {t("settings.retrieval.sources.hint")}
          </Text>
        ) : null}
      </View>
      <BottomSheetFlatList
        data={options}
        keyExtractor={(item: OptionRow) => item.value}
        renderItem={({ item }: { item: OptionRow }) => {
          const active = isSelected(item.value)
          const testIdField = field ?? "none"
          return (
            <TouchableOpacity
              style={[
                s.row,
                isDark && s.rowDark,
                active && (isDark ? s.rowSelectedDark : s.rowSelected),
              ]}
              onPress={() => handleSelect(item.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              testID={`settings-retrieval-option-${testIdField}-${item.value}`}
            >
              <View style={s.rowText}>
                <Text style={[s.rowName, isDark && s.textWhite]}>{item.label}</Text>
                <Text style={[s.rowDesc, isDark && s.metaDark]}>{item.description}</Text>
              </View>
              <Ionicons
                name={active ? "checkmark-circle" : "ellipse-outline"}
                size={22}
                color={active ? ghAccent : isDark ? "#666666" : "#cccccc"}
              />
            </TouchableOpacity>
          )
        }}
        contentContainerStyle={s.content}
      />
    </BottomSheet>
  )
}

const ghAccent = "#58a6ff"

const s = StyleSheet.create({
  sheet: { backgroundColor: "#ffffff" },
  sheetDark: { backgroundColor: "#1a1a1a" },
  header: { paddingHorizontal: 16, paddingBottom: 10, gap: 2 },
  title: { fontSize: 18, fontWeight: "700", color: "#0a0a0a" },
  subtitle: { fontSize: 12, color: "#999999" },
  textWhite: { color: "#ffffff" },
  metaDark: { color: "#666666" },
  content: { paddingBottom: 40 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#e5e5e5",
  },
  rowDark: { borderBottomColor: "#2a2a2a" },
  rowSelected: { backgroundColor: "#f0f7ff" },
  rowSelectedDark: { backgroundColor: "#18263a" },
  rowText: { flex: 1 },
  rowName: { fontSize: 15, fontWeight: "600", color: "#0a0a0a" },
  rowDesc: { fontSize: 12, color: "#999999", marginTop: 2 },
})
