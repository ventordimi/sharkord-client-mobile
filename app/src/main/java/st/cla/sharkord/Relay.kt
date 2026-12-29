package st.cla.sharkord

import org.json.JSONObject
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.URLDecoder
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/** The SOCKS5 proxy of a server. */
data class Proxy(val host: String, val port: Int, val username: String, val password: String) {
    fun toJson() = json("address" to "$host:$port", "username" to username, "password" to password)

    companion object {
        /** `socks5://user:password@host:port` works as an address too. */
        fun parse(typed: JSONObject): Proxy? {
            val address = typed.text("address")?.trim().orEmpty()
            val uri = runCatching { URI(if ("://" in address) address else "socks5://$address") }
                .getOrNull() ?: return null

            if (uri.scheme !in listOf("socks5", "socks5h") || uri.path !in listOf("", "/")) return null

            val host = uri.host ?: return null
            val login = uri.rawUserInfo?.split(':', limit = 2)?.map { URLDecoder.decode(it.replace("+", "%2B"), "UTF-8") }
            val username = login?.get(0) ?: typed.text("username").orEmpty()
            val password = if (login != null) login.getOrElse(1) { "" } else typed.text("password").orEmpty()

            // one byte holds their length
            if (username.toByteArray().size > 255 || password.toByteArray().size > 255) return null

            return Proxy(host, if (uri.port > 0) uri.port else 1080, username, password)
        }
    }
}

/**
 * The way of all webviews once a server has a proxy: Android knows one proxy for the whole
 * app. This one passes on what is for a server with a proxy to that, and all else directly.
 * The app's own requests to such a server take the same way.
 */
class Relay {
    private val listener = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    private val routes = ConcurrentHashMap<String, Proxy>()

    val port: Int get() = listener.localPort

    init {
        thread(isDaemon = true, name = "relay") {
            while (true) {
                val client = try {
                    listener.accept()
                } catch (_: IOException) {
                    break
                }

                thread(isDaemon = true, name = "relay-client") { client.use(::serve) }
            }
        }
    }

    fun route(host: String, proxy: Proxy?) {
        if (proxy == null) routes.remove(host.lowercase()) else routes[host.lowercase()] = proxy
    }

    /** What the page of a server with a proxy asks for elsewhere takes the same way. */
    fun follow(host: String, proxy: Proxy) {
        routes.putIfAbsent(host.lowercase(), proxy)
    }

    private fun serve(client: Socket) = runCatching {
        client.tcpNoDelay = true
        client.soTimeout = TIMEOUT

        val input = DataInputStream(client.getInputStream())
        val output = client.getOutputStream()

        if (input.readUnsignedByte() != VERSION) return@runCatching

        input.readFully(ByteArray(input.readUnsignedByte()))
        output.write(byteArrayOf(VERSION.toByte(), 0))

        input.readUnsignedByte()

        val command = input.readUnsignedByte()

        input.readUnsignedByte()

        val (host, address) = readHost(input)
        val port = input.readUnsignedShort()

        if (command != CONNECT) {
            refuse(client, 7)

            return@runCatching
        }

        val server = try {
            when (val proxy = routes[host.lowercase()]) {
                null -> connect(address?.let { InetSocketAddress(InetAddress.getByAddress(it), port) }
                    ?: InetSocketAddress(host, port))
                else -> connectThrough(proxy, host, address, port)
            }
        } catch (_: IOException) {
            refuse(client, 1)

            return@runCatching
        }

        server.use {
            output.write(byteArrayOf(5, 0, 0, 1, 0, 0, 0, 0, 0, 0))
            client.soTimeout = 0
            server.soTimeout = 0

            val back = thread(isDaemon = true, name = "relay-back") { pass(server, client) }

            pass(client, server)
            back.join()
        }
    }

    /** One end can be done while the other still speaks. */
    private fun pass(from: Socket, to: Socket) {
        try {
            copy(from.getInputStream(), to)
            to.shutdownOutput()
        } catch (_: IOException) {
            runCatching { from.close() }
            runCatching { to.close() }
        }
    }

    private fun copy(input: InputStream, to: Socket) {
        val output = to.getOutputStream()
        val buffer = ByteArray(32 * 1024)

        while (true) {
            val count = input.read(buffer)

            if (count < 0) return

            output.write(buffer, 0, count)
        }
    }

    private fun refuse(client: Socket, reason: Int) =
        client.getOutputStream().write(byteArrayOf(5, reason.toByte(), 0, 1, 0, 0, 0, 0, 0, 0))

    private fun connect(address: InetSocketAddress): Socket {
        if (address.isUnresolved) throw IOException("no such host")

        return Socket().apply {
            tcpNoDelay = true
            soTimeout = TIMEOUT
            connect(address, TIMEOUT)
        }
    }

    private fun readHost(input: DataInputStream): Pair<String, ByteArray?> = when (input.readUnsignedByte()) {
        1 -> ByteArray(4).also(input::readFully).let { InetAddress.getByAddress(it).hostAddress!! to it }
        3 -> String(ByteArray(input.readUnsignedByte()).also(input::readFully)) to null
        4 -> ByteArray(16).also(input::readFully).let { InetAddress.getByAddress(it).hostAddress!! to it }
        else -> throw IOException("an unknown kind of address")
    }

    private fun connectThrough(proxy: Proxy, host: String, address: ByteArray?, port: Int): Socket {
        val socket = connect(InetSocketAddress(proxy.host, proxy.port))

        try {
            val input = DataInputStream(socket.getInputStream())
            val output = socket.getOutputStream()
            val method = if (proxy.username.isEmpty()) 0 else 2

            output.write(byteArrayOf(5, 1, method.toByte()))

            if (input.readUnsignedByte() != VERSION || input.readUnsignedByte() != method) {
                throw IOException("the proxy wants another kind of login")
            }

            if (method == 2) {
                val name = proxy.username.toByteArray()
                val password = proxy.password.toByteArray()

                output.write(byteArrayOf(1, name.size.toByte()) + name + password.size.toByte() + password)
                input.readUnsignedByte()

                if (input.readUnsignedByte() != 0) throw IOException("the proxy does not accept the login")
            }

            // the proxy looks up the name, not this phone
            val target = when {
                address == null -> host.toByteArray().let { byteArrayOf(3, it.size.toByte()) + it }
                address.size == 4 -> byteArrayOf(1) + address
                else -> byteArrayOf(4) + address
            }

            output.write(byteArrayOf(5, 1, 0) + target + (port shr 8).toByte() + port.toByte())
            input.readUnsignedByte()

            if (input.readUnsignedByte() != 0) throw IOException("the proxy does not reach the server")

            input.readUnsignedByte()
            readHost(input)
            input.readUnsignedShort()

            return socket
        } catch (error: IOException) {
            socket.close()

            throw error
        }
    }

    private companion object {
        const val VERSION = 5
        const val CONNECT = 1
        const val TIMEOUT = 15_000
    }
}
