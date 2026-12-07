package com.mingming.app

import android.os.Build
import android.os.Bundle
import android.view.WindowInsetsController
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import com.mingming.app.plugins.FileSystemBridge

class MainActivity : TauriActivity() {
  private var webView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    WindowCompat.setDecorFitsSystemWindows(window, false)
    hideSystemBars()

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val wv = webView
        android.util.Log.d("MingMingBack", "handleOnBackPressed called, webView=${wv != null}")
        if (wv != null) {
          wv.evaluateJavascript(
            "(function(){try{if(typeof window.__mingming_emit==='function'){window.__mingming_emit('backButton',{canGoBack:true})}else if(window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.App&&typeof window.Capacitor.Plugins.App.notifyListeners==='function'){window.Capacitor.Plugins.App.notifyListeners('backButton',{canGoBack:true})}else{window.history.back()}}catch(e){console.error('[BackButton] JS error:',e);window.history.back()}})()",
            { result -> android.util.Log.d("MingMingBack", "evaluateJavascript result: $result") }
          )
        } else {
          android.util.Log.w("MingMingBack", "webView is null, falling back")
          isEnabled = false
          onBackPressedDispatcher.onBackPressed()
          isEnabled = true
        }
      }
    })
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    webView.addJavascriptInterface(FileSystemBridge(this), "MingMingFileSystem")
  }

  private fun hideSystemBars() {
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      controller.hide(android.view.WindowInsets.Type.systemBars())
    } else {
      @Suppress("DEPRECATION")
      controller.hide(
        android.view.WindowInsets.Type.statusBars() or android.view.WindowInsets.Type.navigationBars()
      )
    }
  }
}
