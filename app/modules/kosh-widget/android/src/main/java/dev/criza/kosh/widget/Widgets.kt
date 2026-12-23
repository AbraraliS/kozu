package dev.criza.kosh.widget

import android.app.Activity
import android.app.PendingIntent
import android.app.WallpaperColors
import android.app.WallpaperManager
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.widget.RemoteViews

/** The last button tapped, kept in memory only until Kozu is unlocked and takes it. */
internal object Pending {
  private const val KEEP_MS = 5 * 60_000L
  private val KNOWN = setOf("voice", "write", "scan", "note", "ask", "askvoice", "khata", "wallet", "notes", "invest", "diary")
  private var action: String? = null
  private var at = 0L

  @Synchronized fun set(a: String?) {
    action = a?.takeIf { it in KNOWN }
    at = SystemClock.elapsedRealtime()
  }

  @Synchronized fun take(): String? {
    val a = action?.takeIf { SystemClock.elapsedRealtime() - at < KEEP_MS }
    action = null
    return a
  }
}

/** Notes which button was tapped and opens Kozu, which asks for the lock as always. */
class WidgetTapActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    Pending.set(intent?.getStringExtra(EXTRA))
    packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    finish()
  }

  companion object {
    const val EXTRA = "kozu.action"

    fun tap(context: Context, action: String, code: Int): PendingIntent = PendingIntent.getActivity(
      context, code,
      Intent(context, WidgetTapActivity::class.java).putExtra(EXTRA, action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}

/** Glass or classic, as chosen in Kozu's settings. The only thing kept outside the vault: one switch. */
internal object Look {
  private fun store(c: Context) = c.getSharedPreferences("kozu_widget", Context.MODE_PRIVATE)
  fun glass(c: Context) = store(c).getBoolean("glass", true)

  /** Clear glass has no colour of its own, so its writing follows the wallpaper: dark on a bright one, white otherwise. */
  fun darkInk(c: Context): Boolean = try {
    val w = if (Build.VERSION.SDK_INT >= 27) WallpaperManager.getInstance(c).getWallpaperColors(WallpaperManager.FLAG_SYSTEM) else null
    when {
      w == null -> false
      Build.VERSION.SDK_INT >= 31 -> w.colorHints and WallpaperColors.HINT_SUPPORTS_DARK_TEXT != 0
      else -> w.primaryColor.luminance() > 0.6f
    }
  } catch (_: Exception) { false }

  /** Called at each start of Kozu: draws the widgets again only when the choice or the wallpaper's brightness changed. */
  fun set(c: Context, glass: Boolean) {
    val look = if (!glass) "classic" else if (darkInk(c)) "dark" else "light"
    if (store(c).getString("drawn", null) == look) return
    store(c).edit().putBoolean("glass", glass).putString("drawn", look).apply()
    val manager = AppWidgetManager.getInstance(c) ?: return
    for (w in ALL.values) {
      val ids = manager.getAppWidgetIds(ComponentName(c, w.javaClass))
      if (ids.isNotEmpty()) w.onUpdate(c, manager, ids)
    }
  }
}

/** One widget: its three layouts (classic, clear with white writing, clear with dark) and what each part opens. */
abstract class KozuWidget(private val classic: Int, private val clear: Int, private val clearDark: Int, private val code: Int, private vararg val taps: Pair<Int, String>) : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val v = RemoteViews(context.packageName, if (!Look.glass(context)) classic else if (Look.darkInk(context)) clearDark else clear)
    taps.forEachIndexed { i, (id, action) -> v.setOnClickPendingIntent(id, WidgetTapActivity.tap(context, action, code + i)) }
    manager.updateAppWidget(ids, v)
  }
}

class BarWidget : KozuWidget(R.layout.kozu_widget_bar, R.layout.kozu_widget_bar_clear, R.layout.kozu_widget_bar_clear_dark, 7200, R.id.kozu_t0 to "voice", R.id.kozu_t1 to "write", R.id.kozu_t2 to "scan", R.id.kozu_t3 to "note")
class VoiceWidget : KozuWidget(R.layout.kozu_widget_voice, R.layout.kozu_widget_voice_clear, R.layout.kozu_widget_voice_clear_dark, 7210, R.id.kozu_t0 to "voice")
class SquareWidget : KozuWidget(R.layout.kozu_widget_square, R.layout.kozu_widget_square_clear, R.layout.kozu_widget_square_clear_dark, 7220, R.id.kozu_t0 to "voice", R.id.kozu_t1 to "write", R.id.kozu_t2 to "scan", R.id.kozu_t3 to "note")
class AskWidget : KozuWidget(R.layout.kozu_widget_ask, R.layout.kozu_widget_ask_clear, R.layout.kozu_widget_ask_clear_dark, 7230, R.id.kozu_t0 to "ask", R.id.kozu_c1 to "askvoice")
class DayWidget : KozuWidget(R.layout.kozu_widget_day, R.layout.kozu_widget_day_clear, R.layout.kozu_widget_day_clear_dark, 7240, R.id.kozu_t0 to "diary", R.id.kozu_c1 to "voice")
class PlacesWidget : KozuWidget(R.layout.kozu_widget_places, R.layout.kozu_widget_places_clear, R.layout.kozu_widget_places_clear_dark, 7250, R.id.kozu_t0 to "khata", R.id.kozu_t1 to "wallet", R.id.kozu_t2 to "notes", R.id.kozu_t3 to "invest")

internal val ALL: Map<String, KozuWidget> = mapOf("bar" to BarWidget(), "voice" to VoiceWidget(), "square" to SquareWidget(), "ask" to AskWidget(), "day" to DayWidget(), "places" to PlacesWidget())
