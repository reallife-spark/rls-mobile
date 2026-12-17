import { useCallback, useEffect, useState } from "react"
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { Stack, router } from "expo-router"
import { useTranslation } from "react-i18next"

import { ghColors } from "../../src/lib/cockpit/tokens"
import {
  SERVICE_ORDER,
  SERVICE_PERMISSIONS,
  createUser,
  listUsers,
  serviceAction,
  userAction,
  type RlsAdminService,
  type RlsAdminUser,
} from "../../src/rls/api"
import { serviceLabel, serviceTone } from "../../src/rls/pure"
import { currentSession, isCockpitAdmin, loadSession } from "../../src/rls/session"

/** Admin console, the phone counterpart of the cockpit's Admin panel. */
export default function RlsAdminScreen() {
  const { t } = useTranslation()
  const isDark = useColorScheme() === "dark"
  const [users, setUsers] = useState<RlsAdminUser[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [username, setUsername] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [email, setEmail] = useState("")
  const [allowed, setAllowed] = useState(isCockpitAdmin())

  const load = useCallback(async () => {
    setError(null)
    try {
      const payload = await listUsers()
      setUsers(payload.users ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [])

  useEffect(() => {
    void (async () => {
      await loadSession()
      setAllowed(isCockpitAdmin())
      if (isCockpitAdmin()) await load()
      setLoading(false)
    })()
  }, [load])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  const selected = users.find(user => user.id === selectedId) ?? null

  const showCredentials = useCallback((password?: string, warnings?: string[]) => {
    const lines: string[] = []
    if (password) lines.push(`${t("settings.admin.passwordLabel")}: ${password}`)
    if (warnings?.length) lines.push(warnings.join("\n"))
    if (lines.length === 0) return
    Alert.alert(t("settings.admin.credentialsTitle"), lines.join("\n\n"))
  }, [t])

  const run = useCallback(
    async (key: string, task: () => Promise<void>) => {
      setBusy(key)
      setError(null)
      try {
        await task()
        await load()
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason))
      } finally {
        setBusy(null)
      }
    },
    [load],
  )

  const add = useCallback(() => {
    const name = username.trim().toLowerCase()
    if (!name || !displayName.trim()) return
    void run("create", async () => {
      const payload = await createUser({ username: name, displayName: displayName.trim(), email: email.trim() })
      setUsername("")
      setDisplayName("")
      setEmail("")
      showCredentials(payload.temporaryPassword, payload.warnings)
    })
  }, [displayName, email, run, showCredentials, username])

  if (loading) {
    return (
      <View style={[styles.center, isDark && styles.screenDark]}>
        <Stack.Screen options={{ title: t("settings.admin.title") }} />
        <ActivityIndicator color={ghColors.accent} />
      </View>
    )
  }

  if (!allowed || !currentSession()) {
    return (
      <View style={[styles.center, isDark && styles.screenDark]}>
        <Stack.Screen options={{ title: t("settings.admin.title") }} />
        <Text style={[styles.notice, isDark && styles.textDark]}>{t("settings.admin.adminOnly")}</Text>
        <TouchableOpacity onPress={() => router.replace("/(tabs)/settings")} style={styles.linkButton}>
          <Text style={styles.link}>{t("settings.admin.back")}</Text>
        </TouchableOpacity>
      </View>
    )
  }

  /** One user: account actions and a level per service. */
  if (selected) {
    const services = (selected.services ?? [])
      .slice()
      .sort((a, b) => SERVICE_ORDER.indexOf(a.service) - SERVICE_ORDER.indexOf(b.service))
    return (
      <ScrollView style={[styles.screen, isDark && styles.screenDark]} contentContainerStyle={styles.content}>
        <Stack.Screen options={{ title: selected.displayName }} />
        <TouchableOpacity style={styles.backRow} onPress={() => setSelectedId(null)}>
          <Ionicons name="chevron-back" size={16} color={ghColors.accent} />
          <Text style={styles.link}>{t("settings.admin.backToUsers")}</Text>
        </TouchableOpacity>
        <View style={[styles.card, isDark && styles.cardDark]}>
          <Text style={[styles.userName, isDark && styles.textDark]}>{selected.displayName}</Text>
          <Text style={styles.meta}>
            {selected.username} · {selected.role} · {selected.status}
          </Text>
          <View style={styles.rowButtons}>
            <TouchableOpacity
              style={styles.smallButton}
              onPress={() =>
                void run(`${selected.id}-toggle`, async () => {
                  await userAction(selected.id, selected.status === "disabled" ? "enable" : "disable")
                })
              }
            >
              <Text style={styles.smallButtonText}>
                {selected.status === "disabled" ? t("settings.admin.enable") : t("settings.admin.disable")}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.smallButton}
              onPress={() =>
                void run(`${selected.id}-reset`, async () => {
                  const payload = await userAction(selected.id, "reset-password")
                  showCredentials(payload.temporaryPassword)
                })
              }
            >
              <Text style={styles.smallButtonText}>{t("settings.admin.reset")}</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>{t("settings.admin.permissionLegend")}</Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {services.map(service => (
          <View key={`${selected.id}-${service.service}`} style={[styles.card, isDark && styles.cardDark]}>
            <View style={styles.serviceHeader}>
              <Text style={[styles.serviceName, isDark && styles.textDark]}>{service.service}</Text>
              <Text style={styles.meta}>{serviceLabel(service.service, service.status)}</Text>
            </View>
            {service.detail ? <Text style={styles.hint}>{service.detail}</Text> : null}
            <View style={styles.chips}>
              {(SERVICE_PERMISSIONS[service.service] ?? []).map(option => {
                const active = service.permission === option
                return (
                  <TouchableOpacity
                    key={option}
                    disabled={busy === `${selected.id}-${service.service}-${option}`}
                    onPress={() =>
                      void run(`${selected.id}-${service.service}-${option}`, async () => {
                        await serviceAction(selected.id, service.service, "permission", option)
                      })
                    }
                    style={[styles.option, active && styles.optionActive]}
                  >
                    <Text style={[styles.optionText, active && styles.optionTextActive]}>{option}</Text>
                  </TouchableOpacity>
                )
              })}
            </View>
            {(service.status === "degraded" || service.status === "disabled") && (
              <TouchableOpacity
                style={styles.smallButton}
                onPress={() =>
                  void run(`${selected.id}-${service.service}-retry`, async () => {
                    await serviceAction(selected.id, service.service, "retry")
                  })
                }
              >
                <Text style={styles.smallButtonText}>{t("common.retry")}</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}
      </ScrollView>
    )
  }

  return (
    <ScrollView
      style={[styles.screen, isDark && styles.screenDark]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={ghColors.accent} />}
    >
      <Stack.Screen options={{ title: t("settings.admin.title") }} />

      <Text style={[styles.sectionTitle, isDark && styles.metaDark]}>{t("settings.admin.addUser")}</Text>
      <View style={[styles.card, isDark && styles.cardDark]}>
        <TextInput
          style={[styles.input, isDark && styles.inputDark]}
          placeholder={t("settings.admin.username")}
          placeholderTextColor={ghColors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={setUsername}
        />
        <TextInput
          style={[styles.input, isDark && styles.inputDark]}
          placeholder={t("settings.admin.displayName")}
          placeholderTextColor={ghColors.muted}
          value={displayName}
          onChangeText={setDisplayName}
        />
        <TextInput
          style={[styles.input, isDark && styles.inputDark]}
          placeholder={t("settings.admin.email")}
          placeholderTextColor={ghColors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <TouchableOpacity
          style={[styles.primary, busy === "create" && styles.disabled]}
          onPress={add}
          disabled={busy === "create"}
        >
          <Text style={styles.primaryText}>
            {busy === "create" ? t("settings.admin.creating") : t("settings.admin.addButton")}
          </Text>
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Text style={[styles.sectionTitle, isDark && styles.metaDark]}>
        {t("settings.admin.users", { count: users.length })}
      </Text>
      {users.map(user => {
        const services = (user.services ?? [])
          .slice()
          .sort((a, b) => SERVICE_ORDER.indexOf(a.service) - SERVICE_ORDER.indexOf(b.service))
        return (
          <TouchableOpacity
            key={user.id}
            style={[styles.card, isDark && styles.cardDark]}
            onPress={() => setSelectedId(user.id)}
          >
            <View style={styles.userHeader}>
              <View style={styles.userNames}>
                <Text style={[styles.userName, isDark && styles.textDark]}>{user.displayName}</Text>
                <Text style={styles.meta}>
                  {user.username} · {user.role} · {user.status}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={ghColors.muted} />
            </View>
            <View style={styles.chips}>
              {services.map(service => {
                const tone = {
                  ready: styles.chipReady,
                  degraded: styles.chipDegraded,
                  disabled: styles.chipDisabled,
                  idle: styles.chipIdle,
                }[serviceTone(service.status)]
                return (
                  <View key={`${user.id}-${service.service}`} style={[styles.chip, tone]}>
                    <Text style={styles.chipText}>{serviceLabel(service.service, service.status)}</Text>
                  </View>
                )
              })}
            </View>
          </TouchableOpacity>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ghColors.elevated },
  screenDark: { backgroundColor: ghColors.bg },
  content: { padding: 14, gap: 8, paddingBottom: 40 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24, backgroundColor: ghColors.elevated },
  notice: { color: ghColors.text, textAlign: "center" },
  linkButton: { paddingVertical: 6 },
  link: { color: ghColors.accent },
  backRow: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  sectionTitle: { color: ghColors.muted, fontSize: 12, fontWeight: "600", textTransform: "uppercase", marginTop: 12, marginLeft: 2 },
  card: { backgroundColor: ghColors.bg, borderRadius: 10, borderWidth: 1, borderColor: ghColors.border, padding: 10, gap: 8 },
  cardDark: { backgroundColor: ghColors.elevated },
  input: {
    borderWidth: 1,
    borderColor: ghColors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: ghColors.text,
    backgroundColor: ghColors.bg,
  },
  inputDark: { color: ghColors.text, backgroundColor: ghColors.elevated },
  primary: { backgroundColor: ghColors.accent, borderRadius: 8, paddingVertical: 9, alignItems: "center" },
  primaryText: { color: ghColors.bg, fontWeight: "600" },
  disabled: { opacity: 0.5 },
  error: { color: ghColors.coral, fontSize: 12 },
  hint: { color: ghColors.muted, fontSize: 10 },
  userHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  userNames: { flex: 1 },
  userName: { color: ghColors.text, fontWeight: "600" },
  meta: { color: ghColors.muted, fontSize: 11, marginTop: 2 },
  serviceHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  serviceName: { color: ghColors.text, fontWeight: "600", fontSize: 13 },
  rowButtons: { flexDirection: "row", gap: 6 },
  smallButton: { alignSelf: "flex-start", borderWidth: 1, borderColor: ghColors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  smallButtonText: { color: ghColors.text, fontSize: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderRadius: 6, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2 },
  chipReady: { borderColor: ghColors.green, backgroundColor: "rgba(63,185,80,0.12)" },
  chipDegraded: { borderColor: ghColors.coral, backgroundColor: "rgba(248,81,73,0.12)" },
  chipDisabled: { borderColor: ghColors.border, opacity: 0.6 },
  chipIdle: { borderColor: ghColors.border },
  chipText: { color: ghColors.text, fontSize: 9 },
  option: { borderWidth: 1, borderColor: ghColors.border, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  optionActive: { borderColor: ghColors.accent, backgroundColor: "rgba(88,166,255,0.15)" },
  optionText: { color: ghColors.muted, fontSize: 11 },
  optionTextActive: { color: ghColors.accent, fontWeight: "600" },
  textDark: { color: ghColors.text },
  metaDark: { color: ghColors.muted },
})
