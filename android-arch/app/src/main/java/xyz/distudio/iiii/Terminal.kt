package xyz.distudio.iiii

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.text.InputType
import android.util.Base64
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.IOException
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/** Shows Arch's command line (Shell). Draws with xterm.js from the app's own files; nothing of it is open to other apps. */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
class Terminal(context: Context, private val onLost: () -> Unit) : WebView(context), Shell.Screen {
    private val drawn = Semaphore(0)
    @Volatile private var closed = false

    init {
        settings.javaScriptEnabled = true
        setBackgroundColor(0xff000000.toInt())
        webViewClient = object : WebViewClient() {
            // This window holds the key to the command line, so it never goes to any other page.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun onPageFinished(view: WebView, url: String) = ready()
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { onLost(); return true }
        }
        addJavascriptInterface(Bridge(), "phone")
        loadUrl("file:///android_asset/terminal/index.html")
    }

    /** Commands are not sentences: the phone's keyboard gives each letter as it is typed, guesses nothing and learns nothing. */
    override fun onCreateInputConnection(about: EditorInfo): InputConnection? = super.onCreateInputConnection(about)?.also {
        about.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        about.imeOptions = about.imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING or EditorInfo.IME_FLAG_NO_EXTRACT_UI
    }

    /** Shown: the next key typed goes to Arch, with the phone's keyboard up. */
    fun ready() {
        if (visibility != VISIBLE) return
        evaluateJavascript("window.ready?.()", null)
        context.getSystemService(InputMethodManager::class.java).showSoftInput(this, 0)
    }

    /** The screen goes; the line in Arch stays. */
    fun close() {
        closed = true
        Shell.detach(this)
        drawn.release()
        destroy()
    }

    @Volatile override var seen = false
        private set

    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible)
        seen = isVisible
        if (isVisible) Shell.lookedAt(this)
    }

    override fun draw(said: ByteArray) {
        drawn.drainPermits()
        say("fromShell('${Base64.encodeToString(said, Base64.NO_WRAP)}')")
    }

    // At most a second: the person may look away at this moment, and then Android lets the page draw no more.
    override fun waitDrawn() { drawn.tryAcquire(1, TimeUnit.SECONDS) }

    override fun drawAnew(answered: ByteArray, missed: ByteArray) =
        say("fromPast('${Base64.encodeToString(answered, Base64.NO_WRAP)}','${Base64.encodeToString(missed, Base64.NO_WRAP)}')")

    override fun ended() = say("shellEnded()")

    private fun say(script: String) = context.mainExecutor.execute { if (!closed) evaluateJavascript(script, null) }

    private val clipboard get() = context.getSystemService(ClipboardManager::class.java)

    private inner class Bridge {
        @JavascriptInterface fun open(cols: Int, rows: Int) {
            if (closed) return
            try {
                Shell.attach(this@Terminal, cols, rows)
                if (closed) Shell.detach(this@Terminal)
            } catch (e: IOException) {
                draw("di.stro did not open: ${e.message}\r\n".toByteArray())
                ended()
            }
        }

        @JavascriptInterface fun drawn() = drawn.release()

        @JavascriptInterface fun type(text: String) = Shell.type(text)

        @JavascriptInterface fun size(cols: Int, rows: Int) = Shell.resize(cols, rows)

        @JavascriptInterface fun copy(text: String) = clipboard.setPrimaryClip(ClipData.newPlainText("di.stro", text))

        @JavascriptInterface fun copied(): String =
            clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
    }
}
