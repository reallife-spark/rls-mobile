import { useCallback, useEffect, useMemo, useState } from "react"
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native"
import { WebView } from "react-native-webview"
import { useTranslation } from "react-i18next"
import { useConnections } from "../../stores/connections"
import {
  OFFICE_WOPI_INTERNAL_URL,
  buildEditorUrlForFile,
  isDraftOfficeFile,
  manifestFromPayload,
  officeWopiUrlForConnection,
  parseDiscoveryActions,
  resolveOfficeDocumentById,
  type OfficeFile,
} from "../../lib/cockpit/office"
import { supportedOfficeTypes, templatesForTypes, type OfficeTemplate } from "../../lib/cockpit/office-templates"
import { ghColors, typography } from "../../lib/cockpit/tokens"
import { Badge } from "./Badge"
import { PaneHeader } from "./PaneHeader"

/** Desktop workspace: Collabora landing (types/templates) + same-window editor. */
export function DesktopLeaf({ testID }: { testID?: string }) {
  const { t } = useTranslation()
  const connectionUrl = useConnections((state) => state.activeConnection?.url ?? "")
  const wopiBase = officeWopiUrlForConnection(connectionUrl)
  const [files, setFiles] = useState<OfficeFile[]>([])
  const [actions, setActions] = useState<Map<string, string>>(new Map())
  const [activeFile, setActiveFile] = useState<OfficeFile | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [mode, setMode] = useState<"landing" | "editor">("landing")
  const [reloadKey, setReloadKey] = useState(0)

  const load = useCallback(async () => {
    if (!wopiBase) {
      setFiles([])
      setUrl(null)
      setError(t("cockpit.desktop.noConnection"))
      return
    }
    setLoading(true)
    setError("")
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12000)
    try {
      const [discoveryRes, manifestRes] = await Promise.all([
        fetch(`${wopiBase}/hosting/discovery`, { signal: controller.signal }),
        fetch(`${wopiBase}/manifest.json`, { signal: controller.signal }),
      ])
      if (!discoveryRes.ok) throw new Error(`discovery ${discoveryRes.status}`)
      if (!manifestRes.ok) throw new Error(`manifest ${manifestRes.status}`)
      const parsedActions = parseDiscoveryActions(await discoveryRes.text())
      const parsedFiles = manifestFromPayload(await manifestRes.json())
      setActions(parsedActions)
      setFiles(parsedFiles)
      // The landing is the default surface; never auto-open a document.
      setActiveFile((current) => {
        if (!current) return current
        return resolveOfficeDocumentById(parsedFiles, current.id) ?? current
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("cockpit.desktop.offline"))
    } finally {
      clearTimeout(timer)
      setLoading(false)
    }
  }, [t, wopiBase])

  useEffect(() => { void load() }, [load, reloadKey])

  const templates = useMemo(() => templatesForTypes(supportedOfficeTypes(actions)), [actions])

  const openFile = (file: OfficeFile) => {
    const nextUrl = buildEditorUrlForFile(actions, OFFICE_WOPI_INTERNAL_URL, file)
    if (!nextUrl) {
      setError(t("cockpit.desktop.noEditor"))
      return
    }
    setActiveFile(file)
    setUrl(nextUrl)
    setMode("editor")
    setError("")
  }

  const openTemplate = (template: OfficeTemplate) => {
    // No create endpoint guaranteed on mobile; open an existing matching file or explain the draft flow.
    const match = files.find((f) => f.label.toLowerCase().endsWith(`.${template.ext}`) && !isDraftOfficeFile(f)) ?? files.find((f) => f.label.toLowerCase().endsWith(`.${template.ext}`))
    if (match) {
      openFile(match)
      return
    }
    setError(`No .${template.ext} file available yet. Ask AI to draft one, then review it here before saving to vault.`)
    setMode("landing")
  }

  return (
    <View style={s.leaf} testID={testID ?? "desktop-leaf"}>
      <PaneHeader
        title={t("cockpit.workspace.desktop")}
        subtitle={activeFile ? activeFile.label : "Collabora"}
        right={
          <View style={s.headerRight}>
            <Badge
              label={url && mode === "editor"
                ? t("cockpit.desktop.live")
                : error
                  ? t("cockpit.desktop.offline")
                  : t("cockpit.desktop.ready")}
              tone={url && mode === "editor" ? "green" : error ? "muted" : "accent"}
            />
            <TouchableOpacity onPress={() => setMode("landing")} hitSlop={8} accessibilityRole="button" testID="desktop-new"><Text style={s.actionText}>New</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => setReloadKey((v) => v + 1)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("cockpit.desktop.retry")} testID="desktop-retry"><Text style={s.actionText}>{t("cockpit.desktop.retry")}</Text></TouchableOpacity>
          </View>
        }
      />

      {mode === "editor" && activeFile ? (
        <View style={s.editorWrap}>
          {isDraftOfficeFile(activeFile) && (
            <View style={s.draftBanner} testID="desktop-draft-banner">
              <Text style={s.draftText}>Draft — review before saving to vault</Text>
              <Text style={s.draftSub}>Save/promote is explicit. Ask AI to revise, or save to vault when ready.</Text>
            </View>
          )}
          {url ? (
            <WebView
              key={url}
              testID="desktop-webview"
              source={{ uri: url }}
              style={s.web}
              originWhitelist={["*"]}
              javaScriptEnabled
              domStorageEnabled
              allowsInlineMediaPlayback
              mixedContentMode="always"
              setSupportMultipleWindows={false}
              startInLoadingState
              onError={() => { setUrl(null); setMode("landing"); setError(t("cockpit.desktop.offline")) }}
              onHttpError={(event) => { setUrl(null); setMode("landing"); setError(`${t("cockpit.desktop.offline")} (${event.nativeEvent.statusCode})`) }}
              renderLoading={() => <View style={s.state}><ActivityIndicator size="small" color={ghColors.muted} /><Text style={s.hint}>{t("cockpit.desktop.loading")}</Text></View>}
            />
          ) : <View style={s.state}><Text style={s.hint}>{error || t("cockpit.desktop.noEditor")}</Text></View>}
        </View>
      ) : (
        <ScrollView style={s.landing} contentContainerStyle={s.landingContent} testID="desktop-landing">
          <Text style={s.sectionTitle}>Open a document</Text>
          <Text style={s.hintSmall}>Choose a file type to open its first document, or pick one from the list below. AI drafts should be reviewed here before saving to vault.</Text>

          <Text style={s.sectionLabel}>File types</Text>
          <View style={s.grid}>
            {templates.map((tpl) => (
              <TouchableOpacity key={tpl.id} style={s.card} onPress={() => openTemplate(tpl)} testID={`desktop-template-${tpl.id}`} accessibilityRole="button">
                <Text style={s.cardTitle}>{tpl.label}</Text>
                <Text style={s.cardMeta}>.{tpl.ext}</Text>
                <Text style={s.cardDesc}>{tpl.description}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={s.sectionLabel}>Available documents</Text>
          <View style={s.list}>
            {files.map((file) => (
              <TouchableOpacity key={file.id} style={s.row} onPress={() => openFile(file)} testID={`desktop-file-${file.id}`} accessibilityRole="button">
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>{file.label}</Text>
                  <Text style={s.rowMeta} numberOfLines={1}>{file.repo ? `${file.repo}${file.path ? ` · ${file.path}` : ""}` : file.path || "shared document"}</Text>
                </View>
                {isDraftOfficeFile(file) && <Badge label="Draft" tone="amber" />}
              </TouchableOpacity>
            ))}
            {!files.length && !loading && <Text style={s.hintSmall}>No documents found in manifest.</Text>}
          </View>

          {loading && <View style={s.stateInline}><ActivityIndicator size="small" color={ghColors.muted} /><Text style={s.hint}>{t("cockpit.desktop.loading")}</Text></View>}
          {!!error && <Text style={s.errorText}>{error}</Text>}
        </ScrollView>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  leaf: { flex: 1, backgroundColor: ghColors.bg },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  actionText: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.accent },
  editorWrap: { flex: 1 },
  draftBanner: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "#2d1f00", borderBottomWidth: 1, borderBottomColor: ghColors.amber, gap: 2 },
  draftText: { fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.amber, fontWeight: "600" },
  draftSub: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted },
  web: { flex: 1, backgroundColor: "#ffffff" },
  landing: { flex: 1 },
  landingContent: { padding: 12, gap: 10 },
  sectionTitle: { fontFamily: typography.sans, fontSize: 16, color: ghColors.text, fontWeight: "600" },
  sectionLabel: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted, marginTop: 4, textTransform: "uppercase" },
  hintSmall: { fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.muted, lineHeight: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { width: 160, padding: 10, borderWidth: 1, borderColor: ghColors.border, borderRadius: 8, backgroundColor: ghColors.panel, gap: 4 },
  cardTitle: { fontFamily: typography.sans, fontSize: typography.detail, color: ghColors.text, fontWeight: "600" },
  cardMeta: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.accent },
  cardDesc: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted },
  list: { gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderWidth: 1, borderColor: ghColors.border, borderRadius: 8, backgroundColor: ghColors.panel },
  rowTitle: { fontFamily: typography.sans, fontSize: typography.detail, color: ghColors.text },
  rowMeta: { fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted, marginTop: 2 },
  state: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  stateInline: { alignItems: "center", gap: 8, padding: 16 },
  hint: { maxWidth: 360, textAlign: "center", fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.muted },
  errorText: { fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.coral },
})
