package dev.criza.kosh.mail

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// One locked line to Gmail's mail server, and to nothing else: the address is fixed here, so nothing in the app (or in a
// mail) can point it, or the password that goes over it, anywhere else. The certificate and its name are checked by
// Android. What is said over the line is in lib/imap.ts.
class KoshMailModule : Module() {
  private val lines = ConcurrentHashMap<Int, SSLSocket>()
  private val next = AtomicInteger(1)

  private fun line(id: Int) = lines[id] ?: throw IOException("closed")

  override fun definition() = ModuleDefinition {
    Name("KoshMail")

    AsyncFunction("open") Coroutine { ->
      withContext(Dispatchers.IO) {
        val s = SSLSocketFactory.getDefault().createSocket() as SSLSocket
        try {
          // Set before the handshake: Android then refuses a certificate made out to another name.
          s.sslParameters = s.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
          s.enabledProtocols = s.supportedProtocols.filter { it == "TLSv1.3" || it == "TLSv1.2" }.toTypedArray()
          s.connect(InetSocketAddress(HOST, PORT), 15_000)
          s.soTimeout = 30_000
          s.startHandshake()
          if (!javax.net.ssl.HttpsURLConnection.getDefaultHostnameVerifier().verify(HOST, s.session)) throw IOException("wrong certificate")
        } catch (e: Exception) {
          try { s.close() } catch (_: Exception) {}
          throw e
        }
        val id = next.getAndIncrement()
        lines[id] = s
        id
      }
    }

    AsyncFunction("send") Coroutine { id: Int, data: ByteArray ->
      withContext(Dispatchers.IO) {
        val out = line(id).outputStream
        out.write(data)
        out.flush()
        data.fill(0) // it may have held the password
      }
    }

    // What has arrived, at most 256 KB at a time; empty when the server closed the line.
    AsyncFunction("receive") Coroutine { id: Int ->
      withContext(Dispatchers.IO) {
        val input = line(id).inputStream
        val buf = ByteArray(256 * 1024)
        var n = input.read(buf, 0, buf.size)
        if (n <= 0) return@withContext ByteArray(0)
        while (n < buf.size && input.available() > 0) {
          val more = input.read(buf, n, buf.size - n)
          if (more <= 0) break
          n += more
        }
        buf.copyOf(n)
      }
    }

    AsyncFunction("close") Coroutine { id: Int ->
      withContext(Dispatchers.IO) { try { lines.remove(id)?.close() } catch (_: Exception) {} }
    }

    OnDestroy {
      lines.values.forEach { try { it.close() } catch (_: Exception) {} }
      lines.clear()
    }
  }

  private companion object {
    const val HOST = "imap.gmail.com"
    const val PORT = 993
  }
}
