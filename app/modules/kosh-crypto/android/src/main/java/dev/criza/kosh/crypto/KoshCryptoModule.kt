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
