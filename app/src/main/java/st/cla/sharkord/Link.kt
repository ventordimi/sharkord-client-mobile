package st.cla.sharkord

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** What the page of a server last said about its login and its notifications. */
data class Session(
    val token: String,
    val notifiesAll: Boolean = true,
    val onlyMentions: Boolean = false,
    val notifiesDirect: Boolean = true,
    val notifiesReplies: Boolean = true,
    val mutedChannels: Set<Long> = emptySet(),
    /** The user wants to stay signed in. */
    val isKept: Boolean = false
)

/**
 * A connection to a server without its page: it counts what is unread, knows the
 * conversations and tells of new messages. A page takes a hundred megabytes, this almost
 * nothing. The calls are those of the client, tRPC over a WebSocket.
 *
 * Everything in it happens on `thread`.
 */
class Link(
    private val http: OkHttpClient,
    private val url: String,
    private val session: Session,
    private val locale: String,
    private val thread: ScheduledExecutorService,
    private val events: Events
) {
    interface Events {
        /** `connecting`, `connected`, `disconnected` or `signed-out` as the client names them. */
        fun onConnection(state: String)
        /** The server does not take this login, for good. */
        fun onRefused(reason: String)
        fun onUnread(count: Int, isMentioned: Boolean)
        fun onDirectMessages(value: JSONObject)
        fun onMessage(message: Letter)
        /** Read here or on another device. */
        fun onRead(channelId: Long)
    }

    private class Channel(val name: String, val isDirect: Boolean)

    private var socket: WebSocket? = null
    private var isOver = false
    private var tries = 0
    private var retry: ScheduledFuture<*>? = null
    private var check: ScheduledFuture<*>? = null
    private var lastId = 0
    private var heardAt = 0L
    private val waiting = HashMap<Int, (Any?, JSONObject?) -> Unit>()
    private val listeners = HashMap<Int, (Any?) -> Unit>()

    private var ownId = 0L
    private var ownRoles = emptySet<Long>()
    private var hasDirectMessages = true
    private val users = LinkedHashMap<Long, JSONObject>()
    private val channels = HashMap<Long, Channel>()
    private val unread = HashMap<Long, Int>()
    private val mentioned = HashSet<Long>()
    private val conversations = LinkedHashMap<Long, JSONObject>()
    private val emojis = ConcurrentHashMap<String, String>()
    private val followed = HashSet<Long>()

    fun start() = run { connect() }

    fun stop() = run {
        isOver = true
        retry?.cancel(false)
        check?.cancel(false)
        socket?.close(1000, null)
        socket = null
        waiting.clear()
        listeners.clear()
    }

    /** The network is back or another one, nothing is won by waiting. */
    fun hurry() = run {
        if (isOver) return@run

        tries = 0

        if (socket == null) {
            retry?.cancel(false)
            connect()
        } else {
            // the old network may be gone without a word
            socket?.send("PING")
            check?.cancel(false)

            val sentAt = System.nanoTime()

            check = thread.schedule({ if (!isOver && heardAt < sentAt) lose() }, 8, TimeUnit.SECONDS)
        }
    }

    /** Everyone but the user, as the page answers it. */
    fun people(answer: (JSONArray) -> Unit) = run {
        answer(users.values.filter { it.long("id") != ownId && !it.optBoolean("banned") }.map(::toPerson).toJson())
    }

    fun closeConversation(channelId: Long, answer: (String?) -> Unit) = run {
        ask("mutation", "dms.close", json("channelId" to channelId)) { _, error -> answer(error?.text("message")) }
    }

    fun send(message: JSONObject, answer: (String?) -> Unit) = change("messages.send", message, answer)

    fun markAsRead(channelId: Long, answer: (String?) -> Unit) = change("channels.markAsRead", json("channelId" to channelId), answer)

    private fun change(path: String, input: JSONObject, answer: (String?) -> Unit) = run {
        ask("mutation", path, input) { _, error -> answer(error?.let { it.text("message") ?: "the server refused" }) }
    }

    private fun run(task: () -> Unit) {
        if (!thread.isShutdown) thread.execute { runCatching(task) }
    }

    private fun connect() {
        if (isOver) return

        events.onConnection("connecting")
        waiting.clear()
        listeners.clear()

        val request = Request.Builder().url("$url/?connectionParams=1").header("Origin", url).build()

        socket = http.newWebSocket(request, object : WebSocketListener() {
            private fun own(webSocket: WebSocket, task: () -> Unit) = run { if (webSocket === socket) task() }

            override fun onOpen(webSocket: WebSocket, response: Response) = own(webSocket) {
                heardAt = System.nanoTime()
                webSocket.send(json("method" to "connectionParams", "data" to json("token" to session.token)).toString())
                join()
            }

            override fun onMessage(webSocket: WebSocket, text: String) = own(webSocket) {
                heardAt = System.nanoTime()

                when (text) {
                    "PING" -> webSocket.send("PONG")
                    "PONG" -> {}
                    else -> receive(text)
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = own(webSocket) {
                webSocket.close(1000, null)

                if (code == KICKED || code == BANNED) giveUp("closed with $code") else lose()
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = own(webSocket) { lose() }
        })
    }

    private fun giveUp(reason: String) {
        isOver = true
        socket?.cancel()
        socket = null
        events.onConnection("signed-out")
        events.onRefused(reason)
    }

    private fun lose() {
        socket?.cancel()
        socket = null

        if (isOver) return

        events.onConnection("disconnected")

        val delay = DELAYS[minOf(tries, DELAYS.lastIndex)]

        tries += 1
        retry = thread.schedule({ runCatching { connect() } }, delay, TimeUnit.SECONDS)
    }

    private fun send(method: String, path: String, input: JSONObject?): Int {
        lastId += 1
        socket?.send(
            json(
                "id" to lastId,
                "jsonrpc" to "2.0",
                "method" to method,
                "params" to JSONObject().put("path", path).apply { if (input != null) put("input", input) }
            ).toString()
        )

        return lastId
    }

    private fun ask(method: String, path: String, input: JSONObject? = null, answer: (Any?, JSONObject?) -> Unit) {
        waiting[send(method, path, input)] = answer
    }

    private fun listen(path: String, listener: (Any?) -> Unit) {
        listeners[send("subscription", path, null)] = listener
    }

    private fun receive(text: String) {
        val messages = if (text.startsWith("[")) JSONArray(text).objects() else listOf(JSONObject(text))

        for (message in messages) {
            val id = message.optInt("id")
            val error = message.optJSONObject("error")
            val result = message.optJSONObject("result")

            if (error == null && result?.text("type") == "data" && listeners.containsKey(id)) {
                listeners[id]?.invoke(result.opt("data"))
            } else {
                // a server that does not know a subscription says so, the rest goes on without it
                if (error != null) listeners.remove(id)
                waiting.remove(id)?.invoke(result?.opt("data"), error)
            }

            // it does not know this login, and answers everything like this
            if (error?.optJSONObject("data")?.text("code") == "UNAUTHORIZED") {
                giveUp("${error.text("message")}")

                return
            }
        }
    }

    private fun join() = ask("query", "others.handshake") { handshake, error ->
        val data = handshake as? JSONObject

        when {
            error != null || data == null -> lose()
            // only the page can ask for the password of the server
            data.optBoolean("hasPassword") -> giveUp(PASSWORD)
            else -> ask(
                "query",
                "others.joinServer",
                json("handshakeHash" to data.text("handshakeHash"), "locale" to locale)
            ) { joined, refusal ->
                if (joined is JSONObject) enter(joined) else if (refusal?.optJSONObject("data")?.text("code") == "FORBIDDEN") giveUp("${refusal.text("message")}") else lose()
            }
        }
    }

    private fun enter(joined: JSONObject) {
        tries = 0
        ownId = joined.long("ownUserId") ?: 0
        hasDirectMessages = joined.optJSONObject("publicSettings")?.optBoolean("directMessagesEnabled", true) ?: true
        users.clear()
        joined.list("users").objects().forEach { user -> user.long("id")?.let { users[it] = user } }
        ownRoles = users[ownId]?.list("roleIds")?.longs()?.toSet().orEmpty()
        channels.clear()
        joined.list("channels").objects().forEach(::keepChannel)
        unread.clear()
        joined.optJSONObject("readStates")?.let { states ->
            for (id in states.keys()) id.toLongOrNull()?.let { unread[it] = states.optInt(id) }
        }
        mentioned.retainAll { (unread[it] ?: 0) > 0 }
        emojis.clear()
        joined.list("emojis").objects().forEach { emoji ->
            val name = emoji.text("name")
            val address = fileUrl(emoji.optJSONObject("file"))

            if (name != null && address != null) emojis[name] = address
        }
        conversations.clear()
        joined.list("directMessages").objects().forEach(::keepConversation)
        followed.clear()
        joined.optJSONObject("followedThreads")?.keys()?.forEach { id -> id.toLongOrNull()?.let(followed::add) }

        listen("messages.onNew") { (it as? JSONObject)?.let(::take) }
        listen("channels.onReadStateUpdate", ::count)
        listen("channels.onReadStateDelta", ::count)
        listen("channels.onCreate") { (it as? JSONObject)?.let(::keepChannel) }
        listen("channels.onUpdate") { (it as? JSONObject)?.let(::keepChannel) }
        listen("dms.onConversationUpdate") {
            (it as? JSONObject)?.let(::keepConversation)
            tellConversations()
        }
        listen("users.onJoin", ::keepUser)
        listen("users.onUpdate", ::keepUser)
        listen("users.onCreate", ::keepUser)
        listen("users.onLeave") { id ->
            (id as? Number)?.let { users[it.toLong()]?.put("status", "offline") }
            tellConversations()
        }
        events.onConnection("connected")
        tellUnread()
        tellConversations()
    }

    private fun keepUser(value: Any?) {
        val user = value as? JSONObject ?: return
        val id = user.long("id") ?: return
        val known = users.getOrPut(id) { JSONObject() }

        for (name in user.keys()) known.put(name, user.get(name))
        if (id == ownId) ownRoles = known.list("roleIds").longs().toSet()

        tellConversations()
    }

    private fun keepChannel(channel: JSONObject) {
        val id = channel.long("id") ?: return

        channels[id] = Channel(channel.text("name").orEmpty(), channel.optBoolean("isDm"))
    }

    private fun keepConversation(conversation: JSONObject) {
        conversation.long("channelId")?.let { conversations[it] = conversation }
    }

    private fun count(value: Any?) {
        val change = value as? JSONObject ?: return
        val id = change.long("channelId") ?: return

        unread[id] = maxOf(0, change.long("count")?.toInt() ?: ((unread[id] ?: 0) + change.optInt("delta")))
        if (unread[id] == 0) {
            mentioned.remove(id)
            events.onRead(id)
        }

        tellUnread()

        if (channels[id]?.isDirect != false) tellConversations()
    }

    /** The rules of the client, `addMessages` in features/server/messages/actions.ts. */
    private fun take(message: JSONObject) {
        val channelId = message.long("channelId") ?: return
        val author = message.long("userId")
        val channel = channels[channelId]

        if (author == ownId) return

        conversations[channelId]?.let {
            it.put("lastMessageAt", message.opt("createdAt"))
            tellConversations()
        }

        if (channelId in session.mutedChannels) return

        val content = message.text("content").orEmpty()
        val isMentioned = Mentions.has(content, ownId, ownRoles)
        val parent = message.long("parentMessageId")

        if (isMentioned && parent == null) {
            mentioned.add(channelId)
            tellUnread()
        }

        if (parent != null && !isMentioned && parent !in followed) return

        val isDirect = channel?.isDirect == true || channelId in conversations
        val isReply = message.optJSONObject("replyTo")?.long("userId") == ownId
        val isWanted = when {
            // whatever the settings of the server say
            isDirect || isMentioned -> true
            session.onlyMentions -> false
            session.notifiesAll -> true
            else -> session.notifiesReplies && isReply
        }

        if (!isWanted) return

        val user = author?.let(users::get) ?: return
        val name = user.text("name") ?: return

        events.onMessage(
            Letter(
                chat = "$channelId",
                place = if (isDirect) null else "#${channel?.name.orEmpty()}",
                sender = name,
                senderId = "$author",
                picture = fileUrl(user.optJSONObject("avatar")),
                text = Mentions.toPlainText(content),
                target = json(
                    "type" to "message",
                    "channelId" to channelId,
                    "messageId" to message.long("id"),
                    "isDm" to isDirect
                ).apply { if (parent != null) put("parentMessageId", parent) },
                hasButtons = true
            )
        )
    }

    private fun tellUnread() {
        val counted = unread.filterKeys { it !in session.mutedChannels && it in channels }

        events.onUnread(counted.values.sum(), mentioned.any { (counted[it] ?: 0) > 0 } ||
            conversations.keys.any { (counted[it] ?: 0) > 0 })
    }

    private fun fileUrl(file: JSONObject?): String? {
        val name = file?.text("name") ?: return null
        val query = listOfNotNull(
            file.text("_accessToken")?.let { "accessToken=${encode(it)}" },
            file.opt("_accessTokenExpiresAt")?.takeIf { it is Number || it is String }?.let { "expires=${encode("$it")}" }
        )

        return "$url/public/${encode(name)}" + if (query.isEmpty()) "" else query.joinToString("&", "?")
    }

    private fun encode(text: String) = URLEncoder.encode(text, "UTF-8").replace("+", "%20")

    private fun toPerson(user: JSONObject): JSONObject {
        val name = user.text("name").orEmpty()
        val found = JSONObject()

        for (match in SHORTCODE.findAll(name)) {
            emojis[match.groupValues[1]]?.let { found.put(match.groupValues[1], it) }
        }

        return json(
            "userId" to user.long("id"),
            "name" to name,
            "emojis" to found,
            "avatarUrl" to fileUrl(user.optJSONObject("avatar")),
            "isOnline" to (user.text("status") ?: "offline").let { it != "offline" }
        )
    }

    /** What `summarize` in direct-messages.js makes of the client's store. */
    private fun tellConversations() {
        val shown = conversations.values.mapNotNull { conversation ->
            val user = conversation.long("userId")?.let(users::get) ?: return@mapNotNull null
            val channelId = conversation.long("channelId") ?: return@mapNotNull null
            val last = conversation.long("lastMessageAt") ?: 0
            val closed = conversation.long("closedAt")

            if (closed != null && last <= closed) return@mapNotNull null

            toPerson(user)
                .put("channelId", channelId)
                .put("lastMessageAt", last)
                .put("unread", unread[channelId] ?: 0)
        }

        events.onDirectMessages(
            json(
                "isConnected" to true,
                "isEnabled" to hasDirectMessages,
                "ownUserId" to ownId,
                "conversations" to shown.toJson()
            )
        )
    }

    companion object {
        const val PASSWORD = "the server has a password"
        private const val KICKED = 4000
        private const val BANNED = 4001
        // it takes a few logins a minute
        private val DELAYS = longArrayOf(1, 3, 10, 20, 40, 60, 120)
        private val SHORTCODE = Regex(":([\\w+-]+):")
    }
}

/** What is in the HTML of a message, as `helpers` of `@sharkord/shared` read it. */
object Mentions {
    /** Typed text as the client would send it, a paragraph for each line. */
    fun toHtml(text: String) = text.trim().lines().joinToString("") {
        "<p>${it.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")}</p>"
    }

    private val SPAN = Regex("<span\\b[^>]*>")
    private val TYPE = Regex("\\bdata-type=\"([^\"]*)\"")
    private val USER = Regex("\\bdata-user-id=\"(\\d+)\"")
    private val ROLE = Regex("\\bdata-role-id=\"(\\d+)\"")
    private val BLOCK_END = Regex("<br\\b[^<>]*>|</(p|li|blockquote|pre|h[1-6]|div)>", RegexOption.IGNORE_CASE)
    private val EMOJI_PICTURE = Regex("<img\\b[^<>]*\\balt=\"([^\"]*)\"[^<>]*>")
    private val ENTITY = Regex("&(#x?[0-9a-fA-F]+|[a-z]+);")
    private val NAMED = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ")

    fun has(content: String, userId: Long, roles: Set<Long>) = SPAN.findAll(content).any { (tag) ->
        when (TYPE.find(tag)?.groupValues?.get(1)) {
            "mention" -> USER.find(tag)?.groupValues?.get(1)?.toLongOrNull() == userId
            "role-mention" -> ROLE.find(tag)?.groupValues?.get(1)?.toLongOrNull() in roles
            else -> false
        }
    }

    private operator fun MatchResult.component1() = value

    fun toPlainText(content: String) = content
        .replace(EMOJI_PICTURE, "$1")
        .replace(BLOCK_END, "\n")
        .replace(Regex("<[^<>]*>"), "")
        .replace(ENTITY) { match ->
            val name = match.groupValues[1]

            NAMED[name] ?: runCatching {
                String(Character.toChars(if (name.startsWith("#x")) name.drop(2).toInt(16) else name.drop(1).toInt()))
            }.getOrDefault(match.value)
        }
        .replace(Regex("[^\\S\\n]+"), " ")
        .replace(Regex(" ?\\n[ \\n]*"), "\n")
        .trim()
}
