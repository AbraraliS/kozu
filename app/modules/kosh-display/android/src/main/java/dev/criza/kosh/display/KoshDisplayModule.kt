package dev.criza.kosh.display

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.view.Display
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/**
 * Asks the screen for its fastest mode (120 Hz or more where there is one), or about 60 to save battery.
 * It is a request: battery saver, heat or the maker's own rules may still slow the screen, and nothing breaks then.
 */
class KoshDisplayModule : Module() {
  private var smooth = true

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

    OnActivityEntersForeground { apply() }

    View(LensView::class) {
      Prop("radius") { v: LensView, r: Float -> v.radius = r }
      Prop("light") { v: LensView, l: Float -> v.light = l }
      Prop("wave") { v: LensView, w: List<Float>? -> v.setWave(w ?: emptyList()) }
    }
  }

  private fun saving() = (appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isPowerSaveMode == true

  @Suppress("DEPRECATION")
  private fun screen(a: Activity): Display? = if (Build.VERSION.SDK_INT >= 30) a.display else a.windowManager.defaultDisplay

  /** Only modes of the current resolution: asking for another one would make the screen blink. */
  private fun modes(d: Display): List<Display.Mode> {
    val now = d.mode
    return d.supportedModes.filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight }.ifEmpty { listOf(now) }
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
    }
  }
}
