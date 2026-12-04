package dev.criza.kosh.nfc

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// A small contactless EMV reader: select the payment app, GET PROCESSING OPTIONS, read the records, and take the
// card number and expiry from Track 2 (57) or the PAN (5A) and expiry (5F24) tags. Only standard terminal commands.
class EmvLite(private val send: (ByteArray) -> ByteArray) {
  val log = StringBuilder()
  private var label = ""

  private val knownAids = listOf(
    "A0000005241010" to "RuPay", "A0000000031010" to "Visa", "A0000000041010" to "Mastercard",
    "A0000000043060" to "Maestro", "A00000002501" to "Amex", "A0000001523010" to "Discover", "A0000000651010" to "JCB",
    "A0000000032010" to "Visa", "A0000003330101" to "UnionPay"
  )

  fun read(): Map<String, String>? {
    val ppse = cmd(apdu(0x00, 0xA4, 0x04, 0x00, "2PAY.SYS.DDF01".toByteArray()), "ppse")
    val aids = mutableListOf<ByteArray>()
    if (ppse != null) Tlv.findAll(ppse, 0x4F).forEach { aids.add(it) }
    knownAids.forEach { (hex, _) -> val b = hex.hexBytes(); if (aids.none { it.contentEquals(b) }) aids.add(b) }
    for (aid in aids) {
      val fci = cmd(apdu(0x00, 0xA4, 0x04, 0x00, aid), "sel") ?: continue
      // The app's own name on the chip: preferred name (9F12) or label (50), e.g. "SBI DEBIT", "HDFC BANK CREDIT".
      label = (Tlv.find(fci, 0x9F12) ?: Tlv.find(fci, 0x50))?.let { String(it, Charsets.ISO_8859_1).trim() } ?: ""
      val network = knownAids.firstOrNull { aid.toHex().startsWith(it.first) }?.second
        ?: Tlv.find(fci, 0x50)?.let { String(it).trim() } ?: ""
      val pdol = Tlv.find(fci, 0x9F38)
      val data = pdolData(pdol)
      val gpoBody = byteArrayOf(0x83.toByte(), data.size.toByte()) + data
      val gpo = cmd(apdu(0x80, 0xA8, 0x00, 0x00, gpoBody), "gpo") ?: continue
      fromRecord(gpo, network)?.let { return it }
      // AFL: from 94 in a 77 template, or after the 2-byte AIP in an 80 template
      val afl = Tlv.find(gpo, 0x94) ?: Tlv.find(gpo, 0x80)?.let { if (it.size > 2) it.copyOfRange(2, it.size) else null }
      if (afl != null) {
        var i = 0
        while (i + 3 < afl.size) {
          val sfi = (afl[i].toInt() and 0xF8) shr 3
          for (rec in (afl[i + 1].toInt() and 0xFF)..(afl[i + 2].toInt() and 0xFF)) {
            val r = cmd(byteArrayOf(0x00, 0xB2.toByte(), rec.toByte(), ((sfi shl 3) or 4).toByte(), 0x00), "rr") ?: continue
            fromRecord(r, network)?.let { return it }
          }
          i += 4
        }
      } else {
        // No AFL: try the common record locations
        for (sfi in 1..4) for (rec in 1..4) {
          val r = cmd(byteArrayOf(0x00, 0xB2.toByte(), rec.toByte(), ((sfi shl 3) or 4).toByte(), 0x00), "rr") ?: continue
          fromRecord(r, network)?.let { return it }
        }
      }
    }
    return null
  }

  private fun fromRecord(data: ByteArray, network: String): Map<String, String>? {
    Tlv.find(data, 0x57)?.let { t2 ->
      val s = t2.toHex()
      val sep = s.indexOf('D')
      if (sep in 12..19 && s.length >= sep + 5) {
        val pan = s.substring(0, sep)
        val yy = s.substring(sep + 1, sep + 3); val mm = s.substring(sep + 3, sep + 5)
        return mapOf("number" to pan, "expiry" to "$mm/$yy", "network" to network, "holder" to holder(data), "label" to label)
      }
    }
    val pan = Tlv.find(data, 0x5A)?.toHex()?.trimEnd('F')
    if (pan != null && pan.length in 12..19) {
      val exp = Tlv.find(data, 0x5F24)?.toHex()
      val expiry = if (exp != null && exp.length >= 4) "${exp.substring(2, 4)}/${exp.substring(0, 2)}" else ""
      return mapOf("number" to pan, "expiry" to expiry, "network" to network, "holder" to holder(data), "label" to label)
    }
    return null
  }

  private fun holder(data: ByteArray): String =
    Tlv.find(data, 0x5F20)?.let { String(it, Charsets.ISO_8859_1).replace('/', ' ').trim() }?.takeIf { it.isNotBlank() && !it.startsWith("CARD") } ?: ""

  /** Terminal data the card asks for in its PDOL: a small, offline, zero-amount contactless request (India). */
  private fun pdolData(pdol: ByteArray?): ByteArray {
    if (pdol == null) return ByteArray(0)
    val out = mutableListOf<Byte>()
    var i = 0
    while (i < pdol.size) {
      var tag = pdol[i].toInt() and 0xFF; i++
      if (tag and 0x1F == 0x1F) { while (i < pdol.size) { val b = pdol[i].toInt() and 0xFF; tag = (tag shl 8) or b; i++; if (b and 0x80 == 0) break } }
      if (i >= pdol.size) break
      val len = pdol[i].toInt() and 0xFF; i++
      val v: ByteArray = when (tag) {
        0x9F66 -> "F620C000".hexBytes()                       // terminal transaction qualifiers
        0x9F1A, 0x5F2A -> "0356".hexBytes()                   // India, rupee
        0x9A -> SimpleDateFormat("yyMMdd", Locale.US).format(Date()).hexBytes()
        0x9C -> byteArrayOf(0x00)
        0x9F37 -> ByteArray(4) { (Math.random() * 256).toInt().toByte() }
        0x9F35 -> byteArrayOf(0x22)
        0x9F40 -> "6000F0A001".hexBytes()
        0x9F33 -> "E0F8C8".hexBytes()
        else -> ByteArray(len)
      }
      for (k in 0 until len) out.add(if (k < v.size) v[k] else 0)
    }
    return out.toByteArray()
  }

  private fun apdu(cla: Int, ins: Int, p1: Int, p2: Int, data: ByteArray) =
    byteArrayOf(cla.toByte(), ins.toByte(), p1.toByte(), p2.toByte(), data.size.toByte()) + data + byteArrayOf(0x00)

  /** Sends a command; follows 61xx (more data) and 6Cxx (wrong length). Returns the body on 9000, else null. */
  private fun cmd(c: ByteArray, name: String): ByteArray? {
    var r = send(c)
    if (r.size >= 2 && r[r.size - 2] == 0x6C.toByte()) { val f = c.copyOf(); f[f.size - 1] = r[r.size - 1]; r = send(f) }
    var body = ByteArray(0)
    while (r.size >= 2 && r[r.size - 2] == 0x61.toByte()) {
      body += r.copyOfRange(0, r.size - 2)
      r = send(byteArrayOf(0x00, 0xC0.toByte(), 0x00, 0x00, r[r.size - 1]))
    }
    if (r.size < 2) { log.append(name).append(":empty "); return null }
    val sw = ((r[r.size - 2].toInt() and 0xFF) shl 8) or (r[r.size - 1].toInt() and 0xFF)
    if (sw != 0x9000) { if (name != "sel") log.append(name).append(':').append(String.format("%04X", sw)).append(' '); return null }
    return body + r.copyOfRange(0, r.size - 2)
  }
}

/** Minimal BER-TLV search through nested templates. */
object Tlv {
  fun find(data: ByteArray, tag: Int): ByteArray? = findAll(data, tag).firstOrNull()

  fun findAll(data: ByteArray, tag: Int): List<ByteArray> {
    val out = mutableListOf<ByteArray>()
    walk(data, 0, data.size, tag, out, 0)
    return out
  }

  private fun walk(d: ByteArray, start: Int, end: Int, want: Int, out: MutableList<ByteArray>, depth: Int) {
    if (depth > 8) return
    var i = start
    while (i < end) {
      val first = d[i].toInt() and 0xFF
      if (first == 0x00 || first == 0xFF) { i++; continue }
      var tag = first; i++
      if (first and 0x1F == 0x1F) { while (i < end) { val b = d[i].toInt() and 0xFF; tag = (tag shl 8) or b; i++; if (b and 0x80 == 0) break } }
      if (i >= end) return
      var len = d[i].toInt() and 0xFF; i++
      if (len and 0x80 != 0) {
        val n = len and 0x7F; len = 0
        repeat(n) { if (i < end) { len = (len shl 8) or (d[i].toInt() and 0xFF); i++ } }
      }
      if (len < 0 || i + len > end) return
      if (tag == want) out.add(d.copyOfRange(i, i + len))
      val constructed = (first and 0x20) != 0
      if (constructed) walk(d, i, i + len, want, out, depth + 1)
      i += len
    }
  }
}

internal fun String.hexBytes(): ByteArray = chunked(2).map { it.toInt(16).toByte() }.toByteArray()
internal fun ByteArray.toHex(): String = joinToString("") { String.format("%02X", it) }
