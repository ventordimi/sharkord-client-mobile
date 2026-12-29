package st.cla.sharkord

import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FilterInputStream
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.util.UUID

/**
 * Pictures of the servers and who is there, kept on the phone for the time without a network or
 * without the server. Those from the chats go when they take too much room or when the user
 * clears them. The people and their pictures stay for as long as their server does.
 */
class Pictures(private val folder: File, private val limit: () -> Long) {
    class Picture(val type: String, val content: InputStream)

    private val people = HashSet<String>()
    private var added = 0L

    /** The part behind the name is new with every login, the picture is the same. */
    private fun key(address: String) = MessageDigest.getInstance("SHA-256")
        .digest(address.substringBefore('?').substringBefore('#').toByteArray())
        .joinToString("") { "%02x".format(it) }.take(40)

    private fun places(server: String, address: String): Pair<File, File> {
        val name = key(address)

        return File(folder, "people/${safe(server)}/$name") to File(folder, "chats/${safe(server)}/$name")
    }

    private fun safe(server: String) = server.replace(Regex("[^A-Za-z0-9_-]"), "_").take(100)

    /** Pictures of people, which are kept wherever they are asked for. */
    fun markPerson(server: String, address: String) = synchronized(people) {
        val (person, chat) = places(server, address)

        if (people.add(person.path) && chat.exists() && !person.exists()) {
            person.parentFile?.mkdirs()
            chat.renameTo(person)
        }
        Unit
    }

    private fun isPerson(file: File) = synchronized(people) { file.path in people }

    /** `load` asks the server: the type and the content, or null when it gives none. */
    fun get(server: String, address: String, isPerson: Boolean, load: () -> Picture?): Picture? {
        val (person, chat) = places(server, address)

        if (isPerson) markPerson(server, address)

        for (file in listOf(person, chat)) read(file)?.let { return it }

        val fresh = load() ?: return null

        if (!fresh.type.startsWith("image/")) return fresh

        return Picture(fresh.type, Keeping(fresh.content, if (isPerson(person)) person else chat, fresh.type))
    }

    /** One that is there, without asking for it. */
    fun find(server: String, address: String): Picture? = places(server, address).toList().firstNotNullOfOrNull(::read)

    private fun read(file: File): Picture? = runCatching {
        if (!file.exists()) return null

        val content = file.inputStream().buffered()
        val type = StringBuilder()

        // the first line of the file
        while (true) {
            val next = content.read()

            if (next == -1) return null.also { content.close() }
            if (next == '\n'.code) break
            type.append(next.toChar())
        }
        file.setLastModified(System.currentTimeMillis())

        Picture(type.toString(), content)
    }.getOrNull()

    /** Writes what goes through, and keeps it once all of it did. */
    private inner class Keeping(input: InputStream, private val target: File, type: String) : FilterInputStream(input) {
        private val part = File(folder, "parts/${UUID.randomUUID()}")
        private var output: OutputStream? = runCatching {
            part.parentFile?.mkdirs()
            part.outputStream().buffered().apply { write("$type\n".toByteArray()) }
        }.getOrNull()
        private var size = 0L

        override fun read(): Int {
            val one = ByteArray(1)

            return if (read(one, 0, 1) == -1) -1 else one[0].toInt() and 0xff
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            val count = super.read(buffer, offset, length)

            if (count > 0) {
                size += count
                runCatching { if (size > LARGEST) drop() else output?.write(buffer, offset, count) }.onFailure { drop() }
            } else if (count == -1) finish()

            return count
        }

        private fun finish() {
            val done = output ?: return

            output = null
            runCatching {
                done.close()
                target.parentFile?.mkdirs()
                check(part.renameTo(target))
                keepToLimit(size)
            }.onFailure { part.delete() }
        }

        private fun drop() {
            runCatching { output?.close() }
            output = null
            part.delete()
        }

        override fun close() {
            // left halfway
            drop()
            super.close()
        }

        override fun markSupported() = false
    }

    private fun files(kind: String) = File(folder, kind).walkBottomUp().filter { it.isFile }

    /** Now and then, looking through all of them takes a while. */
    @Synchronized
    private fun keepToLimit(new: Long) {
        added += new

        if (added < CHECK_AFTER) return

        added = 0
        trim()
    }

    @Synchronized
    fun trim() {
        val most = limit()

        if (most <= 0) return

        val all = files("chats").toList().sortedBy { it.lastModified() }
        var size = all.sumOf { it.length() }

        for (file in all) {
            if (size <= most) break

            size -= file.length()
            file.delete()
        }
    }

    val chatsSize: Long get() = files("chats").sumOf { it.length() }
    val peopleSize: Long get() = files("people").sumOf { it.length() } + files("known").sumOf { it.length() }

    fun clearChats() {
        File(folder, "chats").deleteRecursively()
        File(folder, "parts").deleteRecursively()
    }

    fun forget(server: String) {
        for (kind in listOf("chats", "people")) File(folder, "$kind/${safe(server)}").deleteRecursively()
        known(server).delete()
    }

    private fun known(server: String) = File(folder, "known/${safe(server)}.json")

    /** The conversations of a server as they last were. */
    fun keepConversations(server: String, value: JSONObject) {
        runCatching {
            val file = known(server)
            val new = File(file.path + ".new")

            file.parentFile?.mkdirs()
            new.writeText(value.toString())
            new.renameTo(file)
        }
    }

    fun conversations(server: String): JSONObject? = runCatching { JSONObject(known(server).readText()) }.getOrNull()

    companion object {
        private const val LARGEST = 30L * 1024 * 1024
        private const val CHECK_AFTER = 20L * 1024 * 1024
        const val DEFAULT_LIMIT = 1024L * 1024 * 1024

        fun of(type: String, content: ByteArray) = Picture(type, ByteArrayInputStream(content))
    }
}
