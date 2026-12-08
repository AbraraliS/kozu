package dev.criza.kosh.sms

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Reads the SMS inbox on the phone (READ_SMS permission), newest first, since a time.
// Kozu uses it only to find bank and UPI messages; nothing is sent anywhere.
class KoshSmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KoshSms")

    // "Alert me for new bank messages": read by SmsAlertReceiver, which runs while Kozu is closed.
    Function("setAlerts") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function null
      ctx.getSharedPreferences(SmsAlertReceiver.PREFS, android.content.Context.MODE_PRIVATE).edit().putBoolean(SmsAlertReceiver.KEY_ALERTS, on).apply()
      null
    }

    AsyncFunction("list") { since: Double, max: Int ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("No context")
      val out = mutableListOf<Map<String, Any?>>()
      val cursor = ctx.contentResolver.query(
        Uri.parse("content://sms/inbox"),
        arrayOf("_id", "address", "body", "date"),
        "date >= ?",
        arrayOf(since.toLong().toString()),
        // Oldest first, so a backlog larger than one page is read in order over several pages.
        "date ASC"
      )
      cursor?.use {
        val id = it.getColumnIndexOrThrow("_id")
        val addr = it.getColumnIndexOrThrow("address")
        val body = it.getColumnIndexOrThrow("body")
        val date = it.getColumnIndexOrThrow("date")
        while (it.moveToNext() && out.size < max) {
          val message = it.getString(body).orEmpty()
          // Keep the cursor advancing without passing authentication messages to JavaScript.
          val sensitive = SmsAlertReceiver.OTP.containsMatchIn(message)
          out.add(mapOf(
            "_id" to it.getLong(id).toString(),
            "address" to if (sensitive) "" else it.getString(addr).orEmpty(),
            "body" to if (sensitive) "" else message,
            "date" to it.getLong(date).toDouble()
          ))
        }
      }
      out
    }
  }
}
