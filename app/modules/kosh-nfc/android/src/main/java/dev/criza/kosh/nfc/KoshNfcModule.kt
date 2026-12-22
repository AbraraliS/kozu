package dev.criza.kosh.nfc

import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.os.Bundle
import com.github.devnied.emvnfccard.parser.EmvTemplate
import com.github.devnied.emvnfccard.parser.IProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.text.SimpleDateFormat
import java.util.Locale

// Tap a contactless bank card on the back of the phone: the chip is asked for the card number, expiry and
// network (what any payment terminal reads). The PIN and CVV are not on the chip and are never read.
// First the open-source EMV library reads it; if that finds nothing, our own small reader (EmvLite) tries the
// card's apps directly, which also covers RuPay and cards the library does not know.
class KoshNfcModule : Module() {
  private var pending: Promise? = null

  private class Provider(private val dep: IsoDep) : IProvider {
    override fun transceive(command: ByteArray): ByteArray = dep.transceive(command)
    override fun getAt(): ByteArray = dep.historicalBytes ?: dep.hiLayerResponse ?: ByteArray(0)
  }

  private fun adapter(): NfcAdapter? = appContext.reactContext?.let { NfcAdapter.getDefaultAdapter(it) }

  private fun stopReader() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread { try { adapter()?.disableReaderMode(activity) } catch (_: Exception) {} }
  }

  private fun viaLibrary(dep: IsoDep): Map<String, String>? {
    val config = EmvTemplate.Config().setContactLess(true).setReadAllAids(true).setReadTransactions(false)
      .setReadCplc(false).setRemoveDefaultParsers(false).setReadAt(false)
    val card = EmvTemplate.Builder().setProvider(Provider(dep)).setConfig(config).build().readEmvCard()
    val number = card?.cardNumber
    if (number.isNullOrBlank()) return null
    return mapOf(
      "number" to number,
      "expiry" to (card.expireDate?.let { SimpleDateFormat("MM/yy", Locale.US).format(it) } ?: ""),
      "network" to (card.type?.getName() ?: ""),
      "holder" to listOfNotNull(card.holderFirstname, card.holderLastname).joinToString(" ").trim(),
      "label" to (card.applications?.firstOrNull { !it.applicationLabel.isNullOrBlank() }?.applicationLabel?.trim() ?: "")
    )
  }

  private fun onTag(tag: Tag) {
    val promise = pending ?: return
    pending = null
    val dep = IsoDep.get(tag)
    if (dep == null) {
      promise.reject("not-card", "That is not a bank card chip.", null)
      stopReader()
      return
    }
    val notes = StringBuilder()
    try {
      dep.connect()
      dep.timeout = 6000
      var result = try { viaLibrary(dep) } catch (e: Exception) { notes.append("lib:").append(e.javaClass.simpleName).append(' '); null }
      if (result == null) {
        val lite = EmvLite { cmd -> dep.transceive(cmd) }
        result = lite.read()
        notes.append(lite.log)
      }
      if (result == null) {
        promise.reject("no-number", "The card did not share its number. Hold it still on the back of the phone and try again. ($notes)".trim(), null)
      } else {
        promise.resolve(result)
      }
    } catch (e: Exception) {
      val lost = e is android.nfc.TagLostException
      promise.reject("read-failed", if (lost) "The card moved away. Hold it still for two seconds." else "Could not read the card (${e.javaClass.simpleName}). Hold it flat on the back of the phone.", e)
    } finally {
      try { dep.close() } catch (_: Exception) {}
      stopReader()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KoshNfc")

    /** "off" (phone has NFC but it is switched off), "none" (no NFC) or "on". */
    Function("state") {
      val a = adapter()
      when {
        a == null -> "none"
        !a.isEnabled -> "off"
        else -> "on"
      }
    }

    AsyncFunction("readCard") { promise: Promise ->
      val activity = appContext.currentActivity
      val a = adapter()
      if (activity == null || a == null) {
        promise.reject("no-nfc", "This phone has no NFC.", null)
        return@AsyncFunction
      }
      if (!a.isEnabled) {
        promise.reject("nfc-off", "Turn on NFC in the phone's settings.", null)
        return@AsyncFunction
      }
      pending?.reject("cancelled", "A new read started.", null)
      pending = promise
      val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
        NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
      // Fewer presence checks while the chip is talking: they interrupt slow cards.
      val extras = Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 3000) }
      try {
        a.enableReaderMode(activity, { tag -> Thread { onTag(tag) }.start() }, flags, extras)
      } catch (e: Exception) {
        pending = null
        promise.reject("nfc-busy", "NFC could not start (${e.javaClass.simpleName}).", e)
      }
    }.runOnQueue(Queues.MAIN)

    Function("cancel") {
      pending?.reject("cancelled", "Stopped.", null)
      pending = null
      stopReader()
    }

    OnActivityEntersBackground {
      pending?.reject("cancelled", "Stopped.", null)
      pending = null
      stopReader()
    }
  }
}
