package dev.criza.kosh.autofill

import android.app.assist.AssistStructure
import android.text.InputType
import android.view.View
import android.view.autofill.AutofillId

/**
 * Finds the username and password boxes on a screen Android hands us, in apps and in browsers.
 * Reads autofill hints first, then the input type, then HTML attributes, then ids and hint text
 * ("email", "user", "mobile" / "pass", "pwd"). Also reads what was typed, for saving.
 */
class FieldParser(private val structure: AssistStructure) {
  val usernameIds = mutableListOf<AutofillId>()
  val passwordIds = mutableListOf<AutofillId>()
  var newPassword = false
  var webDomain: String? = null
  var username: String? = null
  var password: String? = null
  private var lastText: Pair<AutofillId, String?>? = null
  private var sawPassword = false
  private var sureUser = false

  val packageName: String = structure.activityComponent.packageName

  fun parse(): FieldParser {
    for (i in 0 until structure.windowNodeCount) visit(structure.getWindowNodeAt(i).rootViewNode)
    if (passwordIds.size >= 2) newPassword = true
    return this
  }

  private fun visit(node: AssistStructure.ViewNode) {
    if (webDomain == null && !node.webDomain.isNullOrBlank()) webDomain = node.webDomain
    val id = node.autofillId
    if (id != null && node.autofillType == View.AUTOFILL_TYPE_TEXT && node.visibility == View.VISIBLE) classify(node, id)
    for (i in 0 until node.childCount) visit(node.getChildAt(i))
  }

  private fun classify(node: AssistStructure.ViewNode, id: AutofillId) {
    val hints = node.autofillHints?.map { it.lowercase() } ?: emptyList()
    val html = node.htmlInfo
    val attrs = html?.attributes?.associate { it.first.lowercase() to (it.second ?: "").lowercase() } ?: emptyMap()
    if (html != null && html.tag.lowercase() != "input") return
    val htmlType = attrs["type"] ?: ""
    if (htmlType in setOf("hidden", "submit", "button", "checkbox", "radio", "search")) return
    val words = listOfNotNull(node.idEntry, node.hint, attrs["name"], attrs["id"], attrs["placeholder"], attrs["aria-label"], attrs["autocomplete"])
      .joinToString(" ").lowercase()
    val text = node.autofillValue?.takeIf { it.isText }?.textValue?.toString()

    val cls = node.inputType and InputType.TYPE_MASK_CLASS
    val variation = node.inputType and InputType.TYPE_MASK_VARIATION
    val pwType = (cls == InputType.TYPE_CLASS_TEXT && (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
      variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD)) ||
      (cls == InputType.TYPE_CLASS_NUMBER && variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD)
    val emailType = cls == InputType.TYPE_CLASS_TEXT && (variation == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS || variation == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS)

    val isPassword = hints.any { it.contains("password") } || pwType || htmlType == "password" ||
      (hints.isEmpty() && Regex("pass|pwd|passwort|mot de passe|contrase").containsMatchIn(words) && !Regex("forgot|reset|confirm.*email").containsMatchIn(words))
    if (isPassword) {
      if (hints.any { it.contains("new") } || (attrs["autocomplete"] ?: "") == "new-password") newPassword = true
      passwordIds.add(id)
      if (password == null && !text.isNullOrEmpty()) password = text
      // The box just before the first password box is the username, when nothing else said so.
      if (!sawPassword && usernameIds.isEmpty()) lastText?.let { (lid, ltext) -> usernameIds.add(lid); if (username == null) username = ltext }
      sawPassword = true
      return
    }
    val isUser = hints.any { it in setOf("username", "emailaddress", "email", "phone", "phonenumber") || it.contains("username") || it.contains("email") } ||
      emailType || htmlType == "email" || htmlType == "tel" ||
      Regex("user|email|e-mail|login|mobile|phone|account|customer|userid|client.?id").containsMatchIn(words)
    if (isUser && !sawPassword) {
      if (usernameIds.isEmpty()) { usernameIds.add(id); if (!text.isNullOrEmpty()) username = text }
      // A sign-in page that asks for the email first (password on the next page) says so plainly.
      if (hints.isNotEmpty() || htmlType == "email" || (attrs["autocomplete"] ?: "").contains("username")) sureUser = true
      return
    }
    if (cls == InputType.TYPE_CLASS_TEXT || cls == InputType.TYPE_CLASS_NUMBER || htmlType == "text" || htmlType.isEmpty()) lastText = id to text
  }

  /** Nothing to fill: no password box, and no box that clearly asks for a username or email. */
  val isEmpty get() = passwordIds.isEmpty() && !(usernameIds.isNotEmpty() && sureUser)
  val allIds get() = (usernameIds + passwordIds).distinct()
}
