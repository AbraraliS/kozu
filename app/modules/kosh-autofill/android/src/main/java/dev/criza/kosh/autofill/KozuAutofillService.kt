package dev.criza.kosh.autofill

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.slice.Slice
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.InlinePresentation
import android.service.autofill.SaveCallback
import android.service.autofill.SaveInfo
import android.service.autofill.SaveRequest
import android.view.autofill.AutofillId
import android.widget.RemoteViews
import android.widget.inline.InlinePresentationSpec
import androidx.autofill.inline.UiVersions
import androidx.autofill.inline.v1.InlineSuggestionUi

/**
 * Kozu as the phone's autofill service. The vault is encrypted and locked whenever Kozu is closed, so this
 * service never sees a password: it offers one "Kozu" suggestion on a login screen; tapping it opens
 * KozuFillActivity, where the person unlocks and picks the login, and that is filled in. After a sign-in that
 * Kozu did not fill, Android asks "Save to Kozu?", and the same window saves it into the vault.
 */
class KozuAutofillService : AutofillService() {

  override fun onFillRequest(request: FillRequest, cancel: CancellationSignal, callback: FillCallback) {
    try {
      val structure = request.fillContexts.lastOrNull()?.structure ?: return callback.onSuccess(null)
      val f = FieldParser(structure).parse()
      // Never inside Kozu itself, and only on screens with a login box.
      if (f.packageName == packageName || f.isEmpty) return callback.onSuccess(null)

      val intent = Intent(this, KozuFillActivity::class.java).apply {
        putExtra(KozuFillActivity.EXTRA_MODE, "fill")
        putExtra(KozuFillActivity.EXTRA_PKG, f.packageName)
        putExtra(KozuFillActivity.EXTRA_DOMAIN, f.webDomain)
        putExtra(KozuFillActivity.EXTRA_NEW, f.newPassword)
        putParcelableArrayListExtra(KozuFillActivity.EXTRA_USER_IDS, ArrayList(f.usernameIds))
        putParcelableArrayListExtra(KozuFillActivity.EXTRA_PASS_IDS, ArrayList(f.passwordIds))
      }
      val sender = PendingIntent.getActivity(this, (System.nanoTime() and 0x7fffffff).toInt(), intent,
        PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_MUTABLE).intentSender

      val label = if (f.newPassword) "Kozu: strong password" else "Fill with Kozu"
      val ds = Dataset.Builder(row(label))
      for (id in f.allIds) ds.setValue(id, null)
      ds.setAuthentication(sender)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) inline(request, label)?.let { ds.setInlinePresentation(it) }

      val res = FillResponse.Builder().addDataset(ds.build())
      saveInfo(f.usernameIds, f.passwordIds)?.let { res.setSaveInfo(it) }
      callback.onSuccess(res.build())
    } catch (e: Exception) {
      callback.onSuccess(null)
    }
  }

  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
    try {
      // The username can be on an earlier page of the same sign-in: read every page, newest last.
      var user: String? = null
      var pass: String? = null
      var domain: String? = null
      var pkg: String? = null
      for (ctx in request.fillContexts) {
        val f = FieldParser(ctx.structure).parse()
        f.username?.let { user = it }
        f.password?.let { pass = it }
        f.webDomain?.let { domain = it }
        pkg = f.packageName
      }
      if (pass.isNullOrEmpty()) return callback.onSuccess()
      val intent = Intent(this, KozuFillActivity::class.java).apply {
        putExtra(KozuFillActivity.EXTRA_MODE, "save")
        putExtra(KozuFillActivity.EXTRA_PKG, pkg)
        putExtra(KozuFillActivity.EXTRA_DOMAIN, domain)
        putExtra(KozuFillActivity.EXTRA_USER, user)
        putExtra(KozuFillActivity.EXTRA_PASS, pass)
      }
      val sender = PendingIntent.getActivity(this, (System.nanoTime() and 0x7fffffff).toInt(), intent,
        PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE).intentSender
      callback.onSuccess(sender)
    } catch (e: Exception) {
      callback.onFailure("Kozu could not save this")
    }
  }

  private fun saveInfo(user: List<AutofillId>, pass: List<AutofillId>): SaveInfo? {
    if (pass.isEmpty()) return null
    val type = SaveInfo.SAVE_DATA_TYPE_PASSWORD or (if (user.isNotEmpty()) SaveInfo.SAVE_DATA_TYPE_USERNAME else 0)
    return SaveInfo.Builder(type, pass.toTypedArray())
      .apply { if (user.isNotEmpty()) setOptionalIds(user.toTypedArray()) }
      .setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE)
      .build()
  }

  /** The dropdown row: Kozu's icon and a short label. */
  private fun row(text: String) = RemoteViews(packageName, R.layout.kozu_autofill_item).apply {
    setTextViewText(R.id.kozu_text, text)
    setImageViewResource(R.id.kozu_icon, applicationInfo.icon)
  }

  /** The chip above the keyboard (Android 11+), when the keyboard asks for one. */
  @SuppressLint("RestrictedApi")
  private fun inline(request: FillRequest, text: String): InlinePresentation? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
    val spec: InlinePresentationSpec = request.inlineSuggestionsRequest?.inlinePresentationSpecs?.firstOrNull() ?: return null
    if (!UiVersions.getVersions(spec.style).contains(UiVersions.INLINE_UI_VERSION_1)) return null
    val attribution = PendingIntent.getActivity(this, 0, Intent(this, KozuFillActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    val slice: Slice = InlineSuggestionUi.newContentBuilder(attribution)
      .setTitle(text)
      .setStartIcon(Icon.createWithResource(this, applicationInfo.icon))
      .build().slice
    return InlinePresentation(slice, spec, false)
  }
}
