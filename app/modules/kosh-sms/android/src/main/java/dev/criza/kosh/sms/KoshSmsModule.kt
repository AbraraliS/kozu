package dev.criza.kosh.sms

import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Reads the SMS inbox on the phone (READ_SMS permission), newest first, since a time.
// Kozu uses it only to find bank and UPI messages; nothing is sent anywhere.
class KoshSmsModule : Module() {
  companion object {
    // Also in the manifest's <queries>. Bank apps that take UPI are found by themselves.
    private val BANK_APPS = listOf("com.google.android.apps.nbu.paisa.user", "in.org.npci.upiapp", "com.sbi.lotusintouch", "com.sbi.SBIFreedomPlus", "com.snapwork.hdfc",
      "com.csam.icici.bank.imobile", "com.axis.mobile", "com.msf.kbank.mobile", "com.bankofbaroda.mconnect", "com.canarabank.mobility")
    // Every money verb lib/sms.ts (readBankSms), lib/billsms.ts (a card's total due) and lib/ipohints.ts need; a message with none of them can never become an entry.
    private val MONEY = Regex("""(?i)\b(debited|spent|paid|withdrawn|sent|purchase|txn\s+of|transaction\s+of|transferred\s+to|deducted|dr\b|credited|received|deposited|refund|cr\b|added\s+to|card\b[\s\S]{0,200}\btotal\b|not\s+(?:been\s+)?allott?ed|allott?ed|non-?allotment|un-?blocked|(?:mandate|asba|ipo)\b.{0,80}\b(?:released|revoked))""")
  }

  override fun definition() = ModuleDefinition {
    Name("KoshSms")

    // "Alert me for new bank messages": read by SmsAlertReceiver, which runs while Kozu is closed.
    Function("setAlerts") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function null
      ctx.getSharedPreferences(SmsAlertReceiver.PREFS, android.content.Context.MODE_PRIVATE).edit().putBoolean(SmsAlertReceiver.KEY_ALERTS, on).apply()
      null
    }

    // ---- Payment app notifications (MoneyNoticeService) ----
    Function("noticeAccess") {
      val ctx = appContext.reactContext ?: return@Function false
      ctx.packageName in NotificationManagerCompat.getEnabledListenerPackages(ctx)
    }
    /** Android's own screen for this one permission; the general list on phones without it. */
    Function("openNoticeAccess") {
      val ctx = appContext.reactContext ?: return@Function false
      val one = Intent("android.settings.NOTIFICATION_LISTENER_DETAIL_SETTINGS").putExtra("android.provider.extra.NOTIFICATION_LISTENER_COMPONENT_NAME", MoneyNoticeService.component(ctx).flattenToString())
      listOf(one, Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")).any {
        try { ctx.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true } catch (_: Exception) { false }
      }
    }
    AsyncFunction("payApps") {
      val ctx = appContext.reactContext ?: throw IllegalStateException("No context")
      val pm = ctx.packageManager
      val upi = pm.queryIntentActivities(Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay")), 0).map { it.activityInfo.packageName }
      (upi + BANK_APPS).distinct().filter { it != ctx.packageName }.mapNotNull { id ->
        try { mapOf("id" to id, "name" to pm.getApplicationLabel(pm.getApplicationInfo(id, 0)).toString()) } catch (_: Exception) { null }
      }.sortedBy { it["name"]?.lowercase() }
    }
    AsyncFunction("setNoticeApps") { list: List<String> ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("No context")
      MoneyNoticeService.setApps(ctx, list)
    }
    AsyncFunction("notices") { MoneyNoticeService.list(appContext.reactContext ?: throw IllegalStateException("No context")) }
    AsyncFunction("clearNotices") { upTo: Double -> MoneyNoticeService.clear(appContext.reactContext ?: throw IllegalStateException("No context"), upTo.toLong()) }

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
