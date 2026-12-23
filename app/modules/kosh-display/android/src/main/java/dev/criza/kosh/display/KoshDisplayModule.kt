package dev.criza.kosh.display

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.PowerManager
import android.view.Display
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/**
 * Asks the screen for its fastest mode (120 Hz or more where there is one), or about 60 to save battery.
 * It is a request: battery saver, heat or the maker's own rules may still slow the screen, and nothing breaks then.
 */
class KoshDisplayModule : Module() {
  private var smooth = true
  private var secure = true // no screenshots until Kozu says otherwise

  override fun definition() = ModuleDefinition {
    Name("KoshDisplay")

    Function("setSmooth") { on: Boolean ->
      smooth = on
      apply()
    }

    /** The fastest rate at the current resolution, and the rate now. */
    Function("rates") {
      val d = appContext.currentActivity?.let(::screen) ?: return@Function listOf(60, 60)
      listOf(modes(d).maxOf { it.refreshRate }.roundToInt(), d.refreshRate.roundToInt())
    }

    Function("saving") { saving() }

    /** Screenshots, recording and the recent-apps picture. Kept here so a window Android makes anew is blocked too. */
    Function("setSecure") { on: Boolean ->
      secure = on
      guard()
    }

    Function("readers") { readers() }

    OnActivityEntersForeground { guard(); apply() }

    Function("holdPages") { appContext.currentActivity?.runOnUiThread { BounceView.hold() }; Unit }

    View(BounceView::class) {}
  }

  /**
   * Installed apps that Android lets read and press the screen right now (Accessibility). Remote-control apps and
   * screen-reading malware work this way. The phone's own services, such as TalkBack, are left out.
   */
  private fun readers(): List<Map<String, String>> {
    val c = appContext.reactContext ?: return emptyList()
    val am = c.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager ?: return emptyList()
    return am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK).orEmpty().mapNotNull { s ->
      val app = s.resolveInfo?.serviceInfo?.applicationInfo ?: return@mapNotNull null
      if (app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0) null
      else mapOf("id" to app.packageName, "name" to app.loadLabel(c.packageManager).toString())
    }.distinctBy { it["id"] }
  }

  private fun saving() = (appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isPowerSaveMode == true

  @Suppress("DEPRECATION")
  private fun screen(a: Activity): Display? = if (Build.VERSION.SDK_INT >= 30) a.display else a.windowManager.defaultDisplay

  /** Only modes of the current resolution: asking for another one would make the screen blink. */
  private fun modes(d: Display): List<Display.Mode> {
    val now = d.mode
    return d.supportedModes.filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight }.ifEmpty { listOf(now) }
  }

  private fun guard() {
    val a = appContext.currentActivity ?: return // none yet: done when it comes to the front
    a.runOnUiThread {
      a.window.setFlags(if (secure) WindowManager.LayoutParams.FLAG_SECURE else 0, WindowManager.LayoutParams.FLAG_SECURE)
      // Android 14+: only real accessibility tools (screen readers) may read or press anything in Kozu.
      if (Build.VERSION.SDK_INT >= 34) a.window.decorView.setAccessibilityDataSensitive(View.ACCESSIBILITY_DATA_SENSITIVE_YES)
    }
  }

  private fun apply() {
    val a = appContext.currentActivity ?: return
    a.runOnUiThread {
      val d = screen(a) ?: return@runOnUiThread
      val all = modes(d)
      val best = if (smooth && !saving()) all.maxByOrNull { it.refreshRate } else all.filter { it.refreshRate >= 59f }.minByOrNull { it.refreshRate }
      val want = best?.modeId ?: 0
      val p = a.window.attributes
      if (p.preferredDisplayModeId != want) {
        p.preferredDisplayModeId = want
        a.window.attributes = p
      }
      // Android 15 and newer slow the screen for small movements to save power. With Smooth motion on, keep the full rate.
      if (Build.VERSION.SDK_INT >= 35) a.window.isFrameRatePowerSavingsBalanced = !smooth || saving()
    }
  }
}
