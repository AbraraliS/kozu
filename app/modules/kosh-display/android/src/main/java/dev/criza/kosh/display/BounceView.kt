package dev.criza.kosh.display

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Rect
import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference
import kotlin.math.abs
import kotlin.math.sign

/**
 * The rubber band of iOS and ColorOS, in place of Android's stretch: pull a page past its end and it follows the finger
 * more and more slowly; let go and it springs back; a fast scroll that hits the end nudges past it. One view around the
 * whole app does it for every page. It only watches touches and moves the page's content, so nothing else changes, and
 * it draws nothing while still.
 */
class BounceView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val dp = resources.displayMetrics.density
  private val box = Rect()
  private val at = IntArray(2)

  private var path = ArrayList<ViewGroup>() // what can scroll under the finger, outermost first
  private var page: ScrollView? = null
  private var moved: View? = null // the content being shifted
  private var pageTop = 0 // where the page stood on the screen when touched: a sheet that is dragged takes its page along
  private var downX = 0f
  private var downY = 0f
  private var from = Float.NaN // finger height where the page ran out
  private var scrolling = false
  private var held = false
  private var asleep: View? = null

  private var x = 0f
  private var v = 0f // px per second
  private var last = 0L
  private var ticking = false
  private var lastScroll = 0
  private var flying = false

  init { current = WeakReference(this) }

  override fun requestDisallowInterceptTouchEvent(disallowIntercept: Boolean) {
    if (disallowIntercept && !held) scrolling = true // a page says so once it really scrolls
    super.requestDisallowInterceptTouchEvent(disallowIntercept)
  }

  override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
    if (ev.actionMasked == MotionEvent.ACTION_DOWN) down(ev)
    val used = super.dispatchTouchEvent(ev)
    when (ev.actionMasked) {
      MotionEvent.ACTION_MOVE -> move(ev)
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> up(ev.actionMasked == MotionEvent.ACTION_UP)
    }
    return used
  }

  /** A menu opened under a finger that is still down: pages stay put, so the finger can slide to a choice. */
  fun hold() {
    held = true
    for (p in path) {
      if (p.javaClass.name.contains("SwipeRefresh") && p.isEnabled) { p.isEnabled = false; asleep = p }
      p.requestDisallowInterceptTouchEvent(true)
    }
  }

  private fun down(ev: MotionEvent) {
    path = ArrayList()
    find(this, ev.rawX.toInt(), ev.rawY.toInt())
    val next = path.lastOrNull { it is ScrollView } as ScrollView?
    if (moved != null && next?.getChildAt(0) !== moved) settle()
    page = next
    page?.let { it.getLocationOnScreen(at); pageTop = at[1]; startY = it.scrollY }
    downX = ev.rawX; downY = ev.rawY; lastY = ev.rawY
    from = Float.NaN; scrolling = false; held = false; flying = false
  }

  private fun move(ev: MotionEvent) {
    val p = page ?: return
    if (p.scrollY != startY) scrolling = true // pull-to-refresh pages keep the word to themselves
    if (!scrolling || held || !ValueAnimator.areAnimatorsEnabled()) return
    val dy = ev.rawY - downY
    if (from.isNaN()) {
      if (abs(dy) < slop || abs(ev.rawX - downX) > abs(dy)) return
      val dir = if (ev.rawY > lastY) -1 else if (ev.rawY < lastY) 1 else 0
      lastY = ev.rawY
      if (dir == 0 || p.canScrollVertically(dir)) return
      p.getLocationOnScreen(at)
      if (abs(at[1] - pageTop) > 2) { page = null; return }
      from = ev.rawY + dir * unrubber(x)
      side = -dir
      moved = p.getChildAt(0) ?: return
      ticking = false
    }
    val pull = (ev.rawY - from) * side
    lastY = ev.rawY
    if (pull < 0f) { put(0f); from = Float.NaN; return }
    put(side * rubber(pull))
  }

  private var lastY = 0f
  private var side = 1
  private var startY = 0

  private fun up(lifted: Boolean) {
    asleep?.isEnabled = true
    asleep = null
    if (x != 0f) { v = 0f; run() }
    else if (lifted && scrolling && !held && page != null && ValueAnimator.areAnimatorsEnabled()) {
      flying = true
      lastScroll = page!!.scrollY
      v = 0f
      run()
    }
    from = Float.NaN
  }

  private fun rubber(d: Float): Float { val h = (page?.height ?: height).toFloat().coerceAtLeast(1f); return (1f - 1f / (d * 0.55f / h + 1f)) * h }
  private fun unrubber(shift: Float): Float { val h = (page?.height ?: height).toFloat().coerceAtLeast(1f); val a = abs(shift).coerceAtMost(h * 0.9f); return (1f / (1f - a / h) - 1f) * h / 0.55f }

  private fun put(to: Float) { x = to; moved?.translationY = to }
  private fun settle() { ticking = false; flying = false; put(0f); v = 0f; moved = null }

  private val tick = Choreographer.FrameCallback { now -> step(now) }
  private fun run() { ticking = true; last = 0L; Choreographer.getInstance().postFrameCallback(tick) }

  private fun step(now: Long) {
    if (!ticking) return
    val dt = if (last == 0L) 1f / 120 else ((now - last) / 1e9f).coerceIn(0.001f, 0.034f)
    val first = last == 0L
    last = now
    if (flying) {
      // After a flick: wait for the page to stop. If it stopped by running out, its speed carries on into the spring.
      val p = page ?: return settle()
      val speed = (p.scrollY - lastScroll) / dt
      lastScroll = p.scrollY
      val dir = if (v > 0) 1 else -1
      if (!first && v != 0f && !p.canScrollVertically(dir)) {
        flying = false
        if (abs(v) < 500 * dp) return settle()
        moved = p.getChildAt(0)
        v = -sign(v) * (abs(v) * 0.32f).coerceAtMost(900 * dp)
      } else {
        if (!first && speed == 0f && v == 0f && ++still > 3) { still = 0; return settle() }
        if (speed != 0f) still = 0
        if (!first) v = speed
        Choreographer.getInstance().postFrameCallback(tick)
        return
      }
    }
    // Spring home: quick, with no wobble.
    var t = dt
    while (t > 0f) {
      val h = minOf(t, 0.004f)
      v += (-W * W * x - 2 * Z * W * v) * h
      x += v * h
      t -= h
    }
    if (abs(x) < 0.4f && abs(v) < 12f) return settle()
    put(x)
    Choreographer.getInstance().postFrameCallback(tick)
  }
  private var still = 0

  private fun find(g: ViewGroup, px: Int, py: Int) {
    for (i in g.childCount - 1 downTo 0) {
      val c = g.getChildAt(i)
      if (c.visibility != View.VISIBLE || c !is ViewGroup || !c.getGlobalVisibleRect(box) || !box.contains(px, py)) continue
      val name = c.javaClass.name
      if (c is ScrollView || c is HorizontalScrollView || name.contains("RecyclerView") || name.contains("ViewPager") || name.contains("SwipeRefresh")) {
        c.overScrollMode = View.OVER_SCROLL_NEVER // no stretching
        path.add(c)
      }
      val before = path.size
      find(c, px, py)
      if (path.size > before) return
    }
  }

  override fun onDetachedFromWindow() { settle(); page = null; path.clear(); super.onDetachedFromWindow() }

  companion object {
    private const val W = 15f
    private const val Z = 0.95f
    private var current: WeakReference<BounceView>? = null
    fun hold() = current?.get()?.hold()
  }
}
