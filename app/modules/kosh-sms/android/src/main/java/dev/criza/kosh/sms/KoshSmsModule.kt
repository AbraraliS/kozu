package dev.criza.kosh.sms

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Reads the SMS inbox on the phone (READ_SMS permission), newest first, since a time.
// Kozu uses it only to find bank and UPI messages; nothing is sent anywhere.
class KoshSmsModule : Module() {
  companion object {
    // Every money verb lib/sms.ts (readBankSms) needs; a message with none of them can never become an entry.
    private val MONEY = Regex("""(?i)\b(debited|spent|paid|withdrawn|sent|purchase|txn\s+of|transaction\s+of|transferred\s+to|deducted|dr\b|credited|received|deposited|refund|cr\b|added\s+to)""")
  }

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
        val limit = max.coerceIn(1, 1000)
        while (it.moveToNext() && out.size < limit) {
          val message = it.getString(body).orEmpty()
          // Keep the cursor advancing without passing authentication messages (OTPs) or messages with no
          // money word (personal chats) to JavaScript: only what could be a bank or UPI message crosses over.
          val sensitive = SmsAlertReceiver.OTP.containsMatchIn(message) || !MONEY.containsMatchIn(message)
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
