package st.cla.sharkord

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Two accounts that write to each other, with `DELTA_CORE` as in ProgramTest. `DELTA_ACCOUNTS`
 * is a copy of their folder, `DELTA_CHAT` the chat of the second one with the first.
 */
class DeltaChatTest {
    @Test
    fun tellsOfMessagesWithoutItsScreens() = runBlocking {
        val path = System.getenv("DELTA_CORE")
        val accounts = System.getenv("DELTA_ACCOUNTS")

        assumeTrue(path != null && accounts != null)

        val folder = kotlin.io.path.createTempDirectory("sharkord").toFile()
        val plugin = File(folder, "plugins/delta-chat").apply { File(this, "bin").mkdirs() }

        File(path!!).copyTo(File(plugin, "bin/${DeltaChat.PROGRAM}")).setExecutable(true)
        File(accounts!!).copyRecursively(File(folder, "plugin-data/delta-chat/accounts"))
        File(plugin, "manifest.json").writeText(
            """{"id":"delta-chat","name":"D","app":{"program":{"name":"${DeltaChat.PROGRAM}","dataVariable":"DC_ACCOUNTS_PATH","events":"get_next_event_batch"}}}"""
        )

        val scope = CoroutineScope(Dispatchers.IO)
        val plugins = Plugins(File(folder, "plugins"), folder, OkHttpClient(), Store(File(folder, "servers.json")))
        val shown = LinkedBlockingQueue<Letter>()
        val cleared = LinkedBlockingQueue<String>()
        lateinit var chat: DeltaChat
        val programs = Programs(folder, folder, plugins, scope, emptyList()) { name, payload ->
            if (name == "plugin-events") chat.onEvents("delta-chat", payload.getJSONArray("events"))
            if (name == "plugin-ended") chat.onEnded("delta-chat")
        }

        plugins.setEnabled("delta-chat", true)
        chat = DeltaChat(folder, scope, object : DeltaChat.App {
            override suspend fun call(plugin: String, method: String, params: JSONArray) = programs.call(plugin, method, params)
            override fun plugins() = plugins.withProgram(DeltaChat.PROGRAM)
            override fun show(plugin: String, account: String, letter: Letter, groupPicture: String?) = shown.put(letter)
            override fun clear(plugin: String, chat: String) = cleared.put(chat)
            override fun isLookedAt(account: Long, chat: Long) = false
            override fun needsScreen() {}
            override fun repeat(plugin: String, events: JSONArray) {}
        }) { _, english -> english }
        chat.start()

        suspend fun ask(method: String, vararg params: Any) = programs.call("delta-chat", method, JSONArray(params.toList()))

        val ids = (ask("get_all_account_ids") as JSONArray).longs()
        val (me, bob) = ids

        suspend fun chats(account: Long): List<JSONObject> {
            val entries = programs.call("delta-chat", "get_chatlist_entries", JSONArray().put(account).put(JSONObject.NULL).put(JSONObject.NULL).put(JSONObject.NULL)) as JSONArray
            val items = ask("get_chatlist_items_by_entries", account, entries) as JSONObject

            return items.keys().asSequence().map { items.getJSONObject(it) }.toList()
        }

        val toMe = chats(bob).first { it.text("chatType") == "Single" && it.text("name").orEmpty().startsWith("me") }.getLong("id")

        ask("misc_send_text_message", bob, toMe, "are you there?")

        val letter = generateSequence { shown.poll(60, TimeUnit.SECONDS) }.first { it.chat!!.startsWith("$me.") }

        println("${letter.sender}: ${letter.text}, ${letter.target}")
        assertEquals("are you there?", letter.text)
        assertEquals("bob", letter.sender)
        assertTrue(letter.place == null && letter.hasButtons)

        chat.answer("delta-chat", letter.target!!, "yes")
        assertEquals(letter.chat, cleared.poll(30, TimeUnit.SECONDS))

        val back = generateSequence { shown.poll(60, TimeUnit.SECONDS) }.first { it.chat!!.startsWith("$bob.") }

        assertEquals("yes", back.text)
        assertEquals(0, chats(me).first { "$me.${it.getLong("id")}" == letter.chat }.getInt("freshMessageCounter"))

        // it breaks down and comes back by itself
        ProcessBuilder("pkill", "-9", "-f", File(plugin, "bin").path).start().waitFor()
        Thread.sleep(6_000)
        ask("misc_send_text_message", bob, toMe, "still there?")
        assertEquals("still there?", generateSequence { shown.poll(60, TimeUnit.SECONDS) }.first { it.chat!!.startsWith("$me.") }.text)

        plugins.setEnabled("delta-chat", false)
        programs.end("delta-chat")
        folder.deleteRecursively()
        Unit
    }
}
