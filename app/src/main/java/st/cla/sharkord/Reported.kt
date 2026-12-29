package st.cla.sharkord

import org.json.JSONArray
import org.json.JSONObject

/**
 * What a server's page tells the app's screens. A page can send anything, so only what has
 * the right shape goes on, and nothing that would load a picture around the server's proxy.
 * As `reported.rs` of the desktop client.
 */
object Reported {
    private const val PEOPLE = 5000
    private const val NAME_LENGTH = 200

    private fun tidy(person: JSONObject, prefix: String?): JSONObject? {
        val id = person.long("userId") ?: return null
        val name = person.text("name") ?: return null
        val isFine = { url: String ->
            url.startsWith("data:") ||
                if (prefix != null) url.startsWith(prefix) else url.startsWith("https://") || url.startsWith("http://")
        }
        val emojis = JSONObject()

        person.optJSONObject("emojis")?.let { all ->
            for (key in all.keys()) all.text(key)?.takeIf(isFine)?.let { emojis.put(key, it) }
        }

        return json(
            "userId" to id,
            "name" to name.take(NAME_LENGTH),
            "emojis" to emojis,
            "avatarUrl" to person.text("avatarUrl")?.takeIf(isFine),
            "isOnline" to person.optBoolean("isOnline")
        ).apply {
            person.long("channelId")?.let { put("channelId", it) }
            person.opt("lastMessageAt")?.takeIf { it is Number || it is String }?.let { put("lastMessageAt", it) }
            person.long("unread")?.let { put("unread", it) }
        }
    }

    private fun people(list: JSONArray, prefix: String?) =
        list.objects().take(PEOPLE).mapNotNull { tidy(it, prefix) }.toJson()

    fun directMessages(value: JSONObject, prefix: String?) = json(
        "isConnected" to value.optBoolean("isConnected"),
        "isEnabled" to value.optBoolean("isEnabled", true),
        "ownUserId" to value.long("ownUserId"),
        "conversations" to people(value.list("conversations"), prefix)
    )

    /** The list of people is the one with pictures, other answers are empty or tell how far something is. */
    fun answer(value: Any?, prefix: String?): Any? = when (value) {
        is Boolean, is Number -> value
        is JSONArray -> people(value, prefix)
        else -> null
    }
}
