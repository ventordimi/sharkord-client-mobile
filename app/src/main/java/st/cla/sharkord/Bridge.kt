package st.cla.sharkord

import android.webkit.WebView
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import android.util.Base64
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/**
 * What a webview can ask of the app, see ui/inject/bridge.js. The object it speaks to is only
 * given to `origin`, and the answer to who may do what is in Commands.kt.
 */
class Bridge(
    private val scope: CoroutineScope,
    private val cache: File,
    private val answer: suspend (command: String, args: JSONObject) -> Any?
) {
    private val bodies = HashMap<String, File>()

    fun connect(web: WebView, origin: String) {
        WebViewCompat.addWebMessageListener(web, "__sharkordPort", setOf(origin)) { _, message, _, isMainFrame, reply ->
            val text = message.data.takeIf { message.type == WebMessageCompat.TYPE_STRING && isMainFrame }
            val call = text?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return@addWebMessageListener

            scope.launch {
                val result = JSONObject().put("id", call.optLong("id"))

                try {
                    val value = run(call.text("command").orEmpty(), call.optJSONObject("args") ?: JSONObject())

                    result.put("value", if (value == null || value == Unit) JSONObject.NULL else value)
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Exception) {
                    result.put("error", error.message ?: error.javaClass.simpleName)
                }

                // the page may be gone by now
                runCatching { reply.postMessage(result.toString()) }
            }
        }
    }

    private suspend fun run(command: String, args: JSONObject): Any? {
        if (command == "put_body") return putBody(args.text("body"), args.text("part").orEmpty())

        val file = args.text("body")?.let(bodies::remove)

        try {
            return answer(command, args.apply { if (file != null) put("body", file) })
        } finally {
            file?.delete()
        }
    }

    /** Bytes come in parts, which make up a file until the call that they are for. */
    private suspend fun putBody(id: String?, part: String): String {
        val name = id?.takeIf(bodies::containsKey) ?: UUID.randomUUID().toString().also { fresh ->
            check(bodies.size < 8) { "too much at once" }

            bodies[fresh] = File(File(cache, "bodies").apply { mkdirs() }, fresh)
        }
        val file = bodies.getValue(name)

        withContext(Dispatchers.IO) {
            check(file.length() < MAX_BODY) { "too large" }
            FileOutputStream(file, true).use { it.write(Base64.decode(part, Base64.DEFAULT)) }
        }

        return name
    }

    private companion object {
        const val MAX_BODY = 512L * 1024 * 1024
    }
}

/** The body of a call as a file, see `putBody`. */
val JSONObject.body: File get() = opt("body") as? File ?: throw IllegalArgumentException("no body")

fun WebView.emit(function: String, event: String, payload: Any?) {
    val text = when (payload) {
        null -> "null"
        is JSONObject, is JSONArray, is Boolean, is Number -> payload.toString()
        else -> JSONObject.quote(payload.toString())
    }

    evaluateJavascript("$function(${JSONObject.quote(event)}, $text)", null)
}
