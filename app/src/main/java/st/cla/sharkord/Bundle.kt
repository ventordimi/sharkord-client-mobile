package st.cla.sharkord

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The file everything is carried over in, to another device and as a backup. The same as
 * `bundle.rs` of the desktop client writes and reads, which describes it.
 */
object Bundle {
    private val MAGIC = "SHARKORD1\n".toByteArray()
    private const val SALT = 16
    private const val PART = 1024 * 1024
    private const val TAG = 16
    private const val ROUNDS = 300_000
    private const val MAX_NAME = 1024
    const val KEY = 32

    class Broken : IOException("transfer-broken")

    sealed interface Secret {
        class Key(val key: ByteArray) : Secret
        class Password(val password: String) : Secret
    }

    private fun Secret.keyFor(salt: ByteArray) = SecretKeySpec(
        when (this) {
            is Secret.Key -> key
            is Secret.Password -> derive(password.toByteArray(), salt)
        },
        "AES"
    )

    /** PBKDF2, the one of the system does not say how it reads other letters than Latin ones. */
    private fun derive(password: ByteArray, salt: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(password, "HmacSHA256")) }
        var last = mac.doFinal(salt + byteArrayOf(0, 0, 0, 1))
        val key = last.copyOf()

        repeat(ROUNDS - 1) {
            last = mac.doFinal(last)
            for (index in key.indices) key[index] = (key[index].toInt() xor last[index].toInt()).toByte()
        }

        return key
    }

    /** What the two devices know each other by, without the key itself on the way. */
    fun token(key: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(key + "path".toByteArray())
        .take(16).joinToString("") { "%02x".format(it) }

    private fun cipher(mode: Int, key: SecretKeySpec, number: Long, mark: Byte) = Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, key, GCMParameterSpec(TAG * 8, ByteBuffer.allocate(12).putInt(0).putLong(number).array()))
        updateAAD(byteArrayOf(mark))
    }

    class Writer(private val output: OutputStream, secret: Secret) {
        private val salt = ByteArray(SALT).also(SecureRandom()::nextBytes)
        private val key = secret.keyFor(salt)
        private val buffer = ByteArrayOutputStream(PART)
        private var number = 0L

        init {
            output.write(MAGIC)
            output.write(if (secret is Secret.Key) 0 else 1)
            output.write(salt)
        }

        private fun seal(isLast: Boolean) {
            val mark: Byte = if (isLast) 1 else 0
            val part = cipher(Cipher.ENCRYPT_MODE, key, number, mark).doFinal(buffer.toByteArray())

            buffer.reset()
            number += 1
            output.write(mark.toInt())
            output.write(ByteBuffer.allocate(4).putInt(part.size).array())
            output.write(part)
        }

        private fun put(bytes: ByteArray, length: Int = bytes.size) {
            var start = 0

            while (start < length) {
                if (buffer.size() == PART) seal(false)

                val count = minOf(length - start, PART - buffer.size())

                buffer.write(bytes, start, count)
                start += count
            }
        }

        /** `content` has to have at least `size` bytes, a file may have grown meanwhile. */
        fun add(name: String, size: Long, content: InputStream) {
            val bytes = name.toByteArray()

            put(ByteBuffer.allocate(2).putShort(bytes.size.toShort()).array())
            put(bytes)
            put(ByteBuffer.allocate(8).putLong(size).array())

            val chunk = ByteArray(64 * 1024)
            var left = size

            while (left > 0) {
                val count = content.read(chunk, 0, minOf(left, chunk.size.toLong()).toInt())

                if (count < 0) throw EOFException()

                put(chunk, count)
                left -= count
            }
        }

        fun finish() {
            put(byteArrayOf(0, 0))
            seal(true)
            output.flush()
        }
    }

    /** What was sealed, as one stream. */
    private class Opened(private val input: DataInputStream, private val key: SecretKeySpec) : InputStream() {
        private var part = ByteArray(0)
        private var place = 0
        private var number = 0L
        private var isOver = false

        private fun fill(): Boolean {
            while (place == part.size) {
                if (isOver) return false

                val mark = input.readByte()
                val length = input.readInt()

                if (mark !in 0..1 || length !in TAG..PART + TAG) throw Broken()

                val sealed = ByteArray(length).also(input::readFully)

                part = try {
                    cipher(Cipher.DECRYPT_MODE, key, number, mark).doFinal(sealed)
                } catch (_: AEADBadTagException) {
                    throw Broken()
                }
                place = 0
                number += 1
                isOver = mark.toInt() == 1
            }

            return true
        }

        override fun read(): Int = if (fill()) part[place++].toInt() and 0xff else -1

        override fun read(target: ByteArray, offset: Int, length: Int): Int {
            if (length == 0) return 0
            if (!fill()) return -1

            val count = minOf(length, part.size - place)

            part.copyInto(target, offset, place, place + count)
            place += count

            return count
        }
    }

    /** Of one file, whoever reads does not get beyond its end. */
    private class Limited(private val input: InputStream, var left: Long) : InputStream() {
        override fun read(): Int {
            if (left == 0L) return -1

            return input.read().also { if (it < 0) throw EOFException() else left -= 1 }
        }

        override fun read(target: ByteArray, offset: Int, length: Int): Int {
            if (length == 0) return 0
            if (left == 0L) return -1

            val count = input.read(target, offset, minOf(length.toLong(), left).toInt())

            if (count < 0) throw EOFException()

            left -= count

            return count
        }
    }

    /** `use` gets the files one after the other. Throws when anything was changed or is missing. */
    fun read(source: InputStream, secret: Secret, use: (name: String, size: Long, content: InputStream) -> Unit) {
        try {
            val input = DataInputStream(source)
            val magic = ByteArray(MAGIC.size).also(input::readFully)
            val mode = input.readByte().toInt()
            val salt = ByteArray(SALT).also(input::readFully)

            if (!magic.contentEquals(MAGIC) || mode != (if (secret is Secret.Key) 0 else 1)) throw Broken()

            val files = DataInputStream(Opened(input, secret.keyFor(salt)))

            while (true) {
                val length = files.readUnsignedShort()

                if (length == 0) break
                if (length > MAX_NAME) throw Broken()

                val name = String(ByteArray(length).also(files::readFully))
                val size = files.readLong()

                if (size < 0) throw Broken()

                val content = Limited(files, size)

                use(name, size, content)

                // what nobody wanted
                val rest = ByteArray(64 * 1024)

                while (content.read(rest) >= 0) Unit
            }

            // nothing after the end, and the last part was the last one
            if (files.read() != -1) throw Broken()
        } catch (_: EOFException) {
            throw Broken()
        }
    }
}
