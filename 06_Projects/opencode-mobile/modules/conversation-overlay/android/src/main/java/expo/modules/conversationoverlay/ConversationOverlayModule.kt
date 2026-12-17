package expo.modules.conversationoverlay

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Bridge for the floating conversation bubble. The service draws the overlay;
 * this module starts/stops it, reports the permission state and forwards the
 * bubble's tap / arm / close gestures to JS.
 */
class ConversationOverlayModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ConversationOverlay")
    Events("onTap", "onArm", "onClose")

    OnCreate {
      OverlayBus.listener = { event -> sendEvent(event, emptyMap<String, Any?>()) }
    }

    OnDestroy {
      OverlayBus.listener = null
      // Never leave the bubble floating after the JS side is gone.
      val context = appContext.reactContext
      if (context != null) {
        runCatching { context.stopService(Intent(context, ConversationOverlayService::class.java)) }
      }
      OverlayState.update("paused", 0f)
    }

    Function("canDrawOverlays") {
      val context = appContext.reactContext ?: return@Function false
      Settings.canDrawOverlays(context)
    }

    AsyncFunction("requestPermission") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:${context.packageName}"),
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      runCatching { context.startActivity(intent) }.isSuccess
    }

    AsyncFunction("start") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (!Settings.canDrawOverlays(context)) return@AsyncFunction false
      val intent = Intent(context, ConversationOverlayService::class.java)
      runCatching { ContextCompat.startForegroundService(context, intent) }.isSuccess
    }

    Function("stop") {
      val context = appContext.reactContext
      if (context != null) {
        val intent = Intent(context, ConversationOverlayService::class.java)
        intent.action = ConversationOverlayService.ACTION_STOP
        runCatching { context.stopService(intent) }
      }
      OverlayState.update("paused", 0f)
    }

    Function("update") { state: String, amplitude: Double ->
      OverlayState.update(state, amplitude.toFloat())
    }
  }
}
