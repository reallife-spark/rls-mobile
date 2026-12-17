/**
 * Back control for a stacked screen that can be the first route in the stack.
 *
 * The native header only draws a back arrow when the screen has a parent, so a
 * cold start on a restored or deep-linked route leaves the user without a way
 * out. This button always renders and falls back to an explicit destination
 * when there is nothing to pop.
 */

import { Ionicons } from "@expo/vector-icons"
import { router, type Href } from "expo-router"
import { TouchableOpacity } from "react-native"
import { useTranslation } from "react-i18next"

export function HeaderBackButton({ fallback, tintColor }: { fallback: Href; tintColor?: string }) {
  const { t } = useTranslation()

  return (
    <TouchableOpacity
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
      accessibilityRole="button"
      accessibilityLabel={t("common.back")}
      hitSlop={12}
      testID="header-back"
    >
      <Ionicons name="chevron-back" size={24} color={tintColor ?? "#c9d1d9"} />
    </TouchableOpacity>
  )
}
