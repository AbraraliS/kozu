package dev.criza.kosh.sms

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Reads the SMS inbox on the phone (READ_SMS permission), newest first, since a time.
// Kozu uses it only to find bank and UPI messages; nothing is sent anywhere.
class KoshSmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KoshSms")

    AsyncFunction("list") { since: Double, max: Int ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("No context")
      val out = mutableListOf<Map<String, Any?>>()
      val cursor = ctx.contentResolver.query(
        Uri.parse("content://sms/inbox"),
        arrayOf("_id", "address", "body", "date"),
        "date >= ?",
        arrayOf(since.toLong().toString()),
        "date DESC"
      )
      cursor?.use {
        val id = it.getColumnIndexOrThrow("_id")
        val addr = it.getColumnIndexOrThrow("address")
        val body = it.getColumnIndexOrThrow("body")
        val date = it.getColumnIndexOrThrow("date")
        while (it.moveToNext() && out.size < max) {
          out.add(mapOf(
            "_id" to it.getLong(id).toString(),
            "address" to (it.getString(addr) ?: ""),
            "body" to (it.getString(body) ?: ""),
            "date" to it.getLong(date).toDouble()
          ))
        }
      }
      out
    }
  }
}
