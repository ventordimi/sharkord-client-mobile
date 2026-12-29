package st.cla.sharkord

import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** The server list and the settings, one JSON file with the names the desktop client has. */
class Store(private val file: File) {
    val saved: JSONObject = load()

    val servers: List<JSONObject> get() = saved.list("servers").objects()
    val settings: JSONObject get() = saved.getJSONObject("settings")
    val shared: JSONObject get() = saved.getJSONObject("shared")
    val theme: JSONObject get() = saved.getJSONObject("theme")
    val plugins: List<String> get() = saved.list("plugins").strings()

    var selectedId: String?
        get() = saved.text("selectedId")
        set(id) = update { it.put("selectedId", id ?: JSONObject.NULL) }

    val connectsAll: Boolean get() = settings.optBoolean("connectAll", true)
    val startsWithPhone: Boolean get() = saved.optBoolean("startsWithPhone", true)

    fun server(id: String?) = servers.firstOrNull { it.text("id") == id }

    private fun load(): JSONObject {
        val found = runCatching { JSONObject(file.readText()) }.getOrElse {
            if (file.exists()) {
                Log.e(TAG, "the server list is unreadable, a copy is kept")
                runCatching { file.copyTo(File(file.path + ".broken"), overwrite = true) }
            }

            JSONObject()
        }

        fun fill(name: String, value: Any) {
            if (found.opt(name)?.javaClass != value.javaClass) found.put(name, value)
        }

        fill("servers", JSONArray())
        fill("settings", json("connectAll" to true, "language" to null))
        fill("shared", JSONObject())
        fill("theme", json("colors" to "", "motion" to "", "animatesPopups" to false))
        fill("links", JSONArray())
        fill("plugins", JSONArray())

        return found
    }

    /** Replaces the file in one step, a crash never leaves half of it. */
    fun <R> update(change: (JSONObject) -> R): R {
        val before = saved.toString()
        val result = change(saved)
        val after = saved.toString()

        if (after != before) {
            runCatching {
                val new = File(file.path + ".new")

                new.writeText(after)
                check(new.renameTo(file))
            }.onFailure { Log.e(TAG, "could not save the server list", it) }
        }

        return result
    }

    fun changeServer(id: String, change: (JSONObject) -> Unit) = update { server(id)?.let(change) }

    /** False when the server is in the list already. */
    fun add(server: JSONObject): Boolean {
        if (servers.any { it.text("id").equals(server.text("id"), ignoreCase = true) }) return false

        update { it.list("servers").put(server) }

        return true
    }

    /** People on it are gone too. An account of a plugin has a colon in its id. */
    fun remove(id: String) = update { all ->
        val left = servers.filter { it.text("id") != id }
        val links = all.list("links").objects().mapNotNull { link ->
            val members = link.list("members").objects().filter { member ->
                val server = member.text("serverId").orEmpty()

                ':' in server || left.any { it.text("id") == server }
            }

            if (members.size > 1) link.put("members", members.toJson()) else null
        }

        all.put("servers", left.toJson())
        all.put("links", links.toJson())

        if (selectedId == id) all.put("selectedId", left.firstOrNull()?.text("id") ?: JSONObject.NULL)
    }

    fun move(id: String, index: Int) = update { all ->
        val list = servers.toMutableList()
        val server = list.firstOrNull { it.text("id") == id } ?: return@update

        list.remove(server)
        list.add(index.coerceIn(0, list.size), server)
        all.put("servers", list.toJson())
    }

    companion object {
        const val TAG = "Sharkord"
    }
}
