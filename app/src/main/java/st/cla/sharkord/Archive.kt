package st.cla.sharkord

import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.File
import java.io.InputStream
import java.io.IOException
import java.util.zip.GZIPInputStream

/** The reason is a name the settings screen has a text for. */
class PluginException(reason: String) : Exception(reason)

/** What an archive of a plugin has that the app keeps. As `plugins.rs` of the desktop client. */
class Archive(
    val manifest: JSONObject,
    /** For the pages of the servers, as in Sharkord. */
    val script: ByteArray?,
    /** For the app itself, by name. */
    val app: Map<String, ByteArray>,
    val program: ByteArray?
) {
    val id: String get() = manifest.getString("id")

    /** Only what Sharkord itself knows, a part for the app is for the user to bring along. */
    fun withoutApp(): Archive {
        if (script == null) throw PluginException("plugin-needs-server")

        return Archive(manifest.copy().apply { remove("app") }, script, emptyMap(), null)
    }

    companion object {
        private const val SDK_VERSION = 3
        private const val APP_SDK_VERSION = 1
        private const val MAX_ARCHIVE = 64L * 1024 * 1024
        private const val MAX_UNPACKED = 200L * 1024 * 1024
        private const val MAX_FILE = 16L * 1024 * 1024
        private const val MAX_PROGRAM = 64L * 1024 * 1024
        private val SERVER_CALLS = listOf("executePluginAction", "fetchPluginRoute")

        fun isId(id: String) = id.matches(Regex("[a-z0-9-]{1,64}"))

        /** One name without a folder, so that it can not lead anywhere else. */
        fun isFileName(name: String) =
            name.matches(Regex("[A-Za-z0-9_.-]{1,100}")) && !name.startsWith('.') && !name.endsWith('.')

        /** Not one that changes how a program is started. */
        fun isVariable(name: String) = name.matches(Regex("[A-Z_]{5,100}")) && !name.startsWith("LD_")

        /** `system` names the folder of the program for this phone. */
        fun read(file: File, system: String): Archive {
            if (file.length() > MAX_ARCHIVE) throw PluginException("plugin-invalid")

            return try {
                file.inputStream().use { unpack(it, system) }
            } catch (error: PluginException) {
                throw error
            } catch (_: Exception) {
                throw PluginException("plugin-invalid")
            }
        }

        /** The one file of this name in a packed archive, such as a program at npm. */
        fun find(archive: File, name: String): ByteArray {
            var found: ByteArray? = null

            GZIPInputStream(archive.inputStream().buffered()).use { input ->
                readTar(input) { path, size, read ->
                    if (path.substringAfterLast('/') == name && size <= MAX_PROGRAM) found = read()
                }
            }

            return found ?: throw PluginException("plugin-invalid")
        }

        private fun unpack(packed: InputStream, system: String): Archive {
            val buffered = BufferedInputStream(packed).apply { mark(2) }
            val isPacked = buffered.read() == 0x1f && buffered.read() == 0x8b

            buffered.reset()

            var manifest: ByteArray? = null
            var script: ByteArray? = null
            val app = LinkedHashMap<String, ByteArray>()
            val programs = HashMap<String, ByteArray>()

            // no path of the archive is ever used for a file, only names that were looked at
            readTar(if (isPacked) GZIPInputStream(buffered) else buffered) { path, size, read ->
                // the files lie in a folder with the plugin's name
                val inside = path.split('/').filter { it.isNotEmpty() && it != "." }.drop(1)
                val limit = if (inside.firstOrNull() == "bin") MAX_PROGRAM else MAX_FILE
                val isWanted = when {
                    inside == listOf("manifest.json") || inside == listOf("client", "index.js") -> true
                    inside.size == 2 && inside[0] == "app" -> isFileName(inside[1])
                    else -> inside.size == 3 && inside[0] == "bin" && inside[1] == system
                }

                if (!isWanted) return@readTar
                if (size > limit) throw PluginException("plugin-invalid")

                when (inside[0]) {
                    "manifest.json" -> manifest = read()
                    "client" -> script = read()
                    "app" -> app[inside[1]] = read()
                    "bin" -> programs[inside[2]] = read()
                }
            }

            return check(JSONObject(String(manifest ?: throw PluginException("plugin-invalid"))), script, app, programs)
        }

        private fun check(
            manifest: JSONObject,
            script: ByteArray?,
            app: Map<String, ByteArray>,
            programs: Map<String, ByteArray>
        ): Archive {
            val isComplete = listOf("id", "name", "author", "description", "version")
                .all { manifest.text(it) != null } && isId(manifest.getString("id")) && manifest.getString("name").isNotEmpty()

            if (!isComplete) throw PluginException("plugin-invalid")
            if (manifest.optInt("sdkVersion") != SDK_VERSION) throw PluginException("plugin-other-sdk")

            val text = script?.let(::String).orEmpty()

            if (SERVER_CALLS.any { it in text }) throw PluginException("plugin-needs-server")

            val part = manifest.optJSONObject("app")

            if (part == null) {
                if (script == null) throw PluginException("plugin-needs-server")

                return Archive(manifest, script, emptyMap(), null)
            }

            if (part.optInt("sdkVersion") != APP_SDK_VERSION) throw PluginException("plugin-other-sdk")
            if ("index.js" !in app) throw PluginException("plugin-invalid")

            val wanted = part.optJSONObject("program") ?: return Archive(manifest, script, app, null)
            val name = wanted.text("name").orEmpty()

            if (!isFileName(name) || !isVariable(wanted.text("dataVariable").orEmpty())) {
                throw PluginException("plugin-invalid")
            }

            return Archive(manifest, script, app, programs[name] ?: throw PluginException("plugin-other-system"))
        }

        /** `take` gets the path and the size of a file, and what reads it. */
        private fun readTar(input: InputStream, take: (String, Long, () -> ByteArray) -> Unit) {
            val data = DataInputStream(input)
            val header = ByteArray(512)
            var total = 0L
            var longName: String? = null

            while (true) {
                try {
                    data.readFully(header)
                } catch (_: EOFException) {
                    return
                }

                if (header.all { it == 0.toByte() }) return

                fun field(start: Int, length: Int) =
                    String(header, start, length).substringBefore('\u0000').trim()

                val size = field(124, 12).ifEmpty { "0" }.toLong(8)
                val kind = header[156].toInt().toChar()
                val prefix = if (field(257, 5) == "ustar") field(345, 155) else ""
                val padding = (512 - size % 512) % 512

                total += size + 512

                if (size < 0 || total > MAX_UNPACKED) throw IOException("too large")

                var isRead = false
                val read = {
                    isRead = true
                    ByteArray(size.toInt()).also(data::readFully)
                }

                when (kind) {
                    'L' -> longName = String(read()).trimEnd('\u0000')
                    'x' -> longName = Regex("\\d+ path=(.*)\n").find(String(read()))?.groupValues?.get(1) ?: longName
                    '0', '\u0000', '7' -> {
                        val name = longName ?: (if (prefix.isEmpty()) "" else "$prefix/") + field(0, 100)

                        longName = null
                        take(name, size, read)
                    }
                    else -> if (kind != 'g') longName = null
                }

                skip(data, if (isRead) padding else size + padding)
            }
        }

        private fun skip(data: DataInputStream, count: Long) {
            val buffer = ByteArray(8192)
            var left = count

            while (left > 0) {
                val read = data.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())

                if (read < 0) throw EOFException()

                left -= read
            }
        }
    }
}
