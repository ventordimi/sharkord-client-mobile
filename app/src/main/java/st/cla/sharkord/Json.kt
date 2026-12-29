package st.cla.sharkord

import org.json.JSONArray
import org.json.JSONObject

fun json(vararg entries: Pair<String, Any?>) = JSONObject().apply {
    for ((name, value) in entries) put(name, value ?: JSONObject.NULL)
}

fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull(::optJSONObject)

fun JSONArray.strings(): List<String> = (0 until length()).mapNotNull { opt(it) as? String }

fun JSONArray.longs(): List<Long> = (0 until length()).mapNotNull { (opt(it) as? Number)?.toLong() }

/** Null for what is missing and for what is no text, `optString` makes "null" of that. */
fun JSONObject.text(name: String): String? = opt(name) as? String

fun JSONObject.long(name: String): Long? = (opt(name) as? Number)?.toLong()

fun JSONObject.list(name: String): JSONArray = optJSONArray(name) ?: JSONArray()

fun JSONObject.copy() = JSONObject(toString())

fun Iterable<Any?>.toJson() = JSONArray().also { all -> forEach { all.put(it ?: JSONObject.NULL) } }
