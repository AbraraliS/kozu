package dev.criza.kosh.display

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.os.Build
import android.view.animation.LinearInterpolator
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * A drop of water over whatever it holds (the blurred page behind a glass bar): the picture bends near the edge, splits
 * a little into colours there, and the rim catches light from the top left. A wave can run through it from a touch.
 * Drawn on the GPU by one small shader, and only when something behind it moves. Needs Android 13; before that the
 * child shows as it is.
 */
class LensView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val dp = resources.displayMetrics.density
  private var shader: Any? = null
  private var anim: ValueAnimator? = null
  private var waveId = 0
  private var waveX = 0f
  private var waveY = 0f
  private var pending = false
  private var time = 1f // 0 to 1 while a wave runs, 1 = still water

  var radius = 0f
    set(v) { if (field != v) { field = v; refresh() } }
  var light = 0.5f
    set(v) { if (field != v) { field = v; refresh() } }

  /** [id, x, y] in dp. A new id starts a wave at that point. */
  fun setWave(w: List<Float>) {
    if (w.size < 3 || w[0].toInt() == 0 || w[0].toInt() == waveId) return
    waveId = w[0].toInt(); waveX = w[1] * dp; waveY = w[2] * dp
    if (width > 0) run() else pending = true
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    refresh()
    if (pending && w > 0) { pending = false; run() }
  }

  override fun onDetachedFromWindow() {
    anim?.cancel(); anim = null; time = 1f
    super.onDetachedFromWindow()
  }

  private fun run() {
    if (Build.VERSION.SDK_INT < 33 || !ValueAnimator.areAnimatorsEnabled()) return
    anim?.cancel()
    anim = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 720
      interpolator = LinearInterpolator()
      addUpdateListener { time = it.animatedValue as Float; refresh() }
      start()
    }
  }

  private fun refresh() {
    if (Build.VERSION.SDK_INT >= 33 && width > 0 && height > 0) bend()
  }

  @RequiresApi(33)
  private fun bend() {
    val s = shader as? RuntimeShader ?: RuntimeShader(WATER).also { shader = it }
    val w = width.toFloat(); val h = height.toFloat()
    val r = (radius * dp).coerceIn(1f, minOf(w, h) / 2)
    s.setFloatUniform("size", w, h)
    s.setFloatUniform("r", r)
    s.setFloatUniform("deep", minOf(r, 26 * dp))
    s.setFloatUniform("bend", minOf(minOf(w, h) * 0.42f, 30 * dp))
    s.setFloatUniform("light", light)
    s.setFloatUniform("dp", dp)
    s.setFloatUniform("at", waveX, waveY)
    s.setFloatUniform("time", time)
    setRenderEffect(RenderEffect.createRuntimeShaderEffect(s, "content"))
  }

  private companion object {
    const val WATER = """
uniform shader content;
uniform float2 size;
uniform float r;
uniform float deep;
uniform float bend;
uniform float light;
uniform float dp;
uniform float2 at;
uniform float time;

half4 main(float2 p) {
  // How far inside the rounded edge this point is, and which way the edge lies.
  float2 c = p - size * 0.5;
  float2 q = abs(c) - (size * 0.5 - r);
  float2 o = max(q, 0.0);
  float d = length(o) + min(max(q.x, q.y), 0.0) - r;
  float2 n = (q.x > 0.0 && q.y > 0.0) ? o / max(length(o), 0.001) : (q.x > q.y ? float2(1.0, 0.0) : float2(0.0, 1.0));
  n *= float2(c.x < 0.0 ? -1.0 : 1.0, c.y < 0.0 ? -1.0 : 1.0);
  float k = clamp(1.0 + d / deep, 0.0, 1.0);
  float2 off = -n * (1.0 - sqrt(1.0 - k * k)) * bend;

  // A ring of water running out from the touch, fading as it goes.
  float ring = 0.0;
  if (time < 1.0) {
    float2 v = p - at;
    float far = length(v);
    float wide = 22.0 * dp;
    float x = (far - time * (length(size) + wide)) / wide;
    ring = exp(-x * x * 2.0) * (1.0 - time) * (1.0 - time);
    off += v / max(far, 0.001) * sin(x * 3.0) * ring * 14.0 * dp;
  }

  float2 lo = float2(0.5);
  float2 hi = size - 0.5;
  half4 mid = content.eval(clamp(p + off, lo, hi));
  half3 col = half3(content.eval(clamp(p + off * 0.88, lo, hi)).r, mid.g, content.eval(clamp(p + off * 1.12, lo, hi)).b);
  half grey = dot(col, half3(0.299, 0.587, 0.114));
  col = mix(half3(grey), col, 1.3);

  // Light from the top left: a bright line there, a softer one on the far side.
  float face = dot(n, float2(-0.6, -0.8));
  float edge = pow(k, 9.0);
  col += half3(edge * (max(face, 0.0) + 0.45 * max(-face, 0.0)) * light + ring * 0.22 * light);
  return half4(clamp(col, 0.0, 1.0), 1.0) * mid.a;
}
"""
  }
}
