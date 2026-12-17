package expo.modules.externaldisplay

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Bundle
import android.view.Display
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * External display bridge for the cockpit. Uses framework DisplayManager only
 * (USB-C / DP-Alt / DeX presentation displays); NRSDK / Nebula spatial handoff
 * is a later phase and is deliberately absent here.
 *
 * The React Native activity itself is the surface on both displays — no menus
 * are rewritten natively. The module never launches from the background: it
 * tracks the resumed activity and refuses switch requests otherwise.
 */
class ExternalDisplayModule : Module() {
  private var resumed = false

  private val lifecycleCallbacks = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
    override fun onActivityStarted(activity: Activity) {}
    override fun onActivityResumed(activity: Activity) { resumed = true }
    override fun onActivityPaused(activity: Activity) { resumed = false }
    override fun onActivityStopped(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
    override fun onActivityDestroyed(activity: Activity) {}
  }

  private fun presentationDisplays(): List<Display> {
    val context = appContext.reactContext ?: return emptyList()
    val manager = context.getSystemService(DisplayManager::class.java) ?: return emptyList()
    val presentation = manager.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION)
      .filter { it.displayId != Display.DEFAULT_DISPLAY }
    if (presentation.isNotEmpty()) return presentation
    // Some DeX / DP-Alt builds omit the presentation category but still mark
    // the secondary display with FLAG_PRESENTATION.
    return manager.getDisplays()
      .filter { it.displayId != Display.DEFAULT_DISPLAY && it.flags and Display.FLAG_PRESENTATION != 0 }
  }

  override fun definition() = ModuleDefinition {
    Name("ExternalDisplay")

    AsyncFunction("getExternalDisplaysAsync") {
      presentationDisplays().map { display ->
        mapOf<String, Any>(
          "id" to display.displayId,
          "name" to (display.name ?: "External display ${display.displayId}"),
          "external" to true
        )
      }
    }

    AsyncFunction("getCurrentDisplayIdAsync") {
      (appContext.reactContext as? Activity)?.display?.displayId ?: Display.DEFAULT_DISPLAY
    }

    // Explicit user action only. ActivityOptions.setLaunchDisplayId asks the
    // system to start the existing RN activity on the presentation display;
    // the device may decline, in which case the caller reports "unavailable".
    AsyncFunction("requestDisplaySwitchAsync") { displayId: Int ->
      if (!resumed || displayId == Display.DEFAULT_DISPLAY) return@AsyncFunction false
      val activity = appContext.reactContext as? Activity ?: return@AsyncFunction false
      if (presentationDisplays().none { it.displayId == displayId }) return@AsyncFunction false
      try {
        val options = ActivityOptionsCompatSafe.forDisplay(displayId)
        val intent = Intent(activity, activity.javaClass)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        activity.startActivity(intent, options)
        true
      } catch (_: Exception) {
        false
      }
    }

    OnCreate {
      val application = appContext.reactContext?.applicationContext as? Application
      application?.registerActivityLifecycleCallbacks(lifecycleCallbacks)
    }

    OnDestroy {
      val application = appContext.reactContext?.applicationContext as? Application
      application?.unregisterActivityLifecycleCallbacks(lifecycleCallbacks)
      resumed = false
    }
  }
}

/** Thin wrapper so the API-26 call stays in one testable-by-review place. */
private object ActivityOptionsCompatSafe {
  fun forDisplay(displayId: Int): Bundle? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    val options = android.app.ActivityOptions.makeBasic() ?: return null
    options.setLaunchDisplayId(displayId)
    return options.toBundle()
  }
}
