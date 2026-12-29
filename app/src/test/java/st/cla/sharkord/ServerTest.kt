package st.cla.sharkord

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.DataInputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Against a real server, `SHARKORD_TEST_URL`, filled by `bun run seed:mock`. Left out without one. */
class ServerTest {
    private val url = System.getenv("SHARKORD_TEST_URL")
    private val http = OkHttpClient()
    private val heard = LinkedBlockingQueue<Pair<String, Any>>()

    private val events = object : Link.Events {
        override fun onConnection(state: String) = heard.put("connection" to state)
        override fun onRefused(reason: String) = heard.put("refused" to reason)
        override fun onUnread(count: Int, isMentioned: Boolean) = heard.put("unread" to count)
        override fun onDirectMessages(value: JSONObject) = heard.put("direct" to value)
        override fun onMessage(message: Letter) = heard.put("message" to message)
        override fun onRead(channelId: Long) = heard.put("read" to channelId)
    }

    private fun login(client: OkHttpClient, name: String): String {
        val body = json("identity" to name, "password" to "password123").toString().toRequestBody("application/json".toMediaType())

        return client.newCall(Request.Builder().url("$url/login").post(body).build()).execute().use {
            JSONObject(it.body.string()).getString("token")
        }
    }

    private fun await(kind: String, isRight: (Any) -> Boolean = { true }): Any {
        while (true) {
            val (name, value) = heard.poll(10, TimeUnit.SECONDS) ?: throw AssertionError("nothing came for $kind")

            if (name == kind && isRight(value)) return value
        }
    }

    private fun link(client: OkHttpClient, token: String, listener: Link.Events = events) =
        Link(client, url!!, Session(token), "ru", Executors.newSingleThreadScheduledExecutor(), listener)

    @Test
    fun hearsOfMessages() {
        assumeTrue(url != null)

        val link = link(http, login(http, "admin"))

        link.start()
        await("connection") { it == "connected" }

        val unread = await("unread") as Int
        val direct = await("direct") as JSONObject
        val people = LinkedBlockingQueue<JSONArray>()

        link.people(people::put)

        val everyone = people.poll(5, TimeUnit.SECONDS)!!

        println("unread $unread, ${direct.list("conversations").length()} conversations, ${everyone.length()} people")
        assertTrue(direct.list("conversations").length() > 0 && everyone.length() > 5)

        // someone writes to the admin
        val writer = System.getenv("SHARKORD_TEST_USER") ?: return link.stop()

        send(login(http, writer), direct.long("ownUserId")!!)

        val message = await("message") as Letter

        println("${message.sender}, ${message.picture}, ${message.target}")
        assertEquals("hello <there>", message.text)
        assertTrue(message.target!!.getBoolean("isDm") && message.place == null && message.hasButtons)
        assertEquals(unread + 1, await("unread") { it == unread + 1 })

        // the buttons of its notification
        val channel = message.target!!.getLong("channelId")
        val answers = LinkedBlockingQueue<String>()

        link.send(json("channelId" to channel, "content" to Mentions.toHtml("back & <forth>\nagain"), "files" to JSONArray())) { answers.put(it ?: "sent") }
        assertEquals("sent", answers.poll(5, TimeUnit.SECONDS))
        link.send(json("channelId" to 999_999, "content" to "<p>x</p>", "files" to JSONArray())) { answers.put(it ?: "sent") }
        assertTrue(answers.poll(5, TimeUnit.SECONDS) != "sent")
        link.markAsRead(channel) { answers.put(it ?: "read") }
        assertEquals("read", answers.poll(5, TimeUnit.SECONDS))
        assertEquals(channel, await("read"))
        link.stop()
    }

    @Test
    fun aWrongLoginIsNotTriedAgain() {
        assumeTrue(url != null)

        val link = link(http, "wrong")

        link.start()
        await("connection") { it == "signed-out" }
        link.stop()
    }

    /** The few calls of the client that send a message. */
    private fun send(token: String, to: Long) {
        val answers = LinkedBlockingQueue<JSONObject>()
        val socket = http.newWebSocket(Request.Builder().url("$url/?connectionParams=1").build(), object : okhttp3.WebSocketListener() {
            override fun onMessage(webSocket: okhttp3.WebSocket, text: String) {
                if (text.startsWith("{")) answers.put(JSONObject(text))
            }
        })
        var id = 0
        val ask = { method: String, path: String, input: JSONObject? ->
            id += 1
            socket.send(json("id" to id, "jsonrpc" to "2.0", "method" to method, "params" to JSONObject().put("path", path).apply { if (input != null) put("input", input) }).toString())
            answers.poll(5, TimeUnit.SECONDS)!!.getJSONObject("result").opt("data")
        }

        socket.send(json("method" to "connectionParams", "data" to json("token" to token)).toString())

        val hash = (ask("query", "others.handshake", null) as JSONObject).getString("handshakeHash")

        ask("query", "others.joinServer", json("handshakeHash" to hash))

        val channel = (ask("mutation", "dms.open", json("userId" to to)) as JSONObject).getLong("channelId")

        ask("mutation", "messages.send", json("channelId" to channel, "content" to "<p>hello &lt;there&gt;</p>", "files" to JSONArray()))
        socket.close(1000, null)
    }

    /** A small SOCKS5 server that wants a login, and counts who comes by. */
    private class Socks : AutoCloseable {
        val asked = LinkedBlockingQueue<String>()
        private val listener = ServerSocket(0)
        val port get() = listener.localPort

        init {
            thread(isDaemon = true) {
                while (true) {
                    val client = runCatching { listener.accept() }.getOrNull() ?: break

                    thread(isDaemon = true) {
                        val input = DataInputStream(client.getInputStream())
                        val output = client.getOutputStream()

                        input.readByte()
                        input.readFully(ByteArray(input.readUnsignedByte()))
                        output.write(byteArrayOf(5, 2))
                        input.readByte()

                        val name = String(ByteArray(input.readUnsignedByte()).also(input::readFully))
                        val password = String(ByteArray(input.readUnsignedByte()).also(input::readFully))

                        output.write(byteArrayOf(1, if (name == "me" && password == "secret") 0 else 1))
                        input.readFully(ByteArray(3))

                        val host = when (input.readByte().toInt()) {
                            3 -> String(ByteArray(input.readUnsignedByte()).also(input::readFully))
                            else -> ByteArray(4).also(input::readFully).joinToString(".") { (it.toInt() and 255).toString() }
                        }
                        val port = input.readUnsignedShort()

                        asked.put("$host:$port")

                        val server = java.net.Socket("127.0.0.1", port)

                        output.write(byteArrayOf(5, 0, 0, 1, 0, 0, 0, 0, 0, 0))
                        thread(isDaemon = true) { runCatching { server.getInputStream().copyTo(output) } }
                        runCatching { input.copyTo(server.getOutputStream()) }
                    }
                }
            }
        }

        override fun close() = listener.close()
    }

    @Test
    fun aServerWithAProxyIsReachedThroughItOnly() {
        assumeTrue(url != null)

        Socks().use { socks ->
            val relay = Relay()
            val client = http.newBuilder()
                .proxy(java.net.Proxy(java.net.Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", relay.port))).build()
            val port = url!!.substringAfterLast(':')

            // not a name this computer knows
            relay.route("far.example", Proxy("127.0.0.1", socks.port, "me", "secret"))
            client.newCall(Request.Builder().url("http://far.example:$port/info").build()).execute().use {
                assertTrue(it.isSuccessful && "serverId" in it.body.string())
            }
            assertEquals("far.example:$port", socks.asked.poll())

            // all others go directly
            client.newCall(Request.Builder().url("$url/info").build()).execute().use { assertTrue(it.isSuccessful) }
            assertEquals(null, socks.asked.poll())

            relay.route("far.example", Proxy("127.0.0.1", socks.port, "me", "wrong"))
            assertTrue(runCatching { client.newBuilder().build().newCall(Request.Builder().url("http://far.example:$port/healthz").header("Connection", "close").cacheControl(okhttp3.CacheControl.FORCE_NETWORK).build()).execute() }.isFailure || socks.asked.isEmpty())
        }
    }
}
