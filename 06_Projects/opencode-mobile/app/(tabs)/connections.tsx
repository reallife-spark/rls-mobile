import { Redirect } from "expo-router"

// The Connections list moved into Settings (ADR 0006). This route stays as a
// hidden redirect so existing links — notification taps, stored deep links,
// and muscle memory — keep landing on the list.
export default function ConnectionsRedirect() {
  return <Redirect href="/settings/connections" />
}
