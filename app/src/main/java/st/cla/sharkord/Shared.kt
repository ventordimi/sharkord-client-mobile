package st.cla.sharkord

import org.json.JSONArray
import org.json.JSONObject

/** Settings that are the same on every server. As `shared.rs` of the desktop client. */
object Shared {
    private const val DEVICES = "sharkord-devices-settings"
    private const val MIC_MODE = "sharkord-mic-mode"
    private const val THEME = "themes-plugin:theme"
    private const val CUSTOM = "themes-plugin:custom"
    private const val ANIMATION = "themes-plugin:anim"
    private const val MAX_LENGTH = 64 * 1024

    // no hotkeys, a phone has none
    private val NAMES = setOf(MIC_MODE, DEVICES, THEME, CUSTOM, ANIMATION)
    private val COLORS = listOf("bg", "card", "surface", "fg", "primary", "danger")
    private val COLOR = Regex("#[0-9a-fA-F]{6}")

    /** Rebuilt from what is known, its values become CSS in the app and on every server. */
    private fun customThemes(text: String): String {
        val themes = runCatching { JSONArray(text).objects() }.getOrDefault(emptyList())

        return themes.mapNotNull { theme ->
            val tidy = JSONObject()

            for (field in listOf("id", "name")) tidy.put(field, theme.text(field) ?: return@mapNotNull null)
            for (field in COLORS) {
                tidy.put(field, theme.text(field)?.takeIf(COLOR::matches) ?: return@mapNotNull null)
            }

            tidy
        }.toJson().toString()
    }

    private fun animation(text: String): String {
        val value = runCatching { JSONObject(text) }.getOrDefault(JSONObject())
        val tidy = JSONObject()

        for (field in listOf("on", "custom")) (value.opt(field) as? Boolean)?.let { tidy.put(field, it) }
        for (field in listOf("level", "preset")) {
            value.text(field)
                ?.takeIf { it != "constructor" && it.matches(Regex("[a-z-]*")) }
                ?.let { tidy.put(field, it) }
        }

        return tidy.toString()
    }

    /** What any source sends, checked for what the themes would choke on. */
    fun tidy(values: JSONObject): JSONObject {
        val tidy = JSONObject()

        for (name in values.keys()) {
            val value = values.text(name) ?: continue

            if (name !in NAMES || value.length > MAX_LENGTH) continue

            when (name) {
                CUSTOM -> tidy.put(name, customThemes(value))
                ANIMATION -> tidy.put(name, animation(value))
                THEME -> if (value.matches(Regex("[A-Za-z0-9_-]*"))) tidy.put(name, value)
                else -> tidy.put(name, value)
            }
        }

        return tidy
    }

    fun leaveDevices(values: JSONObject) {
        values.remove(MIC_MODE)
        values.remove(DEVICES)
    }

    /** Takes over what is new and returns it. `onlyMissing` keeps what is there. */
    fun merge(values: JSONObject, changes: JSONObject, onlyMissing: Boolean): JSONObject {
        val changed = JSONObject()

        for (name in changes.keys()) {
            val current = values.text(name)
            val value = changes.getString(name)

            if (current == null || (!onlyMissing && current != value)) changed.put(name, value)
        }

        for (name in changed.keys()) values.put(name, changed.getString(name))

        return changed
    }

    /** Nobody can be two people, and a link of one is none. */
    fun tidyLinks(links: JSONArray): JSONArray {
        val seen = mutableSetOf<Pair<String, Long>>()

        return links.objects().mapNotNull { link ->
            val id = link.text("id") ?: return@mapNotNull null
            val members = link.list("members").objects().filter { member ->
                val server = member.text("serverId")
                val user = member.long("userId")

                server != null && user != null && seen.add(server to user)
            }

            if (members.size > 1) json("id" to id, "members" to members.toJson()) else null
        }.toJson()
    }
}
