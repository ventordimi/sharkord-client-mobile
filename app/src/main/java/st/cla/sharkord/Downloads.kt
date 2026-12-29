package st.cla.sharkord

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import android.widget.Toast
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.InputStream
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * Files of chats. One that was tapped is loaded once and kept by the app, the next tap opens it
 * with whatever the phone has for it. "Download" of a menu puts it into the folder for downloads.
 */
class Downloads(private val app: Context, private val notices: Notices) {
    private val kept = File(app.filesDir, "files")
    /** Where in the folder for downloads something went. */
    private val saved = app.getSharedPreferences("downloads", Context.MODE_PRIVATE)
    /** For the main thread. */
    private val underway = HashSet<String>()
    private val byThemselves = HashMap<String, ArrayList<Long>>()

    /** A page saves what was tapped, and not all it likes to. */
    fun mayBegin(id: String): Boolean {
        val times = byThemselves.getOrPut(id) { ArrayList() }
        val now = System.currentTimeMillis()

        times.removeAll { now - it > 60_000 }

        return times.size < 20 && times.add(now)
    }

    private var askedAt = 0L

    /** "Download" was picked in a menu, what comes next goes where the user finds it. */
    fun ask() {
        askedAt = System.currentTimeMillis()
    }

    fun wasAsked() = (System.currentTimeMillis() - askedAt < 5_000).also { askedAt = 0 }

    private fun tell(russian: String, english: String) =
        Toast.makeText(app, notices.say(russian, english), Toast.LENGTH_SHORT).show()

    /** The key of an address is one without the login in it, which changes. */
    private fun folderOf(from: String, url: String) = File(kept, "${hash(from)}/${hash(url.substringBefore('?'))}")

    private fun find(folder: File) = folder.listFiles()?.firstOrNull { it.isFile && !it.name.endsWith(PART) }

    val size: Long get() = kept.walkBottomUp().filter { it.isFile }.sumOf { it.length() }

    fun clear() = kept.deleteRecursively()

    fun forget(from: String) = File(kept, hash(from)).deleteRecursively()

    /** A file in a chat was tapped. */
    suspend fun tap(http: OkHttpClient, from: String, url: String) = once(url.substringBefore('?')) {
        val folder = folderOf(from, url)
        val known = withContext(Dispatchers.IO) { find(folder)?.takeIf { isStillThat(http, url, it) } }

        if (known != null) {
            known.setLastModified(System.currentTimeMillis())
            view(share(app, known), kindOf(known.name, null))

            return@once
        }

        tell("Скачивается…", "Downloading…")

        val number = notices.nextFile()

        runCatching {
            withContext(Dispatchers.IO) {
                http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                    check(response.isSuccessful) { "status ${response.code}" }
                    folder.deleteRecursively()

                    val name = nameOf(response.header("Content-Disposition"), url)
                    val file = File(folder.apply { mkdirs() }, name)
                    val part = File(folder, "$name$PART")

                    try {
                        val all = response.body.contentLength()

                        part.outputStream().use { output ->
                            copy(response.body.byteStream(), output) { done -> notices.loading(number, name, done, all) }
                        }
                        check(part.renameTo(file)) { "no room" }
                    } finally {
                        part.delete()
                    }

                    file
                }
            }
        }.onSuccess {
            notices.file(it.name, share(app, it), kindOf(it.name, null), number, isKept = true)
            tell("Скачано. Нажмите ещё раз, чтобы открыть", "Downloaded. Tap again to open it")
        }.onFailure {
            android.util.Log.w(Store.TAG, "a download failed: ${it.message}")
            notices.file(nameOf(null, url), null, "", number)
            tell("Файл не скачался", "The download failed")
        }
    }

    /** A server gives the name of a file that was deleted to the next one. Without a network it is the one. */
    private fun isStillThat(http: OkHttpClient, url: String, file: File): Boolean = runCatching {
        http.newBuilder().callTimeout(2, TimeUnit.SECONDS).build()
            .newCall(Request.Builder().url(url).header("Range", "bytes=0-0").header("Accept-Encoding", "identity").build())
            .execute().use { response ->
                // the whole one from a server that knows no parts, its body is left alone
                val size = (response.header("Content-Range")?.substringAfterLast('/') ?: response.header("Content-Length"))?.toLongOrNull()

                !response.isSuccessful || size == null || size == file.length()
            }
    }.getOrDefault(true)

    private suspend fun once(key: String, task: suspend () -> Unit) {
        if (!underway.add(key)) {
            tell("Ещё скачивается…", "Still downloading…")

            return
        }

        try {
            task()
        } finally {
            underway.remove(key)
        }
    }

    private fun copy(input: InputStream, output: java.io.OutputStream, onStep: (Long) -> Unit) {
        val buffer = ByteArray(64 * 1024)
        var done = 0L
        var toldAt = 0L

        while (true) {
            val count = input.read(buffer)

            if (count < 0) return

            output.write(buffer, 0, count)
            done += count

            // Android drops what comes more often
            if (System.currentTimeMillis() - toldAt > 500) {
                toldAt = System.currentTimeMillis()
                onStep(done)
            }
        }
    }

    /** Whatever the phone has for it. For an APK that is the installer, which asks the user itself. */
    private fun view(uri: Uri, type: String) {
        runCatching { app.startActivity(viewer(uri, type).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.onFailure {
            android.util.Log.w(Store.TAG, "nothing opens $type: ${it.message}")
            tell("Нет приложения для таких файлов", "No app opens such files")
        }
    }

    /** A file that is on the phone already, a program of a plugin keeps it. */
    fun open(file: File, name: String) = view(share(app, file, tidy(name)), kindOf(tidy(name), null))

    /** "Download" the second time opens what is there. Tells whether it did. */
    private suspend fun openSaved(key: String): Boolean {
        val uri = saved.getString(hash(key), null)?.toUri() ?: return false
        val type = withContext(Dispatchers.IO) {
            // the user may have deleted it
            runCatching { app.contentResolver.openFileDescriptor(uri, "r")!!.use { app.contentResolver.getType(uri) } }.getOrNull()
        }

        if (type == null) saved.edit { remove(hash(key)) } else view(uri, type)

        return type != null
    }

    suspend fun load(http: OkHttpClient, from: String, url: String, disposition: String?, type: String?) = once(url.substringBefore('?')) {
        val key = "$from ${url.substringBefore('?')}"

        if (openSaved(key)) return@once

        tell("Скачивается…", "Downloading…")
        runCatching {
            withContext(Dispatchers.IO) {
                find(folderOf(from, url))?.let { return@withContext it.inputStream().use { input -> put(input, it.name, null, key) } }

                http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                    check(response.isSuccessful) { "status ${response.code}" }

                    val name = nameOf(response.header("Content-Disposition") ?: disposition, url)

                    put(response.body.byteStream(), name, response.header("Content-Type") ?: type, key)
                }
            }
        }.onFailure {
            android.util.Log.w(Store.TAG, "a download failed: ${it.message}")
            notices.file(nameOf(disposition, url), null, "")
        }
    }

    /** With a key the same thing is saved once and opened after that. */
    suspend fun save(file: File, name: String, type: String?, key: String? = null): String {
        if (key != null && openSaved(key)) return name

        return withContext(Dispatchers.IO) { file.inputStream().use { put(it, name, type, key) } }
    }

    private fun put(input: InputStream, name: String, type: String?, key: String?): String {
        val tidy = tidy(name)
        val kind = kindOf(tidy, type)
        val resolver = app.contentResolver
        val folder = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val uri = checkNotNull(
            resolver.insert(folder, ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, tidy)
                put(MediaStore.Downloads.MIME_TYPE, kind)
                put(MediaStore.Downloads.IS_PENDING, 1)
            })
        )

        try {
            resolver.openOutputStream(uri)!!.use { input.copyTo(it) }
            resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        } catch (error: Exception) {
            resolver.delete(uri, null, null)

            throw error
        }

        if (key != null) saved.edit { putString(hash(key), "$uri") }
        notices.file(tidy, uri, kind)

        return tidy
    }

    fun copyText(text: String) = clipboard().setPrimaryClip(ClipData.newPlainText(null, text))

    suspend fun copyPicture(png: ByteArray) {
        val file = withContext(Dispatchers.IO) {
            File(app.cacheDir, "clipboard").run {
                deleteRecursively()
                mkdirs()
                File(this, "picture-${System.currentTimeMillis()}.png").apply { writeBytes(png) }
            }
        }

        clipboard().setPrimaryClip(ClipData.newUri(app.contentResolver, null, share(app, file)))
    }

    private fun clipboard() = app.getSystemService(ClipboardManager::class.java)

    companion object {
        private const val PART = ".part"

        fun share(app: Context, file: File, name: String = file.name): Uri =
            FileProvider.getUriForFile(app, "${app.packageName}.files", file, name)

        fun viewer(uri: Uri, type: String): Intent =
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

        /** The name goes first, servers call most things a stream of bytes. */
        fun kindOf(name: String, type: String?): String =
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
                ?: type?.substringBefore(';')?.trim()?.takeIf { '/' in it } ?: "application/octet-stream"

        private fun hash(text: String) = MessageDigest.getInstance("SHA-256").digest(text.toByteArray())
            .take(16).joinToString("") { "%02x".format(it) }

        fun tidy(name: String) = name.substringAfterLast('/').replace(Regex("[\\u0000-\\u001f\\\\:*?\"<>|]"), "_")
            .trimStart('.').take(120).ifBlank { "file" }

        fun nameOf(disposition: String?, url: String): String {
            val given = disposition?.let { text ->
                Regex("filename\\*=(?:UTF-8|utf-8)''([^;]+)").find(text)?.groupValues?.get(1)?.let(::decode)
                    ?: Regex("filename=\"((?:[^\"\\\\]|\\\\.)*)\"").find(text)?.groupValues?.get(1)?.replace(Regex("\\\\(.)"), "$1")
                    ?: Regex("filename=([^;\\s]+)").find(text)?.groupValues?.get(1)
            }

            return tidy(given ?: decode(url.substringBefore('?').substringBefore('#').substringAfterLast('/')))
        }

        private fun decode(text: String) = runCatching { URLDecoder.decode(text.replace("+", "%2B"), "UTF-8") }.getOrDefault(text)
    }
}
