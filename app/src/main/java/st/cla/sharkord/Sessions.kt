package st.cla.sharkord

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The logins the pages have, for the connections without a page. Kept with a key that does
 * not leave the phone. It is the token of the server and never a password.
 */
class Sessions(context: Context) {
    private val kept = context.getSharedPreferences("sessions", Context.MODE_PRIVATE)
    private val known = HashMap<String, Session>()

    operator fun get(id: String): Session? = known[id] ?: read(id)?.also { known[id] = it }

    fun take(id: String, value: JSONObject) {
        val token = value.text("token")?.takeIf { it.length in 1..8192 }

        if (token == null) {
            forget(id)

            return
        }

        known[id] = parse(token, value)

        if (value.optBoolean("isKept")) {
            runCatching { kept.edit().putString(id, encrypt(value.toString())).apply() }
        } else {
            kept.edit().remove(id).apply()
        }
    }

    fun forget(id: String) {
        known.remove(id)
        kept.edit().remove(id).apply()
    }

    private fun parse(token: String, value: JSONObject) = Session(
        token = token,
        notifiesAll = value.optBoolean("all", true),
        onlyMentions = value.optBoolean("mentions"),
        notifiesDirect = value.optBoolean("direct", true),
        notifiesReplies = value.optBoolean("replies", true),
        mutedChannels = value.list("muted").longs().toSet(),
        isKept = value.optBoolean("isKept")
    )

    private fun read(id: String): Session? = runCatching {
        val value = JSONObject(decrypt(kept.getString(id, null) ?: return null))

        parse(value.getString("token"), value)
    }.getOrNull()

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(STORE).apply { load(null) }

        (store.getKey(NAME, null) as? SecretKey)?.let { return it }

        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).run {
            init(
                KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            )
            generateKey()
        }
    }

    private fun encrypt(text: String): String {
        val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, key()) }

        return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
    }

    private fun decrypt(text: String): String {
        val bytes = Base64.decode(text, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(CIPHER)

        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV))

        return String(cipher.doFinal(bytes, IV, bytes.size - IV))
    }

    private companion object {
        const val STORE = "AndroidKeyStore"
        const val NAME = "sessions"
        const val CIPHER = "AES/GCM/NoPadding"
        const val IV = 12
    }
}
