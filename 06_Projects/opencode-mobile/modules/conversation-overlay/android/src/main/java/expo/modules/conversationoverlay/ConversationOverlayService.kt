package expo.modules.conversationoverlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.WindowManager
import kotlin.math.max
import kotlin.math.min

/** Foreground service that owns the floating conversation bubble. */
class ConversationOverlayService : Service() {
  private lateinit var windowManager: WindowManager
  private var view: OverlayView? = null
  private var params: WindowManager.LayoutParams? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    createChannel()
    // Android 14+ refuses a microphone-type foreground service before
    // RECORD_AUDIO is granted. A missing permission must cost the bubble, not
    // crash the app; the hands-free loop keeps working in-app.
    val foreground = runCatching { startForegroundCompat() }.isSuccess
    if (!foreground) {
      stopSelf()
      return
    }
    windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    if (Settings.canDrawOverlays(this)) addOverlay() else stopSelf()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopSelf()
      return START_NOT_STICKY
    }
    // Not sticky: an orphan bubble without the JS loop must not come back.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    view?.let { overlay ->
      runCatching { windowManager.removeView(overlay) }
    }
    view = null
    params = null
    super.onDestroy()
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, "Conversation mode", NotificationManager.IMPORTANCE_LOW).apply {
        setShowBadge(false)
        description = "Keeps the hands-free conversation bubble available."
      },
    )
  }

  private fun startForegroundCompat() {
    val icon = if (applicationInfo.icon != 0) applicationInfo.icon else android.R.drawable.ic_dialog_info
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    val notification: Notification = builder
      .setContentTitle("Conversation mode")
      .setContentText("Listening for your turn")
      .setSmallIcon(icon)
      .setOngoing(true)
      .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      return
    }
    startForeground(NOTIFICATION_ID, notification)
  }

  private fun screenSize(): Pair<Int, Int> {
    val metrics = resources.displayMetrics
    return Pair(metrics.widthPixels, metrics.heightPixels)
  }

  private fun addOverlay() {
    val size = (SIZE_DP * resources.displayMetrics.density).toInt()
    val (screenWidth, screenHeight) = screenSize()
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }
    val layout = WindowManager.LayoutParams(
      size,
      size,
      type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = max(0, screenWidth - size - (MARGIN_DP * resources.displayMetrics.density).toInt())
      y = screenHeight / 2
    }
    val bubble = OverlayView(this).apply {
      onTap = {
        OverlayBus.emit("onTap")
        invalidate()
      }
      onArmed = {
        OverlayBus.emit("onArm")
        // Force a relayout so the red cue paints even while the JS stream is
        // hammering the same view with state updates.
        params?.let { runCatching { windowManager.updateViewLayout(this, it) } }
      }
      onClose = { OverlayBus.emit("onClose") }
      onDrag = { dx, dy -> moveBy(dx, dy, screenWidth, screenHeight, size) }
    }
    windowManager.addView(bubble, layout)
    view = bubble
    params = layout
    OverlayState.onChange = { state, amplitude -> bubble.setState(state, amplitude) }
    OverlayState.update(OverlayState.state, OverlayState.amplitude)
  }

  private fun moveBy(dx: Float, dy: Float, screenWidth: Int, screenHeight: Int, size: Int) {
    val layout = params ?: return
    layout.x = min(max(0, (layout.x + dx).toInt()), max(0, screenWidth - size))
    layout.y = min(max(0, (layout.y + dy).toInt()), max(0, screenHeight - size))
    view?.let { runCatching { windowManager.updateViewLayout(it, layout) } }
  }

  companion object {
    const val ACTION_STOP = "expo.modules.conversationoverlay.STOP"
    private const val CHANNEL_ID = "conversation-overlay"
    private const val NOTIFICATION_ID = 4711
    private const val SIZE_DP = 72f
    private const val MARGIN_DP = 12f
  }
}
