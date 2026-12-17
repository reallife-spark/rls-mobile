import { Redirect } from "expo-router"

/** The tab shell opens on Cockpit; keep "/" a valid deep link for notifications
 *  and old links now that the Sessions tab is gone. */
export default function Index() {
  return <Redirect href="/cockpit" />
}
