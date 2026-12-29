package st.cla.sharkord

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.PowerManager
import android.util.Log
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/**
 * What the app knows while it runs. All of it belongs to the main thread.
 *
 * A server has a page while it is on screen or in a call, and only a connection without one
 * at any other time, see Link.kt.
 */
class Core(val app: Application) {
    /** What a server last said about itself, from its page or from its connection. */
    class Info {
        var status = "idle"
        var count = 0
        var isMentioned = false
        var connection: String? = null
        var inVoice = false
        var mismatch: String? = null
        /** What the page shows on a phone: `none`, `list` or `chat`. */
        var place = "none"
        /** The page is on its way in place of the connection, nobody needs to see that. */
        var isTakingOver = false
    }

    /** The menu that is open. `source` is a server, or null for the app's own screens. */
    class Menu(val kind: String, val id: Any, val source: String? = null, val text: String = "", val url: String = "")

    val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.Main.immediate + CoroutineExceptionHandler { _, error -> Log.e(Store.TAG, "a task failed", error) }
    )
    val store = Store(File(app.filesDir, "servers.json"))
    val sessions = Sessions(app)
    val notices = Notices(app, scope, ::pictureOf) { Language.ofApp(store.settings.text("language")) == "ru" }
    val downloads = Downloads(app, notices)
    private val http = OkHttpClient.Builder().connectTimeout(12, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
    val plugins = Plugins(File(app.filesDir, "plugins"), app.cacheDir, http, store)
    val programs: Programs = Programs(app.filesDir, app.cacheDir, plugins, scope) { event, payload ->
        scope.launch(Dispatchers.Main) {
            stage.emit(event, payload)

            if (event == "plugin-events") deltaChat.onEvents(payload.getString("plugin"), payload.getJSONArray("events"))
            if (event == "plugin-ended") deltaChat.onEnded(payload.getString("plugin"))
        }
    }
    val deltaChat: DeltaChat = DeltaChat(File(app.filesDir, "delta-chat"), scope, object : DeltaChat.App {
        override suspend fun call(plugin: String, method: String, params: JSONArray) = programs.call(plugin, method, params)

        override fun plugins() = plugins.withProgram(DeltaChat.PROGRAM)

        override fun show(plugin: String, account: String, letter: Letter, groupPicture: String?) =
            notices.message(plugin, account, letter, groupPicture, isOfPlugin = true)

        override fun clear(plugin: String, chat: String) = notices.clearChat(plugin, chat)

        override fun isLookedAt(account: Long, chat: Long) =
            isForeground && screen == "messages" && openPluginChat == "delta:$account:$chat"

        override fun needsScreen() = stage.showShell()

        override fun repeat(plugin: String, events: JSONArray) = stage.emit("plugin-events", json("plugin" to plugin, "events" to events))
    }) { russian, english -> if (Language.ofApp(store.settings.text("language")) == "ru") russian else english }
    val relay by lazy { Relay() }
    val pictures = Pictures(File(app.filesDir, "pictures")) { store.settings.long("pictureLimit") ?: Pictures.DEFAULT_LIMIT }
    val storage = Storage(this)
    val transfer = Transfer(this)
    val hosts = Hosts(app.assets, plugins, programs, pictures) { id -> store.server(id)?.let { httpOf(it) to it.getString("url") } }
    val commands = Commands(this)
    val stage by lazy { Stage(this) }

    private val infos = HashMap<String, Info>()
    private val links = HashMap<String, Link>()
    private val linkThread = Executors.newSingleThreadScheduledExecutor { Thread(it, "links").apply { isDaemon = true } }
    private val directMessages = LinkedHashMap<String, JSONObject>()
    private val questions = HashMap<Long, Pair<String, CompletableDeferred<Any?>>>()
    private var lastQuestion = 0L
    private var isPublishing = false
    private var isStarted = false
    private var isProxied = false
    private var leaving: Job? = null
    private var openedAt = 0L

    var screen = "none"
        private set
    /** The server whose conversation is open among all the messages. */
    var conversation: String? = null
        private set
    var menu: Menu? = null
        private set
    var isInAppCall = false
        private set
    var isForeground = false
        private set
    /** Of a plugin, as `<account>:<chat>`. */
    var openPluginChat: String? = null
    /** What the settings can not see change: the battery and the notifications. */
    private val power = app.getSystemService(PowerManager::class.java)
    private var suggested: String? = null
    private var isShellReady = false

    fun info(id: String) = infos.getOrPut(id, ::Info)

    /** The server on screen, or below a screen of the app. */
    val openServer: String? get() = if (screen == "messages" && conversation != null) conversation else store.selectedId

    val pageToSee: String? get() = when (screen) {
        "none" -> store.selectedId
        "messages" -> conversation
        else -> null
    }

    val callName: String? get() = infos.entries.firstOrNull { it.value.inVoice }?.let { store.server(it.key)?.text("name") }
        ?: if (isInAppCall) "Delta Chat" else null

    val linkedCount: Int get() = store.servers.count { sessions[it.getString("id")] != null }
    val connectedCount: Int get() = store.servers.count { isConnected(it.getString("id")) }

    private fun isConnected(id: String) = info(id).run { connection == "connected" || isTakingOver }

    // starting and stopping

    private fun start() {
        if (isStarted) return

        isStarted = true
        File(app.cacheDir, "bodies").deleteRecursively()
        store.servers.forEach { server ->
            val id = server.getString("id")

            // who one wrote with is there before the server is, and without it
            pictures.conversations(id)?.let { directMessages[id] = it.put("isConnected", false) }
            startLink(id)
        }
        deltaChat.start()
        app.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                scope.launch { hurry() }
            }
        })
        scope.launch {
            while (true) {
                delay(10_000)
                endMutes()

                val id = store.selectedId

                if (isForeground && id != null && info(id).status == "unreachable") load(id)
            }
        }
    }

    fun startInBackground() {
        start()

        // others than Delta Chat run in the app's screens, seen or not
        if (needsShell) stage.showShell()
    }

    private val needsShell: Boolean get() = plugins.enabledInApp().objects().any { !deltaChat.handles(it.getString("id")) }

    fun hurry() {
        links.values.forEach(Link::hurry)
        deltaChat.hurry()
    }

    val needsService: Boolean get() = callName != null ||
        (store.connectsAll && (linkedCount > 0 || plugins.enabledInApp().length() > 0))

    fun setForeground(isNow: Boolean) {
        if (isForeground == isNow) return

        isForeground = isNow
        leaving?.cancel()

        // the phone has a sound of its own for notifications, those of the pages are for whoever looks
        stage.loaded.forEach { send(it, "muted", isSilent(it)) }

        if (isNow) {
            start()
            hurry()

            pageToSee?.let {
                notices.clear(it)
                scope.launch { load(it) }
            }
        } else {
            leaving = scope.launch {
                delay(PATIENCE)
                trim()
            }
        }

        publish()
    }

    // the state for the screens

    fun snapshot(): JSONObject {
        val servers = store.servers.map { server ->
            val id = server.getString("id")
            val info = info(id)
            // one without a page is ready all the same, unless it is the one to be seen
            val isReady = info.isTakingOver || (id !in stage.loaded && info.connection == "connected")

            server.copy().apply {
                put("status", if (isReady && id != pageToSee) "ready" else info.status)
                put("unread", json("count" to info.count, "mentioned" to info.isMentioned))
                if (!server.has("proxy")) server.text("iconUrl")?.let { put("iconUrl", ofApp(id, it, isPerson = true)) }
                put("connection", if (info.isTakingOver) "connected" else info.connection)
                put("inVoice", info.inVoice)
                put("mismatch", info.mismatch)
            }
        }

        return json(
            "servers" to servers.toJson(),
            "selectedId" to store.selectedId,
            "railHidden" to false,
            "screen" to screen,
            "settings" to store.settings,
            "share" to json("height" to 1080, "hasSound" to true),
            "shared" to store.shared,
            "links" to store.saved.list("links"),
            "autoStart" to store.startsWithPhone,
            "isPortable" to false,
            "hasPicker" to false,
            "version" to BuildConfig.VERSION_NAME,
            "language" to Language.ofApp(store.settings.text("language")),
            "isBatteryFree" to power.isIgnoringBatteryOptimizations(app.packageName),
            "mayNotify" to notices.isAllowed
        )
    }

    fun everything(): JSONObject {
        isShellReady = true
        suggested?.let { address -> scope.launch { delay(300); stage.emit("suggest-server", address) } }

        return json("state" to snapshot(), "offers" to null, "directMessages" to JSONObject(directMessages as Map<*, *>))
    }

    /** Changes come in bursts, the screens hear of them once. */
    fun publish() {
        if (isPublishing) return

        isPublishing = true
        scope.launch(Dispatchers.Main) {
            isPublishing = false
            stage.emit("state", snapshot())

            LinkService.update(app, needsService)
            WakeJob.plan(app, needsService)
        }
    }

    // ways to a server

    fun pictureUrl(id: String) = "http://media.localhost/$id?url="

    private fun proxyOf(server: JSONObject) = server.optJSONObject("proxy")?.let(Proxy::parse)

    private fun httpOf(server: JSONObject) = httpThrough(server.getString("url"), proxyOf(server))

    private fun httpThrough(origin: String, proxy: Proxy?): OkHttpClient {
        if (proxy == null) return http

        relay.route(Uri.parse(origin).host.orEmpty(), proxy)

        return http.newBuilder()
            .proxy(java.net.Proxy(java.net.Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", relay.port)))
            .build()
    }

    /** Android has one proxy for all webviews, so once a server needs one they all go through the relay. */
    private suspend fun prepareProxy() {
        val servers = store.servers.filter { proxyOf(it) != null }

        servers.forEach { httpOf(it) }

        if (servers.isEmpty() == !isProxied) return

        suspendCancellableCoroutine { done ->
            val finish = Runnable { if (done.isActive) done.resume(Unit) }

            if (servers.isEmpty()) {
                ProxyController.getInstance().clearProxyOverride(Runnable::run, finish)
            } else {
                // servers in the own network too, a webview leaves those out by itself
                val config = ProxyConfig.Builder().addProxyRule("socks://127.0.0.1:${relay.port}").removeImplicitRules().build()

                ProxyController.getInstance().setProxyOverride(config, Runnable::run, finish)
            }
        }
        isProxied = servers.isNotEmpty()
    }

    /** What a server tells everyone about itself. Fails with a name the add screen has a text for. */
    private suspend fun fetchInfo(origin: String, proxy: Proxy?): JSONObject = withContext(Dispatchers.IO) {
        val client = httpThrough(origin, proxy).newBuilder()
            .callTimeout(if (proxy != null) 20 else 10, TimeUnit.SECONDS)
            .build()
        val unreachable = if (proxy != null) "unreachable-proxy" else "unreachable"
        val body = try {
            client.newCall(Request.Builder().url("$origin/info").build()).execute().use { response ->
                if (response.code >= 500) throw Exception(unreachable)

                response.body.source().run {
                    request(MAX_INFO)
                    buffer.readUtf8(minOf(buffer.size, MAX_INFO))
                }
            }
        } catch (error: Exception) {
            Log.i(Store.TAG, "$origin does not answer: ${error.message}")

            throw Exception(unreachable)
        }
        val info = runCatching { JSONObject(body) }.getOrNull()
        val id = info?.text("serverId")?.takeIf { it.length in 1..100 }
        val name = info?.text("name")?.take(300)

        if (id == null || name == null) throw Exception("not-sharkord")

        val logo = info.optJSONObject("logo")
        val icon = logo?.text("name")?.let { file ->
            Uri.parse(origin).buildUpon().appendPath("public").appendPath(file).apply {
                logo.text("_accessToken")?.let { appendQueryParameter("accessToken", it) }
            }.toString()
        }

        json("id" to id, "name" to name, "url" to origin, "iconUrl" to icon)
    }

    // servers

    suspend fun add(typed: String, typedProxy: JSONObject?) {
        val origin = Address.parse(typed) ?: throw Exception("invalid")
        val proxy = typedProxy?.let { Proxy.parse(it) ?: throw Exception("invalid-proxy") }
        val server = fetchInfo(origin, proxy)

        if (proxy != null) server.put("proxy", proxy.toJson())
        if (!store.add(server)) throw Exception("already-added")

        suggested = null
        select(server.getString("id"))
    }

    /** What another device had, next to what is here. Tells how many servers and links are new. */
    fun takeOver(data: JSONObject, keepsAccounts: Boolean): Pair<Int, Int> {
        val isFirst = store.servers.isEmpty()
        val added = data.list("servers").objects().filter { server ->
            val url = server.text("url")

            !server.text("id").isNullOrEmpty() && ':' !in server.getString("id") && server.text("name") != null &&
                url != null && Address.parse(url) == url && store.add(server)
        }
        // someone in an account that did not come along is somebody else here
        val links = data.list("links").objects().filter { link ->
            !keepsAccounts || link.list("members").objects().none { ':' in it.text("serverId").orEmpty() }
        }
        val before = store.saved.list("links").length()

        store.update {
            it.put("links", Shared.tidyLinks((it.list("links").objects() + links).toJson()))

            if (isFirst) {
                data.text("language")?.let { language -> it.getJSONObject("settings").put("language", language) }
                it.put("selectedId", store.servers.firstOrNull()?.text("id") ?: JSONObject.NULL)
            }
        }

        if (isFirst) {
            commands.share(null, data.optJSONObject("shared") ?: JSONObject(), onlyMissing = false)
            data.optJSONObject("theme")?.let(commands::setTheme)
        }

        val logins = data.optJSONObject("logins") ?: JSONObject()

        for (id in store.servers.map { it.getString("id") }) {
            val token = logins.text(id) ?: continue

            if (sessions[id] == null) sessions.take(id, json("token" to token, "isKept" to true))
            startLink(id)
        }

        publish()

        return added.size to maxOf(0, store.saved.list("links").length() - before)
    }

    suspend fun setProxy(id: String, typedProxy: JSONObject?) {
        val server = store.server(id) ?: throw Exception("unreachable")
        val proxy = typedProxy?.let { Proxy.parse(it) ?: throw Exception("invalid-proxy") }

        if (proxyOf(server) != proxy) {
            fetchInfo(server.getString("url"), proxy)
            store.changeServer(id) { if (proxy == null) it.remove("proxy") else it.put("proxy", proxy.toJson()) }

            if (proxy == null) relay.route(Uri.parse(server.getString("url")).host.orEmpty(), null)

            closePage(id)
            stopLink(id)
        }

        select(id)
    }

    fun select(id: String, opensList: Boolean = false) {
        if (store.server(id) == null) return

        scope.launch {
            leaveConversation()
            store.selectedId = id
            screen = "none"
            notices.clear(id)
            stage.layout()
            publish()

            if (opensList) send(id, "open-list", null)

            load(id)
        }
    }

    /** Loads the page of a server unless it is there already. */
    private suspend fun load(id: String) {
        val server = store.server(id) ?: return
        val info = info(id)

        if (info.status == "connecting") return

        if (id in stage.loaded) {
            stage.touchPage(id)
            stage.layout()

            return
        }

        info.isTakingOver = info.connection == "connected"
        info.status = "connecting"
        publish()

        val found = runCatching {
            prepareProxy()
            // a webview would show an error page for a server that is down
            fetchInfo(server.getString("url"), proxyOf(server))
        }.getOrNull()

        // removed meanwhile
        if (store.server(id) == null) return

        if (found == null) {
            info.status = "unreachable"
            info.isTakingOver = false
            publish()

            return
        }

        store.changeServer(id) {
            it.put("name", found.getString("name"))
            it.put("iconUrl", found.opt("iconUrl"))
        }
        stopLink(id)
        info.place = "none"

        try {
            stage.addPage(id, server.getString("url"), proxyOf(server))
            info.status = "ready"
        } catch (error: Exception) {
            Log.e(Store.TAG, "could not open a page", error)
            info.status = "unreachable"
        }

        trim()
        publish()
        scope.launch {
            delay(TAKE_OVER)
            endTakeOver(id)
        }
    }

    private fun endTakeOver(id: String) {
        if (info(id).isTakingOver) {
            info(id).isTakingOver = false
            publish()
        }
    }

    fun reload(id: String) {
        val page = stage.page(id)

        if (page != null) page.reload() else scope.launch { load(id) }
    }

    fun remove(id: String) {
        scope.launch {
            leaveConversation()
            store.remove(id)
            closePage(id)
            stopLink(id)
            infos.remove(id)
            sessions.forget(id)
            notices.forget(id)
            keeping.remove(id)?.cancel()
            pictures.forget(id)
            downloads.forget(id)
            directMessages.remove(id)
            stage.emit("direct-messages", json("serverId" to id, "value" to null))
            stage.layout()
            publish()
            store.selectedId?.let { load(it) }
        }
    }

    private fun closePage(id: String) {
        stage.removePage(id)
        info(id).run {
            status = "idle"
            connection = null
            inVoice = false
            isTakingOver = false
            place = "none"
        }
        questions.values.filter { it.first == id }.forEach { it.second.completeExceptionally(Exception("disconnected")) }
    }

    /** Pages are large. What is not needed goes, and a connection stands in for it. */
    private fun trim() {
        val busy = questions.values.map { it.first }.toSet()
        val needed = stage.loaded.filter { id ->
            info(id).inVoice || info(id).isTakingOver || id in busy || (isForeground && (id == openServer || id == store.selectedId))
        }.toSet()
        // going back and forth between two is common
        val others = stage.loaded.filter { it !in needed }.dropLast(if (isForeground) 1 else 0)

        for (id in others) {
            // it could not come back by itself
            if (store.connectsAll && sessions[id] == null && isForeground) continue

            closePage(id)
            startLink(id)
        }
    }

    // connections without a page

    private fun startLink(id: String) {
        val server = store.server(id) ?: return
        val session = sessions[id]

        if (!store.connectsAll || session == null || id in links || id in stage.loaded) return

        val client = httpOf(server).newBuilder().pingInterval(60, TimeUnit.SECONDS).readTimeout(0, TimeUnit.SECONDS).build()
        val language = Language.ofPages(store.settings.text("language"))
        val link = Link(client, server.getString("url"), session, language, linkThread, object : Link.Events {
            private fun own(task: Info.() -> Unit) = scope.launch(Dispatchers.Main) {
                if (id in links) {
                    info(id).task()
                    publish()
                }
            }

            override fun onConnection(state: String) {
                own {
                    connection = state
                    if (state != "connected") {
                        directMessages[id]?.let { tellDirectMessages(id, it.copy().put("isConnected", false)) }
                    }
                }
            }

            override fun onRefused(reason: String) {
                own {
                    Log.w(Store.TAG, "the server refuses the login: $reason")
                    links.remove(id)?.stop()
                    // the login is good, only the page can ask for the password
                    if (reason != Link.PASSWORD) sessions.forget(id)
                }
            }

            override fun onUnread(count: Int, isMentioned: Boolean) {
                own {
                    this.count = count
                    this.isMentioned = isMentioned
                }
            }

            override fun onDirectMessages(value: JSONObject) {
                own { Reported.directMessages(value.withPictures(id), prefixOf(id)).let { tellDirectMessages(id, it) } }
            }

            override fun onMessage(message: Letter) {
                own { notify(id, message) }
            }

            override fun onRead(channelId: Long) {
                own { notices.clearChat(id, "$channelId") }
            }
        })

        links[id] = link
        link.start()
    }

    private fun stopLink(id: String) {
        links.remove(id)?.stop()
    }

    private fun prefixOf(id: String) = if (store.server(id)?.has("proxy") == true) pictureUrl(id) else null

    /** The screens have no proxy, the app gets the pictures for them. */
    private fun JSONObject.withPictures(id: String): JSONObject {
        val prefix = prefixOf(id) ?: return this

        list("conversations").objects().forEach { it.personWithPictures(prefix) }

        return this
    }

    /** The app keeps the pictures of servers, so its screens get them from it. */
    private fun ofApp(id: String, address: String, isPerson: Boolean): String {
        val origin = store.server(id)?.text("url") ?: return address
        val prefix = pictureUrl(id)

        if (address.startsWith(prefix)) {
            if (isPerson) pictures.markPerson(id, Uri.decode(address.removePrefix(prefix)))

            return address
        }

        if (Address.origin(address) != origin) return address
        if (isPerson) pictures.markPerson(id, address)

        return prefix + Uri.encode(address)
    }

    private fun JSONObject.throughApp(id: String) {
        text("avatarUrl")?.let { put("avatarUrl", ofApp(id, it, isPerson = true)) }
        optJSONObject("emojis")?.run { keys().asSequence().toList().forEach { put(it, ofApp(id, getString(it), isPerson = true)) } }
    }

    private val keeping = HashMap<String, Job>()

    private fun keepConversations(id: String) {
        keeping[id]?.cancel()
        keeping[id] = scope.launch {
            delay(2_000)
            val value = directMessages[id]?.copy() ?: return@launch

            withContext(Dispatchers.IO) { pictures.keepConversations(id, value) }
        }
    }

    private fun JSONObject.personWithPictures(prefix: String) {
        text("avatarUrl")?.let { put("avatarUrl", prefix + Uri.encode(it)) }
        optJSONObject("emojis")?.run { keys().asSequence().toList().forEach { put(it, prefix + Uri.encode(getString(it))) } }
    }

    fun setConnectsAll() {
        store.servers.forEach { server ->
            val id = server.getString("id")

            if (store.connectsAll) startLink(id) else if (id in links) {
                stopLink(id)
                info(id).connection = null
            }
        }
        publish()
    }

    // the pages

    /** Hands an event to the scripts in a page, and not to a page to sign in at that stands in its place. */
    fun send(id: String, event: String, payload: Any?) {
        val url = store.server(id)?.getString("url") ?: return

        stage.page(id)?.emit("location.origin === ${JSONObject.quote(url)} && window.__sharkordHost?.receive", event, payload)
    }

    fun sendToOthers(except: String?, event: String, payload: Any?) =
        stage.loaded.filter { it != except }.forEach { send(it, event, payload) }

    fun pageRestarted(id: String, page: WebView) {
        if (stage.page(id) !== page) return

        info(id).run {
            connection = null
            inVoice = false
            mismatch = null
            place = "none"
        }
        stage.layout()
        publish()
    }

    fun pageFailed(id: String, page: WebView) {
        if (stage.page(id) !== page) return

        closePage(id)
        info(id).status = "unreachable"
        startLink(id)
        publish()
    }

    /** The process of all webviews ended, Android was short of memory or it broke. */
    fun webviewsAreGone() {
        Log.w(Store.TAG, "the webviews are gone")
        scope.launch(Dispatchers.Main) {
            val lost = stage.loaded.toList()

            stage.dropAll()
            menu = null
            conversation = null
            screen = "none"
            isInAppCall = false
            lost.forEach {
                closePage(it)
                startLink(it)
            }

            deltaChat.onScreensGone()
            openPluginChat = null
            if (isForeground || needsShell) stage.showShell()
            if (isForeground) store.selectedId?.let { load(it) }

            publish()
        }
    }

    fun tellPlace(id: String, place: String) {
        val info = info(id)

        if (info.place == place) return

        info.place = place

        // the list of channels was asked for, among all the messages that is the list of those
        if (place == "list" && screen == "messages" && conversation == id) {
            stage.emit("close-chat", null)

            return
        }

        if (pageToSee == id) stage.layout()
    }

    fun tellConnection(id: String, state: String) {
        info(id).connection = state

        if (state == "connected" || state == "signed-out") info(id).isTakingOver = false

        publish()
    }

    fun tellSession(id: String, value: JSONObject) {
        val hadAny = linkedCount > 0

        // without a login the client asks for one, but only the user throws it away
        if (value.text("token") == null && !value.optBoolean("hasLeft")) return

        if (value.text("token") == null) {
            Log.i(Store.TAG, "the user signed out")
            directMessages[id]?.put("conversations", JSONArray())
        }

        sessions.take(id, value)
        publish()

        if (!hadAny && linkedCount > 0) stage.activity?.askToNotify()
    }

    fun tellDirectMessages(id: String, value: JSONObject) {
        // the page is not in yet, what the connection knew holds
        if (info(id).isTakingOver && !value.optBoolean("isConnected")) return

        // without the server a page knows nobody, those from before are still there
        if (!value.optBoolean("isConnected") && value.list("conversations").length() == 0) {
            directMessages[id]?.list("conversations")?.let { value.put("conversations", it) }
        }

        value.list("conversations").objects().forEach { it.throughApp(id) }
        directMessages[id] = value
        keepConversations(id)
        stage.emit("direct-messages", json("serverId" to id, "value" to value))
    }

    /** One conversation at a time: joining one leaves the others, on whatever server. */
    fun tellVoice(id: String, isActive: Boolean) {
        val info = info(id)

        if (isActive) {
            // nobody joins a call on a server that is not on screen
            if (openServer != id && !info.inVoice) return

            leaveCalls { it != id }
            stage.emit("leave-call", null)
        }

        info.inVoice = isActive
        publish()
    }

    private fun leaveCalls(isMeant: (String) -> Boolean = { true }) =
        infos.filter { it.value.inVoice && isMeant(it.key) }.forEach { (id, info) ->
            send(id, "leave-voice", null)
            info.inVoice = false
        }

    fun setInAppCall(isActive: Boolean) {
        isInAppCall = isActive
        if (isActive) leaveCalls()
        publish()
    }

    fun hangUp() {
        leaveCalls()
        stage.emit("leave-call", null)
        publish()
    }

    // questions to a server

    suspend fun ask(id: String, kind: String, args: JSONObject): Any? {
        val link = links[id]

        if (link != null && kind == "people") {
            val people = CompletableDeferred<JSONArray>()

            link.people(people::complete)

            val prefix = prefixOf(id)
            val found = withTimeoutOrNull(QUESTION) { people.await() } ?: throw Exception("the server does not answer")

            if (prefix != null) found.objects().forEach { it.personWithPictures(prefix) }

            return (Reported.answer(found, prefix) as? JSONArray)?.apply { objects().forEach { it.throughApp(id) } }
        }

        if (link != null && kind == "close") {
            val answer = CompletableDeferred<String?>()

            link.closeConversation(args.optLong("channelId"), answer::complete)
            withTimeoutOrNull(QUESTION) { answer.await() }?.let { throw Exception(it) }

            return null
        }

        return askPage(id, kind, args)
    }

    private suspend fun askPage(id: String, kind: String, args: JSONObject, event: String = "request"): Any? {
        if (kind != "leave") {
            load(id)
            withTimeoutOrNull(PAGE) { while (info(id).connection != "connected") delay(100) }
                ?: throw Exception("the server does not answer")
        }

        return askWith(when (kind) { "leave" -> LEAVE; "enter" -> PAGE; else -> QUESTION }) { question ->
            send(id, event, json("id" to question, "kind" to kind, "args" to args))
            id
        }
    }

    /** `send` passes the question on and names who is to answer it. */
    private suspend fun askWith(patience: Long = QUESTION, send: (Long) -> String): Any? {
        val question = ++lastQuestion
        val answer = CompletableDeferred<Any?>()

        try {
            questions[question] = "" to answer
            questions[question] = send(question) to answer

            val (value) = withTimeoutOrNull(patience) { listOf(answer.await()) } ?: throw Exception("the server does not answer")

            return value
        } finally {
            questions.remove(question)
        }
    }

    /** Only the server that was asked can answer. */
    fun answer(id: String, question: Long, value: Any?, error: String?) {
        val (asked, answer) = questions[question] ?: return

        if (asked != id) return

        if (error != null) answer.completeExceptionally(Exception(error)) else {
            answer.complete(Reported.answer(value, prefixOf(id)).also { found ->
                (found as? JSONArray)?.objects()?.forEach { it.throughApp(id) }
            })
        }
    }

    // screens of the app

    suspend fun showScreen(next: String) {
        if (next !in listOf("none", "add-server", "connection", "settings", "messages")) return
        if (next != "messages") leaveConversation()

        screen = next
        stage.layout()
        publish()

        if (next == "none") store.selectedId?.let { load(it) }
    }

    suspend fun showConversation(id: String, userId: Long) {
        val result = runCatching { askPage(id, "enter", json("userId" to userId)) }

        // the user may be somewhere else by now
        if (screen != "messages") {
            runCatching { askPage(id, "leave", JSONObject()) }

            return
        }

        val previous = conversation

        conversation = id.takeIf { result.isSuccess }
        notices.clear(id)
        stage.layout()

        if (previous != null && previous != id) runCatching { askPage(previous, "leave", JSONObject()) }

        result.getOrThrow()
        trim()
    }

    suspend fun leaveConversation() {
        val id = conversation ?: return

        // the list comes at once, the page tidies itself up out of sight
        conversation = null
        stage.layout()
        runCatching { askPage(id, "leave", JSONObject()) }
    }

    /** Something else than the conversation was opened in the page. */
    fun leftConversation(id: String) {
        if (conversation == id) select(id)
    }

    // menus

    fun openMenu(next: Menu) {
        menu = next
        stage.openMenu(menuForScreen())
    }

    fun menuForScreen(): JSONObject? {
        val open = menu ?: return null
        val muted = if (open.kind == "server") store.server(open.id as String)?.optJSONObject("muted") else null

        return json("kind" to open.kind, "id" to open.id, "muted" to muted)
    }

    fun closeMenu() {
        if (menu == null) return

        menu = null
        stage.closeMenu()
    }

    // notifications

    fun isMuted(id: String): Boolean {
        val muted = store.server(id)?.optJSONObject("muted") ?: return false

        return (muted.long("until") ?: Long.MAX_VALUE) > System.currentTimeMillis()
    }

    /** Whether the page keeps its own sounds of messages to itself. */
    fun isSilent(id: String) = isMuted(id) || !isForeground

    fun setMuted(id: String, muted: JSONObject?) {
        store.changeServer(id) { if (muted == null) it.remove("muted") else it.put("muted", muted) }
        send(id, "muted", isSilent(id))
        publish()
    }

    private fun endMutes() = store.servers.filter { it.has("muted") && !isMuted(it.getString("id")) }
        .forEach { setMuted(it.getString("id"), null) }

    fun notify(id: String, message: Letter) {
        if (isMuted(id) || !isNew(id, message)) return

        // the user has to see who speaks, a server can write anything
        notices.message(id, store.server(id)?.text("name"), message, store.server(id)?.text("iconUrl"))
    }

    private val told = LinkedHashSet<String>()

    /** The page tells of some twice, and so does the connection that takes over from it. */
    private fun isNew(id: String, message: Letter): Boolean {
        val number = message.target?.long("messageId") ?: return true

        while (told.size >= 500) told.remove(told.first())

        return told.add("$id/$number")
    }

    /** Pictures of people for notifications, from the server or from what the program of a plugin keeps. */
    private suspend fun pictureOf(from: String, address: String): ByteArray? = withContext(Dispatchers.IO) {
        val server = store.server(from)
            ?: return@withContext programs.ownFile(from, address)?.takeIf { it.length() <= MAX_PICTURE }?.readBytes()

        if (Address.parse(address) != server.getString("url")) return@withContext null

        pictures.get(from, address, isPerson = true) {
            httpOf(server).newBuilder().callTimeout(5, TimeUnit.SECONDS).build()
                .newCall(Request.Builder().url(address).build()).execute().use { response ->
                    if (!response.isSuccessful) return@use null

                    response.body.source().run { if (request(MAX_PICTURE + 1)) null else readByteArray() }
                        ?.let { Pictures.of(response.header("Content-Type").orEmpty().substringBefore(';'), it) }
                }
        }?.content?.use { it.readBytes() }
    }

    /** A button of a notification. Throws when it did not work out. */
    suspend fun answerNotice(notice: JSONObject, text: String?) {
        val target = notice.optJSONObject("target") ?: JSONObject()
        val id = notice.getString("from")
        val kind = if (text != null) "send" else "read"

        if (deltaChat.handles(id)) return deltaChat.answer(id, target, text)

        if (store.server(id) == null) {
            stage.showShell()
            waitForShell()
            askWith { question ->
                stage.emit("notice-action", json("id" to question, "plugin" to id, "kind" to kind, "text" to text, "target" to target))
                id
            }

            return
        }

        val channel = target.long("channelId") ?: throw Exception("no chat")
        val message = text?.let {
            json("channelId" to channel, "content" to Mentions.toHtml(it), "files" to JSONArray()).apply {
                target.long("parentMessageId")?.let { parent -> put("parentMessageId", parent) }
                // among many people it has to be clear what this is about
                if (!target.optBoolean("isDm")) target.long("messageId")?.let { quoted -> put("replyToMessageId", quoted) }
            }
        }
        val link = links[id]

        if (link != null) {
            withTimeoutOrNull(QUESTION) { while (link in links.values && info(id).connection != "connected") delay(100) }

            val answer = CompletableDeferred<String?>()

            if (message != null) link.send(message, answer::complete) else link.markAsRead(channel, answer::complete)

            val (error) = withTimeoutOrNull(QUESTION) { listOf(answer.await()) } ?: throw Exception("the server does not answer")

            if (error != null) throw Exception(error)
            // whoever answers has read it
            if (message != null) link.markAsRead(channel) {}

            return
        }

        askPage(id, kind, json("channelId" to channel, "message" to message), "notice-action")
    }

    fun openMessage(id: String, target: JSONObject?) {
        val person = target?.takeIf { it.optBoolean("isDm") }?.long("channelId")?.let { channel ->
            directMessages[id]?.list("conversations")?.objects()?.firstOrNull { it.long("channelId") == channel }?.long("userId")
        }

        scope.launch {
            if (person != null) {
                showScreen("messages")
                waitForShell()
                stage.emit("open-chat", json("serverId" to id, "userId" to person))

                return@launch
            }

            select(id)
            withTimeoutOrNull(PAGE) { while (info(id).connection != "connected" || id !in stage.loaded) delay(100) } ?: return@launch
            if (target != null) send(id, "notification-click", target)
        }
    }

    fun openPluginMessage(plugin: String, target: Any?) = scope.launch {
        showScreen("messages")
        waitForShell()
        stage.emit("plugin-open", json("plugin" to plugin, "target" to target))
    }

    private suspend fun waitForShell() {
        withTimeoutOrNull(PAGE) { while (!isShellReady) delay(100) }
    }

    /** Fills in the add screen. Adding stays a tap, any web page can open such a link. */
    fun suggest(address: String) {
        suggested = address
        scope.launch {
            showScreen("add-server")
            stage.emit("suggest-server", address)
        }
    }

    // links and files

    /** Only while it is on screen, and not in a burst. */
    fun openFromPage(id: String, url: Uri) {
        val now = System.currentTimeMillis()

        if (openServer != id || now - openedAt < 1000) return

        openedAt = now
        openInBrowser(url)
    }

    fun openInBrowser(url: Uri) {
        if (url.scheme?.lowercase() !in listOf("http", "https", "mailto", "tel")) return

        runCatching { stage.activity?.startActivity(browse(url)) }
    }

    fun download(id: String, url: String, disposition: String?, type: String?) {
        val server = store.server(id) ?: return
        val uri = Uri.parse(url)

        if (uri.scheme !in listOf("http", "https") || openServer != id || !downloads.mayBegin(id)) return

        proxyOf(server)?.let { relay.follow(uri.host.orEmpty(), it) }
        scope.launch {
            // of a chat, page-menu.js makes both of a tap and of "Download" in its menu
            val isOfChat = Address.origin(url) == server.text("url") && uri.path?.startsWith("/public/") == true

            if (isOfChat && !downloads.wasAsked()) {
                downloads.tap(httpOf(server), id, url)
            } else {
                downloads.load(httpOf(server), id, url, disposition, type)
            }
        }
    }

    fun chooseFiles(params: WebChromeClient.FileChooserParams, done: ValueCallback<Array<Uri>>): Boolean {
        val activity = stage.activity ?: return false

        activity.chooseFiles(params, done)

        return true
    }

    fun askForDevices(wantsCamera: Boolean, answer: (hasAudio: Boolean, hasVideo: Boolean) -> Unit) {
        val activity = stage.activity
        val done = { hasAudio: Boolean, hasVideo: Boolean ->
            answer(hasAudio, hasVideo)
            // the service may use the microphone from now on
            publish()
        }

        if (activity != null) activity.askForDevices(wantsCamera, done) else done(MainActivity.hasMicrophone(app), MainActivity.hasCamera(app))
    }

    private companion object {
        const val MAX_INFO = 256L * 1024
        const val MAX_PICTURE = 4L * 1024 * 1024
        /** How long the pages stay when the app was put away. */
        const val PATIENCE = 10 * 60_000L
        const val TAKE_OVER = 25_000L
        const val PAGE = 60_000L
        const val QUESTION = 15_000L
        const val LEAVE = 500L
    }
}
