import { useCallback, useEffect, useRef, useState } from "react"
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  AppState,
  TextInput,
  StyleSheet,
  useColorScheme,
  Linking,
  Alert,
  Modal,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { router, useFocusEffect } from "expo-router"
import * as SecureStore from "expo-secure-store"
import { useTranslation } from "react-i18next"
import { useAuth } from "../../src/stores/auth"
import { IDLE_LOGOUT_OPTIONS } from "../../src/lib/cockpit/idle"
import { lastSignOutReason, signOutLocal } from "../../src/rls/session"
import { useConnections } from "../../src/stores/connections"
import { useSettings } from "../../src/stores/settings"
import { useLocalAi } from "../../src/stores/local-ai"
import {
  RetrievalSheet,
  type RetrievalField,
} from "../../src/components/settings/RetrievalSheet"
import type BottomSheet from "@gorhom/bottom-sheet"
import {
  categories,
  categoryMeta,
  setup as setupNotifications,
  granted as notificationsGranted,
} from "../../src/lib/notifications"
import type { Category } from "../../src/lib/notifications"
import { hasTelemetryConsent, setTelemetryConsent } from "../../src/lib/telemetry"
import { PRIVACY_POLICY_URL } from "../../src/lib/links"
import { daemonUrlForConnection } from "../../src/lib/cockpit/daemon-url"
import { CURRENT_VERSION, checkForUpdate, type AvailableUpdate } from "../../src/lib/update-check"
import type { LocalePreference } from "../../src/lib/i18n/locale-resolve"
import {
  CONVERSATION_LISTEN,
  CONVERSATION_SILENCE,
  DISPLAY_SWITCH_MODES,
  VOICE_PITCH,
  VOICE_RATE,
  exportCockpitSettings,
  normalizeDisplaySwitchMode,
  type CockpitSettings,
  type DisplaySwitchMode,
} from "../../src/lib/cockpit/config"
import { canDrawOverlays, requestOverlayPermission } from "../../modules/conversation-overlay"
import { listVoicesAsync } from "../../modules/speech-output"
import { selectedVoiceLabel, voiceOptionLabels, type SpeechVoiceOption } from "../../src/lib/voice-options"
import { Badge } from "../../src/components/cockpit/Badge"
import { ghColors } from "../../src/lib/cockpit/tokens"
import { useTabTopInset } from "../../src/lib/use-tab-top-inset"
import {
  currentSession,
  isCockpitAdmin,
  loadSession,
  refreshFromConnection,
  verifySession,
  type SessionState,
} from "../../src/rls/session"

function SettingRow({
  icon,
  label,
  description,
  isDark,
  right,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  description?: string
  isDark: boolean
  right?: React.ReactNode
  onPress?: () => void
}) {
  const content = (
    <View style={[styles.settingRow, isDark && styles.settingRowDark]}>
      <View style={[styles.settingIcon, isDark && styles.settingIconDark]}>
        <Ionicons name={icon} size={22} color={isDark ? ghColors.text : ghColors.text} />
      </View>
      <View style={styles.settingContent}>
        <Text style={[styles.settingLabel, isDark && styles.textDark]}>{label}</Text>
        {description && <Text style={[styles.settingDescription, isDark && styles.metaDark]}>{description}</Text>}
      </View>
      {right}
    </View>
  )

  if (onPress) {
    return <TouchableOpacity onPress={onPress}>{content}</TouchableOpacity>
  }

  return content
}

function SettingSection({ title, children, isDark }: { title: string; children: React.ReactNode; isDark: boolean }) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, isDark && styles.sectionTitleDark]}>{title}</Text>
      <View style={[styles.sectionContent, isDark && styles.sectionContentDark]}>{children}</View>
    </View>
  )
}

function VoiceChoice({
  label,
  selected,
  isDark,
  onPress,
}: {
  label: string
  selected: boolean
  isDark: boolean
  onPress: () => void
}) {
  return (
    <TouchableOpacity
      style={styles.voiceRow}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.voiceRowText, isDark && styles.textDark]} numberOfLines={1}>
        {label}
      </Text>
      {selected && <Ionicons name="checkmark" size={18} color={ghColors.green} />}
    </TouchableOpacity>
  )
}

function ValueStepper({
  value,
  display,
  min,
  max,
  step,
  onChange,
  isDark,
  testID,
}: {
  value: number
  display: string
  min: number
  max: number
  step: number
  onChange: (next: number) => void
  isDark: boolean
  testID: string
}) {
  return (
    <View style={styles.stepper}>
      <TouchableOpacity
        style={[styles.stepButton, isDark && styles.stepButtonDark]}
        onPress={() => onChange(Math.max(min, value - step))}
        accessibilityRole="button"
        accessibilityLabel={`${testID} minus`}
        testID={`${testID}-minus`}
      >
        <Ionicons name="remove" size={16} color={ghColors.text} />
      </TouchableOpacity>
      <Text style={[styles.stepperValue, isDark && styles.textDark]} testID={`${testID}-value`}>
        {display}
      </Text>
      <TouchableOpacity
        style={[styles.stepButton, isDark && styles.stepButtonDark]}
        onPress={() => onChange(Math.min(max, value + step))}
        accessibilityRole="button"
        accessibilityLabel={`${testID} plus`}
        testID={`${testID}-plus`}
      >
        <Ionicons name="add" size={16} color={ghColors.text} />
      </TouchableOpacity>
    </View>
  )
}

export default function SettingsScreen() {
  const colorScheme = useColorScheme()
  const isDark = colorScheme === "dark"
  const { t } = useTranslation()
  const activeConnection = useConnections((state) => state.activeConnection)
  const workplaceContext = useLocalAi((state) => state.workplaceContext)
  const fullDeviceAccess = useLocalAi((state) => state.fullDeviceAccess)
  const setWorkplaceContext = useLocalAi((state) => state.setWorkplaceContext)
  const setFullDeviceAccess = useLocalAi((state) => state.setFullDeviceAccess)
  const retrieval = useLocalAi((state) => state.retrieval)
  const [retrievalField, setRetrievalField] = useState<RetrievalField | null>(null)
  const retrievalSheetRef = useRef<BottomSheet>(null)
  const autoDaemonUrl = daemonUrlForConnection(activeConnection?.url ?? "")

  const { settings, hasBiometrics, updateSettings, lock } = useAuth()
  const {
    notifications,
    setNotification,
    locale,
    setLocale,
    hideNativeHeader,
    setHideNativeHeader,
    daemonUrl,
    piperUrl,
    voiceEnabled,
    voiceLanguage,
    voiceType,
    voiceRate,
    voicePitch,
    conversationMode,
    conversationSilenceMs,
    conversationListenMs,
    conversationBubble,
    displaySwitchMode,
    setCockpitSettings,
    resetCockpitSettings,
  } = useSettings()
  const topInset = useTabTopInset()
  const [osGranted, setOsGranted] = useState<boolean | null>(null)
  const [overlayGranted, setOverlayGranted] = useState(() => canDrawOverlays())
  const [telemetryUpdating, setTelemetryUpdating] = useState(false)
  const [voices, setVoices] = useState<SpeechVoiceOption[]>([])
  const [voicePickerOpen, setVoicePickerOpen] = useState(false)
  const [urlDrafts, setUrlDrafts] = useState({
    daemonUrl,
    piperUrl,
    voiceLanguage,
  })

  useEffect(() => {
    setUrlDrafts({ daemonUrl, piperUrl, voiceLanguage })
  }, [daemonUrl, piperUrl, voiceLanguage])

  // The platform engine owns the voice inventory. It is loaded once for the
  // settings label and again when the picker opens, because TTS may still be
  // initialising on first mount.
  useEffect(() => {
    let cancelled = false
    listVoicesAsync().then((list) => {
      if (!cancelled) setVoices(list)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const openVoicePicker = useCallback(() => {
    setVoicePickerOpen(true)
    listVoicesAsync().then(setVoices)
  }, [])

  // The overlay permission lives in a system screen; refresh when we return.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setOverlayGranted(canDrawOverlays())
    })
    return () => subscription.remove()
  }, [])

  // Settings is where a user goes to ask "what am I running?". Answer it, and if
  // a newer build exists say so here too — the banner on the sessions list is
  // dismissible, this row is not (AGE-110). Uses the same 24h-throttled check,
  // so opening Settings repeatedly costs no extra requests.
  const [updateAvailable, setUpdateAvailable] = useState<AvailableUpdate | null>(null)
  useEffect(() => {
    let cancelled = false
    checkForUpdate({ ignoreDismissed: true })
      .then((result) => {
        if (!cancelled) setUpdateAvailable(result)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  // Telemetry consent: hasTelemetryConsent() returns null (unknown), true, or false.
  // We initialise local state from in-memory value; updates call setTelemetryConsent().
  const [usageAnalytics, setUsageAnalytics] = useState<boolean>(hasTelemetryConsent() ?? false)

  // The Admin panel is the phone counterpart of the cockpit console; show the
  // entry only when the signed-in cockpit user is an admin.
  const [cockpitAdmin, setCockpitAdmin] = useState(isCockpitAdmin())
  const [cockpitState, setCockpitState] = useState<SessionState>(currentSession() ? "ok" : "none")
  const [cockpitName, setCockpitName] = useState(
    currentSession()?.user.displayName || currentSession()?.user.username || "",
  )
  const [totpEnabled, setTotpEnabled] = useState(Boolean(currentSession()?.user.totpEnabled))
  const idleLogout = useSettings((state) => state.idleLogout)
  const setIdleLogout = useSettings((state) => state.setIdleLogout)
  const idleOption = IDLE_LOGOUT_OPTIONS.find((option) => option.value === idleLogout) ?? IDLE_LOGOUT_OPTIONS[0]
  const cycleIdleLogout = useCallback(() => {
    const index = IDLE_LOGOUT_OPTIONS.findIndex((option) => option.value === idleLogout)
    const next = IDLE_LOGOUT_OPTIONS[(index + 1) % IDLE_LOGOUT_OPTIONS.length]
    void setIdleLogout(next.value)
  }, [idleLogout, setIdleLogout])
  const signOutNow = useCallback(async () => {
    // Device-local: running agents keep going on the server.
    await signOutLocal("user")
    setCockpitState("none")
    setCockpitName("")
    setCockpitAdmin(false)
  }, [])
  useFocusEffect(
    useCallback(() => {
      let live = true
      const apply = (state: SessionState) => {
        if (!live) return
        setCockpitState(state)
        setCockpitAdmin(isCockpitAdmin())
        setCockpitName(currentSession()?.user.displayName || currentSession()?.user.username || "")
        setTotpEnabled(Boolean(currentSession()?.user.totpEnabled))
      }
      void (async () => {
        await loadSession()
        let state = await verifySession()
        // A rejected session is retried once from the active connection's
        // saved credentials, so a stale token heals instead of vanishing.
        if (state === "expired" || state === "none") {
          const active = useConnections.getState().activeConnection
          const password = active
            ? await SecureStore.getItemAsync(`opencode_password_${active.id}`)
            : null
          // A cockpit connection is renewed only through /rls/signin; a
          // password-only retry cannot satisfy TOTP and must not burn an
          // attempt. Plain OpenCode Basic connections may still refresh here.
          if (active && !active.cockpit && password && (await refreshFromConnection(active.url, active.username, password))) {
            state = await verifySession()
          }
        }
        apply(state)
      })()
      return () => {
        live = false
      }
    }, []),
  )

  const handleCrashReportingToggle = useCallback(
    async (value: boolean) => {
      setTelemetryUpdating(true)
      try {
        await setTelemetryConsent(value)
        setUsageAnalytics(value)
      } catch {
        setUsageAnalytics(hasTelemetryConsent() ?? false)
        Alert.alert(t("settings.alerts.privacyNotSavedTitle"), t("settings.alerts.privacyNotSavedMessage"))
      } finally {
        setTelemetryUpdating(false)
      }
    },
    [t],
  )

  // Check OS permission state on first toggle attempt
  const handleToggle = useCallback(
    async (category: Category, enabled: boolean) => {
      if (enabled) {
        const ok = await setupNotifications()
        setOsGranted(ok)
        if (!ok) {
          Alert.alert(t("settings.alerts.notificationsDisabledTitle"), t("settings.alerts.notificationsDisabledMessage"))
          return
        }
      }
      setNotification(category, enabled)
    },
    [setNotification, t],
  )

  // Lazy-check OS permission for status display
  if (osGranted === null) {
    notificationsGranted()
      .then(setOsGranted)
      .catch(() => setOsGranted(false))
  }

  const localeLabels: Record<LocalePreference, string> = {
    system: t("settings.language.system"),
    en: t("settings.language.en"),
    "zh-Hans": t("settings.language.zhHans"),
    ru: t("settings.language.ru"),
  }

  const handleLanguagePress = useCallback(() => {
    Alert.alert(t("settings.language.title"), undefined, [
      { text: localeLabels.system, onPress: () => setLocale("system") },
      { text: localeLabels.en, onPress: () => setLocale("en") },
      { text: localeLabels["zh-Hans"], onPress: () => setLocale("zh-Hans") },
      { text: localeLabels.ru, onPress: () => setLocale("ru") },
      { text: t("common.cancel"), style: "cancel" },
    ])
  }, [t, setLocale, localeLabels])

  const cockpitConfig: CockpitSettings = {
    daemonUrl,
    piperUrl,
    voiceEnabled,
    voiceLanguage,
    voiceType,
    voiceRate,
    voicePitch,
    conversationMode,
    conversationSilenceMs,
    conversationListenMs,
    conversationBubble,
    displaySwitchMode,
  }

  const commitDraft = useCallback(
    (field: "daemonUrl" | "piperUrl" | "voiceLanguage", value: string) => {
      void setCockpitSettings({ [field]: value.trim() })
    },
    [setCockpitSettings],
  )

  const displayModeLabel = (mode: DisplaySwitchMode) =>
    mode === "always-when-foreground"
      ? t("cockpit.settings.displaySwitchMode.alwaysWhenForeground")
      : t(`cockpit.settings.displaySwitchMode.${mode}`)

  const voiceTypeLabel = selectedVoiceLabel(
    voices,
    voiceType,
    t("cockpit.settings.voiceType.systemDefault"),
  )
  const voiceLabels = voiceOptionLabels(voices)

  const handleDisplayModePress = useCallback(() => {
    Alert.alert(t("cockpit.settings.displaySwitchMode.label"), undefined, [
      ...DISPLAY_SWITCH_MODES.map((mode) => ({
        text: displayModeLabel(mode),
        onPress: () => void setCockpitSettings({ displaySwitchMode: normalizeDisplaySwitchMode(mode) }),
      })),
      { text: t("common.cancel"), style: "cancel" as const },
    ])
  }, [t, setCockpitSettings])

  const handleExport = useCallback(() => {
    Alert.alert(t("cockpit.settings.export"), exportCockpitSettings(cockpitConfig))
  }, [t, cockpitConfig])

  const handleReset = useCallback(() => {
    Alert.alert(t("cockpit.settings.reset"), undefined, [
      { text: t("common.cancel"), style: "cancel" as const },
      { text: t("cockpit.settings.reset"), onPress: () => void resetCockpitSettings() },
    ])
  }, [t, resetCockpitSettings])

  // Tapping a retrieval row opens its choice submenu (bottom sheet). The
  // field is set first so the sheet mounts with the right list, then expands.
  const openRetrieval = useCallback((field: RetrievalField) => {
    setRetrievalField(field)
    requestAnimationFrame(() => retrievalSheetRef.current?.expand())
  }, [])

  const retrievalValue = (field: Exclude<RetrievalField, "sources">, value: string): string =>
    `${t(`settings.retrieval.${field}.${value}`)} — ${t(`settings.retrieval.${field}.${value}Hint`)}`

  return (
    <View style={[styles.container, isDark && styles.containerDark, topInset]}>
      <ScrollView contentContainerStyle={styles.content}>
      {cockpitAdmin && (
        <SettingSection title={t("settings.sections.admin")} isDark={isDark}>
          <SettingRow
            icon="shield-checkmark-outline"
            label={t("settings.admin.title")}
            description={
              cockpitState === "offline"
                ? t("settings.admin.offline")
                : t("settings.admin.signedIn", { user: cockpitName })
            }
            isDark={isDark}
            onPress={() => router.push("/rls/admin")}
            right={<Ionicons name="chevron-forward" size={18} color={ghColors.muted} />}
          />
        </SettingSection>
      )}
      {cockpitState === "none" && !cockpitAdmin && (daemonUrl || autoDaemonUrl) ? (
        <SettingSection title={t("settings.sections.cockpit")} isDark={isDark}>
          <SettingRow
            icon="log-in-outline"
            label={t("settings.cockpit.signIn")}
            description={
              lastSignOutReason() === "idle"
                ? t("settings.cockpit.idleSignedOut")
                : t("settings.cockpit.signInHint")
            }
            isDark={isDark}
            onPress={() => router.push("/rls/signin")}
            right={<Ionicons name="chevron-forward" size={18} color={ghColors.muted} />}
          />
        </SettingSection>
      ) : null}
      {cockpitState === "expired" && !cockpitAdmin && (
        <SettingSection title={t("settings.sections.admin")} isDark={isDark}>
          <SettingRow
            icon="alert-circle-outline"
            label={t("settings.admin.expired")}
            description={t("settings.admin.expiredHint")}
            isDark={isDark}
            onPress={() => router.push("/rls/signin")}
          />
        </SettingSection>
      )}
      <SettingSection title={t("settings.sections.session")} isDark={isDark}>
        <SettingRow
          icon="timer-outline"
          label={t("settings.session.idleLogout")}
          description={t("settings.session.idleLogoutHint", { window: idleOption.label })}
          isDark={isDark}
          onPress={cycleIdleLogout}
          right={<Ionicons name="chevron-forward" size={18} color={ghColors.muted} />}
        />
        {cockpitState !== "none" && (
          <SettingRow
            icon="log-out-outline"
            label={t("settings.session.signOut")}
            description={t("settings.session.signOutHint")}
            isDark={isDark}
            onPress={() => void signOutNow()}
          />
        )}
      </SettingSection>
      <SettingSection title={t("settings.sections.security")} isDark={isDark}>
        <SettingRow
          icon="key-outline"
          label={t("rls.totp.title")}
          description={totpEnabled ? t("rls.totp.enabled") : t("rls.totp.off")}
          isDark={isDark}
          onPress={() => router.push("/rls/totp")}
          right={<Ionicons name="chevron-forward" size={18} color={ghColors.muted} />}
        />
        <SettingRow
          icon="finger-print"
          label={t("settings.security.biometricOpen.label")}
          description={
            hasBiometrics
              ? t("settings.security.biometricOpen.descriptionEnabled")
              : t("settings.security.biometricOpen.descriptionUnavailable")
          }
          isDark={isDark}
          right={
            <Switch
              value={settings.requireBiometric}
              onValueChange={(value) => updateSettings({ requireBiometric: value })}
              disabled={!hasBiometrics}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <SettingRow
          icon="lock-closed"
          label={t("settings.security.biometricSend.label")}
          description={t("settings.security.biometricSend.description")}
          isDark={isDark}
          right={
            <Switch
              value={settings.requireBiometricForMessages}
              onValueChange={(value) => updateSettings({ requireBiometricForMessages: value })}
              disabled={!hasBiometrics || !settings.requireBiometric}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        {settings.requireBiometric && (
          <SettingRow
            icon="exit"
            label={t("settings.security.lockNow.label")}
            description={t("settings.security.lockNow.description")}
            isDark={isDark}
            onPress={lock}
            right={<Ionicons name="chevron-forward" size={20} color={isDark ? ghColors.muted : ghColors.muted} />}
          />
        )}
      </SettingSection>

      <SettingSection title={t("settings.sections.notifications")} isDark={isDark}>
        {categories.map((category) => {
          const meta = categoryMeta[category]
          return (
            <SettingRow
              key={category}
              icon={meta.icon as keyof typeof Ionicons.glyphMap}
              label={t(meta.labelKey)}
              description={t(meta.descriptionKey)}
              isDark={isDark}
              right={
                <Switch
                  value={notifications[category]}
                  onValueChange={(value) => handleToggle(category, value)}
                  trackColor={{ false: ghColors.text, true: ghColors.green }}
                />
              }
            />
          )
        })}
        {osGranted === false && (
          <View style={[styles.settingRow, isDark && styles.settingRowDark]}>
            <Text style={[styles.settingDescription, { color: ghColors.text, paddingLeft: 48 }]}>
              {t("settings.notifications.disabledNotice")}
            </Text>
          </View>
        )}
      </SettingSection>

      <SettingSection title={t("settings.sections.appearance")} isDark={isDark}>
        <SettingRow
          icon="phone-portrait-outline"
          label={t("settings.appearance.hideNativeHeader.label")}
          description={t("settings.appearance.hideNativeHeader.description")}
          isDark={isDark}
          right={
            <Switch
              testID="settings-hide-native-header"
              value={hideNativeHeader}
              onValueChange={(value) => void setHideNativeHeader(value)}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
      </SettingSection>

      <SettingSection title={t("settings.sections.localAi")} isDark={isDark}>
        <SettingRow
          icon="server-outline"
          label={t("settings.localAi.connections.label")}
          description={
            activeConnection
              ? `${activeConnection.name} · ${activeConnection.url}`
              : t("settings.localAi.connections.none")
          }
          isDark={isDark}
          onPress={() => router.push("/settings/connections")}
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <SettingRow
          icon="folder-open-outline"
          label={t("settings.localAi.workplaceContext.label")}
          description={t("settings.localAi.workplaceContext.description")}
          isDark={isDark}
          right={
            <Switch
              testID="settings-local-ai-workplace-context"
              value={workplaceContext}
              onValueChange={(value) => void setWorkplaceContext(value)}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <SettingRow
          icon="search-outline"
          label={t("settings.retrieval.rag.label")}
          description={retrievalValue("rag", retrieval.rag)}
          isDark={isDark}
          onPress={() => openRetrieval("rag")}
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <SettingRow
          icon="server-outline"
          label={t("settings.retrieval.cag.label")}
          description={retrievalValue("cag", retrieval.cag)}
          isDark={isDark}
          onPress={() => openRetrieval("cag")}
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <SettingRow
          icon="git-merge-outline"
          label={t("settings.retrieval.fusion.label")}
          description={
            retrieval.rag !== "off" && retrieval.cag !== "off"
              ? retrievalValue("fusion", retrieval.fusion)
              : t("settings.retrieval.fusion.bothOnHint")
          }
          isDark={isDark}
          onPress={() => openRetrieval("fusion")}
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <SettingRow
          icon="layers-outline"
          label={t("settings.retrieval.scope.label")}
          description={retrievalValue("scope", retrieval.scope)}
          isDark={isDark}
          onPress={() => openRetrieval("scope")}
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <SettingRow
          icon="folder-open-outline"
          label={t("settings.retrieval.sources.label")}
          description={retrieval.sources
            .map((source) => t(`settings.retrieval.sources.${source}.label`))
            .join(" · ")}
          isDark={isDark}
          onPress={() => openRetrieval("sources")}
          right={<Ionicons name="chevron-forward" size={20} color={ghColors.muted} />}
        />
        <SettingRow
          icon="phone-portrait-outline"
          label={t("settings.localAi.fullDeviceAccess.label")}
          description={t("settings.localAi.fullDeviceAccess.description")}
          isDark={isDark}
          right={
            <Switch
              testID="settings-local-ai-full-device-access"
              value={fullDeviceAccess}
              onValueChange={(value) => void setFullDeviceAccess(value)}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
      </SettingSection>

      <SettingSection title={t("cockpit.settings.section")} isDark={isDark}>
        <SettingRow
          icon="server-outline"
          label={t("cockpit.settings.daemonUrl.label")}
          description={t("cockpit.settings.daemonUrl.description")}
          isDark={isDark}
          right={
            <TextInput
              testID="cockpit-daemon-url"
              style={[styles.urlInput, isDark && styles.urlInputDark]}
              value={urlDrafts.daemonUrl}
              placeholder={autoDaemonUrl || "http://10.66.0.4:8788"}
              placeholderTextColor={isDark ? ghColors.muted : ghColors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={(value) => setUrlDrafts((draft) => ({ ...draft, daemonUrl: value }))}
              onEndEditing={() => commitDraft("daemonUrl", urlDrafts.daemonUrl)}
            />
          }
        />
        <SettingRow
          icon="radio-outline"
          label={t("cockpit.settings.piperUrl.label")}
          description={t("cockpit.settings.piperUrl.description")}
          isDark={isDark}
          right={
            <TextInput
              testID="cockpit-piper-url"
              style={[styles.urlInput, isDark && styles.urlInputDark]}
              value={urlDrafts.piperUrl}
              placeholder="http://127.0.0.1:10240"
              placeholderTextColor={isDark ? ghColors.muted : ghColors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={(value) => setUrlDrafts((draft) => ({ ...draft, piperUrl: value }))}
              onEndEditing={() => commitDraft("piperUrl", urlDrafts.piperUrl)}
            />
          }
        />
        <SettingRow
          icon="volume-high-outline"
          label={t("cockpit.settings.voiceEnabled.label")}
          description={t("cockpit.settings.voiceEnabled.description")}
          isDark={isDark}
          right={
            <Switch
              value={voiceEnabled}
              onValueChange={(value) => void setCockpitSettings({ voiceEnabled: value })}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <SettingRow
          icon="chatbubbles-outline"
          label={t("cockpit.settings.conversationMode.label")}
          description={t("cockpit.settings.conversationMode.description")}
          isDark={isDark}
          right={
            <Switch
              value={conversationMode}
              onValueChange={(value) => void setCockpitSettings({ conversationMode: value, voiceEnabled: value || undefined })}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <SettingRow
          icon="timer-outline"
          label={t("cockpit.settings.conversationSilence.label")}
          description={t("cockpit.settings.conversationSilence.description")}
          isDark={isDark}
          right={
            <ValueStepper
              value={conversationSilenceMs}
              display={`${Math.round(conversationSilenceMs / 1000)}s`}
              min={CONVERSATION_SILENCE.min}
              max={CONVERSATION_SILENCE.max}
              step={CONVERSATION_SILENCE.step}
              onChange={(value) => void setCockpitSettings({ conversationSilenceMs: value })}
              isDark={isDark}
              testID="conversation-silence"
            />
          }
        />
        <SettingRow
          icon="hourglass-outline"
          label={t("cockpit.settings.conversationListen.label")}
          description={t("cockpit.settings.conversationListen.description")}
          isDark={isDark}
          right={
            <ValueStepper
              value={conversationListenMs}
              display={`${Math.round(conversationListenMs / 1000)}s`}
              min={CONVERSATION_LISTEN.min}
              max={CONVERSATION_LISTEN.max}
              step={CONVERSATION_LISTEN.step}
              onChange={(value) => void setCockpitSettings({ conversationListenMs: value })}
              isDark={isDark}
              testID="conversation-listen"
            />
          }
        />
        <SettingRow
          icon="ellipse-outline"
          label={t("cockpit.settings.conversationBubble.label")}
          description={t("cockpit.settings.conversationBubble.description")}
          isDark={isDark}
          right={
            <Switch
              testID="conversation-bubble"
              value={conversationBubble}
              onValueChange={(value) => void setCockpitSettings({ conversationBubble: value })}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <SettingRow
          icon="layers-outline"
          label={t("cockpit.settings.overlayPermission.label")}
          description={t("cockpit.settings.overlayPermission.description")}
          isDark={isDark}
          onPress={() => {
            void requestOverlayPermission()
          }}
          right={
            <Badge
              label={
                overlayGranted
                  ? t("cockpit.settings.overlayPermission.granted")
                  : t("cockpit.settings.overlayPermission.notGranted")
              }
              tone={overlayGranted ? "green" : "muted"}
            />
          }
        />
        <SettingRow
          icon="language-outline"
          label={t("cockpit.settings.voiceLanguage.label")}
          description={t("cockpit.settings.voiceLanguage.description")}
          isDark={isDark}
          right={
            <TextInput
              testID="cockpit-voice-language"
              style={[styles.urlInput, isDark && styles.urlInputDark]}
              value={urlDrafts.voiceLanguage}
              placeholder="en-US"
              placeholderTextColor={isDark ? ghColors.muted : ghColors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={(value) => setUrlDrafts((draft) => ({ ...draft, voiceLanguage: value }))}
              onEndEditing={() => commitDraft("voiceLanguage", urlDrafts.voiceLanguage)}
            />
          }
        />
        <SettingRow
          icon="mic-outline"
          label={t("cockpit.settings.voiceType.label")}
          description={t("cockpit.settings.voiceType.description")}
          isDark={isDark}
          onPress={openVoicePicker}
          right={
            <Text style={[styles.valueText, isDark && styles.textDark]} numberOfLines={1}>
              {voiceTypeLabel}
            </Text>
          }
        />
        <SettingRow
          icon="speedometer-outline"
          label={t("cockpit.settings.voiceRate.label")}
          description={t("cockpit.settings.voiceRate.description")}
          isDark={isDark}
          right={
            <ValueStepper
              value={voiceRate}
              display={`${voiceRate.toFixed(1)}×`}
              min={VOICE_RATE.min}
              max={VOICE_RATE.max}
              step={VOICE_RATE.step}
              onChange={(value) => void setCockpitSettings({ voiceRate: value })}
              isDark={isDark}
              testID="voice-rate"
            />
          }
        />
        <SettingRow
          icon="options-outline"
          label={t("cockpit.settings.voicePitch.label")}
          description={t("cockpit.settings.voicePitch.description")}
          isDark={isDark}
          right={
            <ValueStepper
              value={voicePitch}
              display={voicePitch.toFixed(1)}
              min={VOICE_PITCH.min}
              max={VOICE_PITCH.max}
              step={VOICE_PITCH.step}
              onChange={(value) => void setCockpitSettings({ voicePitch: value })}
              isDark={isDark}
              testID="voice-pitch"
            />
          }
        />
        <SettingRow
          icon="desktop-outline"
          label={t("cockpit.settings.displaySwitchMode.label")}
          description={t("cockpit.settings.displaySwitchMode.description")}
          isDark={isDark}
          onPress={handleDisplayModePress}
          right={<Badge label={displayModeLabel(displaySwitchMode)} tone="accent" />}
        />
        <SettingRow
          icon="download-outline"
          label={t("cockpit.settings.export")}
          isDark={isDark}
          onPress={handleExport}
          right={<Ionicons name="share-outline" size={20} color={isDark ? ghColors.muted : ghColors.muted} />}
        />
        <SettingRow
          icon="refresh-outline"
          label={t("cockpit.settings.reset")}
          isDark={isDark}
          onPress={handleReset}
          right={<Ionicons name="refresh-circle-outline" size={20} color={isDark ? ghColors.muted : ghColors.muted} />}
        />
        <View style={[styles.settingRow, isDark && styles.settingRowDark]}>
          <Text style={[styles.settingDescription, { paddingLeft: 0, color: isDark ? ghColors.text : ghColors.muted }]}>
            {t("cockpit.settings.trustNotice")}
          </Text>
        </View>
      </SettingSection>

      <SettingSection title={t("settings.sections.privacy")} isDark={isDark}>
        <SettingRow
          icon="shield-checkmark"
          label={t("settings.privacy.usageAnalytics.label")}
          description={t("settings.privacy.usageAnalytics.description")}
          isDark={isDark}
          right={
            <Switch
              value={usageAnalytics}
              onValueChange={handleCrashReportingToggle}
              disabled={telemetryUpdating}
              trackColor={{ false: ghColors.text, true: ghColors.green }}
            />
          }
        />
        <SettingRow
          icon="document-text"
          label={t("settings.privacy.privacyPolicy.label")}
          description={t("settings.privacy.privacyPolicy.description")}
          isDark={isDark}
          onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}
          right={<Ionicons name="open-outline" size={20} color={isDark ? ghColors.muted : ghColors.muted} />}
        />
      </SettingSection>

      <SettingSection title={t("settings.sections.about")} isDark={isDark}>
        <SettingRow
          icon="language"
          label={t("settings.language.label")}
          description={localeLabels[locale]}
          isDark={isDark}
          onPress={handleLanguagePress}
          right={<Ionicons name="chevron-forward" size={20} color={isDark ? ghColors.muted : ghColors.muted} />}
        />
        <SettingRow
          icon="information-circle"
          label={t("settings.about.version")}
          // Was hard-coded "1.0.0" — wrong for every build ever shipped, and the
          // one place a user could have checked what they are running while 64%
          // of the base sat on a four-week-old build (AGE-110).
          description={
            updateAvailable
              ? `${CURRENT_VERSION} → ${updateAvailable.version}`
              : `${CURRENT_VERSION} · ${t("update.upToDate")}`
          }
          isDark={isDark}
          onPress={updateAvailable ? () => Linking.openURL(updateAvailable.url) : undefined}
          right={
            updateAvailable ? (
              <Ionicons name="arrow-up-circle" size={20} color={isDark ? ghColors.text : ghColors.text} />
            ) : undefined
          }
        />
        <SettingRow
          icon="logo-github"
          label={t("settings.about.github.label")}
          description={t("settings.about.github.description")}
          isDark={isDark}
          onPress={() => Linking.openURL("https://github.com/anomalyco/opencode")}
          right={<Ionicons name="open-outline" size={20} color={isDark ? ghColors.muted : ghColors.muted} />}
        />
        <SettingRow
          icon="document-text"
          label={t("settings.about.docs.label")}
          description={t("settings.about.docs.description")}
          isDark={isDark}
          onPress={() => router.push("/settings/documentation")}
          right={<Ionicons name="chevron-forward" size={20} color={isDark ? ghColors.muted : ghColors.muted} />}
        />
      </SettingSection>

      <View style={styles.footer}>
        <Text style={[styles.footerText, isDark && styles.metaDark]}>{t("settings.footer.appName")}</Text>
        <Text style={[styles.footerText, isDark && styles.metaDark]}>{t("settings.footer.tagline")}</Text>
      </View>
      </ScrollView>

      <RetrievalSheet sheetRef={retrievalSheetRef} field={retrievalField} isDark={isDark} />

      <Modal
        visible={voicePickerOpen}
        animationType="fade"
        transparent
        onRequestClose={() => setVoicePickerOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            accessibilityRole="button"
            accessibilityLabel={t("common.cancel")}
            onPress={() => setVoicePickerOpen(false)}
          />
          <View style={[styles.voiceCard, isDark && styles.voiceCardDark]}>
            <Text style={[styles.voiceTitle, isDark && styles.textDark]}>
              {t("cockpit.settings.voiceType.title")}
            </Text>
            <ScrollView style={styles.voiceList}>
              <VoiceChoice
                label={t("cockpit.settings.voiceType.systemDefault")}
                selected={!voiceType}
                isDark={isDark}
                onPress={() => {
                  void setCockpitSettings({ voiceType: "" })
                  setVoicePickerOpen(false)
                }}
              />
              {voices.map((voice, index) => (
                <VoiceChoice
                  key={voice.id}
                  label={voiceLabels[index]}
                  selected={voiceType === voice.id}
                  isDark={isDark}
                  onPress={() => {
                    void setCockpitSettings({ voiceType: voice.id })
                    setVoicePickerOpen(false)
                  }}
                />
              ))}
              {voices.length === 0 && (
                <Text style={[styles.voiceEmpty, isDark && styles.metaDark]}>
                  {t("cockpit.settings.voiceType.unavailable")}
                </Text>
              )}
            </ScrollView>
            <TouchableOpacity
              style={styles.voiceClose}
              onPress={() => setVoicePickerOpen(false)}
              accessibilityRole="button"
            >
              <Text style={[styles.voiceCloseText, isDark && styles.textDark]}>{t("common.cancel")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: ghColors.elevated,
  },
  containerDark: {
    backgroundColor: ghColors.bg,
  },
  content: {
    paddingBottom: 32,
  },
  section: {
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: ghColors.muted,
    marginLeft: 16,
    marginBottom: 8,
    textTransform: "uppercase",
  },
  sectionTitleDark: {
    color: ghColors.muted,
  },
  sectionContent: {
    backgroundColor: ghColors.bg,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: ghColors.border,
  },
  sectionContentDark: {
    backgroundColor: ghColors.elevated,
    borderColor: ghColors.border,
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: ghColors.border,
  },
  settingRowDark: {
    borderBottomColor: ghColors.border,
  },
  settingIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: ghColors.elevated,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  settingIconDark: {
    backgroundColor: ghColors.elevated,
  },
  settingContent: {
    flex: 1,
  },
  settingLabel: {
    fontSize: 16,
    color: ghColors.text,
  },
  textDark: {
    color: ghColors.text,
  },
  settingDescription: {
    fontSize: 13,
    color: ghColors.muted,
    marginTop: 2,
  },
  urlInput: {
    width: 170,
    maxWidth: "45%",
    fontSize: 13,
    color: ghColors.text,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: ghColors.border,
    borderRadius: 6,
  },
  urlInputDark: {
    color: ghColors.text,
    borderColor: ghColors.border,
    backgroundColor: ghColors.bg,
  },
  metaDark: {
    color: ghColors.muted,
  },
  footer: {
    alignItems: "center",
    padding: 32,
  },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepButton: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: ghColors.border,
    backgroundColor: ghColors.elevated,
  },
  stepButtonDark: { backgroundColor: ghColors.panel },
  stepperValue: { minWidth: 34, textAlign: "center", fontSize: 13, color: ghColors.text },
  valueText: { maxWidth: 170, textAlign: "right", fontSize: 13, color: ghColors.text },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "center",
    padding: 24,
  },
  modalBackdrop: { ...StyleSheet.absoluteFillObject },
  voiceCard: {
    maxHeight: "70%",
    backgroundColor: ghColors.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: ghColors.border,
    overflow: "hidden",
  },
  voiceCardDark: { backgroundColor: ghColors.elevated },
  voiceTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: ghColors.text,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  voiceList: { paddingHorizontal: 8 },
  voiceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  voiceRowText: { flex: 1, marginRight: 8, fontSize: 15, color: ghColors.text },
  voiceEmpty: { fontSize: 13, color: ghColors.muted, paddingHorizontal: 12, paddingVertical: 16 },
  voiceClose: {
    paddingVertical: 14,
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: ghColors.border,
  },
  voiceCloseText: { fontSize: 15, fontWeight: "600", color: ghColors.text },
  footerText: {
    fontSize: 13,
    color: ghColors.muted,
    textAlign: "center",
  },
})
