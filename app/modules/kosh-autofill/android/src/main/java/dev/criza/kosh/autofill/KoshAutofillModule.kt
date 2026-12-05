package dev.criza.kosh.autofill

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.view.autofill.AutofillManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The bridge for the Kozu fill window and the Settings switch.
class KoshAutofillModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KoshAutofill")

    Function("request") { KozuFillActivity.current?.get()?.request() }

    Function("fill") { username: String, password: String ->
      val a = KozuFillActivity.current?.get() ?: return@Function null
      a.runOnUiThread { a.fill(username, password) }
      null
    }

    Function("close") {
      val a = KozuFillActivity.current?.get() ?: return@Function null
      a.runOnUiThread { a.finish() }
      null
    }

    Function("isEnabled") {
      val ctx = appContext.reactContext ?: return@Function false
      ctx.getSystemService(AutofillManager::class.java)?.hasEnabledAutofillServices() == true
    }

    Function("openSettings") {
      val ctx = appContext.currentActivity ?: appContext.reactContext ?: return@Function null
      val pick = Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE).setData(Uri.parse("package:" + ctx.packageName))
      try {
        if (ctx !is android.app.Activity) pick.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(pick)
      } catch (e: Exception) {
        // Some phones hide that screen: open the general settings for autofill instead.
        ctx.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      null
    }
  }
}
