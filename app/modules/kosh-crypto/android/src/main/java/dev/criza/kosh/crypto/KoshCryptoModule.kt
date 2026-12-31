package dev.criza.kosh.crypto

import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.bouncycastle.crypto.generators.Argon2BytesGenerator
import org.bouncycastle.crypto.params.Argon2Parameters

// Argon2id on the native side: the same bytes as the JavaScript version, many times faster,
// so unlocking with the password takes well under a second instead of several.
class KoshCryptoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KoshCrypto")

    // Signs that this phone is rooted, being debugged or is an emulator. Easy to hide from, so Kozu never
    // relies on it for safety: it only tells the owner once (soft warning).
    Function("deviceRisk") {
      val out = mutableListOf<String>()
      try {
        if (android.os.Debug.isDebuggerConnected() || android.os.Debug.waitingForDebugger()) out.add("debugger")
        val su = listOf("/system/bin/su", "/system/xbin/su", "/sbin/su", "/system/su", "/su/bin/su", "/data/local/su", "/data/local/bin/su", "/data/local/xbin/su", "/system/app/Superuser.apk")
        if (android.os.Build.TAGS.orEmpty().contains("test-keys") || su.any { java.io.File(it).exists() }) out.add("root")
        val fp = android.os.Build.FINGERPRINT.orEmpty()
        val hw = android.os.Build.HARDWARE.orEmpty()
        if (fp.startsWith("generic") || fp.contains("emulator") || hw == "goldfish" || hw == "ranchu" || android.os.Build.PRODUCT.orEmpty().startsWith("sdk_gphone")) out.add("emulator")
      } catch (_: Exception) {}
      out
    }

    // Opens the keyboard for the view that has the focus. A WebView focused by code gets a caret but no keyboard.
    Function("showKeyboard") {
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread {
        val v = activity.currentFocus ?: return@runOnUiThread
        (activity.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager)?.showSoftInput(v, 0)
      }
      true
    }

    // Checking a password on a PDF locked with AES-256 (PdfHash.java). lib/crypto.ts compares it with its own first.
    Function("pdfHash") { password: ByteArray, salt: ByteArray, user: ByteArray -> PdfHash.revision6(password, salt, user) }

    AsyncFunction("argon2id") { passwordB64: String, saltB64: String, m: Int, t: Int, p: Int, len: Int ->
      val pw = Base64.decode(passwordB64, Base64.NO_WRAP)
      val salt = Base64.decode(saltB64, Base64.NO_WRAP)
      val params = Argon2Parameters.Builder(Argon2Parameters.ARGON2_id)
        .withVersion(Argon2Parameters.ARGON2_VERSION_13)
        .withSalt(salt)
        .withMemoryAsKB(m)
        .withIterations(t)
        .withParallelism(p)
        .build()
      val out = ByteArray(len)
      val gen = Argon2BytesGenerator()
      gen.init(params)
      gen.generateBytes(pw, out)
      pw.fill(0)
      val b64 = Base64.encodeToString(out, Base64.NO_WRAP)
      out.fill(0)
      b64
    }
  }
}
