package st.cla.sharkord

import android.os.Process as AndroidProcess
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLDecoder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/**
 * The programs plugins bring along, such as the core of Delta Chat. They are asked over their
 * standard input and output, one line of JSON-RPC each, and end when that input does. As
 * `companion.rs` of the desktop client.
 */
class Programs(
    private val files: File,
    private val cache: File,
    private val plugins: Plugins,
    private val scope: CoroutineScope,
    /** Android starts no programs from the files of an app, but its linker loads them. */
    private val launcher: List<String> = listOf(if (AndroidProcess.is64Bit()) "/system/bin/linker64" else "/system/bin/linker"),
    private val emit: (event: String, payload: JSONObject) -> Unit
) {
    private class Core(val process: Process) {
        private val input = process.outputStream
        private val next = AtomicLong(1)
        private var waiting: HashMap<Long, CompletableDeferred<Any?>>? = HashMap()

        val isRunning: Boolean @Synchronized get() = waiting != null

        fun listen(name: String) = thread(isDaemon = true, name = name) {
            runCatching { process.inputStream.bufferedReader().forEachLine(::receive) }
            Log.i(Store.TAG, "the program of $name has ended with ${process.waitFor()}")

            val left = synchronized(this) { waiting.also { waiting = null } }

            left?.values?.forEach { it.completeExceptionally(Exception("the program is not running")) }
        }

        /** What it complains about goes to the log of the phone. */
        fun listenToErrors(name: String) = thread(isDaemon = true, name = "$name-errors") {
            runCatching { process.errorStream.bufferedReader().forEachLine { Log.w(Store.TAG, "$name: ${it.take(300)}") } }
        }

        private fun receive(line: String) {
            val message = runCatching { JSONObject(line) }.getOrNull() ?: return
            val answer = synchronized(this) { waiting?.remove(message.long("id") ?: return) } ?: return
            val error = message.optJSONObject("error")

            if (error != null) {
                answer.completeExceptionally(Exception(error.text("message") ?: "unknown error"))
            } else {
                answer.complete(message.opt("result"))
            }
        }

        suspend fun ask(method: String, params: Any): Any? {
            val id = next.getAndIncrement()
            val answer = CompletableDeferred<Any?>()

            synchronized(this) { (waiting ?: throw Exception("the program is not running")).put(id, answer) }

            val line = json("jsonrpc" to "2.0", "id" to id, "method" to method, "params" to params).toString() + "\n"

            // it reads as it gets to it
            withContext(Dispatchers.IO) {
                synchronized(input) {
                    input.write(line.toByteArray())
                    input.flush()
                }
            }

            return answer.await()
        }

        /** Waits, its files can be replaced then. */
        fun end() {
            runCatching { input.close() }

            if (!process.waitFor(5, TimeUnit.SECONDS)) process.destroyForcibly()
        }
    }

    private val running = HashMap<String, Core>()

    /** It stays when the plugin is removed. */
    private fun data(plugin: String) = File(files, "plugin-data/$plugin")

    /** Files on their way into the program, which copies them. */
    private fun outgoing(plugin: String) = File(cache, "plugin-outgoing/$plugin")

    private fun core(plugin: String): Core = synchronized(running) {
        running[plugin]?.takeIf { it.isRunning }?.let { return it }

        val (path, program) = plugins.program(plugin) ?: throw Exception("the plugin has no program")

        data(plugin).mkdirs()
        // what an earlier run left behind
        outgoing(plugin).deleteRecursively()

        val process = ProcessBuilder(launcher + path.path)
            .directory(data(plugin))
            .apply {
                environment()[program.getString("dataVariable")] = accounts(plugin).path
                environment()["RUST_LOG"] = "warn"
                environment()["TMPDIR"] = cache.path
            }
            .start()
        val core = Core(process)

        core.listen(plugin)
        core.listenToErrors(plugin)
        running[plugin] = core
        program.text("events")?.let { passEvents(plugin, core, it) }

        core
    }

    private fun passEvents(plugin: String, core: Core, method: String) = scope.launch {
        try {
            while (true) {
                val events = core.ask(method, JSONArray())

                emit("plugin-events", json("plugin" to plugin, "events" to events))
            }
        } catch (error: Exception) {
            Log.i(Store.TAG, "no more events of $plugin: ${error.message}")
        }

        // the plugin asks anew, which starts it again
        emit("plugin-ended", json("plugin" to plugin))
    }

    suspend fun call(plugin: String, method: String, params: Any): Any? =
        withContext(Dispatchers.IO) { core(plugin) }.ask(method, params)

    fun accounts(plugin: String) = File(data(plugin), "accounts")

    /** No program runs during `task`, whoever asks one waits until it is over. Not for the main thread. */
    fun <R> rest(task: () -> R): R = synchronized(running) {
        running.values.forEach(Core::end)
        running.clear()
        task()
    }

    suspend fun end(plugin: String) = withContext(Dispatchers.IO) {
        synchronized(running) { running.remove(plugin) }?.end()
        Unit
    }

    /** Only what the program of the plugin keeps. */
    fun ownFile(plugin: String, path: String): File? {
        if (!Archive.isId(plugin)) return null

        val folder = data(plugin).canonicalPath + "/"

        return File(path).canonicalFile.takeIf { it.path.startsWith(folder) && it.isFile }
    }

    private fun isFileId(id: String) = id.matches(Regex("[A-Za-z0-9-]{1,100}"))

    /** Takes a file from the screens in parts, `id` names it. The answer is where it lies. */
    suspend fun takePart(plugin: String, id: String, name: String, part: File, isFirst: Boolean): String =
        withContext(Dispatchers.IO) {
            val fileName = File(URLDecoder.decode(name, "UTF-8")).name

            require(Archive.isId(plugin) && isFileId(id) && fileName.isNotEmpty() && fileName != "..") { "no such file" }

            val file = File(outgoing(plugin), "$id/$fileName")

            file.parentFile?.mkdirs()
            if (isFirst) file.delete()
            java.io.FileOutputStream(file, true).use { output -> part.inputStream().use { it.copyTo(output) } }

            file.path
        }

    fun dropFile(plugin: String, id: String) {
        if (Archive.isId(plugin) && isFileId(id)) File(outgoing(plugin), id).deleteRecursively()
    }
}
