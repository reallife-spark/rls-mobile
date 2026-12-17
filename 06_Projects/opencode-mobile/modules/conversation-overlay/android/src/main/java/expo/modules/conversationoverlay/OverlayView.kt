package expo.modules.conversationoverlay

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Handler
import android.os.SystemClock
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin

/**
 * The floating conversation bubble: one circle whose rings react to the mic
 * while listening, rotate while the agent thinks, pulse while it speaks and go
 * dim while paused. Tap toggles pause, drag moves the window, long press arms a
 * red "tap to close" state that a second tap confirms.
 */
@SuppressLint("ViewConstructor")
class OverlayView(context: Context) : View(context) {
  var onTap: (() -> Unit)? = null
  var onClose: (() -> Unit)? = null
  var onArmed: (() -> Unit)? = null
  var onDrag: ((Float, Float) -> Unit)? = null

  private val density = resources.displayMetrics.density
  private val dp = { value: Float -> value * density }
  private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val handler = Handler(Looper.getMainLooper())

  private var state = "paused"
  private var amplitude = 0f
  private var longPressed = false
  // While armed, streamed state updates must not paint over the red close cue.
  private var armedUntil = 0L
  private var moved = false
  private var downAt = 0L
  private var lastRawX = 0f
  private var lastRawY = 0f

  private val longPress = Runnable {
    longPressed = true
    armedUntil = SystemClock.elapsedRealtime() + ARM_MS
    OverlayState.update("armed", 0f)
    onArmed?.invoke()
    invalidate()
  }

  fun setState(nextState: String, nextAmplitude: Float) {
    if (nextState != "armed" && SystemClock.elapsedRealtime() < armedUntil) return
    state = nextState
    amplitude = nextAmplitude.coerceIn(0f, 1f)
    invalidate()
  }

  override fun onDetachedFromWindow() {
    OverlayState.onChange = null
    handler.removeCallbacksAndMessages(null)
    super.onDetachedFromWindow()
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downAt = System.currentTimeMillis()
        longPressed = false
        moved = false
        lastRawX = event.rawX
        lastRawY = event.rawY
        handler.postDelayed(longPress, LONG_PRESS_MS)
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = event.rawX - lastRawX
        val dy = event.rawY - lastRawY
        if (!moved && hypot(dx, dy) > dp(SLOP_DP)) {
          moved = true
          handler.removeCallbacks(longPress)
        }
        if (moved) {
          lastRawX = event.rawX
          lastRawY = event.rawY
          onDrag?.invoke(dx, dy)
        }
      }
      MotionEvent.ACTION_UP -> {
        handler.removeCallbacks(longPress)
        // The release of the long press itself must not close: it only arms.
        if (longPressed) {
          return true
        }
        if (state == "armed" && !moved) {
          armedUntil = 0L
          OverlayState.update("paused", 0f)
          onClose?.invoke()
          return true
        }
        if (!moved && System.currentTimeMillis() - downAt < LONG_PRESS_MS) {
          onTap?.invoke()
        }
      }
      MotionEvent.ACTION_CANCEL -> {
        handler.removeCallbacks(longPress)
      }
    }
    return true
  }

  override fun onDraw(canvas: Canvas) {
    val cx = width / 2f
    val cy = height / 2f
    val base = min(width, height) / 2f - dp(6f)
    val time = System.nanoTime() / 1_000_000_000.0

    // Dark disc under the rings so the bubble reads over any app.
    fillPaint.color = Color.parseColor("#CC0F172A")
    canvas.drawCircle(cx, cy, base, fillPaint)

    val color = when {
      state == "armed" -> Color.parseColor("#EF4444")
      state == "listening" -> Color.parseColor("#3B82F6")
      state == "thinking" -> Color.parseColor("#F59E0B")
      state == "speaking" -> Color.parseColor("#22C55E")
      else -> Color.parseColor("#64748B")
    }

    ringPaint.color = color
    ringPaint.strokeWidth = dp(2.5f)

    when {
      state == "armed" -> {
        canvas.drawCircle(cx, cy, base, ringPaint)
        val arm = dp(14f)
        canvas.drawLine(cx - arm, cy - arm, cx + arm, cy + arm, ringPaint)
        canvas.drawLine(cx - arm, cy + arm, cx + arm, cy - arm, ringPaint)
        postInvalidateOnAnimation()
      }
      state == "thinking" -> {
        canvas.drawCircle(cx, cy, base, ringPaint)
        ringPaint.strokeWidth = dp(4f)
        val start = (time * 260.0 % 360.0).toFloat()
        canvas.drawArc(cx - base, cy - base, cx + base, cy + base, start, 80f, false, ringPaint)
      }
      state == "speaking" -> {
        val pulse = (0.55 + 0.45 * sin(time * 7.0)).toFloat()
        canvas.drawCircle(cx, cy, base, ringPaint)
        ringPaint.color = withAlpha(color, 0.55f)
        canvas.drawCircle(cx, cy, base * (0.72f + 0.16f * pulse), ringPaint)
        ringPaint.color = withAlpha(color, 0.3f)
        canvas.drawCircle(cx, cy, base * (0.5f + 0.1f * pulse), ringPaint)
      }
      state == "listening" -> {
        val level = amplitude.coerceIn(0f, 1f)
        canvas.drawCircle(cx, cy, base, ringPaint)
        ringPaint.color = withAlpha(color, 0.75f)
        canvas.drawCircle(cx, cy, base * (0.78f + 0.18f * level), ringPaint)
        ringPaint.color = withAlpha(color, 0.35f)
        val wash = base * (0.55f + 0.22f * level)
        canvas.drawCircle(cx, cy, wash, ringPaint)
      }
      else -> {
        canvas.drawCircle(cx, cy, base, ringPaint)
        ringPaint.color = withAlpha(color, 0.35f)
        canvas.drawCircle(cx, cy, base * 0.62f, ringPaint)
      }
    }

    // Animated states keep redrawing; paused/armed leave one frame on screen.
    if (state == "listening" || state == "thinking" || state == "speaking") {
      postInvalidateOnAnimation()
    }
  }

  private fun withAlpha(color: Int, alpha: Float): Int {
    val value = (alpha.coerceIn(0f, 1f) * 255).toInt()
    return Color.argb(value, Color.red(color), Color.green(color), Color.blue(color))
  }

  companion object {
    private const val LONG_PRESS_MS = 700L
    private const val ARM_MS = 3000L
    private const val SLOP_DP = 8f
  }
}
