package xyz.distudio.iiii

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.LayerDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.FileObserver
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.inputmethod.InputMethodManager
import android.webkit.URLUtil
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.UUID

/** The window: a start line, then di full size, and di.stro's command line (our system, made on Arch) one word away. */
@SuppressLint("SetTextI18n")
class MainActivity : Activity() {
    private companion object {
        const val PICK_FILES = 1
        const val ASK_MEDIA = 2
        const val ASK_NOTICE = 3
    }

    private val cyan by lazy { getColor(R.color.di) }
    private lateinit var stage: FrameLayout
    private lateinit var line: TextView
    private lateinit var tabs: LinearLayout
    private var di: WebView? = null
    private var terminal: Terminal? = null
    private var inArch = false
    /** di's page has the phone's bar with "di.stro" on it: then the strip here would be a second one. */
    private var diHasBar = false
    private var files: ValueCallback<Array<Uri>>? = null
    private var media: PermissionRequest? = null

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        line = TextView(this).apply {
            setTextColor(cyan); textSize = 18f; gravity = Gravity.CENTER; defaultFocusHighlightEnabled = false
            setPadding(dp(16), 0, dp(16), 0)
            setOnClickListener {
                if (EngineService.state is EngineService.State.Failed) EngineService.again(this@MainActivity)
                else if (EngineService.state is EngineService.State.Ready && di == null) openDi()
            }
        }
        stage = FrameLayout(this).apply { addView(line, MATCH_PARENT, MATCH_PARENT) }
        tabs = LinearLayout(this).apply {
            addView(word("Spaces") { go("spaces") })
            addView(word("Tools") { go("tools") })
            addView(word("+") { go("spaces#new") }.apply {
                contentDescription = "New space"
                textSize = 20f; setTextColor(Color.BLACK)
                background = InsetDrawable(ColorDrawable(cyan), dp(3))
            })
            addView(word("More") { go("#more") }) // on its side the home page has no More: everything behind it stands in its top line
            addView(word("di.stro") { choose(arch = true) }.apply {
                background = LayerDrawable(arrayOf(ColorDrawable(cyan))).apply { setLayerGravity(0, Gravity.TOP or Gravity.FILL_HORIZONTAL); setLayerHeight(0, dp(2)) }
            })
        }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
            addView(stage, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(tabs, LinearLayout.LayoutParams(MATCH_PARENT, dp(56)))
            setOnApplyWindowInsetsListener { v, insets ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val edge = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                    v.setPadding(edge.left, edge.top, edge.right, edge.bottom)
                    WindowInsets.CONSUMED
                } else v.onApplyWindowInsets(insets)
            }
            addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> tabs.post(::arrange) }
        })
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), ASK_NOTICE)
        EngineService.onState = ear
        EngineService.start(this)
        follow()
    }

    private val ear: () -> Unit = { mainExecutor.execute(::follow) }

    private fun follow() {
        if (isDestroyed) return
        if (EngineService.archIsHere) newLink.startWatching()
        when (val now = EngineService.state) {
            is EngineService.State.Unpacking -> line.text = "Unpacking ${now.what}\n${now.percent} %\n\nonly this once"
            is EngineService.State.Starting -> line.text = "Starting di"
            is EngineService.State.Failed -> line.text = "${now.why}\n\ntap to start di again"
            is EngineService.State.Ready -> if (di == null) return openDi()
        }
        arrange()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openDi() {
        val web = WebView(this)
        web.setBackgroundColor(Color.BLACK)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            userAgentString += " iiii-app/${packageManager.getPackageInfo(packageName, 0).versionName}"
        }
        val pass = UUID.randomUUID().toString()
        val ready = "(${assets.open("phone.js").use { it.reader().readText() }.trim()})('$pass')"
        web.addJavascriptInterface(Phone(this, pass) { own -> mainExecutor.execute { diHasBar = own; arrange() } }, "iiiiPhone")
        web.setDownloadListener { url, _, disposition, type, _ ->
            web.evaluateJavascript("iiiiSave(${JSONObject.quote(url)}, ${JSONObject.quote(URLUtil.guessFileName(url, disposition, type))})", null)
        }
        web.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) = view.evaluateJavascript(ready, null)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (ours(request.url)) return false
                if (request.url.scheme == "iiii-app") {
                    if (request.isForMainFrame && request.url.host == "stro") choose(arch = true)
                    return true
                }
                outside(request.url)
                return true
            }
            /** Android may end a page to get its memory back. Without an answer here it would end the whole app. */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                stage.removeView(view)
                view.destroy()
                di = null
                diHasBar = false
                line.text = "Android ended di's page, the phone was short of memory.\nYour work is in di.\n\ntap to open it again"
                arrange()
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) = askMedia(request)
            override fun onShowFileChooser(view: WebView, done: ValueCallback<Array<Uri>>, wanted: FileChooserParams): Boolean {
                files?.onReceiveValue(null)
                files = done
                return try {
                    startActivityForResult(wanted.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, wanted.mode == FileChooserParams.MODE_OPEN_MULTIPLE), PICK_FILES)
                    true
                } catch (_: ActivityNotFoundException) { files = null; false }
            }
        }
        web.loadUrl(wanted ?: EngineService.HOME)
        wanted = null
        di = web
        stage.addView(web, MATCH_PARENT, MATCH_PARENT)
        arrange()
        if (!inArch) web.requestFocus()
    }

    /** Shows what belongs on the screen now. Arch is one tap away as soon as it is unpacked, also when di will not start. */
    private fun arrange() {
        val page = if (inArch) terminal else di.takeIf { EngineService.state !is EngineService.State.Failed }
        for (one in listOf(di, terminal)) one?.visibility = if (one === page) View.VISIBLE else View.GONE
        line.visibility = if (page == null) View.VISIBLE else View.GONE
        (tabs.getChildAt(4) as TextView).apply {
            setTextColor(if (inArch) cyan else Color.GRAY)
            background.alpha = if (inArch) 255 else 0
        }
        // As on di's pages: equal parts, and on a narrow phone each word takes the room it needs.
        val width = if (resources.configuration.screenWidthDp >= 400) 0 else WRAP_CONTENT
        for (n in listOf(0, 1, 3, 4)) tabs.getChildAt(n).run {
            if (layoutParams.width != width) layoutParams = LinearLayout.LayoutParams(width, MATCH_PARENT, 1f)
        }
        // Sideways with the keyboard up there is no room for the switch: the lines being typed come first.
        val sideways = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        val typing = Build.VERSION.SDK_INT >= 30 && tabs.rootWindowInsets?.isVisible(WindowInsets.Type.ime()) == true
        val diShowsIt = diHasBar && page != null && page === di
        tabs.visibility = if (!EngineService.archIsHere || diShowsIt || typing && sideways) View.GONE else View.VISIBLE
    }

    private fun choose(arch: Boolean) {
        inArch = arch
        if (arch && terminal == null) terminal = Terminal(this, ::terminalLost).also { stage.addView(it) }
        arrange()
        if (arch) terminal?.run { requestFocus(); ready() }
        else {
            di?.requestFocus()
            getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(stage.windowToken, 0)
        }
    }

    /** A word of the strip: pressed on di's own page when it stands there too, else its place opens (phone.js). */
    private fun go(path: String) {
        choose(arch = false)
        val web = di
        if (web == null) {
            wanted = EngineService.HOME + path
            if (EngineService.state is EngineService.State.Ready) openDi()
        } else web.evaluateJavascript("iiiiGo(${JSONObject.quote("/$path")})") { done -> if (done != "true") web.loadUrl(EngineService.HOME + path) }
    }

    /** Only the drawing went; the line in Arch runs on, and a new screen shows it again. */
    private fun terminalLost() {
        terminal?.let { stage.removeView(it); it.close() }
        terminal = null
        if (inArch) choose(arch = true)
    }

    /** Each link that a program in Arch opens is a note in this folder (arch/files/usr/local/bin/xdg-open). */
    private val links by lazy { File(filesDir, "arch/opt/iiii/open") }
    private val newLink by lazy {
        object : FileObserver(links, MOVED_TO) {
            override fun onEvent(event: Int, name: String?) = mainExecutor.execute(::openLinks)
        }
    }
    private var wanted: String? = null
    private var inFront = false

    /** Android lets only the app in front open another: until then the links wait. */
    private fun openLinks() {
        if (!inFront) return
        for (note in links.listFiles { f -> f.name.endsWith(".link") }.orEmpty().sortedBy { it.lastModified() }) {
            val url = Uri.parse(try { note.readText() } catch (_: IOException) { "" })
            note.delete()
            if (url.port == EngineService.PORT && url.host in listOf(home.host, "localhost", "127.0.0.1")) {
                choose(arch = false)
                if (url.path.orEmpty().length < 2) continue
                wanted = "${url.buildUpon().scheme(home.scheme).encodedAuthority(home.authority).build()}"
                di?.let { it.loadUrl(wanted!!); wanted = null }
            } else if (url.scheme == "http" || url.scheme == "https") outside(url)
        }
    }

    override fun onResume() {
        super.onResume()
        inFront = true
        openLinks()
    }

    override fun onPause() {
        inFront = false
        super.onPause()
    }

    private fun outside(url: Uri) { try { startActivity(Intent(Intent.ACTION_VIEW, url)) } catch (_: ActivityNotFoundException) { } }

    private val home = Uri.parse(EngineService.HOME)

    private fun ours(url: Uri) = url.scheme == home.scheme && url.authority == home.authority

    private val letters by lazy { Typeface.createFromAsset(assets, "fonts/JetBrainsMono-Regular.ttf") }

    /** The strip has the words and the look of the bar on di's own pages (src/components/phoneBar.css): the lit word has a line over it. */
    private fun word(name: String, open: () -> Unit) = TextView(this).apply {
        text = name; textSize = 14.4f; setTextColor(Color.GRAY); typeface = letters; gravity = Gravity.CENTER; maxLines = 1
        layoutParams = LinearLayout.LayoutParams(dp(if (name == "+") 70 else 0), MATCH_PARENT, if (name == "+") 0f else 1f)
        setOnClickListener { open() }
    }

    /** di asks for the camera or microphone: Android asks the person, and only di's own page may ask. */
    private fun askMedia(request: PermissionRequest) {
        val needed = request.resources.mapNotNull {
            when (it) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
                else -> null
            }
        }
        if (!ours(request.origin) || needed.isEmpty()) return request.deny()
        if (needed.all(::has)) return request.grant(granted(request))
        media?.deny()
        media = request
        requestPermissions(needed.toTypedArray(), ASK_MEDIA)
    }

    private fun has(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun granted(request: PermissionRequest) = request.resources.filter {
        it == PermissionRequest.RESOURCE_VIDEO_CAPTURE && has(Manifest.permission.CAMERA) ||
            it == PermissionRequest.RESOURCE_AUDIO_CAPTURE && has(Manifest.permission.RECORD_AUDIO)
    }.toTypedArray()

    override fun onRequestPermissionsResult(code: Int, asked: Array<String>, answers: IntArray) {
        val request = media ?: return
        if (code != ASK_MEDIA) return
        media = null
        granted(request).let { if (it.isEmpty()) request.deny() else request.grant(it) }
    }

    @Deprecated("The newer form needs a library this app does not carry")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code != PICK_FILES) return
        val many = data?.clipData?.let { clip -> Array(clip.itemCount) { clip.getItemAt(it).uri } }
        files?.onReceiveValue(many ?: WebChromeClient.FileChooserParams.parseResult(result, data))
        files = null
    }

    @Deprecated("Same: one window, and di's own back first")
    override fun onBackPressed() {
        val web = di
        when {
            inArch -> choose(arch = false)
            web != null && diHasBar -> {
                // A page that hangs gives no answer: back leaves the app then, as from any other.
                var open = true
                val late = Runnable { open = false; moveTaskToBack(true) }
                stage.postDelayed(late, 1000)
                web.evaluateJavascript("iiiiBack()") { closed ->
                    stage.removeCallbacks(late)
                    if (open && closed != "true") leave(web)
                }
            }
            else -> leave(web)
        }
    }

    private fun leave(web: WebView?) { if (web != null && web.canGoBack()) web.goBack() else moveTaskToBack(true) }

    override fun onDestroy() {
        if (EngineService.onState === ear) EngineService.onState = null
        newLink.stopWatching()
        terminal?.close()
        di?.destroy()
        super.onDestroy()
    }

    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
}
