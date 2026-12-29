package st.cla.sharkord

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.GZIPOutputStream

class RulesTest {
    @Test
    fun readsAddresses() {
        assertEquals("https://chat.example.com", Address.parse(" chat.example.com/x?y "))
        assertEquals("http://192.168.1.5:4991", Address.parse("192.168.1.5:4991"))
        assertEquals("http://localhost:4991", Address.parse("localhost:4991"))
        assertEquals("https://8.8.8.8", Address.parse("8.8.8.8"))
        assertEquals("http://x.dev", Address.parse("HTTP://X.dev:80/"))
        assertEquals("https://xn--e1afmkfd.xn--p1ai", Address.parse("пример.рф"))
        assertNull(Address.parse("ftp://x.dev"))
        assertNull(Address.parse(""))
        assertNull(Address.parse("a b"))
        assertEquals("https://x.dev", Address.fromLink("sharkord://add-server?url=https%3A%2F%2Fx.dev%2F"))
        assertNull(Address.fromLink("sharkord://other?url=x.dev"))
    }

    @Test
    fun readsProxies() {
        fun parse(address: String, username: String = "", password: String = "") =
            Proxy.parse(json("address" to address, "username" to username, "password" to password))

        assertEquals(Proxy("127.0.0.1", 1080, "", ""), parse("127.0.0.1"))
        assertEquals(Proxy("x.dev", 9, "a", "b"), parse("x.dev:9", "a", "b"))
        assertEquals(Proxy("x.dev", 9, "a", "b:c+"), parse("socks5://a:b%3Ac+@x.dev:9"))
        assertNull(parse("http://x.dev"))
        assertNull(parse(""))
    }

    @Test
    fun findsMentions() {
        val text = """<p>hi <span data-type="mention" data-user-id="7">@me</span></p>"""
        val role = """<span class="x" data-role-id="3" data-type="role-mention">@all</span>"""

        assertTrue(Mentions.has(text, 7, emptySet()))
        assertFalse(Mentions.has(text, 8, emptySet()))
        assertTrue(Mentions.has(role, 8, setOf(3)))
        assertFalse(Mentions.has("""data-user-id="7"""", 7, emptySet()))
        assertEquals("hi @me\na & b 😀", Mentions.toPlainText("$text<p>a &amp;  b <img alt=\"😀\" src=\"x\"></p>"))
    }

    @Test
    fun keepsSharedSettingsTidy() {
        val values = Shared.tidy(
            json(
                "themes-plugin:theme" to "a;b{}",
                "themes-plugin:custom" to """[{"id":"a","name":"b","bg":"red}"}]""",
                "themes-plugin:anim" to """{"on":true,"preset":"constructor","level":"soft"}""",
                "sharkord-mic-mode" to "open",
                "sharkord-auto-login-token" to "x"
            )
        )

        assertEquals(setOf("themes-plugin:custom", "themes-plugin:anim", "sharkord-mic-mode"), values.keys().asSequence().toSet())
        assertEquals("[]", values.getString("themes-plugin:custom"))
        assertEquals("""{"level":"soft","on":true}""", JSONObject(values.getString("themes-plugin:anim")).run { """{"level":"${get("level")}","on":${get("on")}}""" })

        val known = json("sharkord-mic-mode" to "open")

        assertEquals(0, Shared.merge(known, json("sharkord-mic-mode" to "ptt"), onlyMissing = true).length())
        assertEquals(1, Shared.merge(known, json("sharkord-mic-mode" to "ptt"), onlyMissing = false).length())
    }

    @Test
    fun nobodyIsTwoPeople() {
        val links = JSONArray(
            """[{"id":"a","members":[{"serverId":"x","userId":1},{"serverId":"y","userId":2}]},
               {"id":"b","members":[{"serverId":"x","userId":1},{"serverId":"z","userId":2}]}]"""
        )

        assertEquals(listOf("a"), Shared.tidyLinks(links).objects().map { it.getString("id") })
    }

    @Test
    fun aServerBehindAProxyShowsNoOtherPictures() {
        val people = JSONArray("""[{"userId":1,"name":"a","avatarUrl":"https://x.dev/a.png"}]""")

        assertTrue((Reported.answer(people, "http://media.localhost/a?url=") as JSONArray).getJSONObject(0).isNull("avatarUrl"))
        assertEquals("https://x.dev/a.png", (Reported.answer(people, null) as JSONArray).getJSONObject(0).getString("avatarUrl"))
        assertNull(Reported.answer(JSONObject(), null))
    }

    @Test
    fun namesDownloads() {
        assertEquals("фото.png", Downloads.nameOf("attachment; filename=\"x.png\"; filename*=UTF-8''%D1%84%D0%BE%D1%82%D0%BE.png", ""))
        assertEquals("a \"b\".txt".replace('"', '_'), Downloads.nameOf("attachment; filename=\"a \\\"b\\\".txt\"", ""))
        assertEquals("a b.txt", Downloads.nameOf(null, "https://x.dev/public/a%20b.txt?accessToken=1"))
        assertEquals("passwd", Downloads.tidy("../../etc/passwd"))
        assertEquals("file", Downloads.tidy(""))
    }

    private fun tar(vararg files: Pair<String, String>): File {
        val bytes = ByteArrayOutputStream()

        GZIPOutputStream(bytes).use { out ->
            for ((name, text) in files) {
                val header = ByteArray(512)
                val content = text.toByteArray()

                name.toByteArray().copyInto(header)
                "%011o".format(content.size).toByteArray().copyInto(header, 124)
                header[156] = '0'.code.toByte()
                out.write(header)
                out.write(content)
                out.write(ByteArray((512 - content.size % 512) % 512))
            }

            out.write(ByteArray(1024))
        }

        return File.createTempFile("plugin", null).apply { deleteOnExit(); writeBytes(bytes.toByteArray()) }
    }

    private val simple = """{"id":"x","name":"N","author":"A","description":"D","version":"1","sdkVersion":3}"""
    private val withApp = """{"id":"x","name":"N","author":"A","description":"D","version":"1","sdkVersion":3,
        "app":{"sdkVersion":1,"program":{"name":"core","dataVariable":"CORE_DATA"}}}"""

    private fun reasonOf(vararg files: Pair<String, String>) =
        runCatching { Archive.read(tar(*files), "android-arm64") }.exceptionOrNull()?.message

    @Test
    fun readsPlugins() {
        val plain = Archive.read(tar("x/manifest.json" to simple, "x/client/index.js" to "1", "../../evil" to "2"), "android-arm64")

        assertEquals("1", String(plain.script!!))

        val files = arrayOf("x/manifest.json" to withApp, "x/app/index.js" to "1", "x/app/../../evil.js" to "2", "x/bin/linux/core" to "3")
        val full = Archive.read(tar(*files, "x/bin/android-arm64/core" to "4"), "android-arm64")

        assertEquals(setOf("index.js"), full.app.keys)
        assertEquals("4", String(full.program!!))
        assertEquals("plugin-other-system", reasonOf(*files))
        assertEquals("plugin-needs-server", runCatching { full.withoutApp() }.exceptionOrNull()?.message)
    }

    @Test
    fun refusesWhatDoesNotWorkHere() {
        assertEquals("plugin-invalid", reasonOf("x/manifest.json" to simple.replace("\"x\"", "\"../x\""), "x/client/index.js" to ""))
        assertEquals("plugin-other-sdk", reasonOf("x/manifest.json" to simple.replace(":3", ":2"), "x/client/index.js" to ""))
        assertEquals("plugin-needs-server", reasonOf("x/manifest.json" to simple))
        assertEquals("plugin-needs-server", reasonOf("x/manifest.json" to simple, "x/client/index.js" to "a.executePluginAction()"))
        assertFalse(Archive.isVariable("LD_PRELOAD"))
        assertFalse(Archive.isFileName("../a"))
    }
}
