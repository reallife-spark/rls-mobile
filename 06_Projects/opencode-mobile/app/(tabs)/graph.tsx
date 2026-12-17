import { View } from "react-native"
import { GraphScreen } from "../../src/components/cockpit/GraphScreen"
import { useTabTopInset } from "../../src/lib/use-tab-top-inset"

/** The graph is a main tab now, not a cockpit workspace leaf (ADR 0005). */
export default function GraphTab() {
  const topInset = useTabTopInset()
  return (
    <View style={[topInset, { flex: 1 }]}>
      <GraphScreen />
    </View>
  )
}
