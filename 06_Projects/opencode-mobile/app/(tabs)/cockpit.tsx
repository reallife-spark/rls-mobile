import { StyleSheet, Text, TouchableOpacity, View } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { router } from "expo-router"
import { useTranslation } from "react-i18next"

import { CockpitView } from "../../src/components/cockpit/CockpitView"
import { useConnections } from "../../src/stores/connections"
import { useSessionUi } from "../../src/stores/session-ui"
import { ghColors } from "../../src/lib/cockpit/tokens"

/** Additive cockpit mode. Sessions live at /sessions, not in the tab bar; this
 *  tab only mounts the shared cockpit surface. */
export default function CockpitScreen() {
  const { t } = useTranslation()
  const locked = useSessionUi((state) => state.locked)
  const cockpitConnection = useConnections((state) => state.activeConnection?.cockpit === true)
  const unlock = useSessionUi((state) => state.unlock)

  // The idle policy drops the credential; for a cockpit connection that means
  // the whole surface needs a sign-in, not just the gated panes.
  if (locked && cockpitConnection) {
    return (
      <View style={s.screen} testID="cockpit-locked">
        <Ionicons name="lock-closed-outline" size={56} color={ghColors.muted} />
        <Text style={s.title}>{t("rls.idle.title")}</Text>
        <Text style={s.body}>{t("rls.idle.body")}</Text>
        <TouchableOpacity style={s.primary} onPress={() => router.push("/rls/signin")} testID="idle-sign-in">
          <Text style={s.primaryText}>{t("settings.cockpit.signIn")}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={unlock} testID="idle-skip">
          <Text style={s.secondary}>{t("rls.idle.skip")}</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return <CockpitView testID="cockpit-screen" />
}

const s = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, backgroundColor: ghColors.bg, gap: 12 },
  title: { color: ghColors.text, fontSize: 16, fontWeight: "600" },
  body: { color: ghColors.muted, fontSize: 12, textAlign: "center", lineHeight: 18 },
  primary: { marginTop: 8, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 8, backgroundColor: ghColors.accent },
  primaryText: { color: ghColors.bg, fontWeight: "600", fontSize: 13 },
  secondary: { color: ghColors.muted, fontSize: 11, marginTop: 6 },
})
