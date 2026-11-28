package com.vitrin.menuboard

import android.content.Context
import android.webkit.JavascriptInterface

class NativeBridge(private val activity: MainActivity) {
    private val prefs = activity.getSharedPreferences("vitrin", Context.MODE_PRIVATE)

    @JavascriptInterface
    fun platform(): String = "android"

    @JavascriptInterface
    fun getItem(key: String): String? = prefs.getString(key, null)

    @JavascriptInterface
    fun setItem(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    @JavascriptInterface
    fun removeItem(key: String) {
        prefs.edit().remove(key).apply()
    }

    @JavascriptInterface
    fun awakeReport(): String = AwakeReport.json(activity)

    @JavascriptInterface
    fun reassertAwake() {
        activity.runOnUiThread { activity.reassertAwake() }
    }
}
