package expo.modules.conversationoverlay

/** Shared state between the JS bridge and the overlay view. The service owns
 *  the view; the module writes here and the view redraws. */
object OverlayState {
  @Volatile
  var state: String = "paused"

  @Volatile
  var amplitude: Float = 0f

  var onChange: ((String, Float) -> Unit)? = null

  fun update(nextState: String, nextAmplitude: Float) {
    state = nextState
    amplitude = nextAmplitude.coerceIn(0f, 1f)
    onChange?.invoke(state, amplitude)
  }
}

/** Tap / close events travel from the service view to the JS module. */
object OverlayBus {
  var listener: ((String) -> Unit)? = null

  fun emit(name: String) {
    android.util.Log.i("ConversationOverlay", "emit $name")
    listener?.invoke(name)
  }
}
