import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTranslation } from "react-i18next"
import { ghColors, typography } from "../../lib/cockpit/tokens"

export interface FilePreviewSheetProps {
  visible: boolean
  address: string
  content: string
  loading: boolean
  error: string | null
  onClose: () => void
}

/** Read-only view of one context file, fetched through the daemon. The header
 *  always shows the full address the local model would receive. */
export function FilePreviewSheet({ visible, address, content, loading, error, onClose }: FilePreviewSheetProps) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.dismiss} activeOpacity={1} onPress={onClose} accessibilityLabel={t("localAi.context.close")} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} testID="context-file-preview">
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>{t("localAi.context.previewTitle")}</Text>
              <Text style={styles.address} numberOfLines={2}>{address}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityRole="button" testID="context-file-preview-close">
              <Ionicons name="close" size={22} color={ghColors.muted} />
            </TouchableOpacity>
          </View>
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={ghColors.accent} />
              <Text style={styles.muted}>{t("localAi.context.previewLoading")}</Text>
            </View>
          ) : error ? (
            <Text style={styles.error}>{error}</Text>
          ) : content ? (
            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
              <Text style={styles.code} selectable>{content}</Text>
            </ScrollView>
          ) : (
            <Text style={styles.muted}>{t("localAi.context.previewEmpty")}</Text>
          )}
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000088" },
  dismiss: { flex: 1 },
  sheet: { maxHeight: "82%", backgroundColor: ghColors.panel, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: ghColors.border },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: ghColors.border },
  headerText: { flex: 1, minWidth: 0 },
  title: { color: ghColors.text, fontFamily: typography.sans, fontSize: 14, fontWeight: "700" },
  address: { color: ghColors.muted, fontFamily: typography.mono, fontSize: 11, marginTop: 3 },
  body: { flexGrow: 0 },
  bodyContent: { padding: 14 },
  code: { color: ghColors.text, fontFamily: typography.mono, fontSize: 11, lineHeight: 16 },
  center: { alignItems: "center", gap: 8, paddingVertical: 32 },
  muted: { color: ghColors.muted, fontFamily: typography.sans, fontSize: 12, padding: 16 },
  error: { color: ghColors.coral, fontFamily: typography.sans, fontSize: 12, padding: 16 },
})
