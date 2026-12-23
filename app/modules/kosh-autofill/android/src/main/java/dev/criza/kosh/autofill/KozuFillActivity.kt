package dev.criza.kosh.autofill

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.service.autofill.Dataset
import android.view.WindowManager
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.widget.RemoteViews
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import java.lang.ref.WeakReference

/**
 * The Kozu window Android opens from a "Fill with Kozu" suggestion or a "Save to Kozu" prompt. It runs the
 * same app (component "KozuFill", src/features/autofill/FillRoot.tsx): unlock, pick or save, done.
 * Passwords pass through memory only; the vault stays encrypted on disk.
 */
class KozuFillActivity : ReactActivity() {
  companion object {
    const val EXTRA_MODE = "kozu.mode"
    const val EXTRA_PKG = "kozu.pkg"
    const val EXTRA_DOMAIN = "kozu.domain"
    const val EXTRA_NEW = "kozu.new"
    const val EXTRA_USER_IDS = "kozu.userIds"
    const val EXTRA_PASS_IDS = "kozu.passIds"
    const val EXTRA_USER = "kozu.user"
    const val EXTRA_PASS = "kozu.pass"
    var current: WeakReference<KozuFillActivity>? = null
  }

  override fun getMainComponentName() = "KozuFill"
  override fun createReactActivityDelegate(): ReactActivityDelegate = DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  override fun onCreate(savedInstanceState: Bundle?) {
    // Passwords are on this screen: no screenshots, no preview in recent apps.
    window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
    super.onCreate(null)
    // Tapjacking guard: ignore touches while another app's window covers this one.
    window.decorView.filterTouchesWhenObscured = true
    // Android 14+: only real accessibility tools may read or press it.
    if (Build.VERSION.SDK_INT >= 34) window.decorView.setAccessibilityDataSensitive(android.view.View.ACCESSIBILITY_DATA_SENSITIVE_YES)
    current = WeakReference(this)
    setResult(Activity.RESULT_CANCELED)
  }

  override fun onResume() {
    super.onResume()
    current = WeakReference(this)
  }

  override fun onDestroy() {
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  fun request(): Map<String, Any?> = mapOf(
    "mode" to (intent.getStringExtra(EXTRA_MODE) ?: "fill"),
    "pkg" to intent.getStringExtra(EXTRA_PKG),
    "domain" to intent.getStringExtra(EXTRA_DOMAIN),
    "newPassword" to intent.getBooleanExtra(EXTRA_NEW, false),
    "username" to intent.getStringExtra(EXTRA_USER),
    "password" to intent.getStringExtra(EXTRA_PASS),
  )

  @Suppress("DEPRECATION")
  private fun ids(key: String): List<AutofillId> =
    (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(key, AutofillId::class.java) else intent.getParcelableArrayListExtra<AutofillId>(key)) ?: emptyList()

  /** Hand the chosen login back to Android, which types it into the app, and close. */
  fun fill(username: String, password: String) {
    val pres = RemoteViews(packageName, R.layout.kozu_autofill_item).apply { setTextViewText(R.id.kozu_text, username.ifEmpty { "Kozu" }) }
    val ds = Dataset.Builder(pres)
    var any = false
    if (username.isNotEmpty()) for (id in ids(EXTRA_USER_IDS)) { ds.setValue(id, AutofillValue.forText(username)); any = true }
    if (password.isNotEmpty()) for (id in ids(EXTRA_PASS_IDS)) { ds.setValue(id, AutofillValue.forText(password)); any = true }
    if (any) setResult(Activity.RESULT_OK, Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, ds.build()))
    finish()
  }
}
