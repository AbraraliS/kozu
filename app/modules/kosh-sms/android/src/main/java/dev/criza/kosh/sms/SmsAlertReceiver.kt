package dev.criza.kosh.sms

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Telephony
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

// When a bank or UPI money SMS arrives while Kozu is closed, show one private notification ("₹1,250 debited ·
// Tap to add"). Off until the owner turns on "Alert me" in Settings. Runs on the phone only: nothing is stored
// or sent; Kozu reads the inbox itself when it opens. OTP and promotional messages are ignored.
class SmsAlertReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    if (!context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ALERTS, false)) return
    val parts = try { Telephony.Sms.Intents.getMessagesFromIntent(intent) } catch (_: Exception) { null } ?: return
    val body = parts.joinToString("") { it.messageBody ?: "" }
    val money = summary(body)
    if (money != null) post(context, money) else if (isBill(body)) post(context, "New card bill", "Tap to see what is due", "bills")
  }

  companion object {
    const val PREFS = "kozu_sms"
    const val KEY_ALERTS = "alerts"
    private const val CHANNEL = "kozu-money"
    // Same list as SKIP in lib/sms.ts: login and payment codes never leave this file.
    val OTP = Regex("""(?i)\b(otp|one[ -]time[ -](?:password|passcode|code|pin)|verification[ -]code|security[ -]code|login[ -]code|auth(?:entication|ori[sz]ation)?[ -]code|passcode|cvv|m-?pin|upi[ -]pin|is your (?:[a-z]+ ){0,3}(?:code|pin)|do not share|never share (?:this|your) (?:code|otp)|use \d{4,8} (?:as|to)|\d{4,8} is (?:the|your))\b""")
    val PROMO = Regex("""(?i)\b(offer|win|cashback upto|pre-?approved|apply now|eligible|loan of|congratulations|declined|failed|unsuccessful|reversed? (?:will|shall)|will be (?:debited|deducted|charged)|is due|due (?:on|by|date)|reminder|minimum amount due|statement|has requested|requested money|collect request|request of|e-?mandate (?:of|for)|autopay (?:of|set)|scheduled for)\b""")
    private val AMOUNT = Regex("""(?i)(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)""")
    private val BALANCE = Regex("""(?i)\b(?:(?:(?:total|updated|avl|avlbl|avail(?:able)?|clear|closing|net)\.?\s*)+(?:bal(?:ance)?|limit|lmt|amt|amount)|bal(?:ance)?)\b.{0,30}?(?:rs\.?|inr|₹)\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*cr\b)?""")
    private val OUT = Regex("""(?i)\b(debited|spent|paid|sent|withdrawn|purchase)\b""")
    private val IN = Regex("""(?i)\b(credited|received|deposited|refund(ed)?)\b""")

    /** "₹1,250 debited" or "₹500 credited", or null when it is not a money message. */
    fun summary(body: String): String? {
      if (OTP.containsMatchIn(body) || PROMO.containsMatchIn(body)) return null
      val amt = AMOUNT.find(BALANCE.replace(body, " "))?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull() ?: return null
      if (amt <= 0) return null
      val o = OUT.find(body)?.range?.first ?: Int.MAX_VALUE
      val i = IN.find(body)?.range?.first ?: Int.MAX_VALUE
      if (o == Int.MAX_VALUE && i == Int.MAX_VALUE) return null
      val shown = if (amt % 1.0 == 0.0) indian(amt.toLong()) else String.format("%.2f", amt)
      return "₹$shown " + if (o <= i) "debited" else "credited"
    }

    /** "Your statement is ready, total due Rs X by ...": worth a notice, with no amount in it (lib/billsms reads it later). */
    private val BILL = Regex("""(?i)\bcredit card\b(?=[\s\S]{0,250}\btotal\b)[\s\S]{0,300}\b(?:due|payable)\b""")
    private val NOT_BILL = Regex("""(?i)\b(offer|win|cashback|eligible|pre-?approved|convert|emi|overdue|failed|declined|reminder)\b""")
    fun isBill(body: String) = !OTP.containsMatchIn(body) && BILL.containsMatchIn(body) && !NOT_BILL.containsMatchIn(body)

    private fun indian(n: Long): String {
      val s = n.toString()
      if (s.length <= 3) return s
      val last3 = s.takeLast(3)
      val rest = s.dropLast(3).reversed().chunked(2).joinToString(",").reversed()
      return "$rest,$last3"
    }

    private fun post(context: Context, title: String, text: String = "Tap to add it to Kozu", screen: String = "inbox") {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (nm.getNotificationChannel(CHANNEL) == null) {
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Bank messages", NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = "A new bank or UPI message to add to Kozu"
          lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
        })
      }
      val open = Intent(Intent.ACTION_VIEW, Uri.parse("kosh://$screen")).setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      val pi = PendingIntent.getActivity(context, if (screen == "inbox") 7101 else 7102, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      val res = context.resources
      val icon = res.getIdentifier("notification_icon", "drawable", context.packageName).takeIf { it != 0 } ?: context.applicationInfo.icon
      val public = NotificationCompat.Builder(context, CHANNEL).setSmallIcon(icon).setContentTitle("New bank message").build()
      val n = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(icon)
        .setContentTitle(title)
        .setContentText(text)
        .setContentIntent(pi)
        .setAutoCancel(true)
        .setTimeoutAfter(120_000L)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setPublicVersion(public)
        .setOnlyAlertOnce(true)
        .build()
      try { NotificationManagerCompat.from(context).notify((System.currentTimeMillis() % 100000).toInt(), n) } catch (_: SecurityException) {}
    }
  }
}
