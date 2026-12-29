package st.cla.sharkord

import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * What Delta Chat needs while nobody looks. The plugin lives in a webview, and Android stops or
 * ends those in the background, so its messages were only told of once the app was opened. As in
 * Delta Chat for Android this part has no screen: it starts the core of the plugin, hears its
 * events, shows and takes back the notifications, and answers from them.
 */
class DeltaChat(
    private val folder: File,
    private val scope: CoroutineScope,
    private val app: App,
    private val say: (russian: String, english: String) -> String
) {
    interface App {
        suspend fun call(plugin: String, method: String, params: JSONArray): Any?
        /** The enabled plugins that bring this core along. */
        fun plugins(): List<String>
        fun show(plugin: String, account: String, letter: Letter, groupPicture: String?)
        fun clear(plugin: String, chat: String)
        fun isLookedAt(account: Long, chat: Long): Boolean
        /** Someone calls, the plugin has to be there to take it. */
        fun needsScreen()
        /** Events the plugin was too late for. */
        fun repeat(plugin: String, events: JSONArray)
    }

    /** One after the other, a short message must not overtake one with a picture. */
    private val order = Mutex()
    private val restarts = HashMap<String, Int>()
    private val withScreen = HashSet<String>()
    /** Calls that ring, by plugin. */
    private val ringing = HashMap<String, ArrayList<JSONObject>>()

    private suspend fun ask(plugin: String, method: String, vararg params: Any?) =
        app.call(plugin, method, JSONArray().apply { params.forEach { put(it ?: JSONObject.NULL) } })

    private fun texts(plugin: String) = File(folder, "$plugin-texts.json")

    fun handles(plugin: String) = plugin in app.plugins()

    /** Also when it runs already, the core does nothing twice. */
    fun start() = app.plugins().forEach { plugin ->
        scope.launch {
            runCatching {
                // the words in its summaries, as the plugin last gave them
                texts(plugin).takeIf { it.exists() }?.let {
                    runCatching { app.call(plugin, "set_stock_strings", JSONArray(it.readText())) }
                }
                ask(plugin, "start_io_for_all_accounts")
            }.onFailure { Log.w(TAG, "$plugin does not start: ${it.message}") }
        }
    }

    /** The network is back or another one, or the phone woke up. */
    fun hurry() = app.plugins().forEach { plugin ->
        scope.launch { runCatching { ask(plugin, "maybe_network") } }
    }

    /** Before a call of the plugin goes to the core. */
    fun onAsked(plugin: String, method: String, params: Any?) {
        if (method == "set_stock_strings" && params is JSONArray) {
            runCatching {
                folder.mkdirs()
                texts(plugin).writeText(params.toString())
            }
        }

        // it listens by now
        if (method == "start_io_for_all_accounts" && withScreen.add(plugin)) {
            ringing[plugin]?.takeIf { it.isNotEmpty() }?.let { app.repeat(plugin, it.toJson()) }
        }
    }

    fun onScreensGone() = withScreen.clear()

    fun onEnded(plugin: String) {
        if (!handles(plugin)) return

        val tries = (restarts[plugin] ?: 0) + 1

        restarts[plugin] = tries
        ringing.remove(plugin)
        scope.launch {
            delay(minOf(60, 1 shl minOf(tries, 6)) * 1000L)
            if (handles(plugin)) start()
        }
    }

    fun onEvents(plugin: String, events: JSONArray) {
        if (!handles(plugin)) return

        for (entry in events.objects()) {
            val account = entry.long("contextId") ?: continue
            val event = entry.optJSONObject("event") ?: continue

            when (event.text("kind")) {
                "IncomingMsg" -> tell(plugin) { message(plugin, account, event.getLong("chatId"), event.getLong("msgId")) }
                "IncomingReaction" -> tell(plugin) {
                    reaction(plugin, account, event.getLong("chatId"), event.getLong("msgId"), event.getLong("contactId"), event.getString("reaction"))
                }
                // also when it was read on another device
                "MsgsNoticed" -> app.clear(plugin, "$account.${event.getLong("chatId")}")
                "IncomingCall" -> {
                    ringing.getOrPut(plugin, ::ArrayList).add(entry)
                    app.needsScreen()
                    tell(plugin) { call(plugin, account, event) }
                }
                "CallEnded", "IncomingCallAccepted" -> ringing[plugin]?.removeAll {
                    it.long("contextId") == account && it.getJSONObject("event").long("msg_id") == event.long("msg_id")
                }
            }
        }
    }

    private fun tell(plugin: String, task: suspend () -> Unit) {
        scope.launch {
            order.withLock {
                runCatching { task() }.onFailure { Log.w(TAG, "no notification of $plugin: ${it.message}") }
            }
        }
    }

    private class Chat(val name: String, val isGroup: Boolean, val account: String)

    private suspend fun isQuiet(plugin: String, account: Long, chat: Long) =
        app.isLookedAt(account, chat) || ask(plugin, "is_chat_muted", account, chat) == true

    private suspend fun chat(plugin: String, account: Long, id: Long): Chat {
        val info = ask(plugin, "get_basic_chat_info", account, id) as JSONObject
        val all = (ask(plugin, "get_all_accounts") as JSONArray).objects().filter { it.text("kind") == "Configured" }
        val own = all.firstOrNull { it.long("id") == account }?.let { it.text("displayName") ?: it.text("addr") }

        return Chat(
            info.text("name").orEmpty(),
            info.text("chatType") != "Single",
            if (all.size > 1 && own != null) "Delta Chat · $own" else "Delta Chat"
        )
    }

    private fun letter(account: Long, chatId: Long, chat: Chat, message: Long, sender: JSONObject, text: String, name: String? = null) = Letter(
        chat = "$account.$chatId",
        place = chat.name.takeIf { chat.isGroup },
        sender = name ?: sender.text("displayName").orEmpty(),
        senderId = "$account-${sender.long("id")}-${name.orEmpty()}",
        picture = sender.text("profileImage"),
        text = text,
        target = json("serverId" to "delta:$account", "userId" to chatId, "msgId" to message, "isGroup" to chat.isGroup),
        hasButtons = true
    )

    private suspend fun message(plugin: String, account: Long, chatId: Long, id: Long) {
        // some come without one to show, such as those for the core itself
        if (id == 0L || isQuiet(plugin, account, chatId)) return

        val info = ask(plugin, "get_message_notification_info", account, id) as JSONObject
        val message = ask(plugin, "get_message", account, id) as JSONObject
        val chat = chat(plugin, account, chatId)

        app.show(
            plugin, chat.account,
            letter(account, chatId, chat, id, message.getJSONObject("sender"), info.text("summaryText").orEmpty(), message.text("overrideSenderName")),
            info.text("chatProfileImage")
        )
    }

    private suspend fun reaction(plugin: String, account: Long, chatId: Long, id: Long, contact: Long, reaction: String) {
        if (isQuiet(plugin, account, chatId)) return

        val sender = ask(plugin, "get_contact", account, contact) as JSONObject
        val own = (ask(plugin, "get_message", account, id) as JSONObject).text("text").orEmpty().take(100)
        val chat = chat(plugin, account, chatId)
        val text = if (own.isEmpty()) reaction else say("$reaction на «$own»", "$reaction to “$own”")

        app.show(plugin, chat.account, letter(account, chatId, chat, id, sender, text), null)
    }

    private suspend fun call(plugin: String, account: Long, event: JSONObject) {
        val chatId = event.getLong("chat_id")
        val id = event.getLong("msg_id")
        val sender = (ask(plugin, "get_message", account, id) as JSONObject).getJSONObject("sender")
        val text = if (event.optBoolean("has_video")) say("📹 Входящий видеозвонок", "📹 Incoming video call") else say("📞 Входящий звонок", "📞 Incoming call")

        app.show(plugin, "Delta Chat", letter(account, chatId, chat(plugin, account, chatId), id, sender, text), null)
    }

    /** A button of a notification, `text` is null for the one that only marks as read. */
    suspend fun answer(plugin: String, target: JSONObject, text: String?) {
        val account = target.text("serverId")?.removePrefix("delta:")?.toLongOrNull() ?: throw Exception("no account")
        val chat = target.getLong("userId")
        val message = target.long("msgId")

        if (text != null) {
            val quoted = message.takeIf { target.optBoolean("isGroup") }
            val fields = listOf("html", "viewtype", "file", "filename", "location", "overrideSenderName", "quotedText")
            val draft = json("text" to text, "quotedMessageId" to (quoted ?: JSONObject.NULL))

            fields.forEach { draft.put(it, JSONObject.NULL) }
            ask(plugin, "send_msg", account, chat, draft)
        }

        ask(plugin, "marknoticed_chat", account, chat)
        // whoever wrote it sees that
        if (message != null) ask(plugin, "markseen_msgs", account, JSONArray().put(message))
    }

    companion object {
        private const val TAG = "Sharkord"
        const val PROGRAM = "deltachat-rpc-server"
    }
}
