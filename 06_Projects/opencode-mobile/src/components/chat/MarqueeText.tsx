import { useCallback, useEffect, useRef, useState } from "react"
import {
  Animated,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native"

interface Props {
  text: string
  style?: StyleProp<TextStyle>
  testID?: string
  /** False while the row is off-screen. The ticker resets to the first
   *  character every time this flips to true, so it never appears mid-scroll. */
  active?: boolean
}

const HOLD_MS = 1000
const GAP_PX = 24
const MAX_MEASURE_PX = 24000
const MAX_DURATION_MS = 24000

/** Single-line text that scrolls horizontally when it is wider than the row.
 *  Collapsed transcript blocks use it to preview their hidden content without
 *  opening. Short text never animates. */
export function MarqueeText({ text, style, testID, active = true }: Props) {
  const [width, setWidth] = useState(0)
  const [contentWidth, setContentWidth] = useState(0)
  const translate = useRef(new Animated.Value(0)).current
  const overflow = Math.max(0, contentWidth - width)
  // The hidden copy must be wider than the string or it reports a wrapped
  // width and the tail of a long preview never scrolls. One em per character
  // is a safe upper bound for any glyph at this font size.
  const fontSize = StyleSheet.flatten(style)?.fontSize ?? 12
  const measureWidth = Math.min(MAX_MEASURE_PX, Math.max(4000, text.length * fontSize * 1.2))

  const loopRef = useRef<Animated.CompositeAnimation | null>(null)
  const started = useRef(false)

  const start = useCallback(() => {
    loopRef.current?.stop()
    loopRef.current = null
    translate.stopAnimation()
    translate.setValue(0)
    if (overflow <= 0) return
    const duration = Math.min(MAX_DURATION_MS, Math.max(2600, overflow * 26))
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(HOLD_MS),
        Animated.timing(translate, {
          toValue: -(overflow + GAP_PX),
          duration,
          useNativeDriver: true,
        }),
        Animated.timing(translate, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    )
    loopRef.current = loop
    loop.start()
  }, [overflow, text, translate])

  // Start on the first frame the row is on screen. After that the ticker keeps
  // playing regardless of page moves: scrolling must not restart it.
  useEffect(() => {
    if (!active || started.current) return
    started.current = true
    start()
  }, [active, start])

  // New content (streaming, or a different preview) restarts from the first
  // character, but only once the ticker has started.
  useEffect(() => {
    if (!started.current) return
    start()
    return () => loopRef.current?.stop()
  }, [start])

  useEffect(() => () => loopRef.current?.stop(), [])

  return (
    <View
      style={s.clip}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      testID={testID}
    >
      {/* The visible copy is width-clamped by the row, so a hidden copy is
          measured with a width derived from the string: it reports the
          intrinsic text width that decides whether this needs to scroll. */}
      <View
        style={[s.measure, { width: measureWidth }]}
        pointerEvents="none"
        accessibilityElementsHidden
      >
        <Text
          numberOfLines={1}
          ellipsizeMode="clip"
          style={style}
          onLayout={(event) => setContentWidth(event.nativeEvent.layout.width)}
        >
          {text}
        </Text>
      </View>
      <Animated.Text
        numberOfLines={1}
        ellipsizeMode="clip"
        style={[
          style,
          // The visible copy must be as wide as the measured string. Without
          // this it is clamped to the row width and numberOfLines={1} clips
          // everything past the first screenful, so the ticker scrolls into
          // blank space.
          contentWidth > 0 ? { width: contentWidth + 4 } : null,
          { transform: [{ translateX: translate }] },
        ]}
      >
        {text}
      </Animated.Text>
    </View>
  )
}

const s = StyleSheet.create({
  clip: { overflow: "hidden" },
  // An unconstrained, off-screen box so the hidden copy reports the intrinsic
  // text width instead of the clipped row width.
  measure: { position: "absolute", top: 0, left: 0, alignItems: "flex-start", opacity: 0 },
})
