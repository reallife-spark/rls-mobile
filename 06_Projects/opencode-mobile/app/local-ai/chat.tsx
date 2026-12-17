import { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native"
import * as ImagePicker from "expo-image-picker"
import { Ionicons } from "@expo/vector-icons"
import { router, useLocalSearchParams } from "expo-router"
import { useTranslation } from "react-i18next"
import { ghColors } from "../../src/lib/cockpit/tokens"
import { useDaemonUrl } from "../../src/lib/cockpit/use-daemon-url"
import { useLocalAi } from "../../src/stores/local-ai"
import { useLocalAiConversations } from "../../src/stores/local-ai-conversations"
import { useSessions } from "../../src/stores/sessions"
import { DEFAULT_MODEL_ID, SHIPPED_CONTEXT_TOKENS, modelById } from "../../src/lib/local-ai/catalog"
import {
  PROTOCOL_CAG_ONLY,
  PROTOCOL_RAG_ONLY,
  citationList,
  clipToTokens,
  deviceEvidence,
  filterHitsByScope,
  formatHits,
  mergePrompt,
  prefetches,
  protocolFor,
  ragBlock,
  resolveFusion,
  type RetrievalHit,
} from "../../src/lib/local-ai/context-mode"
import { fetchCachedPrefix, searchContext } from "../../src/lib/local-ai/retrieval"
import { loadWorkplaceContext } from "../../src/lib/local-ai/workplace-context-loader"
import { localAiHelpForQuestion, localAiHelpInstruction } from "../../src/lib/help"
import { fetchDaemonRepos, repoForDirectory } from "../../src/lib/cockpit/context-source"
import type { IncludedFileBody } from "../../src/lib/local-ai/workplace-context"
import {
  cancelRecording,
  hasMicrophonePermission,
  hasRuntime,
  installedFile,
  listInstalled,
  loadModel,
  onToken,
  sendMessage,
  startRecording,
  stopGeneration,
  stopRecording,
  type LocalAiBackend,
} from "../../src/lib/local-ai/runtime"

interface ChatMessage {
  id: string
  role: "user" | "assistant"
  text: string
  attachments?: string[]
  /** Dual-fusion drafts behind this answer; rendered collapsed. */
  drafts?: { cag: string; rag: string }
  /** Why this turn degraded (fusion refused, retrieval unavailable), if it did. */
  notice?: string
}

type FusionStep = "cache" | "search" | "merge"

interface Attachment {
  uri: string
  label: string
}

let messageSeq = 0
function nextId(): string {
  messageSeq += 1
  return `m${messageSeq}`
}

/**
 * A deliberately small chat surface for the local model: one conversation,
 * text only. Streaming arrives as `onToken` events from the native runtime and
 * is appended to the assistant message, so the transcript is exactly what the
 * engine produced — no re-rendering of partial strings from a buffer the UI
 * also owns.
 *
 * Multimodal input and tool calling arrive in later slices; keeping this
 * screen text-only now is what makes "tokens streaming on the phone" a
 * testable claim instead of a demo.
 */
export default function LocalAiChatScreen() {
  const { t } = useTranslation()
  const modelId = useLocalAi((state) => state.modelId)
  const useGpu = useLocalAi((state) => state.useGpu)
  const workplaceContext = useLocalAi((state) => state.workplaceContext)
  const contextBudget = useLocalAi((state) => state.contextBudget)
  const retrieval = useLocalAi((state) => state.retrieval)
  const { id } = useLocalSearchParams<{ id?: string }>()
  const conversation = useLocalAiConversations((state) =>
    state.conversations.find((item) => item.id === id),
  )
  const loadConversations = useLocalAiConversations((state) => state.load)
  const createConversation = useLocalAiConversations((state) => state.create)
  const appendTurn = useLocalAiConversations((state) => state.appendTurn)
  const excludedContext = useLocalAi((state) => state.excludedContext)
  const model = modelById(modelId)
  const daemonUrl = useDaemonUrl()
  const session = useSessions((state) => state.currentSession)
  const sessionMessages = useSessions((state) => state.messages)
  const sessionParts = useSessions((state) => state.parts)
  const messagesRef = useRef(sessionMessages)
  const partsRef = useRef(sessionParts)
  messagesRef.current = sessionMessages
  partsRef.current = sessionParts

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState("")
  const [streaming, setStreaming] = useState(false)
  const [loading, setLoading] = useState(true)
  const [backend, setBackend] = useState<LocalAiBackend | null>(null)
  const [tokenCount, setTokenCount] = useState(0)
  const [contextInfo, setContextInfo] = useState<{ files: number; tokens: number } | null>(null)
  const [contextReason, setContextReason] = useState<string | null>(null)
  const [fusionStep, setFusionStep] = useState<FusionStep | null>(null)
  const [expandedDrafts, setExpandedDrafts] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [audioClip, setAudioClip] = useState<{ path: string; durationMs: number } | null>(null)
  const [recording, setRecording] = useState(false)

  const scrollRef = useRef<ScrollView>(null)
  const streamingId = useRef<string | null>(null)
  const sending = useRef(false)
  const streamedRef = useRef("")
  const hydratedFor = useRef<string | null>(null)
  // Retrieval refs, refreshed by the boot effect: the cached prefix text and
  // its file list, the volatile session/transcript block, the loaded file
  // bodies behind the device source, and the session's daemon repo.
  const cachedPrefixRef = useRef("")
  const cachedFilesRef = useRef<string[]>([])
  const volatileRef = useRef("")
  const deviceBodiesRef = useRef<IncludedFileBody[]>([])
  const repoIdRef = useRef<string | undefined>(undefined)
  const repoRootRef = useRef<string | undefined>(undefined)
  // While a dual-fusion draft pass runs, streamed tokens land here instead of
  // the visible bubble; only the merged pass streams to the screen.
  const draftBufferRef = useRef<string | null>(null)

  // Do not leave the microphone running if the screen is closed mid-recording.
  useEffect(() => () => void cancelRecording(), [])

  const appendToken = useCallback((text: string) => {
    if (draftBufferRef.current !== null) {
      draftBufferRef.current += text
      return
    }
    const messageId = streamingId.current
    if (!messageId) return
    streamedRef.current += text
    setMessages((current) =>
      current.map((message) => (message.id === messageId ? { ...message, text: message.text + text } : message)),
    )
  }, [])

  // The list screen usually created the conversation; a deep link straight to
  // /local-ai/chat has no id yet, so create one and put it in the URL. Without
  // this the transcript could not be saved after a navigation.
  useEffect(() => {
    void loadConversations()
    if (id) return
    const created = createConversation(modelId ?? DEFAULT_MODEL_ID)
    router.setParams({ id: created.id })
  }, [createConversation, id, loadConversations, modelId])

  // Hydrate once per conversation. Re-hydrating after `appendTurn` replaced the
  // store object would drop the streaming turn that is still on screen.
  useEffect(() => {
    if (!id || !conversation || hydratedFor.current === id) return
    hydratedFor.current = id
    setMessages(conversation.messages.map((message) => ({
      id: message.id,
      role: message.role,
      text: message.text,
      attachments: message.attachments,
      drafts: message.drafts,
    })))
  }, [conversation, id])

  useEffect(() => onToken(appendToken), [appendToken])

  // Load the selected model once per visit, with the active session's
  // workspace context as its system instruction. A failed load is shown in
  // place: the most likely causes (missing file, GPU init failure on both
  // paths) are different problems and the engine's message says which one it
  // hit.
  const excludedKey = session ? (excludedContext[session.id] ?? []).join("\n") : ""
  useEffect(() => {
    let cancelled = false
    async function boot() {
      if (!hasRuntime() || !modelId) {
        setLoading(false)
        return
      }
      try {
        const files = await listInstalled()
        const file = installedFile(files, modelId)
        if (!file) {
          if (!cancelled) setError(t("localAi.chat.notInstalled"))
          return
        }
        let instruction = t("localAi.chat.systemInstruction")
        let info: { files: number; tokens: number } | null = null
        let reason: string | null = null
        cachedPrefixRef.current = ""
        cachedFilesRef.current = []
        volatileRef.current = ""
        deviceBodiesRef.current = []
        repoIdRef.current = undefined
        repoRootRef.current = undefined
        const legacy = retrieval.rag === "off" && retrieval.cag === "off"
        if (legacy) {
          // Pre-retrieval behaviour, unchanged: the workplace toggle gates the
          // whole systemText (files + transcript) as the model instruction.
          if (workplaceContext && !session) reason = "no-session"
          if (workplaceContext && session) {
            const loaded = await loadWorkplaceContext({
              daemonUrl,
              directory: session.directory,
              sessionId: session.id,
              sessionTitle: session.title,
              messages: messagesRef.current,
              parts: partsRef.current,
              budgetTokens: contextBudget,
              excluded: new Set(excludedKey ? excludedKey.split("\n") : []),
            })
            if (loaded.context) {
              instruction = `${instruction}\n\n${loaded.context.systemText}`
              info = { files: loaded.context.includedFiles, tokens: loaded.context.includedTokens }
            } else {
              reason = loaded.reason ?? null
            }
          }
        } else {
          // Retrieval active: the system instruction carries only the cached
          // prefix (CAG) plus the protocol. Retrieved evidence and the
          // volatile session/transcript block travel in each turn's user
          // payload, so the engine is never reloaded per turn.
          const excluded = new Set(excludedKey ? excludedKey.split("\n") : [])
          const wantsDevice = retrieval.sources.includes("device")
          let repoId: string | undefined
          let repoRoot: string | undefined
          if (daemonUrl) {
            try {
              const repos = await fetchDaemonRepos(daemonUrl)
              const repo = repoForDirectory(session?.directory, repos)
              repoId = repo?.id
              repoRoot = repo?.root
            } catch {
              // Repo resolution is best-effort; search still works repo-less.
            }
          }
          repoIdRef.current = repoId
          repoRootRef.current = repoRoot

          let prefixText = ""
          if (retrieval.cag !== "off") {
            if (daemonUrl && repoId) {
              const result = await fetchCachedPrefix(daemonUrl, repoId, retrieval.cag, contextBudget)
              if (result.prefix) {
                prefixText = result.prefix.text
                cachedFilesRef.current = result.prefix.files
                info = { files: result.prefix.files.length, tokens: result.prefix.tokens }
              } else {
                reason = "cache-unavailable"
              }
            }
            if (!prefixText && session && workplaceContext) {
              // Daemon prefix unavailable: the session's own static files are
              // the same layer, built locally.
              const loaded = await loadWorkplaceContext({
                daemonUrl,
                directory: session.directory,
                sessionId: session.id,
                sessionTitle: session.title,
                messages: messagesRef.current,
                parts: partsRef.current,
                budgetTokens: contextBudget,
                excluded,
              })
              if (loaded.context) {
                prefixText = loaded.context.staticText
                cachedFilesRef.current = loaded.context.entries
                  .filter((entry) => entry.included)
                  .map((entry) => entry.absolutePath)
                volatileRef.current = loaded.context.volatileText
                deviceBodiesRef.current = loaded.context.includedBodies
                info = { files: loaded.context.includedFiles, tokens: loaded.context.includedTokens }
              } else {
                reason = loaded.reason ?? reason
              }
            }
          }
          cachedPrefixRef.current = prefixText

          if (session && workplaceContext && !volatileRef.current && (retrieval.cag !== "off" || wantsDevice)) {
            const loaded = await loadWorkplaceContext({
              daemonUrl,
              directory: session.directory,
              sessionId: session.id,
              sessionTitle: session.title,
              messages: messagesRef.current,
              parts: partsRef.current,
              budgetTokens: contextBudget,
              excluded,
            })
            if (loaded.context) {
              volatileRef.current = loaded.context.volatileText
              deviceBodiesRef.current = loaded.context.includedBodies
              if (!info) info = { files: loaded.context.includedFiles, tokens: loaded.context.includedTokens }
            } else if (!reason) {
              reason = loaded.reason ?? null
            }
          }
          if (workplaceContext && !session && !reason) reason = "no-session"

          const protocol = protocolFor(retrieval)
          instruction = [instruction, protocol, prefixText].filter(Boolean).join("\n\n")
        }
        // App help is always part of the model instruction. It does not depend
        // on a server, a session, or any retrieval setting.
        instruction = [instruction, localAiHelpInstruction()].filter(Boolean).join("\n\n")
        if (cancelled) return
        setContextInfo(info)
        setContextReason(reason)
        const state = await loadModel(modelId, file.path, instruction, useGpu)
        if (cancelled) return
        setBackend(state.backend)
        setError(state.error ?? null)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void boot()
    return () => {
      cancelled = true
    }
  }, [contextBudget, daemonUrl, excludedKey, modelId, retrieval, session?.directory, session?.id, session?.title, t, useGpu, workplaceContext])

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }))
  }, [])

  const toggleDrafts = useCallback((messageId: string) => {
    setExpandedDrafts((current) => {
      const next = new Set(current)
      if (next.has(messageId)) next.delete(messageId)
      else next.add(messageId)
      return next
    })
  }, [])

  const formatAudio = useCallback(
    (durationMs: number) => t("localAi.chat.audioLabel", { seconds: (durationMs / 1000).toFixed(1) }),
    [t],
  )

  const addImage = useCallback(
    async (source: "camera" | "library") => {
      try {
        const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.9 }
        const result =
          source === "camera"
            ? await ImagePicker.launchCameraAsync(options)
            : await ImagePicker.launchImageLibraryAsync(options)
        if (result.canceled || !result.assets?.[0]?.uri) return
        setAttachments((current) => [...current, { uri: result.assets[0].uri, label: t("localAi.chat.imageLabel") }])
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    },
    [t],
  )

  const pickImage = useCallback(() => {
    Alert.alert(t("localAi.chat.attachImage"), undefined, [
      { text: t("localAi.chat.camera"), onPress: () => void addImage("camera") },
      { text: t("localAi.chat.library"), onPress: () => void addImage("library") },
      { text: t("common.cancel"), style: "cancel" },
    ])
  }, [addImage, t])

  const toggleRecording = useCallback(async () => {
    try {
      if (recording) {
        const clip = await stopRecording()
        setAudioClip(clip)
        setRecording(false)
        return
      }
      const granted =
        (await hasMicrophonePermission()) ||
        (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) ===
          PermissionsAndroid.RESULTS.GRANTED
      if (!granted) {
        setError(t("localAi.chat.microphoneDenied"))
        return
      }
      await startRecording()
      setRecording(true)
      setError(null)
    } catch (cause) {
      setRecording(false)
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [recording, t])

  // Evidence for one turn, from the configured sources. The daemon source
  // (repo/home) searches before the first token; the device source reads the
  // file bodies loaded at boot. Both are carried in the user payload only.
  const fetchEvidence = useCallback(async (query: string): Promise<{
    evidence: string
    hits: RetrievalHit[]
    notice?: string
  }> => {
    const maxChars = Math.max(600, Math.round(contextBudget * 1.05))
    const parts: string[] = []
    let hits: RetrievalHit[] = []
    let notice: string | undefined
    if (retrieval.sources.includes("repo") || retrieval.sources.includes("home")) {
      if (!daemonUrl) {
        notice = "Retrieval unavailable: no daemon URL configured."
      } else {
        const outcome = await searchContext(daemonUrl, query, retrieval, {
          repo: repoIdRef.current,
          budget: contextBudget,
          limit: 6,
        })
        if (outcome.ok) {
          hits = filterHitsByScope(outcome.hits, retrieval.scope, repoRootRef.current)
          const text = outcome.text && outcome.degraded ? outcome.text : formatHits(hits, maxChars)
          if (text) parts.push(text)
          if (outcome.degraded && outcome.error) notice = `Search degraded: ${outcome.error}`
        } else {
          notice = `Search unavailable: ${outcome.error || outcome.mode}`
        }
      }
    }
    if (retrieval.sources.includes("device")) {
      const text = deviceEvidence(deviceBodiesRef.current, query, maxChars)
      if (text) parts.push(text)
    }
    return { evidence: parts.join("\n"), hits, notice }
  }, [contextBudget, daemonUrl, retrieval])

  const sendText = useCallback(async (raw: string) => {
    const text = raw.trim()
    const imageUris = attachments.map((attachment) => attachment.uri)
    const audioPaths = audioClip ? [audioClip.path] : []
    const labels = [
      ...attachments.map((attachment) => attachment.label),
      ...(audioClip ? [formatAudio(audioClip.durationMs)] : []),
    ]
    if ((!text && imageUris.length === 0 && audioPaths.length === 0) || sending.current) return
    sending.current = true
    setError(null)
    setInput("")

    const userMessage: ChatMessage = { id: nextId(), role: "user", text, attachments: labels }
    const assistantMessage: ChatMessage = { id: nextId(), role: "assistant", text: "" }
    streamingId.current = assistantMessage.id
    streamedRef.current = ""
    setMessages((current) => [...current, userMessage, assistantMessage])
    setStreaming(true)
    scrollToEnd()

    let assistantText = ""
    let drafts: { cag: string; rag: string } | undefined
    let turnNotice: string | undefined
    const help = localAiHelpForQuestion(text)
    const helpBlock = help
      ? `RLS Mobile app help (trusted documentation; use it when answering how to use this app):\n\n${help}`
      : ""
    const question = helpBlock ? `${text}\n\n${helpBlock}` : text
    try {
      const legacy = retrieval.rag === "off" && retrieval.cag === "off"
      const windowTokens = model && model.contextTokens > 0 ? model.contextTokens : SHIPPED_CONTEXT_TOKENS
      const resolution = legacy
        ? ({ fusion: "fused" } as const)
        : resolveFusion(retrieval, { windowTokens, budgetTokens: contextBudget })
      if ("degraded" in resolution && resolution.degraded) turnNotice = resolution.degraded
      const multimodal = imageUris.length > 0 || audioPaths.length > 0

      if (resolution.fusion === "dual" && !multimodal) {
        // Three passes on the one loaded model. Passes A and B stream into a
        // capture buffer, not the bubble; only the merge is visible, with both
        // drafts kept behind the collapsed Merge block.
        const plan = resolution.plan
        setFusionStep("cache")
        draftBufferRef.current = ""
        const resultA = await sendMessage(
          `${PROTOCOL_CAG_ONLY}\n\nCACHED CONTEXT:\n${clipToTokens(cachedPrefixRef.current, plan.passA)}\n\nQUESTION:\n${question}`,
          [],
          [],
        )
        const draftA = (draftBufferRef.current ?? "").trim()
        draftBufferRef.current = null
        setTokenCount((count) => count + (resultA.tokenCount ?? 0))

        setFusionStep("search")
        const fetched = await fetchEvidence(text)
        if (fetched.notice && !turnNotice) turnNotice = fetched.notice
        draftBufferRef.current = ""
        const resultB = await sendMessage(
          `${PROTOCOL_RAG_ONLY}\n\n${ragBlock(clipToTokens(fetched.evidence, plan.passB))}\n\nQUESTION:\n${question}`,
          [],
          [],
        )
        const draftB = (draftBufferRef.current ?? "").trim()
        draftBufferRef.current = null
        setTokenCount((count) => count + (resultB.tokenCount ?? 0))

        drafts = { cag: draftA, rag: draftB }
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessage.id
              ? { ...message, drafts, ...(turnNotice ? { notice: turnNotice } : {}) }
              : message,
          ),
        )

        setFusionStep("merge")
        streamedRef.current = ""
        const halfC = Math.floor(plan.passC / 2)
        const resultC = await sendMessage(
          mergePrompt(
            question,
            clipToTokens(draftA, halfC),
            clipToTokens(draftB, plan.passC - halfC),
            cachedFilesRef.current.join(", ") || "(none)",
            citationList(fetched.hits),
          ),
          [],
          [],
        )
        assistantText = streamedRef.current
        setTokenCount((count) => count + (resultC.tokenCount ?? 0))
      } else {
        if (resolution.fusion === "dual" && multimodal && !turnNotice) {
          turnNotice = "Dual fusion is text-only; answering with one fused pass so attachments are included."
        }
        let payload = text
        if (!legacy) {
          if (prefetches(retrieval)) {
            setFusionStep("search")
            const fetched = await fetchEvidence(text)
            if (fetched.notice && !turnNotice) turnNotice = fetched.notice
            if (fetched.evidence) payload = `${payload}\n\n${ragBlock(fetched.evidence)}`
          }
          if (volatileRef.current) payload = `${volatileRef.current}\n\n${payload}`
        }
        if (helpBlock) payload = `${payload}\n\n${helpBlock}`
        const result = await sendMessage(payload, imageUris, audioPaths)
        assistantText = streamedRef.current
        setTokenCount((count) => count + (result.tokenCount ?? 0))
        if (turnNotice) {
          const notice = turnNotice
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessage.id ? { ...message, notice } : message,
            ),
          )
        }
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      assistantText = streamedRef.current || t("localAi.chat.failed", { message })
      setError(message)
      // Keep whatever streamed, but make the failure visible in the bubble.
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantMessage.id && item.text.length === 0
            ? { ...item, text: t("localAi.chat.failed", { message }) }
            : item,
        ),
      )
    } finally {
      draftBufferRef.current = null
      setFusionStep(null)
      sending.current = false
      streamingId.current = null
      setStreaming(false)
      scrollToEnd()
      if (id) await appendTurn(id, text, assistantText, labels, drafts)
      setAttachments([])
      setAudioClip(null)
    }
  }, [appendTurn, attachments, audioClip, contextBudget, fetchEvidence, formatAudio, id, model, retrieval, scrollToEnd, t])

  const send = useCallback(async () => {
    const text = input.trim()
    if (!text) return
    await sendText(text)
  }, [input, sendText])

  const stop = useCallback(async () => {
    await stopGeneration()
  }, [])

  const canSend =
    !streaming && backend !== null && (input.trim().length > 0 || attachments.length > 0 || audioClip !== null)

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={96}
    >
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <Text style={styles.headerTitle}>
            {conversation?.title || t("localAi.conversations.untitled")}
          </Text>
          <Text style={styles.headerMeta}>
            {model?.name ?? t("localAi.status.noModel")}
            {" · "}
            {backend ? t(`localAi.runtime.backend.${backend}`) : t("localAi.chat.notLoaded")}
            {model ? ` · ${Math.round(SHIPPED_CONTEXT_TOKENS / 1000)} K window` : ""}
            {contextInfo ? ` · ${t("localAi.chat.context", { files: contextInfo.files, tokens: contextInfo.tokens })}` : ""}
            {!contextInfo && contextReason ? ` · ${t("localAi.chat.contextUnavailable")}` : ""}
            {tokenCount > 0 ? ` · ${t("localAi.chat.tokens", { tokens: tokenCount })}` : ""}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => void sendText(t("localAi.runtime.selfTestPrompt"))}
          accessibilityRole="button"
          testID="local-ai-chat-test"
        >
          <Ionicons name="flask-outline" size={20} color={ghColors.muted} />
        </TouchableOpacity>

      </View>

      {streaming && fusionStep ? (
        <Text style={styles.step} testID="local-ai-chat-fusion-step">
          {t(`localAi.chat.steps.${fusionStep}`)}
        </Text>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={ghColors.accent} />
          <Text style={styles.centerText}>{t("localAi.chat.loading")}</Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={styles.transcript}
          contentContainerStyle={styles.transcriptContent}
          onContentSizeChange={scrollToEnd}
          testID="local-ai-chat-transcript"
        >
          {messages.length === 0 ? (
            <Text style={styles.empty}>{t("localAi.chat.empty")}</Text>
          ) : (
            messages.map((message) => (
              <View
                key={message.id}
                style={[styles.bubble, message.role === "user" ? styles.bubbleUser : styles.bubbleAssistant]}
              >
                {message.attachments?.length ? (
                  <View style={styles.bubbleChips}>
                    {message.attachments.map((label) => (
                      <View key={label} style={styles.bubbleChip}>
                        <Text style={styles.bubbleChipText}>{label}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                <Text style={styles.bubbleText}>{message.text || "…"}</Text>
                {message.notice ? <Text style={styles.bubbleNotice}>{message.notice}</Text> : null}
                {message.drafts ? (
                  <View style={styles.drafts}>
                    <TouchableOpacity
                      onPress={() => toggleDrafts(message.id)}
                      accessibilityRole="button"
                      testID="local-ai-chat-drafts-toggle"
                    >
                      <Text style={styles.draftsToggle}>
                        {expandedDrafts.has(message.id)
                          ? t("localAi.chat.drafts.hide")
                          : t("localAi.chat.drafts.show")}
                      </Text>
                    </TouchableOpacity>
                    {expandedDrafts.has(message.id) ? (
                      <View>
                        <Text style={styles.draftText}>
                          {t("localAi.chat.drafts.cache")}{"\n"}{message.drafts.cag || t("localAi.chat.drafts.abstained")}
                        </Text>
                        <Text style={styles.draftText}>
                          {t("localAi.chat.drafts.search")}{"\n"}{message.drafts.rag || t("localAi.chat.drafts.abstained")}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ))
          )}
        </ScrollView>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.attachRow}>
        <TouchableOpacity
          style={styles.attachButton}
          onPress={pickImage}
          disabled={streaming}
          accessibilityRole="button"
          testID="local-ai-chat-attach-image"
        >
          <Ionicons name="image-outline" size={20} color={ghColors.muted} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.attachButton, recording && styles.attachButtonRecording]}
          onPress={() => void toggleRecording()}
          disabled={streaming}
          accessibilityRole="button"
          testID="local-ai-chat-record"
        >
          <Ionicons name={recording ? "stop" : "mic-outline"} size={20} color={recording ? ghColors.bg : ghColors.muted} />
        </TouchableOpacity>
        {attachments.map((attachment) => (
          <View key={attachment.uri} style={styles.chip}>
            <Text style={styles.chipText}>{attachment.label}</Text>
            <TouchableOpacity
              onPress={() => setAttachments((current) => current.filter((item) => item.uri !== attachment.uri))}
              accessibilityRole="button"
            >
              <Ionicons name="close" size={14} color={ghColors.muted} />
            </TouchableOpacity>
          </View>
        ))}
        {audioClip ? (
          <View style={styles.chip}>
            <Text style={styles.chipText}>{formatAudio(audioClip.durationMs)}</Text>
            <TouchableOpacity onPress={() => setAudioClip(null)} accessibilityRole="button">
              <Ionicons name="close" size={14} color={ghColors.muted} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View style={styles.composer}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder={t("localAi.chat.placeholder")}
          placeholderTextColor={ghColors.muted}
          multiline
          editable={!streaming}
          testID="local-ai-chat-input"
        />
        {streaming ? (
          <TouchableOpacity style={styles.actionButton} onPress={() => void stop()} testID="local-ai-chat-stop">
            <Ionicons name="stop" size={20} color={ghColors.bg} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.actionButton, !canSend && styles.actionButtonDisabled]}
            onPress={() => void send()}
            disabled={!canSend}
            testID="local-ai-chat-send"
          >
            <Ionicons name="arrow-up" size={20} color={ghColors.bg} />
          </TouchableOpacity>
        )}
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: ghColors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: ghColors.border,
  },
  headerMain: { flex: 1, gap: 2 },
  headerTitle: { fontSize: 15, fontWeight: "700", color: ghColors.text },
  headerMeta: { fontSize: 12, color: ghColors.muted },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  centerText: { fontSize: 13, color: ghColors.muted },
  transcript: { flex: 1 },
  transcriptContent: { padding: 16, gap: 10, paddingBottom: 24 },
  empty: { fontSize: 13, color: ghColors.muted, textAlign: "center", marginTop: 40, lineHeight: 19 },
  bubble: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, maxWidth: "92%" },
  bubbleUser: { alignSelf: "flex-end", backgroundColor: ghColors.accent },
  bubbleAssistant: { alignSelf: "flex-start", backgroundColor: ghColors.panel, borderWidth: 1, borderColor: ghColors.border },
  bubbleText: { fontSize: 14, color: ghColors.text, lineHeight: 20 },
  bubbleNotice: { fontSize: 11, color: ghColors.amber, lineHeight: 15, marginTop: 6 },
  drafts: { marginTop: 8, borderTopWidth: 1, borderTopColor: ghColors.border, paddingTop: 6 },
  draftsToggle: { fontSize: 11, color: ghColors.muted },
  draftText: { fontSize: 11, color: ghColors.muted, lineHeight: 15, marginTop: 6 },
  step: { fontSize: 11, color: ghColors.accent, paddingHorizontal: 16, paddingTop: 6 },
  error: { fontSize: 12, color: ghColors.amber, paddingHorizontal: 16, paddingBottom: 8, lineHeight: 17 },
  attachRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    flexWrap: "wrap",
  },
  attachButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ghColors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: ghColors.border,
  },
  attachButtonRecording: { backgroundColor: ghColors.amber, borderColor: ghColors.amber },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: ghColors.elevated,
  },
  chipText: { fontSize: 11, color: ghColors.text },
  bubbleChips: { flexDirection: "row", gap: 6, marginBottom: 4, flexWrap: "wrap" },
  bubbleChip: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, backgroundColor: ghColors.elevated },
  bubbleChipText: { fontSize: 10, color: ghColors.muted },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: ghColors.border,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 140,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ghColors.border,
    backgroundColor: ghColors.panel,
    color: ghColors.text,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 14,
  },
  actionButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ghColors.accent,
  },
  actionButtonDisabled: { opacity: 0.4 },
})
