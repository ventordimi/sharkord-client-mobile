package st.cla.sharkord

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Random

class BundleTest {
    private val large = ByteArray(3 * 1024 * 1024 + 17).also(Random(1)::nextBytes)
    private val files = mapOf("data.json" to "{\"a\":\"ж\"}".toByteArray(), "empty" to ByteArray(0), "b/c" to large)

    private fun write(secret: Bundle.Secret, files: Map<String, ByteArray>): ByteArray {
        val output = ByteArrayOutputStream()

        Bundle.Writer(output, secret).run {
            files.forEach { (name, content) -> add(name, content.size.toLong(), ByteArrayInputStream(content)) }
            finish()
        }

        return output.toByteArray()
    }

    private fun read(bytes: ByteArray, secret: Bundle.Secret): Map<String, ByteArray> {
        val found = LinkedHashMap<String, ByteArray>()

        Bundle.read(ByteArrayInputStream(bytes), secret) { name, _, content -> found[name] = content.readBytes() }

        return found
    }

    @Test
    fun carriesFilesAndNoticesChanges() {
        val key = Bundle.Secret.Key(ByteArray(32) { it.toByte() })
        val sealed = write(key, files)
        val found = read(sealed, key)

        assertEquals(files.keys, found.keys)
        files.forEach { (name, content) -> assertArrayEquals(content, found[name]) }

        // changed, cut off between two parts, with something after the end, and of another key
        assertThrows(Bundle.Broken::class.java) { read(sealed.copyOf().also { it[500_000] = (it[500_000] + 1).toByte() }, key) }
        assertThrows(Bundle.Broken::class.java) { read(sealed.copyOf(27 + 1024 * 1024 + 21), key) }
        assertThrows(Bundle.Broken::class.java) { read(sealed, Bundle.Secret.Key(ByteArray(32))) }
        assertThrows(Bundle.Broken::class.java) { read(sealed, Bundle.Secret.Password("no")) }
    }

    /** With a folder in SHARKORD_BUNDLES, where the test of the desktop client leaves its own. */
    @Test
    fun isTheSameAsOnTheDesktop() {
        val folder = File(System.getenv("SHARKORD_BUNDLES") ?: return)
        val secret = Bundle.Secret.Password("пароль 1")
        val all = mapOf("data.json" to "{\"a\":\"ж\"}".toByteArray(), "b" to ByteArray(1024 * 1024 + 5) { 7 })

        File(folder, "phone").writeBytes(write(secret, all))

        val found = read(File(folder, "desktop").readBytes(), secret)

        all.forEach { (name, content) -> assertArrayEquals(content, found[name]) }
    }
}
