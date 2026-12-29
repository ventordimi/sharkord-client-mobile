package st.cla.sharkord

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Plugins the app adds to every server, the same archives the desktop client takes. The part
 * for the pages runs there. A part for the app itself runs in the app's own screens and may
 * bring a program along, for a phone in `bin/android-arm64`.
 */
class Plugins(private val folder: File, private val cache: File, private val http: OkHttpClient, private val store: Store) {
    private val checked = ConcurrentHashMap<String, Boolean>()

    private fun read(): List<JSONObject> = folder.listFiles().orEmpty()
        .mapNotNull { runCatching { JSONObject(File(it, "manifest.json").readText()) }.getOrNull() }
        .filter { Archive.isId(it.text("id").orEmpty()) }
        .sortedBy { it.text("name") }

    fun list(): JSONArray {
        val enabled = store.plugins

        return read().map { it.put("enabled", it.text("id") in enabled) }.toJson()
    }

    private fun allEnabled(): List<JSONObject> {
        val enabled = store.plugins

        return read().filter { it.text("id") in enabled }
    }

    /** What the pages of the servers load. */
    fun enabled() = allEnabled().filter { File(folder, "${it.text("id")}/client/index.js").exists() }.toJson()

    /** What the app's own screens load. */
    fun enabledInApp() = allEnabled().filter { it.has("app") }.toJson()

    /** The enabled ones that bring the program of this name along. */
    fun withProgram(name: String): List<String> = allEnabled()
        .filter { it.optJSONObject("app")?.optJSONObject("program")?.text("name") == name }
        .mapNotNull { it.text("id") }

    fun folderOf(id: String) = File(folder, id)

    /** Whether a folder that came from another device is a plugin that works here. */
    fun isFine(plugin: File): Boolean = runCatching {
        val manifest = JSONObject(File(plugin, "manifest.json").readText())
        val part = manifest.optJSONObject("app")
        val program = part?.optJSONObject("program")

        Archive.isId(plugin.name) && manifest.text("id") == plugin.name && manifest.optInt("sdkVersion") == 3 &&
            (part == null || part.optInt("sdkVersion") == 1) &&
            (program == null || Archive.isFileName(program.getString("name")) && Archive.isVariable(program.getString("dataVariable")))
    }.getOrDefault(false)

    /** Gets the program for this phone when there is none, from where the manifest says. */
    suspend fun complete(id: String) = withContext(Dispatchers.IO) {
        val program = read().firstOrNull { it.text("id") == id }?.optJSONObject("app")?.optJSONObject("program") ?: return@withContext
        val name = program.getString("name")
        val target = File(folder, "$id/bin/$name")

        if (target.exists()) return@withContext

        val source = program.optJSONObject("downloads")?.optJSONObject(SYSTEM) ?: throw PluginException("plugin-other-system")
        val content = withDownload(source.text("url").orEmpty()) { Archive.find(it, name) }
        val sum = MessageDigest.getInstance("SHA-256").digest(content).joinToString("") { "%02x".format(it) }

        if (!source.text("sha256").orEmpty().equals(sum, ignoreCase = true)) throw PluginException("plugin-invalid")

        target.parentFile?.mkdirs()
        target.writeBytes(content)
    }

    fun script(id: String): File? = File(folder, "$id/client/index.js").takeIf { Archive.isId(id) && it.exists() }

    fun appFile(id: String, name: String): File? {
        if (!Archive.isId(id) || !Archive.isFileName(name) || id !in store.plugins) return null

        return File(folder, "$id/app/$name").takeIf { it.exists() }
    }

    /** The program of a plugin and what the manifest says of it, while the plugin is enabled. */
    fun program(id: String): Pair<File, JSONObject>? {
        val program = allEnabled().firstOrNull { it.text("id") == id }
            ?.optJSONObject("app")?.optJSONObject("program") ?: return null

        return File(folder, "$id/bin/${program.getString("name")}") to program
    }

    private fun write(archive: Archive) {
        val target = File(folder, archive.id)

        // nothing of an older version stays
        target.deleteRecursively()

        fun put(name: String, content: ByteArray) = File(target, name).run {
            parentFile?.mkdirs()
            writeBytes(content)
        }

        runCatching {
            archive.script?.let { put("client/index.js", it) }
            archive.app.forEach { (name, content) -> put("app/$name", content) }
            archive.program?.let {
                put("bin/${archive.manifest.getJSONObject("app").getJSONObject("program").getString("name")}", it)
            }
            // the last one, without it there is no plugin
            put("manifest.json", archive.manifest.toString().toByteArray())
        }.onFailure { throw PluginException("plugin-not-written") }
    }

    /** From a file, which names itself. What it replaces has to be enabled again. */
    suspend fun installUpload(file: File, beforeWrite: suspend (String) -> Unit): JSONObject = withContext(Dispatchers.IO) {
        val archive = Archive.read(file, SYSTEM)

        withContext(Dispatchers.Main) {
            setEnabled(archive.id, false)
            beforeWrite(archive.id)
        }
        write(archive)

        archive.manifest
    }

    private fun download(url: String, target: File): File {
        if (!url.startsWith("https://")) throw PluginException("plugin-invalid")

        try {
            http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                if (!response.isSuccessful) throw PluginException("plugin-unreachable")

                target.outputStream().use { response.body.byteStream().copyTo(it) }
            }
        } catch (error: PluginException) {
            throw error
        } catch (_: Exception) {
            throw PluginException("plugin-unreachable")
        }

        return target
    }

    private inline fun <R> withDownload(url: String, use: (File) -> R): R {
        val file = File.createTempFile("plugin", null, cache)

        try {
            return use(download(url, file))
        } finally {
            file.delete()
        }
    }

    private fun fetchCatalog(): List<JSONObject> = withDownload(CATALOG) {
        runCatching { JSONArray(it.readText()).objects() }.getOrElse { throw PluginException("plugin-unreachable") }
    }

    /**
     * The catalog as it is, except that releases which need a server say they are for no SDK.
     * The screen shows them as incompatible then.
     */
    suspend fun catalog(): JSONArray = withContext(Dispatchers.IO) {
        val few = Semaphore(4)

        coroutineScope {
            fetchCatalog().map { entry ->
                async {
                    val versions = entry.list("versions").objects()
                    val url = versions.filter { it.optInt("sdkVersion") == 3 }
                        .maxByOrNull { it.optLong("timestamp") }?.text("downloadUrl")

                    if (url != null && !few.withPermit { worksHere(url) }) versions.forEach { it.put("sdkVersion", 0) }

                    entry
                }
            }.awaitAll().toJson()
        }
    }

    private fun worksHere(url: String): Boolean {
        checked[url]?.let { return it }

        return try {
            withDownload(url) { Archive.read(it, SYSTEM).withoutApp() }
            true
        } catch (error: PluginException) {
            // it may be the connection, installing says more
            if (error.message == "plugin-unreachable") return true

            false
        }.also { checked[url] = it }
    }

    /** From the catalog of Sharkord, which also says what the archive must be. */
    suspend fun install(id: String, version: String): JSONObject = withContext(Dispatchers.IO) {
        val release = fetchCatalog().firstOrNull { it.optJSONObject("plugin")?.text("id") == id }
            ?.list("versions")?.objects()?.firstOrNull { it.text("version") == version }
            ?: throw PluginException("plugin-unreachable")

        withDownload(release.text("downloadUrl").orEmpty()) { file ->
            val sum = MessageDigest.getInstance("SHA-256").digest(file.readBytes()).joinToString("") { "%02x".format(it) }

            if (!release.text("checksum").orEmpty().removePrefix("sha256:").equals(sum, ignoreCase = true)) {
                throw PluginException("plugin-invalid")
            }

            val archive = Archive.read(file, SYSTEM).withoutApp()

            // the manifest names the folder, it must not be that of another plugin
            if (archive.id != id) throw PluginException("plugin-invalid")

            write(archive)

            archive.manifest
        }
    }

    fun setEnabled(id: String, isEnabled: Boolean) = store.update { saved ->
        saved.put("plugins", ((store.plugins - id) + if (isEnabled) listOf(id) else emptyList()).toJson())
    }

    fun remove(id: String) {
        if (!Archive.isId(id)) throw PluginException("plugin-invalid")

        setEnabled(id, false)
        File(folder, id).deleteRecursively()
    }

    companion object {
        private const val CATALOG = "https://raw.githubusercontent.com/Sharkord/plugins/refs/heads/main/plugins.json"

        val SYSTEM = when (Build.SUPPORTED_ABIS.orEmpty().firstOrNull()) {
            "x86_64" -> "android-x64"
            "armeabi-v7a" -> "android-arm"
            else -> "android-arm64"
        }
    }
}
