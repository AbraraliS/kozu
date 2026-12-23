package dev.criza.kosh.sms

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.provider.Telephony
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// Payment app notifications ("₹500 paid to ..."), only from apps the owner picked in Settings and only after Android's
// own "Notification access" was allowed. Login codes, offers and anything without a money word and an amount are
// dropped here, before anything is kept. The rest waits on the phone, sealed with a key that never leaves Android's
// key store, until Kozu is unlocked and turns it into suggestions; then it is deleted. Nothing is sent anywhere.
class MoneyNoticeService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    try {
      val n = sbn ?: return
      if (n.packageName == packageName || n.packageName !in apps(this)) return
      if (n.packageName == Telephony.Sms.getDefaultSmsPackage(this)) return // the messages app is where codes arrive
      val note = n.notification ?: return
      if (note.flags and (Notification.FLAG_GROUP_SUMMARY or Notification.FLAG_ONGOING_EVENT) != 0) return
      val x = note.extras ?: return
      val title = x.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty().trim().take(200)
      val text = (x.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty().trim().take(600)
      if (!worthKeeping("$title. $text")) return
      add(this, JSONObject().put("app", n.packageName).put("title", title).put("text", text).put("at", n.postTime))
    } catch (_: Exception) {
      // A notification that cannot be read is skipped; the listener must never crash the phone's notifications.
    }
  }

  companion object {
    private const val KEY_APPS = "notice_apps"
    private const val KEY_QUEUE = "notice_queue"
    private const val KEY_NAME = "kozu-notices"
    private const val MAX = 200
    private const val KEEP_MS = 30L * 24 * 3600_000
    private val MONEY = Regex("""(?i)\b(debited|spent|paid|withdrawn|sent|purchase|payment|transferred|deducted|credited|received|deposited|refund(?:ed)?)\b""")
    private val AMOUNT = Regex("""(?i)(?:rs\.?|inr|₹)\s*\d""")

    fun worthKeeping(s: String) = !SmsAlertReceiver.OTP.containsMatchIn(s) && !SmsAlertReceiver.PROMO.containsMatchIn(s) && MONEY.containsMatchIn(s) && AMOUNT.containsMatchIn(s)

    private fun prefs(c: Context) = c.getSharedPreferences(SmsAlertReceiver.PREFS, Context.MODE_PRIVATE)
    fun component(c: Context) = ComponentName(c, MoneyNoticeService::class.java)
    fun apps(c: Context): Set<String> = prefs(c).getStringSet(KEY_APPS, emptySet()) ?: emptySet()
    @Synchronized fun setApps(c: Context, list: List<String>) {
      val e = prefs(c).edit().putStringSet(KEY_APPS, list.toSet())
      if (list.isEmpty()) e.remove(KEY_QUEUE) // turned off: what was waiting goes too
      e.commit()
    }

    private fun key(): SecretKey {
      val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      (ks.getKey(KEY_NAME, null) as? SecretKey)?.let { return it }
      return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
        init(KeyGenParameterSpec.Builder(KEY_NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        generateKey()
      }
    }
    private fun seal(s: String): String {
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
      return Base64.encodeToString(c.iv + c.doFinal(s.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    }
    private fun open(s: String): String {
      val b = Base64.decode(s, Base64.NO_WRAP)
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12)) }
      return String(c.doFinal(b, 12, b.size - 12), Charsets.UTF_8)
    }
    private fun read(c: Context): JSONArray = try { prefs(c).getString(KEY_QUEUE, null)?.let { JSONArray(open(it)) } ?: JSONArray() } catch (_: Exception) { JSONArray() }
    private fun items(a: JSONArray) = (0 until a.length()).map { a.getJSONObject(it) }
    private fun write(c: Context, l: List<JSONObject>) {
      val e = prefs(c).edit()
      if (l.isEmpty()) e.remove(KEY_QUEUE) else e.putString(KEY_QUEUE, seal(JSONArray(l).toString()))
      e.commit()
    }

    @Synchronized fun add(c: Context, o: JSONObject) {
      val list = items(read(c))
      // Apps post the same notification again when it changes: one copy within ten minutes.
      if (list.any { it.optString("app") == o.optString("app") && it.optString("title") == o.optString("title") && it.optString("text") == o.optString("text") && o.optLong("at") - it.optLong("at") < 600_000 }) return
      write(c, (list + o).filter { it.optLong("at") > System.currentTimeMillis() - KEEP_MS }.takeLast(MAX))
    }
    @Synchronized fun list(c: Context): List<Map<String, Any>> = items(read(c)).map { mapOf("app" to it.optString("app"), "title" to it.optString("title"), "text" to it.optString("text"), "at" to it.optLong("at").toDouble()) }
    /** Kozu has saved everything up to this time. */
    @Synchronized fun clear(c: Context, upTo: Long) = write(c, items(read(c)).filter { it.optLong("at") > upTo })
  }
}
