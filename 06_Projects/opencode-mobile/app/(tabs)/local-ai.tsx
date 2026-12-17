import { useCallback, useEffect, useMemo, useState } from "react"
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { router, useFocusEffect } from "expo-router"
import * as Device from "expo-device"
import { useTranslation } from "react-i18next"
import { ghColors } from "../../src/lib/cockpit/tokens"
import { useTabTopInset } from "../../src/lib/use-tab-top-inset"
import { useConnections } from "../../src/stores/connections"
import { useLocalAi } from "../../src/stores/local-ai"
import { useSessions } from "../../src/stores/sessions"
import { deriveContextEntries } from "../../src/lib/cockpit/context-source"
import { displayAddress } from "../../src/lib/cockpit/context-ledger"

import {
  LOCAL_MODELS,
  bytesToGib,
  contextLabel,
  fitsDevice,
  formatBytes,
  modalityLabel,
  modelById,
  recommendedModel,
  type LocalModel,
  type LocalModelId,
} from "../../src/lib/local-ai/catalog"
import {
  hasRuntime,
  cancelTransfer,
  deleteModel,
  downloadModel,
  getDeviceProfile,
  getRuntimeState,
  importModel,
  installedFile,
  listInstalled,
  loadModel,
  onModelProgress,
  onToken,
  resetGpuGuard,
  sendMessage,
  type LocalAiBackend,
  type LocalAiDeviceProfile,
  type LocalAiModelFile,
  type LocalAiRuntimeState,
} from "../../src/lib/local-ai/runtime"

const EMPTY_PATHS: string[] = []

function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? <Text style={styles.sectionTitle}>{title}</Text> : null}
      <View style={styles.card}>{children}</View>
    </View>
  )
}

function Row({
  icon,
  label,
  description,
  right,
  onPress,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  description?: string
  right?: React.ReactNode
  onPress?: () => void
  testID?: string
}) {
  const content = (
    <View style={styles.row}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={20} color={ghColors.text} />
      </View>
      <View style={styles.rowContent}>
        <Text style={styles.rowLabel}>{label}</Text>
        {description ? <Text style={styles.rowDescription}>{description}</Text> : null}
      </View>
      {right}
    </View>
  )
  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} accessibilityRole="button" testID={testID}>
        {content}
      </TouchableOpacity>
    )
  }
  return content
}

function ModelRow({
  model,
  selected,
  ramGb,
  recommended,
  installedBytes,
  onSelect,
}: {
  model: LocalModel
  selected: boolean
  ramGb: number | null
  recommended: boolean
  installedBytes?: number
  onSelect: () => void
}) {
  const { t } = useTranslation()
  const fits = fitsDevice(model, ramGb)

  return (
    <TouchableOpacity
      style={styles.modelRow}
      onPress={onSelect}
      accessibilityRole="button"
      testID={`model-${model.id}`}
    >
      <View style={styles.modelMain}>
        <View style={styles.modelTitleLine}>
          <Text style={styles.rowLabel}>{model.name}</Text>
          {recommended ? <Text style={styles.recommendedBadge}>{t("localAi.model.recommended")}</Text> : null}
          {installedBytes !== undefined ? (
            <Text style={styles.installedBadge}>{t("localAi.model.installed")}</Text>
          ) : null}
        </View>
        <Text style={styles.rowDescription}>
          {formatBytes(model.bytes)} · {modalityLabel(model)} · {contextLabel(model)}
        </Text>
        {fits === false ? (
          <Text style={styles.modelWarning}>{t("localAi.model.needsRam", { gb: model.minRamGb })}</Text>
        ) : null}
        {fits === null ? <Text style={styles.modelWarning}>{t("localAi.model.unknownDevice")}</Text> : null}
        {installedBytes !== undefined && installedBytes !== model.bytes ? (
          <Text style={styles.modelNote}>{t("localAi.model.installedBytes", { size: formatBytes(installedBytes) })}</Text>
        ) : null}
      </View>
      {selected ? (
        <Ionicons name="checkmark-circle" size={22} color={ghColors.green} />
      ) : (
        <Ionicons name="ellipse-outline" size={22} color={ghColors.border} />
      )}
    </TouchableOpacity>
  )
}

export default function LocalAiScreen() {
  const { t } = useTranslation()
  const topInset = useTabTopInset()

  const activeConnection = useConnections((state) => state.activeConnection)
  const session = useSessions((state) => state.currentSession)
  const messages = useSessions((state) => state.messages)
  const parts = useSessions((state) => state.parts)
  const {
    modelId,
    workplaceContext,
    fullDeviceAccess,
    useGpu,
    setModelId,
    setWorkplaceContext,
    setFullDeviceAccess,
    setUseGpu,
  } = useLocalAi()
  const excludedContext = useLocalAi((state) => state.excludedContext)
  const excludedList = useMemo(
    () => (session ? excludedContext[session.id] ?? EMPTY_PATHS : EMPTY_PATHS),
    [excludedContext, session],
  )
  const contextBudget = useLocalAi((state) => state.contextBudget)
  const contextFiles = useMemo(() => {
    if (!session) return 0
    const excluded = new Set(excludedList)
    return deriveContextEntries({
      sessionId: session.id,
      directory: session.directory,
      messages: messages.filter((message) => message.sessionID === session.id),
      parts,
      repoRoot: session.directory,
    }).filter((entry) => entry.kind === "file" && !excluded.has(displayAddress(entry))).length
  }, [excludedList, messages, parts, session])

  const [profile, setProfile] = useState<LocalAiDeviceProfile | null>(null)
  const [runtime, setRuntime] = useState<LocalAiRuntimeState | null>(null)
  const [files, setFiles] = useState<LocalAiModelFile[]>([])
  const [transfer, setTransfer] = useState<{ modelId: LocalModelId; fraction: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selfTest, setSelfTest] = useState<{ running: boolean; text: string; tokens: number; ms: number } | null>(null)
  const gpuCrashGuard = runtime?.error?.includes("GPU driver crashed") ?? false

  const runtimeAvailable = hasRuntime() && profile?.supported !== false
  const ramGb = bytesToGib(profile?.totalRamBytes ?? Device.totalMemory)
  const recommended = recommendedModel(ramGb)
  const selectedModel = modelById(modelId)
  const selectedFile = modelId ? installedFile(files, modelId) : undefined

  const refresh = useCallback(async () => {
    const [nextProfile, nextRuntime, installed] = await Promise.all([
      getDeviceProfile(),
      getRuntimeState(),
      listInstalled(),
    ])
    setProfile(nextProfile)
    setRuntime(nextRuntime)
    setFiles(installed)
  }, [])

  useFocusEffect(
    useCallback(() => {
      void refresh()
    }, [refresh]),
  )

  useEffect(
    () =>
      onModelProgress((event) => {
        setTransfer({ modelId: event.modelId as LocalModelId, fraction: event.fraction })
      }),
    [],
  )

  const deviceLine = [
    Device.modelName ?? Device.deviceName ?? t("localAi.status.deviceUnknown"),
    ramGb !== null ? `${ramGb.toFixed(1)} GB RAM` : null,
    Device.osVersion ? `Android ${Device.osVersion}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const backendLabel = useCallback(
    (backend: LocalAiBackend | null) => (backend ? t(`localAi.runtime.backend.${backend}`) : "—"),
    [t],
  )

  const failure = useCallback((cause: unknown) => (cause instanceof Error ? cause.message : String(cause)), [])

  const runDownload = useCallback(async () => {
    if (!selectedModel) return
    setBusy(true)
    setError(null)
    setNotice(null)
    setTransfer({ modelId: selectedModel.id, fraction: 0 })
    try {
      await downloadModel(selectedModel)
      setNotice(t("localAi.runtime.downloaded", { name: selectedModel.name }))
    } catch (cause) {
      setError(failure(cause))
    } finally {
      setTransfer(null)
      setBusy(false)
      await refresh()
    }
  }, [failure, refresh, selectedModel, t])

  const runImport = useCallback(async () => {
    if (!selectedModel) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await importModel(selectedModel)
      setNotice(t("localAi.runtime.imported", { name: selectedModel.name }))
    } catch (cause) {
      const message = failure(cause)
      // Closing the picker is not an error worth a red line.
      if (!message.toLowerCase().includes("cancel")) setError(message)
    } finally {
      setBusy(false)
      await refresh()
    }
  }, [failure, refresh, selectedModel, t])

  const runDelete = useCallback(() => {
    if (!selectedModel) return
    Alert.alert(
      t("localAi.runtime.delete"),
      t("localAi.runtime.deleteConfirm", { name: selectedModel.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("localAi.runtime.delete"),
          style: "destructive",
          onPress: () => {
            setBusy(true)
            setError(null)
            setNotice(null)
            void deleteModel(selectedModel.id)
              .then(refresh)
              .catch((cause) => setError(failure(cause)))
              .finally(() => setBusy(false))
          },
        },
      ],
    )
  }, [failure, refresh, selectedModel, t])

  const runSelfTest = useCallback(async () => {
    if (!selectedModel || !selectedFile) return
    setBusy(true)
    setError(null)
    setNotice(null)
    setSelfTest({ running: true, text: "", tokens: 0, ms: 0 })
    const started = Date.now()
    let streamed = ""
    const unsubscribe = onToken((text) => {
      streamed += text
      setSelfTest((current) => (current ? { ...current, text: current.text + text } : current))
    })
    try {
      let state = runtime
      if (!state?.loaded || state.modelId !== selectedModel.id) {
        state = await loadModel(selectedModel.id, selectedFile.path, null, useGpu)
        setRuntime(state)
      }
      const result = await sendMessage(t("localAi.runtime.selfTestPrompt"))
      setSelfTest({
        running: false,
        text: streamed,
        tokens: result.tokenCount ?? 0,
        ms: Date.now() - started,
      })
    } catch (cause) {
      setError(failure(cause))
      setSelfTest(null)
    } finally {
      unsubscribe()
      setBusy(false)
      await refresh()
    }
  }, [failure, refresh, runtime, selectedFile, selectedModel, t, useGpu])

  const runLoad = useCallback(async () => {
    if (!selectedModel || !selectedFile) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const state = await loadModel(selectedModel.id, selectedFile.path, null, useGpu)
      setRuntime(state)
      setNotice(t("localAi.runtime.loadedOn", { backend: backendLabel(state.backend) }))
    } catch (cause) {
      setError(failure(cause))
    } finally {
      setBusy(false)
      await refresh()
    }
  }, [backendLabel, failure, refresh, selectedFile, selectedModel, t, useGpu])

  const transferForSelected = transfer && transfer.modelId === modelId ? transfer : null
  const statusLabel = useMemo(() => {
    if (!runtimeAvailable) return t("localAi.status.runtimeMissing")
    if (runtime?.loaded) return t("localAi.status.ready")
    if (files.length > 0) return t("localAi.status.modelReady")
    return t("localAi.status.noModelInstalled")
  }, [files.length, runtime?.loaded, runtimeAvailable, t])

  const statusStyle = runtime?.loaded ? styles.statusBadgeReady : runtimeAvailable ? styles.statusBadgePending : styles.statusBadgeMissing

  return (
    <ScrollView style={[styles.container, topInset]} contentContainerStyle={styles.content} testID="local-ai-screen">
      <View style={styles.hero}>
        <View style={styles.heroTitleLine}>
          <Ionicons name="sparkles-outline" size={22} color={ghColors.accent} />
          <Text style={styles.heroTitle}>{t("localAi.title")}</Text>
          <View style={[styles.statusBadge, statusStyle]}>
            <Text style={styles.statusBadgeText}>{statusLabel}</Text>
          </View>
        </View>
        <Text style={styles.heroSubtitle}>{t("localAi.subtitle")}</Text>
        <Text style={styles.heroMeta}>{deviceLine}</Text>
      </View>

      <Card>
        <Row
          icon="hardware-chip-outline"
          label={t("localAi.status.compute")}
          description={t("localAi.status.computeValue")}
        />
        <Row
          icon="cube-outline"
          label={t("localAi.status.model")}
          description={selectedModel ? selectedModel.name : t("localAi.status.noModel")}
        />
        <Row
          icon="speedometer-outline"
          label={t("localAi.runtime.activeBackend")}
          description={backendLabel(runtime?.backend ?? null)}
        />
        <Row
          icon="server-outline"
          label={t("localAi.runtime.storage")}
          description={
            profile && profile.freeBytes >= 0
              ? t("localAi.runtime.freeSpace", { size: formatBytes(profile.freeBytes) })
              : t("localAi.runtime.freeSpaceUnknown")
          }
        />
        {!runtimeAvailable ? <Text style={styles.hint}>{t("localAi.status.runtimeHint")}</Text> : null}
      </Card>

      {selectedModel ? (
        <Card title={t("localAi.runtime.actions")}>
          {selectedFile ? (
            <>
              <Row
                icon="checkmark-circle-outline"
                label={t("localAi.model.installed")}
                description={formatBytes(selectedFile.bytes)}
              />
              <Row
                icon="play-outline"
                label={t("localAi.runtime.load")}
                description={t("localAi.runtime.loadHint")}
                onPress={busy ? undefined : () => void runLoad()}
                testID="local-ai-load"
                right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
              />
              <Row
                icon="flask-outline"
                label={t("localAi.runtime.selfTest")}
                description={t("localAi.runtime.selfTestHint")}
                onPress={busy ? undefined : () => void runSelfTest()}
                testID="local-ai-self-test"
                right={
                  selfTest?.running ? (
                    <ActivityIndicator color={ghColors.accent} />
                  ) : (
                    <Ionicons name="chevron-forward" size={20} color={ghColors.muted} />
                  )
                }
              />
              {selfTest && !selfTest.running ? (
                <View style={styles.selfTestBlock}>
                  <Text style={styles.selfTestText}>{selfTest.text.trim() || "—"}</Text>
                  <Text style={styles.selfTestMeta}>
                    {t("localAi.runtime.selfTestResult", {
                      tokens: selfTest.tokens,
                      seconds: (selfTest.ms / 1000).toFixed(1),
                    })}
                  </Text>
                </View>
              ) : null}
              <Row
                icon="chatbubbles-outline"
                label={t("localAi.runtime.openChat")}
                description={t("localAi.runtime.openChatHint")}
                onPress={() => router.push("/local-ai")}
                testID="local-ai-open-chat"
                right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
              />
            </>
          ) : selectedModel.publicDownload ? (
            <Row
              icon="cloud-download-outline"
              label={transferForSelected ? t("localAi.runtime.downloading") : t("localAi.runtime.download")}
              description={t("localAi.runtime.downloadHint", {
                size: formatBytes(selectedModel.bytes),
              })}
              onPress={busy || transferForSelected ? undefined : () => void runDownload()}
              testID="local-ai-download"
              right={
                transferForSelected ? (
                  <ActivityIndicator color={ghColors.accent} />
                ) : (
                  <Ionicons name="chevron-forward" size={20} color={ghColors.muted} />
                )
              }
            />
          ) : (
            <Row
              icon="folder-open-outline"
              label={t("localAi.runtime.import")}
              description={t("localAi.runtime.importHint")}
              onPress={busy ? undefined : () => void runImport()}
              testID="local-ai-import"
              right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
            />
          )}

          {transferForSelected ? (
            <View style={styles.progressBlock}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.round(transferForSelected.fraction * 100)}%` }]} />
              </View>
              <TouchableOpacity onPress={() => void cancelTransfer()} accessibilityRole="button">
                <Text style={styles.progressCancel}>{t("common.cancel")}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {selectedModel.publicDownload ? (
            <Row
              icon="folder-open-outline"
              label={t("localAi.runtime.import")}
              description={t("localAi.runtime.importHint")}
              onPress={busy ? undefined : () => void runImport()}
              testID="local-ai-import-alt"
              right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
            />
          ) : null}

          {gpuCrashGuard ? (
            <Row
              icon="refresh-outline"
              label={t("localAi.runtime.retryGpu")}
              description={t("localAi.runtime.retryGpuHint")}
              onPress={busy ? undefined : () => {
                void (async () => {
                  await resetGpuGuard()
                  await setUseGpu(true)
                  await runLoad()
                })()
              }}
              testID="local-ai-retry-gpu"
              right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
            />
          ) : null}

          {selectedFile ? (
            <Row
              icon="trash-outline"
              label={t("localAi.runtime.delete")}
              description={t("localAi.runtime.deleteHint")}
              onPress={busy ? undefined : runDelete}
              testID="local-ai-delete"
              right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
            />
          ) : null}
        </Card>
      ) : null}

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Card title={t("localAi.model.section")}>
        {LOCAL_MODELS.map((model) => (
          <ModelRow
            key={model.id}
            model={model}
            selected={model.id === modelId}
            ramGb={ramGb}
            recommended={recommended?.id === model.id}
            installedBytes={installedFile(files, model.id)?.bytes}
            onSelect={() => void setModelId(model.id)}
          />
        ))}
      </Card>

      <Card title={t("localAi.runtime.section")}>
        <Row
          icon="flash-outline"
          label={t("localAi.runtime.useGpu")}
          description={t("localAi.runtime.useGpuDescription")}
          right={
            <Switch
              testID="local-ai-use-gpu"
              value={useGpu}
              onValueChange={(value) => {
                void (async () => {
                  await setUseGpu(value)
                  if (value) await resetGpuGuard()
                })()
              }}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
      </Card>

      <Card title={t("localAi.permissions.section")}>
        <Row
          icon="folder-open-outline"
          label={t("localAi.permissions.workplaceContext.label")}
          description={t("localAi.permissions.workplaceContext.description")}
          right={
            <Switch
              testID="local-ai-workplace-context"
              value={workplaceContext}
              onValueChange={(value) => void setWorkplaceContext(value)}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <Row
          icon="phone-portrait-outline"
          label={t("localAi.permissions.fullDeviceAccess.label")}
          description={t("localAi.permissions.fullDeviceAccess.description")}
          right={
            <Switch
              testID="local-ai-full-device-access"
              value={fullDeviceAccess}
              onValueChange={(value) => void setFullDeviceAccess(value)}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <Row
          icon="server-outline"
          label={t("localAi.permissions.connections.label")}
          description={
            activeConnection
              ? `${activeConnection.name} · ${activeConnection.url}`
              : t("localAi.permissions.connections.none")
          }
          onPress={() => router.push("/settings/connections")}
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
      </Card>

      <Card title={t("localAi.context.section")}>
        <Row
          icon="chatbubble-ellipses-outline"
          label={t("localAi.context.session")}
          description={session ? session.title || session.id.slice(0, 8) : t("localAi.context.noSession")}
          onPress={() => router.push(session ? "/local-ai/context" : "/sessions")}
          testID="local-ai-context-session"
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <Row
          icon="document-text-outline"
          label={t("localAi.context.filesLabel", { count: contextFiles })}
          description={t("localAi.context.budget", { tokens: contextBudget })}
          onPress={session ? () => router.push("/local-ai/context") : undefined}
          testID="local-ai-context-files"
          right={session ? <Ionicons name="chevron-forward" size={20} color={ghColors.muted} /> : undefined}
        />
        <Row
          icon="swap-horizontal-outline"
          label={t("localAi.context.choose")}
          description={t("localAi.context.chooseHint")}
          onPress={() => router.push("/sessions")}
          testID="local-ai-context-choose"
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <Text style={styles.hint}>{t("localAi.context.footnote")}</Text>
      </Card>

      <Text style={styles.footer}>{t("localAi.footer")}</Text>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: ghColors.bg },
  content: { padding: 16, paddingBottom: 40, gap: 20 },
  hero: { gap: 6 },
  heroTitleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  heroTitle: { fontSize: 20, fontWeight: "700", color: ghColors.text, flex: 1 },
  heroSubtitle: { fontSize: 14, color: ghColors.text },
  heroMeta: { fontSize: 12, color: ghColors.muted },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  statusBadgeReady: { borderColor: ghColors.green },
  statusBadgePending: { borderColor: ghColors.amber },
  statusBadgeMissing: { borderColor: ghColors.amber },
  statusBadgeText: { fontSize: 11, fontWeight: "600", color: ghColors.text },
  section: { gap: 8 },
  sectionTitle: { fontSize: 13, fontWeight: "700", color: ghColors.muted, textTransform: "uppercase" },
  card: {
    backgroundColor: ghColors.panel,
    borderWidth: 1,
    borderColor: ghColors.border,
    borderRadius: 10,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: ghColors.border,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ghColors.elevated,
  },
  rowContent: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 15, fontWeight: "600", color: ghColors.text },
  rowDescription: { fontSize: 12, color: ghColors.muted },
  hint: { fontSize: 12, color: ghColors.muted, paddingHorizontal: 14, paddingVertical: 10, lineHeight: 17 },
  modelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: ghColors.border,
  },
  modelMain: { flex: 1, gap: 3 },
  modelTitleLine: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  recommendedBadge: {
    fontSize: 10,
    fontWeight: "700",
    color: ghColors.bg,
    backgroundColor: ghColors.green,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  installedBadge: {
    fontSize: 10,
    fontWeight: "700",
    color: ghColors.text,
    borderColor: ghColors.green,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  modelWarning: { fontSize: 11, color: ghColors.amber },
  modelNote: { fontSize: 11, color: ghColors.muted },
  progressBlock: { paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: ghColors.elevated,
    overflow: "hidden",
  },
  progressFill: { height: 6, backgroundColor: ghColors.accent },
  progressCancel: { fontSize: 12, color: ghColors.muted, textAlign: "right" },
  notice: { fontSize: 12, color: ghColors.green, lineHeight: 17 },
  selfTestBlock: { paddingHorizontal: 14, paddingVertical: 12, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ghColors.border },
  selfTestText: { fontSize: 13, color: ghColors.text, lineHeight: 19 },
  selfTestMeta: { fontSize: 11, color: ghColors.muted },
  error: { fontSize: 12, color: ghColors.amber, lineHeight: 17 },
  contextIntro: { fontSize: 13, color: ghColors.text, paddingHorizontal: 14, paddingTop: 12, lineHeight: 18 },
  contextLine: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 8 },
  contextText: { fontSize: 13, color: ghColors.muted, flex: 1 },
  footer: { fontSize: 11, color: ghColors.muted, textAlign: "center", lineHeight: 16 },
})
