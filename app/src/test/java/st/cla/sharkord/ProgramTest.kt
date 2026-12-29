package st.cla.sharkord

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** With the core of Delta Chat for this computer, `DELTA_CORE`, in the place of that for a phone. */
class ProgramTest {
    @Test
    fun speaksWithTheCoreOfDeltaChat() = runBlocking {
        val path = System.getenv("DELTA_CORE")

        assumeTrue(path != null)

        val folder = kotlin.io.path.createTempDirectory("sharkord").toFile()
        val plugin = File(folder, "plugins/delta-chat").apply { File(this, "bin").mkdirs() }

        File(path!!).copyTo(File(plugin, "bin/core")).setExecutable(true)
        File(plugin, "manifest.json").writeText(
            """{"id":"delta-chat","name":"D","app":{"program":{"name":"core","dataVariable":"DC_ACCOUNTS_PATH","events":"get_next_event_batch"}}}"""
        )

        val store = Store(File(folder, "servers.json"))
        val events = LinkedBlockingQueue<Pair<String, JSONObject>>()
        val plugins = Plugins(File(folder, "plugins"), folder, OkHttpClient(), store)
        val programs = Programs(folder, folder, plugins, CoroutineScope(Dispatchers.IO), emptyList()) { name, payload ->
            events.put(name to payload)
        }

        // not before it is enabled
        assertTrue(runCatching { programs.call("delta-chat", "get_system_info", JSONArray()) }.isFailure)
        plugins.setEnabled("delta-chat", true)

        val info = programs.call("delta-chat", "get_system_info", JSONArray()) as JSONObject
        val account = programs.call("delta-chat", "add_account", JSONArray()) as Number

        println("core ${info.getString("deltachat_core_version")}, account $account")

        val (name, payload) = events.poll(10, TimeUnit.SECONDS)!!

        assertEquals("plugin-events", name)
        assertTrue(payload.getJSONArray("events").length() > 0)
        assertTrue(runCatching { programs.call("delta-chat", "no_such_method", JSONArray()) }.exceptionOrNull()!!.message!!.isNotEmpty())

        val part = File(folder, "part").apply { writeText("ab") }

        programs.takePart("delta-chat", "a-1", "%D1%84.txt", part, isFirst = true)
        assertEquals("abab", File(programs.takePart("delta-chat", "a-1", "%D1%84.txt", part, isFirst = false)).readText())
        assertNull(programs.ownFile("delta-chat", File(folder, "servers.json").path))

        programs.end("delta-chat")
        while (events.poll(10, TimeUnit.SECONDS)!!.first != "plugin-ended") { /* what was left */ }
        folder.deleteRecursively()
        Unit
    }
}
