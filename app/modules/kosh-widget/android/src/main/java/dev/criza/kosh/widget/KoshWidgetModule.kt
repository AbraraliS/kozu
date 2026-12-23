package dev.criza.kosh.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KoshWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KoshWidget")

    Function("takeAction") { Pending.take() }

    Function("setGlass") { glass: Boolean ->
      appContext.reactContext?.let { Look.set(it, glass) }
      Unit
    }

    Function("canPin") {
      appContext.reactContext?.let { AppWidgetManager.getInstance(it)?.isRequestPinAppWidgetSupported } ?: false
    }

    Function("pin") { kind: String ->
      val context = appContext.reactContext ?: return@Function false
      val provider = (ALL[kind] ?: return@Function false).javaClass
      AppWidgetManager.getInstance(context)?.requestPinAppWidget(ComponentName(context, provider), null, null) ?: false
    }

    View(PreviewView::class) { Prop("kind") { v: PreviewView, k: String -> v.kind = k } }
  }
}
