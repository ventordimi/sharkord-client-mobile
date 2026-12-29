package st.cla.sharkord

import android.annotation.SuppressLint
import android.content.Intent
import android.content.MutableContextWrapper
import android.graphics.Color
import android.net.Uri
import android.os.Message
import android.os.SystemClock
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import org.json.JSONObject

/** Makes the webviews: one for the app's screens, one for its menus, and one for each page. */
class Webs(private val core: Core, private val context: MutableContextWrapper) {
    private val scripts = HashMap<String, String>()

    private fun script(name: String) = scripts.getOrPut(name) {
        core.app.assets.open("inject/$name.js").bufferedReader().use { it.readText() }
    }

    /** Runs before the code of the page, on its own origin only. A block each, names must not clash. */
    private fun WebView.inject(origin: String, config: JSONObject, names: List<String>) {
        val body = names.joinToString("") { "{\n${script(it)}\n}\n" }

        WebViewCompat.addDocumentStartJavaScript(
            this,
            "(() => {\nconst config = $config;\nif (window.top !== window || location.origin !== config.origin) return;\n$body})();",
            setOf(origin)
        )
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun create() = WebView(context).apply {
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            useWideViewPort = true
            textZoom = 100
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(false)
        }
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        overScrollMode = WebView.OVER_SCROLL_NEVER
        // a call goes on while the page is not seen
        setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        setBackgroundColor(BACKGROUND)
    }

    private fun config(origin: String, label: String) = json(
        "origin" to origin,
        "language" to Language.ofApp(core.store.settings.text("language")),
        "metadata" to json("currentWebview" to json("label" to label))
    )

    /** `shell` for the screens, `menu` for the sheet that lies over all. */
    fun createOwn(label: String): WebView = create().apply {
        if (label == "menu") setBackgroundColor(Color.TRANSPARENT)

        Bridge(core.scope, core.app.cacheDir) { command, args -> core.commands.ofShell(command, args) }.connect(this, Hosts.SHELL)
        inject(Hosts.SHELL, config(Hosts.SHELL, label), listOf("bridge", "shell"))
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                core.hosts.answer(request, isShell = true)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.toString().startsWith("${Hosts.SHELL}/")) return false

                core.openInBrowser(request.url)

                return true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                core.webviewsAreGone()

                return true
            }
        }
        webChromeClient = Chrome(label) { true }
        loadUrl("${Hosts.SHELL}/index.html")
    }

    fun createPage(id: String, origin: String, proxy: Proxy?, rail: Int): WebView = create().apply {
        // the list of servers shows next to its channels, see Stage.kt
        setBackgroundColor(Color.TRANSPARENT)

        val navigation = Navigation(origin)

        Bridge(core.scope, core.app.cacheDir) { command, args -> core.commands.ofPage(id, command, args) }.connect(this, origin)

        val store = core.store
        val config = config(origin, "page").apply {
            put("shared", store.shared)
            put("theme", store.theme)
            put("plugins", core.plugins.enabled())
            put("isMuted", core.isSilent(id))
            put("language", Language.ofPages(store.settings.text("language")))
            put("rail", rail)
            put("filesUrl", "http://files.localhost")
            put("login", core.sessions[id]?.takeIf { it.isKept }?.token)
            if (proxy != null) put("pictureUrl", core.pictureUrl(id))
        }

        inject(origin, config, PAGE)
        webViewClient = object : WebViewClient() {
            private fun ownPicture(request: WebResourceRequest) =
                if (Address.origin(request.url.toString()) == origin) core.hosts.ofPage(id, request) else null

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                (core.hosts.answer(request, isShell = false) ?: ownPicture(request)).also {
                    // nothing of this page goes around the proxy
                    if (it == null && proxy != null) request.url.host?.let { host -> core.relay.follow(host, proxy) }
                }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (navigation.isAllowed(request.url, SystemClock.elapsedRealtime())) return false
                if (request.isForMainFrame) core.openFromPage(id, request.url)

                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) =
                core.pageRestarted(id, view)

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) core.pageFailed(id, view)
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                core.webviewsAreGone()

                return true
            }
        }
        webChromeClient = Chrome(id) { navigation.isHome && core.openServer == id || core.info(id).inVoice }
        setDownloadListener { url, _, disposition, type, _ -> core.download(id, url, disposition, type) }
        loadUrl(origin)
    }

    private inner class Chrome(private val label: String, private val mayAsk: () -> Boolean) : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) {
            val wanted = request.resources.filter { it in MEDIA }

            // what the client is made of, and nothing else
            if (wanted.isEmpty() || !mayAsk()) {
                request.deny()

                return
            }

            core.askForDevices(PermissionRequest.RESOURCE_VIDEO_CAPTURE in wanted) { hasAudio, hasVideo ->
                val granted = wanted.filter { if (it == PermissionRequest.RESOURCE_AUDIO_CAPTURE) hasAudio else hasVideo }

                if (granted.isEmpty()) request.deny() else request.grant(granted.toTypedArray())
            }
        }

        override fun onShowFileChooser(view: WebView, done: ValueCallback<Array<Uri>>, params: FileChooserParams) =
            core.chooseFiles(params, done)

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: Message) = false

        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            val isBad = message.messageLevel() == ConsoleMessage.MessageLevel.ERROR ||
                message.messageLevel() == ConsoleMessage.MessageLevel.WARNING

            if (isBad || BuildConfig.DEBUG) {
                Log.println(if (isBad) Log.WARN else Log.DEBUG, "Sharkord:${label.take(8)}", "${message.message().take(500)} (${message.sourceId()}:${message.lineNumber()})")
            }

            return true
        }
    }

    companion object {
        const val BACKGROUND = 0xff0a0a0a.toInt()
        private val MEDIA = setOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE, PermissionRequest.RESOURCE_VIDEO_CAPTURE)

        // the order is that of pages.rs in the desktop client
        private val PAGE = listOf(
            "bridge", "host", "unseen", "page-menu", "proxied-calls", "microphone-rate", "noise-filter", "theme",
            "client", "kept-session", "keep-login", "erase-conversation", "language", "mute", "shared-settings", "direct-messages",
            "notices", "plugins", "no-screen-share", "desktop-api", "phone"
        )
    }
}

fun browse(url: Uri) = Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE)
