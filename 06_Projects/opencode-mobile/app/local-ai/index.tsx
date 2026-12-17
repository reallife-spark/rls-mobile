import { useCallback } from "react"
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { router, useFocusEffect } from "expo-router"
import { useTranslation } from "react-i18next"
import { ghColors } from "../../src/lib/cockpit/tokens"
import { useLocalAi } from "../../src/stores/local-ai"
import { useLocalAiConversations } from "../../src/stores/local-ai-conversations"
import { DEFAULT_MODEL_ID, modelById } from "../../src/lib/local-ai/catalog"
import { relativeBucket, type Conversation } from "../../src/lib/local-ai/conversations"

/**
 * The conversation list is the entry point to the local model: one row per
 * saved chat, newest first. Nothing here talks to the engine — opening a row
 * loads the model in the chat screen, so listing stays instant.
 */
export default function LocalAiConversationsScreen() {
  const { t } = useTranslation()
  const modelId = useLocalAi((state) => state.modelId)
  const conversations = useLocalAiConversations((state) => state.conversations)
  const loadConversations = useLocalAiConversations((state) => state.load)
  const createConversation = useLocalAiConversations((state) => state.create)
  const removeConversation = useLocalAiConversations((state) => state.remove)

  useFocusEffect(
    useCallback(() => {
      void loadConversations()
    }, [loadConversations]),
  )

  const start = useCallback(() => {
    const conversation = createConversation(modelId ?? DEFAULT_MODEL_ID)
    router.push({ pathname: "/local-ai/chat", params: { id: conversation.id } })
  }, [createConversation, modelId])

  const open = useCallback((conversation: Conversation) => {
    router.push({ pathname: "/local-ai/chat", params: { id: conversation.id } })
  }, [])

  const confirmDelete = useCallback(
    (conversation: Conversation) => {
      Alert.alert(t("localAi.conversations.delete"), t("localAi.conversations.deleteConfirm"), [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.delete"),
          style: "destructive",
          onPress: () => void removeConversation(conversation.id),
        },
      ])
    },
    [removeConversation, t],
  )

  const now = Date.now()

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} testID="local-ai-conversations">
        <TouchableOpacity style={styles.newChat} onPress={start} accessibilityRole="button" testID="local-ai-new-chat">
          <Ionicons name="add-circle-outline" size={22} color={ghColors.bg} />
          <Text style={styles.newChatText}>{t("localAi.conversations.newChat")}</Text>
        </TouchableOpacity>

        {conversations.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="chatbubbles-outline" size={28} color={ghColors.muted} />
            <Text style={styles.emptyTitle}>{t("localAi.conversations.empty")}</Text>
            <Text style={styles.emptyHint}>{t("localAi.conversations.emptyHint")}</Text>
          </View>
        ) : (
          conversations.map((conversation) => {
            const bucket = relativeBucket(now, conversation.updatedAt)
            const meta = [
              modelById(conversation.modelId)?.name ?? conversation.modelId,
              bucket.unit === "now"
                ? t("localAi.conversations.now")
                : t(`localAi.conversations.${bucket.unit}`, { count: bucket.value }),
              t("localAi.conversations.messages", { count: conversation.messages.length }),
            ].join(" · ")
            return (
              <View key={conversation.id} style={styles.row}>
                <TouchableOpacity
                  style={styles.rowMain}
                  onPress={() => open(conversation)}
                  accessibilityRole="button"
                  testID={`local-ai-conversation-${conversation.id}`}
                >
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {conversation.title || t("localAi.conversations.untitled")}
                  </Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {meta}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.rowAction}
                  onPress={() => confirmDelete(conversation)}
                  accessibilityRole="button"
                  testID={`local-ai-conversation-delete-${conversation.id}`}
                >
                  <Ionicons name="trash-outline" size={18} color={ghColors.muted} />
                </TouchableOpacity>
              </View>
            )
          })
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: ghColors.bg },
  content: { padding: 16, paddingBottom: 32, gap: 10 },
  newChat: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: ghColors.accent,
    borderRadius: 10,
    paddingVertical: 12,
  },
  newChatText: { fontSize: 15, fontWeight: "700", color: ghColors.bg },
  empty: { alignItems: "center", gap: 6, paddingTop: 60, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 15, fontWeight: "600", color: ghColors.text },
  emptyHint: { fontSize: 12, color: ghColors.muted, textAlign: "center", lineHeight: 18 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: ghColors.panel,
    borderWidth: 1,
    borderColor: ghColors.border,
    borderRadius: 10,
  },
  rowMain: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 3 },
  rowTitle: { fontSize: 15, fontWeight: "600", color: ghColors.text },
  rowMeta: { fontSize: 12, color: ghColors.muted },
  rowAction: { paddingHorizontal: 14, paddingVertical: 16 },
})
