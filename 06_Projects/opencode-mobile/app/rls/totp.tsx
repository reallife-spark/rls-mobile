import { useCallback, useEffect, useState } from "react"
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native"
import { Stack, router } from "expo-router"
import { useTranslation } from "react-i18next"

import { ghColors } from "../../src/lib/cockpit/tokens"
import { currentSession, verifySession } from "../../src/rls/session"

async function totpCall(path: string, body: unknown): Promise<Record<string, unknown>> {
  const session = currentSession()
  if (!session) throw new Error("Not signed in")
  const response = await fetch(`${session.daemonUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error(String(payload.error ?? `request failed (${response.status})`))
  return payload
}

/**
 * Two-factor enrollment and removal. Setup shows the TOTP secret, a code
 * confirms it, and the recovery codes appear exactly once.
 */
export default function CockpitTOTPScreen() {
  const { t } = useTranslation()
  const isDark = useColorScheme() === "dark"
  const [enabled, setEnabled] = useState(Boolean(currentSession()?.user.totpEnabled))
  const [checking, setChecking] = useState(true)
  const [secret, setSecret] = useState("")
  const [otpauth, setOtpauth] = useState("")
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Refresh the enrolled flag before doing anything: calling setup when the
  // account is already enrolled would rotate the secret.
  useEffect(() => {
    let live = true
    void (async () => {
      const state = await verifySession().catch(() => "offline" as const)
      if (!live) return
      if (state === "none" || state === "expired") {
        setError(t("rls.totp.signIn"))
        setChecking(false)
        return
      }
      setEnabled(Boolean(currentSession()?.user.totpEnabled))
      setChecking(false)
    })()
    return () => { live = false }
  }, [t])

  useEffect(() => {
    if (checking || enabled || error) return
    let live = true
    void (async () => {
      try {
        const setup = await totpCall("/api/auth/totp/setup", {})
        if (!live) return
        setSecret(String(setup.secret ?? ""))
        setOtpauth(String(setup.otpauth ?? ""))
      } catch (reason) {
        if (live) setError(reason instanceof Error ? reason.message : String(reason))
      }
    })()
    return () => { live = false }
  }, [checking, enabled, error])

  const enable = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const payload = await totpCall("/api/auth/totp/enable", { code: code.trim() })
      const codes = Array.isArray(payload.recoveryCodes) ? payload.recoveryCodes.map(String) : []
      setEnabled(true)
      Alert.alert(t("rls.totp.enabledTitle"), `${t("rls.totp.recoveryHint")}\n\n${codes.join("\n")}`)
      router.back()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }, [code, t])

  const disable = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      await totpCall("/api/auth/totp/disable", { password, code: code.trim() })
      setEnabled(false)
      Alert.alert(t("rls.totp.title"), t("rls.totp.disabled"))
      router.back()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }, [code, password, t])

  return (
    <ScrollView style={[styles.screen, isDark && styles.screenDark]} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: t("rls.totp.title") }} />
      <View style={[styles.card, isDark && styles.cardDark]}>
        <Text style={[styles.title, isDark && styles.textDark]}>{t("rls.totp.heading")}</Text>
        {checking ? (
          <ActivityIndicator color={ghColors.accent} />
        ) : enabled ? (
          <>
            <Text style={styles.hint}>{t("rls.totp.disableHint")}</Text>
            <TextInput
              style={[styles.input, isDark && styles.inputDark]}
              placeholder={t("rls.totp.password")}
              placeholderTextColor={ghColors.muted}
              secureTextEntry
              autoCapitalize="none"
              value={password}
              onChangeText={setPassword}
            />
            <TextInput
              style={[styles.input, isDark && styles.inputDark]}
              placeholder={t("rls.totp.code")}
              placeholderTextColor={ghColors.muted}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              value={code}
              onChangeText={setCode}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <TouchableOpacity style={[styles.primary, busy && styles.disabled]} onPress={() => void disable()} disabled={busy}>
              {busy ? <ActivityIndicator color={ghColors.bg} /> : <Text style={styles.primaryText}>{t("rls.totp.disable")}</Text>}
            </TouchableOpacity>
          </>
        ) : (
          <>
            <Text style={styles.hint}>{t("rls.totp.hint")}</Text>
            {secret ? (
              <>
                <Text style={styles.label}>{t("rls.totp.secret")}</Text>
                <Text selectable style={[styles.secret, isDark && styles.textDark]}>{secret}</Text>
                <Text selectable style={styles.url}>{otpauth}</Text>
              </>
            ) : (
              <ActivityIndicator color={ghColors.accent} />
            )}
            <TextInput
              style={[styles.input, isDark && styles.inputDark]}
              placeholder={t("rls.totp.code")}
              placeholderTextColor={ghColors.muted}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              value={code}
              onChangeText={setCode}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <TouchableOpacity style={[styles.primary, busy && styles.disabled]} onPress={() => void enable()} disabled={busy || !code}>
              {busy ? <ActivityIndicator color={ghColors.bg} /> : <Text style={styles.primaryText}>{t("rls.totp.enable")}</Text>}
            </TouchableOpacity>
          </>
        )}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ghColors.elevated },
  screenDark: { backgroundColor: ghColors.bg },
  content: { padding: 14, gap: 10 },
  card: { backgroundColor: ghColors.bg, borderRadius: 10, borderWidth: 1, borderColor: ghColors.border, padding: 14, gap: 10 },
  cardDark: { backgroundColor: ghColors.elevated },
  title: { color: ghColors.text, fontSize: 15, fontWeight: "600" },
  textDark: { color: ghColors.text },
  hint: { color: ghColors.muted, fontSize: 11 },
  label: { color: ghColors.muted, fontSize: 10, textTransform: "uppercase" },
  secret: { color: ghColors.text, fontFamily: "monospace", fontSize: 16, letterSpacing: 1 },
  url: { color: ghColors.muted, fontSize: 9 },
  input: {
    borderWidth: 1,
    borderColor: ghColors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    color: ghColors.text,
    backgroundColor: ghColors.bg,
  },
  inputDark: { color: ghColors.text, backgroundColor: ghColors.elevated },
  primary: { backgroundColor: ghColors.accent, borderRadius: 8, paddingVertical: 10, alignItems: "center" },
  primaryText: { color: ghColors.bg, fontWeight: "600" },
  disabled: { opacity: 0.6 },
  error: { color: ghColors.coral, fontSize: 12 },
})
