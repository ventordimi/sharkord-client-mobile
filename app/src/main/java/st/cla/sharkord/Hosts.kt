package st.cla.sharkord

import android.content.res.AssetManager
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.InputStream

/**
 * The addresses of the app itself, `http://….localhost`. A browser takes them for safe ones,
 * and nothing of it reaches the network. The same as in the desktop client:
 * `app` has the screens, `files` the noise filter and the plugins for the pages, `plugin`
 * the parts of plugins for the app, `media` pictures of servers behind a proxy.
 */
class Hosts(
    private val assets: AssetManager,
    private val plugins: Plugins,
    private val programs: Programs,
    private val pictures: Pictures,
    private val httpOf: (serverId: String) -> Pair<OkHttpClient, String>?
) {
    /** Null for what is none of the app's. `isShell` is for the app's own screens. */
    fun answer(request: WebResourceRequest, isShell: Boolean): WebResourceResponse? {
        val host = request.url.host.orEmpty()

        if (!host.endsWith(".localhost") || request.url.port != -1) return null

        val response = runCatching {
            when (host.removeSuffix(".localhost")) {
                "app" -> if (isShell) screen(request.url) else null
                "files" -> file(request.url.path.orEmpty().trimStart('/'))
                "plugin" -> if (isShell) plugin(request) else null
                "media" -> if (isShell) picture(request.url) else null
                else -> null
            }
        }.getOrNull()

        return response ?: WebResourceResponse("text/plain", null, 404, "Not Found", emptyMap(), "".byteInputStream())
    }

    private fun respond(name: String, input: InputStream, headers: Map<String, String> = emptyMap()): WebResourceResponse {
        val kind = kindOf(name)
        val isText = kind.startsWith("text/") || kind == "application/json"

        return WebResourceResponse(
            kind,
            if (isText) "utf-8" else null,
            200,
            "OK",
            mapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "no-store") + headers,
            input
        )
    }

    private fun screen(url: Uri): WebResourceResponse {
        val path = url.path.orEmpty().trimStart('/').ifEmpty { "index.html" }

        require(".." !in path)

        return respond(path, assets.open("ui/$path"), if (path == "index.html") mapOf("Content-Security-Policy" to CSP) else emptyMap())
    }

    /** Nothing in them is a secret, any page may read them. */
    private fun file(path: String): WebResourceResponse? {
        if (path.startsWith("plugins/") && path.endsWith(".js")) {
            return plugins.script(path.removePrefix("plugins/").removeSuffix(".js"))?.let { respond(path, it.inputStream()) }
        }

        return if (path.startsWith("noise-filter/") && ".." !in path) respond(path, assets.open("ui/$path")) else null
    }

    private fun plugin(request: WebResourceRequest): WebResourceResponse? {
        val parts = request.url.pathSegments

        if (parts.size == 4 && parts[1] == "app") {
            return plugins.appFile(parts[0], parts[3])?.let { respond(parts[3], it.inputStream()) }
        }

        if (parts.size != 2 || parts[1] != "data") return null

        val file = programs.ownFile(parts[0], request.url.getQueryParameter("path") ?: return null) ?: return null

        return kept(file, request.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value)
    }

    /** What people send must not run. */
    private fun kept(file: File, range: String?): WebResourceResponse {
        val response = respond(
            file.name,
            file.inputStream(),
            mapOf(
                "Accept-Ranges" to "bytes",
                "X-Content-Type-Options" to "nosniff",
                "Content-Security-Policy" to "default-src 'none'; sandbox"
            )
        )
        val size = file.length()
        val asked = range?.let { Regex("bytes=(\\d+)-(\\d*)").matchEntire(it) }
        val first = asked?.groupValues?.get(1)?.toLongOrNull() ?: return response
        val last = asked.groupValues[2].toLongOrNull()?.coerceAtMost(size - 1) ?: (size - 1)

        if (first > last) return response

        // the webview skips to the first byte by itself, it only wants to be told that it can
        return WebResourceResponse(
            response.mimeType,
            response.encoding,
            206,
            "Partial Content",
            response.responseHeaders + ("Content-Range" to "bytes $first-$last/$size"),
            response.data
        )
    }

    /** `http://media.localhost/<server id>?url=<address of the picture>` */
    private fun picture(url: Uri): WebResourceResponse? {
        val id = url.pathSegments.firstOrNull() ?: return null
        val address = url.getQueryParameter("url") ?: return null
        val picture = pictures.get(id, address, isPerson = false) { fetch(id, address) } ?: return null

        return WebResourceResponse(picture.type, null, picture.content)
    }

    /** A picture in a chat, which the page of the server asks for. Null leaves it to the webview. */
    fun ofPage(id: String, request: WebResourceRequest): WebResourceResponse? {
        val path = request.url.path.orEmpty()
        val isPicture = request.method == "GET" && path.startsWith("/public/") && kindOf(path).startsWith("image/") &&
            request.requestHeaders.keys.none { it.equals("Range", true) }

        if (!isPicture) return null

        val picture = runCatching { pictures.get(id, request.url.toString(), isPerson = false) { fetch(id, request.url.toString()) } }
            .getOrNull() ?: return null

        return WebResourceResponse(
            picture.type, null, 200, "OK",
            // what people send must not run
            mapOf("Cache-Control" to "private, max-age=3600", "X-Content-Type-Options" to "nosniff", "Content-Security-Policy" to "default-src 'none'; style-src 'unsafe-inline'; sandbox"),
            picture.content
        )
    }

    private fun fetch(id: String, address: String): Pictures.Picture? {
        val (http, origin) = httpOf(id) ?: return null

        if (Address.origin(address) != origin) return null

        val response = http.newCall(Request.Builder().url(address).build()).execute()
        val kind = response.header("Content-Type").orEmpty().substringBefore(';')

        if (!response.isSuccessful || !kind.startsWith("image/")) {
            response.close()

            return null
        }

        return Pictures.Picture(kind, response.body.byteStream())
    }

    companion object {
        const val SHELL = "http://app.localhost"

        private const val CSP = "default-src 'self'; img-src 'self' data: blob: https: http:; " +
            "media-src 'self' data: blob: mediastream: http://plugin.localhost; font-src 'self' data:; " +
            "style-src 'self' 'unsafe-inline' http://plugin.localhost; " +
            "script-src 'self' blob: 'wasm-unsafe-eval' http://plugin.localhost; worker-src 'self' blob:; " +
            "connect-src 'self' data: blob: http://plugin.localhost"

        fun kindOf(name: String) = when (name.substringAfterLast('.').lowercase()) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "wasm" -> "application/wasm"
            "png" -> "image/png"
            "jpg", "jpeg", "jpe" -> "image/jpeg"
            "gif" -> "image/gif"
            "webp" -> "image/webp"
            "avif" -> "image/avif"
            "bmp" -> "image/bmp"
            "svg" -> "image/svg+xml"
            "mp4", "m4v" -> "video/mp4"
            "mov" -> "video/quicktime"
            "webm" -> "video/webm"
            "mkv" -> "video/x-matroska"
            "mp3" -> "audio/mpeg"
            "m4a", "aac" -> "audio/mp4"
            "ogg", "oga", "opus" -> "audio/ogg"
            "wav" -> "audio/wav"
            "flac" -> "audio/flac"
            else -> "application/octet-stream"
        }
    }
}
