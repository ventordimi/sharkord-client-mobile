package st.cla.sharkord

import android.net.Uri

/**
 * Where a server's page may go: anywhere on its own origin. Other addresses open in the
 * browser, except while signing in through an identity provider, which has to come back.
 */
class Navigation(private val origin: String) {
    private var signingInSince = 0L

    /** Whether the page is one of the server. */
    var isHome = true
        private set

    fun isAllowed(url: Uri, now: Long): Boolean {
        val scheme = url.scheme.orEmpty().lowercase()

        if (Address.origin(url.toString()) == origin) {
            signingInSince = if (url.path == "/oidc/login") now else 0
            isHome = true

            return true
        }

        val isOfTheApp = url.host.orEmpty().endsWith(".localhost")
        val isSignInSite = signingInSince > 0 && now - signingInSince < SIGN_IN_TIME &&
            scheme in listOf("http", "https") && !isOfTheApp

        if (isSignInSite) isHome = false

        return isSignInSite || scheme == "about" || scheme == "blob"
    }

    private companion object {
        const val SIGN_IN_TIME = 10 * 60_000L
    }
}
