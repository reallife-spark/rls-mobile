import { DEFAULT_IDLE_LOGOUT, isIdleLogout, type IdleLogout } from "../lib/cockpit/idle"
import { create } from "zustand"
import * as SecureStore from "expo-secure-store"
import { type Category, defaultPreferences } from "../lib/notifications"
import { clampPageSize, mergeStoredSettings } from "../lib/settings-merge"
import { setAppLocale } from "../lib/i18n/config"
import type { LocalePreference } from "../lib/i18n/locale-resolve"
import {
  COCKPIT_SETTINGS_DEFAULTS,
  normalizeConversationBubble,
  normalizeConversationListenMs,
  normalizeConversationSilenceMs,
  normalizeDisplaySwitchMode,
  normalizeVoicePitch,
  normalizeVoiceRate,
  normalizeVoiceType,
  resetCockpitSettings as freshCockpitSettings,
  type CockpitSettings,
} from "../lib/cockpit/config"

const SETTINGS_KEY = "opencode_settings"

interface Settings extends CockpitSettings {
  pageSize: number
  notifications: Record<Category, boolean>
  locale: LocalePreference
  hideNativeHeader: boolean
  // Idle logout window for the cockpit session (device-local policy).
  idleLogout: IdleLogout
  // True once the user picks a window; an old build's default "1h" must not
  // survive the switch to opt-in idle sign-out.
  idleLogoutChosen: boolean
}

const DEFAULTS: Settings = {
  pageSize: 25,
  notifications: { ...defaultPreferences },
  locale: "system",
  // Native headers stay visible on first run; the Appearance switch opts in.
  hideNativeHeader: false,
  idleLogout: DEFAULT_IDLE_LOGOUT,
  idleLogoutChosen: false,
  ...COCKPIT_SETTINGS_DEFAULTS,
}

interface SettingsState extends Settings {
  loaded: boolean
  load: () => Promise<void>
  setPageSize: (size: number) => Promise<void>
  setNotification: (category: Category, enabled: boolean) => Promise<void>
  setLocale: (locale: LocalePreference) => Promise<void>
  setHideNativeHeader: (hidden: boolean) => Promise<void>
  setIdleLogout: (choice: IdleLogout) => Promise<void>
  setCockpitSettings: (updates: Partial<CockpitSettings>) => Promise<void>
  resetCockpitSettings: () => Promise<void>
}

function snapshot(get: () => SettingsState): Settings {
  const state = get()
  return {
    pageSize: state.pageSize,
    notifications: state.notifications,
    locale: state.locale,
    hideNativeHeader: state.hideNativeHeader,
    idleLogout: state.idleLogout,
    idleLogoutChosen: state.idleLogoutChosen,
    daemonUrl: state.daemonUrl,
    piperUrl: state.piperUrl,
    voiceEnabled: state.voiceEnabled,
    voiceLanguage: state.voiceLanguage,
    voiceType: state.voiceType,
    voiceRate: state.voiceRate,
    voicePitch: state.voicePitch,
    conversationMode: state.conversationMode,
    conversationSilenceMs: state.conversationSilenceMs,
    conversationListenMs: state.conversationListenMs,
    conversationBubble: state.conversationBubble,
    displaySwitchMode: state.displaySwitchMode,
  }
}

async function persist(settings: Settings) {
  await SecureStore.setItemAsync(SETTINGS_KEY, JSON.stringify(settings))
}

export const useSettings = create<SettingsState>((set, get) => ({
  ...DEFAULTS,
  loaded: false,

  load: async () => {
    const raw = await SecureStore.getItemAsync(SETTINGS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>
      // Merge stored settings with defaults so new fields/categories get their default
      const merged = mergeStoredSettings(DEFAULTS, parsed)
      set({
        ...merged,
        displaySwitchMode: normalizeDisplaySwitchMode(merged.displaySwitchMode),
        voiceType: normalizeVoiceType(merged.voiceType),
        voiceRate: normalizeVoiceRate(merged.voiceRate),
        voicePitch: normalizeVoicePitch(merged.voicePitch),
        conversationSilenceMs: normalizeConversationSilenceMs(merged.conversationSilenceMs),
        conversationListenMs: normalizeConversationListenMs(merged.conversationListenMs),
        conversationBubble: normalizeConversationBubble(merged.conversationBubble),
        idleLogout: merged.idleLogoutChosen && isIdleLogout(merged.idleLogout)
          ? merged.idleLogout
          : DEFAULT_IDLE_LOGOUT,
        loaded: true,
      })
      setAppLocale(merged.locale)
      return
    }
    set({ loaded: true })
  },

  setPageSize: async (size) => {
    const clamped = clampPageSize(size)
    set({ pageSize: clamped })
    await persist({ ...snapshot(get), pageSize: clamped })
  },

  setNotification: async (category, enabled) => {
    const notifications = { ...get().notifications, [category]: enabled }
    set({ notifications })
    await persist({ ...snapshot(get), notifications })
  },

  setLocale: async (locale) => {
    set({ locale })
    setAppLocale(locale) // applies immediately
    await persist({ ...snapshot(get), locale })
  },

  setHideNativeHeader: async (hidden) => {
    set({ hideNativeHeader: hidden })
    await persist({ ...snapshot(get), hideNativeHeader: hidden })
  },

  setIdleLogout: async (choice) => {
    const value = isIdleLogout(choice) ? choice : DEFAULT_IDLE_LOGOUT
    // An explicit choice (including "never") must survive the next launch.
    set({ idleLogout: value, idleLogoutChosen: true })
    await persist({ ...snapshot(get), idleLogout: value })
  },

  // Config overrides stay in SecureStore under the existing SETTINGS_KEY;
  // no view source or repo config file is written.
  setCockpitSettings: async (updates) => {
    const cockpit: CockpitSettings = {
      daemonUrl: updates.daemonUrl ?? get().daemonUrl,
      piperUrl: updates.piperUrl ?? get().piperUrl,
      voiceEnabled: updates.voiceEnabled ?? get().voiceEnabled,
      voiceLanguage: updates.voiceLanguage ?? get().voiceLanguage,
      voiceType: normalizeVoiceType(updates.voiceType ?? get().voiceType),
      voiceRate: normalizeVoiceRate(updates.voiceRate ?? get().voiceRate),
      voicePitch: normalizeVoicePitch(updates.voicePitch ?? get().voicePitch),
      conversationMode: updates.conversationMode ?? get().conversationMode,
      conversationSilenceMs: normalizeConversationSilenceMs(updates.conversationSilenceMs ?? get().conversationSilenceMs),
      conversationListenMs: normalizeConversationListenMs(updates.conversationListenMs ?? get().conversationListenMs),
      conversationBubble: normalizeConversationBubble(updates.conversationBubble ?? get().conversationBubble),
      displaySwitchMode: normalizeDisplaySwitchMode(updates.displaySwitchMode ?? get().displaySwitchMode),
    }
    set(cockpit)
    await persist({ ...snapshot(get), ...cockpit })
  },

  resetCockpitSettings: async () => {
    const cockpit = freshCockpitSettings()
    set(cockpit)
    await persist({ ...snapshot(get), ...cockpit })
  },
}))
