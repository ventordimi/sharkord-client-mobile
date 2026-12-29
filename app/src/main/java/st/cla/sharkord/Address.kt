package st.cla.sharkord

import java.net.URI
import java.net.URLDecoder

/** From what the user typed to the origin of a server. As `address.rs` of the desktop client. */
object Address {
    private fun isLocal(host: String): Boolean {
        if (host == "localhost" || host.endsWith(".local") || host == "[::1]") return true

        val parts = host.split('.').map { it.toIntOrNull() ?: return false }

        if (parts.size != 4) return false

        return parts[0] == 10 || parts[0] == 127 ||
            (parts[0] == 172 && parts[1] in 16..31) ||
            (parts[0] == 192 && parts[1] == 168) ||
            (parts[0] == 169 && parts[1] == 254)
    }

    /** Scheme, host and port as a browser writes them. */
    fun origin(url: String): String? {
        val uri = runCatching { URI(url.trim()) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase()
        // URI takes no host with letters of other languages
        val authority = uri.rawAuthority?.substringAfterLast('@') ?: return null
        val port = Regex(":(\\d{1,5})$").find(authority)?.groupValues?.get(1)?.toInt()
        val host = java.net.IDN.toASCII(authority.replace(Regex(":\\d*$"), "")).lowercase()

        if (scheme !in listOf("http", "https") || host.isEmpty() || (port ?: 1) !in 1..65535) return null

        val usual = if (scheme == "https") 443 else 80

        return "$scheme://$host" + if (port == null || port == usual) "" else ":$port"
    }

    fun parse(input: String): String? = runCatching {
        val typed = input.trim()

        if (typed.isEmpty() || typed.any(Char::isWhitespace)) return null
        if ("://" in typed) return origin(typed)

        val secure = origin("https://$typed") ?: return null
        val host = secure.removePrefix("https://").replace(Regex(":\\d+$"), "")

        if (isLocal(host)) origin("http://$typed") else secure
    }.getOrNull()

    /** The server in a `sharkord://add-server?url=…` link. */
    fun fromLink(link: String): String? {
        val query = link.substringAfter("sharkord://add-server?", "").ifEmpty {
            link.substringAfter("sharkord://add-server/?", "")
        }
        val value = query.split('&').firstOrNull { it.startsWith("url=") } ?: return null

        return runCatching { parse(URLDecoder.decode(value.removePrefix("url="), "UTF-8")) }.getOrNull()
    }
}
