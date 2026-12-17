import { useCallback, useState } from "react"
import { Linking, Text, TouchableOpacity, View } from "react-native"
import { WebView } from "react-native-webview"
import { useFocusEffect } from "expo-router"
import { useTranslation } from "react-i18next"
import { GITEA_URL } from "../../src/lib/gitea"
import { ghColors } from "../../src/lib/cockpit/tokens"
import { useTabTopInset } from "../../src/lib/use-tab-top-inset"
import { currentSession } from "../../src/rls/session"
import { ssoUrl } from "../../src/rls/sso"

// react-native-webview tests whitelist patterns against extractOrigin(url), which
// has no trailing slash, so the pattern must omit it. The handler below is the
// real origin guard: its trailing slash rejects lookalike hosts such as
// real-life.dev.evil.example. Hermes does not guarantee a URL polyfill.
const isPublicGiteaUrl = (url: string) =>
  url === "about:blank" || url.startsWith("https://real-life.dev/")

const button = {
  backgroundColor: ghColors.elevated,
  borderColor: ghColors.border,
  borderRadius: 6,
  borderWidth: 1,
  paddingHorizontal: 16,
  paddingVertical: 10,
}

const buttonText = { color: ghColors.text, fontSize: 14 }

export default function GiteaScreen() {
  const { t } = useTranslation()
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [uri, setUri] = useState<string | null>(null)
  const topInset = useTabTopInset()

  // Gitea rides the cockpit session: mint a one-time bridge URL so the WebView
  // carries the login instead of showing a second sign-in.
  useFocusEffect(
    useCallback(() => {
      let live = true
      void (async () => {
        if (!currentSession()) {
          if (live) setUri(null)
          return
        }
        const bridged = await ssoUrl("/gitea/")
        if (live) setUri(bridged ?? GITEA_URL)
      })()
      return () => {
        live = false
      }
    }, []),
  )

  if (!uri) {
    return (
      <View
        style={[{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          padding: 24,
          backgroundColor: ghColors.bg,
        }, topInset]}
      >
        <Text style={{ color: ghColors.text, textAlign: "center" }}>
          {t("rls.gitea.signIn")}
        </Text>
      </View>
    )
  }

  if (error) {
    return (
      <View
        style={[{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          padding: 24,
          backgroundColor: ghColors.bg,
        }, topInset]}
      >
        <Text style={{ color: ghColors.text, textAlign: "center" }}>
          Gitea is unavailable. Check the connection and try again, or open it in your browser.
        </Text>
        <TouchableOpacity
          testID="gitea-retry"
          style={button}
          onPress={() => {
            setError(false)
            setReloadKey((key) => key + 1)
          }}
        >
          <Text style={buttonText}>{t("common.retry")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="gitea-open-browser"
          style={button}
          onPress={() => void Linking.openURL(GITEA_URL)}
        >
          <Text style={buttonText}>Open in browser</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={[{ flex: 1 }, topInset]}>
      <WebView
        key={reloadKey}
        testID="gitea-webview"
        style={{ flex: 1 }}
        source={{ uri }}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        originWhitelist={["https://real-life.dev"]}
        onError={() => setError(true)}
        onHttpError={(event) => {
          // Let Gitea render its own 403/404 pages; only server failures
          // need the native retry screen.
          if (event.nativeEvent.statusCode >= 500) setError(true);
        }}
        onShouldStartLoadWithRequest={(request) => {
          if (isPublicGiteaUrl(request.url)) return true
          void Linking.openURL(request.url)
          return false
        }}
      />
    </View>
  )
}
