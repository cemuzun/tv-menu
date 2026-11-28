package com.vitrin.menuboard

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.os.SystemClock
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

class MainActivity : Activity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AwakeState.activityAlive = true
        holdWindow()
        acquireScreenLock()
        KeepAwakeService.start(this)

        webView = WebView(this)
        setContentView(webView)
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
        settings.allowFileAccess = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        webView.addJavascriptInterface(NativeBridge(this), "VitrinNative")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = false
        }
        webView.loadUrl("file:///android_asset/player/index.html")
        AwakeLog.add("activity created")
    }

    override fun onResume() {
        super.onResume()
        AwakeState.activityResumed = true
        AwakeState.pausedAtElapsed = 0L
        webView.onResume()
        reassertAwake()
    }

    override fun onPause() {
        AwakeState.activityResumed = false
        AwakeState.pausedAtElapsed = SystemClock.elapsedRealtime()
        releaseScreenLock()
        AwakeLog.add("activity paused, screen wake lock released until resume")
        webView.onPause()
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) reassertAwake()
    }

    override fun onDestroy() {
        AwakeState.activityAlive = false
        AwakeState.activityResumed = false
        releaseScreenLock()
        AwakeLog.add("activity destroyed")
        webView.removeJavascriptInterface("VitrinNative")
        super.onDestroy()
    }

    fun reassertAwake() {
        holdWindow()
        acquireScreenLock()
        hideSystemUi()
        AwakeLog.add("re-assert: FLAG_KEEP_SCREEN_ON and screen wake lock held")
    }

    private fun holdWindow() {
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        @Suppress("DEPRECATION")
        window.addFlags(WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
        if (Build.VERSION.SDK_INT >= 27) {
            setTurnScreenOn(true)
            setShowWhenLocked(true)
        }
        AwakeState.keepScreenOn = true
    }

    @Suppress("DEPRECATION")
    private fun acquireScreenLock() {
        val existing = AwakeState.screenLock
        if (existing?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java)
        try {
            val lock = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
                "vitrin:screen",
            )
            lock.setReferenceCounted(false)
            lock.acquire()
            AwakeState.screenLock = lock
        } catch (error: RuntimeException) {
            AwakeLog.add("screen wake lock rejected: ${error.javaClass.simpleName}")
        }
    }

    private fun releaseScreenLock() {
        val lock = AwakeState.screenLock
        if (lock?.isHeld == true) lock.release()
        AwakeState.screenLock = null
    }

    @Suppress("DEPRECATION")
    private fun hideSystemUi() {
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_FULLSCREEN
            )
    }
}
