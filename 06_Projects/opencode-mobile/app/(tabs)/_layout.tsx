import { Tabs } from "expo-router"
import { Ionicons } from "@expo/vector-icons"
import { useTranslation } from "react-i18next"
import { ghColors } from "../../src/lib/cockpit/tokens"
import { useSettings } from "../../src/stores/settings"

export default function TabLayout() {
  const { t } = useTranslation()
  // Appearance → "Hide native tab header". Hiding the native header makes the
  // cockpit bar or the shared top inset carry the screen's top edge.
  const hideNativeHeader = useSettings((s) => s.hideNativeHeader)

  return (
    <Tabs
      screenOptions={{
        headerShown: !hideNativeHeader,
        tabBarActiveTintColor: ghColors.accent,
        tabBarInactiveTintColor: ghColors.muted,
        tabBarStyle: {
          backgroundColor: ghColors.panel,
          borderTopColor: ghColors.border,
        },
        headerStyle: {
          backgroundColor: ghColors.panel,
        },
        headerTintColor: ghColors.text,
      }}
    >
      <Tabs.Screen
        name="cockpit"
        options={{
          title: t("nav.cockpitTab"),
          tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="graph"
        options={{
          title: t("nav.graphTab"),
          tabBarIcon: ({ color, size }) => <Ionicons name="git-network-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="local-ai"
        options={{
          title: t("nav.localAiTab"),
          tabBarIcon: ({ color, size }) => <Ionicons name="sparkles-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="connections"
        options={{
          // Moved to Settings → Connections (ADR 0006); the route stays as a
          // hidden redirect for old links and must not occupy a tab button.
          href: null,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t("nav.settingsTab"),
          tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="gitea"
        options={{
          title: t("nav.giteaTab"),
          tabBarIcon: ({ color, size }) => <Ionicons name="code-outline" size={size} color={color} />,
        }}
      />
    </Tabs>
  )
}
