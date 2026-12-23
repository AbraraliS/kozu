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
import android.view.MotionEvent
import android.widget.RemoteViews
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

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
  private const val DESIGN = 2 // raise it when the layouts change, so widgets already placed are drawn again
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
    if (store(c).getString("drawn", null) == "$look$DESIGN") return
    store(c).edit().putBoolean("glass", glass).putString("drawn", "$look$DESIGN").apply()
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
    val v = draw(context, Look.darkInk(context))
    taps.forEachIndexed { i, (id, action) -> v.setOnClickPendingIntent(id, WidgetTapActivity.tap(context, action, code + i)) }
    manager.updateAppWidget(ids, v)
  }

  fun draw(context: Context, darkInk: Boolean) = RemoteViews(context.packageName, if (!Look.glass(context)) classic else if (darkInk) clearDark else clear)
}

class BarWidget : KozuWidget(R.layout.kozu_widget_bar, R.layout.kozu_widget_bar_clear, R.layout.kozu_widget_bar_clear_dark, 7200, R.id.kozu_t0 to "voice", R.id.kozu_t1 to "write", R.id.kozu_t2 to "scan", R.id.kozu_t3 to "note")
class VoiceWidget : KozuWidget(R.layout.kozu_widget_voice, R.layout.kozu_widget_voice_clear, R.layout.kozu_widget_voice_clear_dark, 7210, R.id.kozu_t0 to "voice")
class SquareWidget : KozuWidget(R.layout.kozu_widget_square, R.layout.kozu_widget_square_clear, R.layout.kozu_widget_square_clear_dark, 7220, R.id.kozu_t0 to "voice", R.id.kozu_t1 to "write", R.id.kozu_t2 to "scan", R.id.kozu_t3 to "note")
class AskWidget : KozuWidget(R.layout.kozu_widget_ask, R.layout.kozu_widget_ask_clear, R.layout.kozu_widget_ask_clear_dark, 7230, R.id.kozu_t0 to "ask", R.id.kozu_c1 to "askvoice")
class DayWidget : KozuWidget(R.layout.kozu_widget_day, R.layout.kozu_widget_day_clear, R.layout.kozu_widget_day_clear_dark, 7240, R.id.kozu_t0 to "diary", R.id.kozu_c1 to "voice")
class PlacesWidget : KozuWidget(R.layout.kozu_widget_places, R.layout.kozu_widget_places_clear, R.layout.kozu_widget_places_clear_dark, 7250, R.id.kozu_t0 to "khata", R.id.kozu_t1 to "wallet", R.id.kozu_t2 to "notes", R.id.kozu_t3 to "invest")
class DateWidget : KozuWidget(R.layout.kozu_widget_date, R.layout.kozu_widget_date_clear, R.layout.kozu_widget_date_clear_dark, 7260, R.id.kozu_t0 to "diary", R.id.kozu_c1 to "voice")
class HomeWidget : KozuWidget(R.layout.kozu_widget_home, R.layout.kozu_widget_home_clear, R.layout.kozu_widget_home_clear_dark, 7270, R.id.kozu_t0 to "voice", R.id.kozu_t1 to "write", R.id.kozu_t2 to "scan", R.id.kozu_t3 to "note", R.id.kozu_t4 to "diary", R.id.kozu_t5 to "ask")

internal val ALL: Map<String, KozuWidget> = mapOf("bar" to BarWidget(), "voice" to VoiceWidget(), "square" to SquareWidget(), "ask" to AskWidget(), "day" to DayWidget(), "places" to PlacesWidget(), "date" to DateWidget(), "home" to HomeWidget())

/** The real widget, drawn inside Kozu so it can be seen before it is added. Not touchable. */
class PreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var kind = ""
    set(v) { if (field != v) { field = v; show() } }

  private fun show() {
    removeAllViews()
    val w = ALL[kind] ?: return
    try { addView(w.draw(context, false).apply(context.applicationContext, this)) } catch (_: Exception) { return }
    fit()
  }

  // React Native sets this view's size; the widget inside is an ordinary Android view and has to be measured here.
  private fun fit() {
    val c = getChildAt(0) ?: return
    if (width == 0 || height == 0) return
    c.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
    c.layout(0, 0, width, height)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = fit()
  // The date fills itself in after it is shown and asks for room, which React Native does not pass on.
  private var asked = false
  override fun requestLayout() {
    super.requestLayout()
    if (asked) return
    asked = true
    post { asked = false; fit() }
  }
  override fun onInterceptTouchEvent(ev: MotionEvent) = true
}
