import { useCallback, useEffect, useReducer, useState } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
import { useConnections } from "../../src/stores/connections"
import { useEvents } from "../../src/stores/events"
import { useSettings } from "../../src/stores/settings"
import { resolveDaemonUrl, signInAt } from "../../src/rls/session"
import { canSubmit, initialLoginFlow, loginReducer, retrySeconds } from "../../src/rls/login"

/**
 * Cockpit sign-in. This is the one login: the returned session authenticates
 * OpenCode, Gitea, Collabora and the file services, so there is no second set
 * of credentials to keep in the OpenCode connection.
 */
export default function CockpitSignInScreen() {
  const { t } = useTranslation()
  const isDark = useColorScheme() === "dark"
  const activeConnection = useConnections((state) => state.activeConnection)
  const updateConnection = useConnections((state) => state.updateConnection)
  const configuredDaemonUrl = useSettings((state) => state.daemonUrl)
  const [flow, dispatch] = useReducer(loginReducer, undefined, initialLoginFlow)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [now, setNow] = useState(Date.now())
  const [configError, setConfigError] = useState<string | null>(null)

  useEffect(() => {
    if (flow.phase !== "rate-limited") return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [flow.phase])

  const submit = useCallback(async () => {
    const at = Date.now()
    if (!canSubmit(flow, at)) return
    const daemonUrl =
      resolveDaemonUrl(activeConnection?.url ?? "") || configuredDaemonUrl.trim()
    if (!daemonUrl) {
      setConfigError(t("rls.signIn.noServer"))
      return
    }
    if (!username.trim() || !password) return
    setConfigError(null)
    const usingCode = flow.requiresCode
    dispatch({ type: usingCode ? "submit-code" : "submit-password" })
    const outcome = await signInAt(
      daemonUrl,
      username.trim(),
      password,
      usingCode ? code : undefined,
    )
    dispatch({ type: "outcome", outcome, now: Date.now() })
    if (outcome.kind === "invalid-credentials") setPassword("")
    if (outcome.kind === "ok") {
      // Persist the username on the connection, but not the cockpit password:
      // the session token is the device credential. Rebuild the OpenCode client
      // through the daemon proxy now that the session exists.
      if (activeConnection?.id) {
        await updateConnection(
          activeConnection.id,
          { username: username.trim(), cockpit: true },
        ).catch(() => undefined)
      }
      // The session is now valid, but the Sessions screen may still be holding
      // the previous 401. connect() clears authError and resyncs the stream.
      useEvents.getState().connect()
      router.back()
    }
  }, [
    activeConnection?.id,
    activeConnection?.url,
    code,
    configuredDaemonUrl,
    flow,
    password,
    t,
    updateConnection,
    username,
  ])

  const busy = flow.phase === "submitting-password" || flow.phase === "submitting-code"
  const retry = retrySeconds(flow, now)
  const codeField = flow.requiresCode
  const disabled = busy || !canSubmit(flow, now) || !username.trim() || !password || (codeField && !code.trim())
  const errorText = configError ?? (flow.error ? t(`rls.signIn.errors.${flow.error}`, { seconds: retry }) : null)

  return (
    <KeyboardAvoidingView
      style={[styles.screen, isDark && styles.screenDark]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Stack.Screen options={{ title: t("rls.signIn.title") }} />
      <View style={[styles.card, isDark && styles.cardDark]}>
        <Text style={[styles.title, isDark && styles.textDark]}>{t("rls.signIn.heading")}</Text>
        <Text style={styles.hint}>{t("rls.signIn.hint")}</Text>
        <TextInput
          style={[styles.input, isDark && styles.inputDark]}
          placeholder={t("rls.signIn.username")}
          placeholderTextColor={ghColors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          importantForAutofill="yes"
          value={username}
          onChangeText={setUsername}
        />
        <TextInput
          style={[styles.input, isDark && styles.inputDark]}
          placeholder={t("rls.signIn.password")}
          placeholderTextColor={ghColors.muted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          importantForAutofill="yes"
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={() => void submit()}
        />
        {codeField ? (
          <TextInput
            style={[styles.input, isDark && styles.inputDark]}
            placeholder={t("rls.signIn.code")}
            placeholderTextColor={ghColors.muted}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            importantForAutofill="yes"
            maxLength={9}
            autoFocus
            value={code}
            onChangeText={setCode}
            onSubmitEditing={() => void submit()}
          />
        ) : null}
        <Text style={styles.hintSmall}>{t("rls.signIn.autofillHint")}</Text>
        {errorText ? <Text style={styles.error}>{errorText}</Text> : null}
        <TouchableOpacity
          style={[styles.primary, disabled && styles.disabled]}
          onPress={() => void submit()}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={t("rls.signIn.submit")}
        >
          {busy ? (
            <ActivityIndicator color={ghColors.bg} />
          ) : (
            <Text style={styles.primaryText}>
              {retry > 0 ? t("rls.signIn.retryIn", { seconds: retry }) : t("rls.signIn.submit")}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", padding: 18, backgroundColor: ghColors.elevated },
  screenDark: { backgroundColor: ghColors.bg },
  card: { backgroundColor: ghColors.bg, borderRadius: 12, borderWidth: 1, borderColor: ghColors.border, padding: 16, gap: 10 },
  cardDark: { backgroundColor: ghColors.elevated },
  title: { color: ghColors.text, fontSize: 16, fontWeight: "600" },
  textDark: { color: ghColors.text },
  hint: { color: ghColors.muted, fontSize: 12, marginBottom: 4 },
  hintSmall: { color: ghColors.muted, fontSize: 9, lineHeight: 13 },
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
