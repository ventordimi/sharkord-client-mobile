package st.cla.sharkord

import android.net.Uri
import android.os.Build
import android.util.Base64
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.InetAddress
import java.time.LocalDate
import java.util.concurrent.TimeUnit

/**
 * Carries everything over: the servers with their logins, the settings, who is linked to whom,
 * the plugins and what their programs keep. To or from a computer, whose QR code says where it
 * is and has the key, or by way of a file. As `transfer.rs` of the desktop client.
 */
class Transfer(private val core: Core) {
    private val folder = File(core.app.cacheDir, "transfer")
    private val upload = File(folder, "backup")

    /** What a code says. Only a computer nearby, nobody gets all of this over the internet. */
    class Code(val isGiven: Boolean, val port: Int, val key: ByteArray, val addresses: List<String>) {
        companion object {
            private fun isNearby(address: String): Boolean {
                if (!address.matches(Regex("\\d{1,3}(\\.\\d{1,3}){3}"))) return false

                val bytes = runCatching { InetAddress.getByName(address) }.getOrNull() ?: return false

                // the last one is what private networks over the internet use
                return bytes.isSiteLocalAddress || (bytes.address[0].toInt() == 100 && bytes.address[1].toInt() and 0xc0 == 64)
            }

            fun read(text: String): Code? = runCatching {
                val uri = Uri.parse(text)

                check(uri.scheme == "sharkord" && uri.host == "transfer")

                Code(
                    isGiven = when (uri.getQueryParameter("m")) {
                        "get" -> true
                        "put" -> false
                        else -> return null
                    },
                    port = uri.getQueryParameter("p")!!.toInt().also { check(it in 1..65535) },
                    key = Base64.decode(uri.getQueryParameter("k"), Base64.URL_SAFE).also { check(it.size == Bundle.KEY) },
                    addresses = uri.getQueryParameter("a")!!.split(',').filter(::isNearby).take(12).also { check(it.isNotEmpty()) }
                )
            }.getOrNull()
        }
    }

    private suspend fun <R> withFile(use: suspend (File) -> R): R {
        folder.mkdirs()

        val file = withContext(Dispatchers.IO) { File.createTempFile("bundle", null, folder) }

        try {
            return use(file)
        } finally {
            file.delete()
        }
    }

    /** Everything into the file. The programs of the plugins rest meanwhile. */
    private suspend fun give(file: File, secret: Bundle.Secret, notes: JSONArray) {
        val saved = core.store.saved.copy()
        val logins = JSONObject()

        core.store.servers.map { it.getString("id") }.forEach { id -> core.sessions[id]?.let { logins.put(id, it.token) } }

        val data = json(
            "version" to 1,
            "from" to Build.MODEL,
            "servers" to saved.list("servers"),
            "language" to core.store.settings.text("language"),
            "shared" to saved.optJSONObject("shared"),
            "theme" to saved.optJSONObject("theme"),
            "links" to saved.list("links"),
            "plugins" to saved.list("plugins"),
            "logins" to logins,
            "notes" to notes
        ).toString().toByteArray()
        val plugins = core.store.plugins

        withContext(Dispatchers.IO) {
            core.programs.rest {
                file.outputStream().buffered().use { output ->
                    val writer = Bundle.Writer(output, secret)

                    writer.add(DATA, data.size.toLong(), ByteArrayInputStream(data))

                    for (plugin in plugins) {
                        // the program is for this system, the other one gets its own
                        add(writer, "plugin/$plugin", core.plugins.folderOf(plugin)) { !it.startsWith("bin/") }
                        add(writer, "accounts/$plugin", core.programs.accounts(plugin)) { it != LOCK_FILE }
                    }

                    writer.finish()
                }
            }
        }
    }

    private fun add(writer: Bundle.Writer, name: String, source: File, isMeant: (String) -> Boolean) {
        source.walkTopDown().filter { it.isFile }.forEach { file ->
            val way = file.relativeTo(source).invariantSeparatorsPath

            if (isMeant(way)) file.inputStream().buffered().use { writer.add("$name/$way", file.length(), it) }
        }
    }

    // taking

    /** Only names that lead down into the folder. */
    private fun isSafe(way: String) = way.split('/').let { parts ->
        parts.size <= 12 && parts.all { it.isNotEmpty() && !it.startsWith("..") && it != "." && it.none { letter -> letter in "\\:\u0000" } }
    }

    private fun read(source: File, secret: Bundle.Secret, beside: File): JSONObject {
        var data: JSONObject? = null

        source.inputStream().buffered().use { input ->
            Bundle.read(input, secret) { name, size, content ->
                val kind = name.substringBefore('/')
                val rest = name.substringAfter('/', "")

                if (name == DATA) {
                    if (size > MAX_DATA) throw Bundle.Broken()

                    data = runCatching { JSONObject(content.readBytes().decodeToString()) }.getOrElse { throw Bundle.Broken() }
                } else if (kind == "plugin" || kind == "accounts") {
                    if (!isSafe(rest) || '/' !in rest || !Archive.isId(rest.substringBefore('/'))) throw Bundle.Broken()

                    File(beside, name).run {
                        parentFile?.mkdirs()
                        outputStream().use { content.copyTo(it) }
                    }
                }
            }
        }

        return data ?: throw Bundle.Broken()
    }

    private fun hasAccounts(folder: File) =
        runCatching { "[[accounts]]" in File(folder, "accounts.toml").readText() }.getOrDefault(false)

    private fun move(from: File, to: File) {
        to.deleteRecursively()
        to.parentFile?.mkdirs()
        if (!from.renameTo(to)) check(from.copyRecursively(to, overwrite = true)) { "no room" }
    }

    /** First beside what is there. Nothing changes when the file turns out to be broken. */
    private suspend fun take(source: File, secret: Bundle.Secret): JSONObject {
        val beside = File(folder, "beside")
        val newPlugins = ArrayList<String>()
        var hasNewAccounts = false
        var keptAccounts = false
        val data = withContext(Dispatchers.IO) {
            beside.deleteRecursively()

            try {
                read(source, secret, beside).also {
                    for (plugin in File(beside, "plugin").listFiles().orEmpty()) {
                        val target = core.plugins.folderOf(plugin.name)

                        if (!target.exists() && core.plugins.isFine(plugin)) {
                            move(plugin, target)
                            newPlugins += plugin.name
                        }
                    }

                    core.programs.rest {
                        for (accounts in File(beside, "accounts").listFiles().orEmpty()) {
                            val target = core.programs.accounts(accounts.name)

                            if (hasAccounts(target)) {
                                keptAccounts = true
                            } else {
                                move(accounts, target)
                                hasNewAccounts = true
                            }
                        }
                    }
                }
            } finally {
                beside.deleteRecursively()
            }
        }
        val counts = core.takeOver(data, keptAccounts)
        val incomplete = ArrayList<String>()

        for (id in data.list("plugins").strings().filter { it in newPlugins }) {
            runCatching { core.plugins.complete(id) }
                .onSuccess { core.plugins.setEnabled(id, true) }
                .onFailure {
                    Log.w(Store.TAG, "$id has no program for this phone: ${it.message}")
                    incomplete += id
                }
        }

        core.commands.publishPlugins()
        core.deltaChat.start()
        data.list("notes").takeIf { it.length() > 0 }?.let { core.stage.emit("notes", it) }

        return json(
            "from" to data.text("from").orEmpty().take(40),
            "servers" to counts.first,
            "links" to counts.second,
            "plugins" to newPlugins.size,
            "accounts" to hasNewAccounts,
            "keptAccounts" to keptAccounts,
            "incomplete" to incomplete.toJson()
        )
    }

    // by a file

    suspend fun backUp(password: String, notes: JSONArray): String {
        if (password.length < 4) throw Exception("transfer-password")

        return withFile { file ->
            give(file, Bundle.Secret.Password(password), notes)
            core.downloads.save(file, "Sharkord ${LocalDate.now()}.sharkord", "application/octet-stream")
        }
    }

    suspend fun takePart(part: File, isFirst: Boolean) = withContext(Dispatchers.IO) {
        folder.mkdirs()
        java.io.FileOutputStream(upload, !isFirst).use { output -> part.inputStream().use { it.copyTo(output) } }
        Unit
    }

    suspend fun restore(password: String): JSONObject = try {
        take(upload, Bundle.Secret.Password(password))
    } finally {
        upload.delete()
    }

    // by a QR code

    /** Not through anything a server is reached with. It is encrypted by itself. */
    private val http = OkHttpClient.Builder().proxy(java.net.Proxy.NO_PROXY)
        .connectTimeout(4, TimeUnit.SECONDS).readTimeout(5, TimeUnit.MINUTES).writeTimeout(5, TimeUnit.MINUTES).build()

    /** The computer has several addresses, the phone reaches one of them. */
    private suspend fun find(code: Code): String = coroutineScope {
        val found = CompletableDeferred<String?>()
        val tries = code.addresses.map { address ->
            async(Dispatchers.IO) {
                val url = "http://$address:${code.port}/${Bundle.token(code.key)}"

                runCatching {
                    http.newBuilder().callTimeout(6, TimeUnit.SECONDS).build()
                        .newCall(Request.Builder().url(url).head().build()).execute().use { if (it.isSuccessful) found.complete(url) }
                }.onFailure { Log.i(Store.TAG, "the computer is not at $address: ${it.message}") }
            }
        }

        launch {
            tries.forEach { it.join() }
            found.complete(null)
        }

        found.await().also { url -> if (url != null) tries.forEach { it.cancel() } } ?: throw Exception("transfer-not-found")
    }

    suspend fun scan(text: String, notes: JSONArray): JSONObject {
        val code = Code.read(text) ?: throw Exception("transfer-no-code")
        val url = find(code)
        val secret = Bundle.Secret.Key(code.key)

        return withFile { file ->
            if (code.isGiven) {
                withContext(Dispatchers.IO) {
                    http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                        if (!response.isSuccessful) throw Exception("transfer-not-found")

                        file.outputStream().use { response.body.byteStream().copyTo(it) }
                    }
                }
                json("isGiven" to true, "summary" to take(file, secret))
            } else {
                give(file, secret, notes)

                val answer = withContext(Dispatchers.IO) {
                    http.newCall(Request.Builder().url(url).put(file.asRequestBody()).build()).execute().use { response ->
                        if (!response.isSuccessful) throw Exception("transfer-broken")

                        response.body.string()
                    }
                }

                json("isGiven" to false, "summary" to JSONObject(answer))
            }
        }
    }

    private companion object {
        const val DATA = "data.json"
        const val MAX_DATA = 200L * 1024 * 1024
        const val LOCK_FILE = "accounts.lock"
    }
}
