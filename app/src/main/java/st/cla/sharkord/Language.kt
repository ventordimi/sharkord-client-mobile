package st.cla.sharkord

import android.content.res.Resources

/** The language of the phone, until the user picks another. */
object Language {
    // those the Sharkord client has. the app's own screens have the first two
    private val KNOWN = listOf("en", "ru", "cs", "es", "fr", "it", "zh", "pt-BR", "tr")

    fun ofPages(chosen: String?): String {
        val wanted = (chosen ?: Resources.getSystem().configuration.locales[0].toLanguageTag()).substringBefore('-').lowercase()

        return KNOWN.firstOrNull { it.substringBefore('-') == wanted } ?: "en"
    }

    fun ofApp(chosen: String?) = if (ofPages(chosen) == "ru") "ru" else "en"
}
