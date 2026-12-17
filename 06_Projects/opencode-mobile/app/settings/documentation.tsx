import { useMemo, useRef, useState } from "react"
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useTranslation } from "react-i18next"
import { Markdown } from "../../src/components/markdown"
import { ghColors } from "../../src/lib/cockpit/tokens"
import { helpPages, type HelpPage } from "../../src/lib/help"

type Audience = HelpPage["audience"]

const AUDIENCES: Audience[] = ["user", "developer"]

export default function DocumentationScreen() {
  const isDark = useColorScheme() === "dark"
  const { t, i18n } = useTranslation()
  const [audience, setAudience] = useState<Audience>("user")
  const [query, setQuery] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const scrollRef = useRef<ScrollView>(null)

  const pages = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return helpPages(audience).filter((page) => {
      if (!needle) return true
      return [page.title, page.summary, page.body].some((text) => text.toLowerCase().includes(needle))
    })
  }, [audience, query])
  const selected = helpPages("user")
    .concat(helpPages("developer"))
    .find((page) => page.id === selectedId)

  const openPage = (id: string) => {
    setSelectedId(id)
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: 0, animated: false }))
  }

  const selectAudience = (next: Audience) => {
    setAudience(next)
    setSelectedId(null)
  }

  if (selected) {
    return (
      <ScrollView
        ref={scrollRef}
        style={[styles.container, isDark && styles.containerDark]}
        contentContainerStyle={styles.content}
        testID="documentation-page"
      >
        <TouchableOpacity
          onPress={() => setSelectedId(null)}
          style={styles.back}
          testID="documentation-back"
          accessibilityRole="button"
          accessibilityLabel={t("settings.documentation.back")}
        >
          <Ionicons name="chevron-back" size={18} color={isDark ? ghColors.accent : "#0969da"} />
          <Text style={[styles.backText, isDark && styles.linkDark]}>{t("settings.documentation.back")}</Text>
        </TouchableOpacity>
        <Markdown>{selected.body}</Markdown>
      </ScrollView>
    )
  }

  const language = i18n.resolvedLanguage || i18n.language

  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.container, isDark && styles.containerDark]}
      contentContainerStyle={styles.content}
      testID="documentation-screen"
    >
      <View style={[styles.tabs, isDark && styles.tabsDark]}>
        {AUDIENCES.map((item) => {
          const active = item === audience
          return (
            <TouchableOpacity
              key={item}
              onPress={() => selectAudience(item)}
              style={[styles.tab, active && styles.tabActive]}
              testID={`documentation-tab-${item}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {t(`settings.documentation.${item}Tab`)}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t("settings.documentation.searchPlaceholder")}
        placeholderTextColor={isDark ? ghColors.muted : "#6e7781"}
        style={[styles.search, isDark && styles.inputDark]}
        testID="documentation-search"
        autoCorrect={false}
        autoCapitalize="none"
      />

      {language && !language.toLowerCase().startsWith("en") ? (
        <Text style={[styles.notice, isDark && styles.mutedDark]}>
          {t("settings.documentation.englishOnly")}
        </Text>
      ) : null}

      {pages.map((page) => (
        <TouchableOpacity
          key={page.id}
          onPress={() => openPage(page.id)}
          style={[styles.card, isDark && styles.cardDark]}
          testID={`documentation-page-${page.id}`}
          accessibilityRole="button"
        >
          <View style={styles.cardBody}>
            <Text style={[styles.cardTitle, isDark && styles.textDark]}>{page.title}</Text>
            <Text style={[styles.cardSummary, isDark && styles.mutedDark]}>{page.summary}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={ghColors.muted} />
        </TouchableOpacity>
      ))}

      {pages.length === 0 ? (
        <Text style={[styles.notice, isDark && styles.mutedDark]}>
          {t("settings.documentation.noResults")}
        </Text>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#ffffff" },
  containerDark: { backgroundColor: ghColors.bg },
  content: { padding: 16, paddingBottom: 40 },
  tabs: {
    flexDirection: "row",
    backgroundColor: "#f6f8fa",
    borderRadius: 10,
    padding: 3,
    marginBottom: 12,
  },
  tabsDark: { backgroundColor: ghColors.panel, borderColor: ghColors.border, borderWidth: 1 },
  tab: { flex: 1, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 8, alignItems: "center" },
  tabActive: { backgroundColor: "#ffffff" },
  tabText: { fontSize: 12, fontWeight: "600", color: "#57606a", textAlign: "center" },
  tabTextActive: { color: "#0a0a0a" },
  search: {
    borderWidth: 1,
    borderColor: "#d0d7de",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: "#0a0a0a",
    backgroundColor: "#ffffff",
    marginBottom: 12,
  },
  inputDark: { backgroundColor: ghColors.panel, borderColor: ghColors.border, color: ghColors.text },
  notice: { fontSize: 12, lineHeight: 18, color: "#57606a", marginBottom: 12 },
  mutedDark: { color: ghColors.muted },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#d0d7de",
    backgroundColor: "#ffffff",
    marginBottom: 8,
  },
  cardDark: { backgroundColor: ghColors.panel, borderColor: ghColors.border },
  cardBody: { flex: 1, gap: 3 },
  cardTitle: { fontSize: 15, fontWeight: "600", color: "#0a0a0a" },
  cardSummary: { fontSize: 12, lineHeight: 17, color: "#57606a" },
  textDark: { color: ghColors.text },
  back: { flexDirection: "row", alignItems: "center", gap: 2, marginBottom: 12, alignSelf: "flex-start" },
  backText: { fontSize: 13, fontWeight: "600", color: "#0969da" },
  linkDark: { color: ghColors.accent },
})
