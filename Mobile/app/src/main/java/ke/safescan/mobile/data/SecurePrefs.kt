package ke.safescan.mobile.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import ke.safescan.mobile.net.AppJson
import ke.safescan.mobile.net.User

/**
 * The ONLY thing the app writes to disk: server address, demo toggle, and the login
 * (JWT + staff user). All encrypted with a key held in the Android Keystore.
 * Patient data is never stored.
 */
class SecurePrefs(context: Context) {
    private val prefs: SharedPreferences = open(context)

    var serverUrl: String?
        get() = prefs.getString(K_SERVER, null)
        set(v) = prefs.edit { putString(K_SERVER, v) }

    var demoMode: Boolean
        get() = prefs.getBoolean(K_DEMO, false) // off by default
        set(v) = prefs.edit { putBoolean(K_DEMO, v) }

    var lastStation: String?
        get() = prefs.getString(K_STATION, null)
        set(v) = prefs.edit { putString(K_STATION, v) }

    /** Last user interaction, so auto-logout also applies if the app was killed in between. */
    var lastActivityAt: Long
        get() = prefs.getLong(K_ACTIVITY, 0)
        set(v) = prefs.edit { putLong(K_ACTIVITY, v) }

    fun saveSession(jwt: String, user: User) = prefs.edit {
        putString(K_JWT, jwt)
        putString(K_USER, AppJson.encodeToString(User.serializer(), user))
    }

    fun loadSession(): Pair<String, User>? {
        val jwt = prefs.getString(K_JWT, null) ?: return null
        val user = prefs.getString(K_USER, null)?.let {
            runCatching { AppJson.decodeFromString(User.serializer(), it) }.getOrNull()
        } ?: return null
        return jwt to user
    }

    fun clearSession() = prefs.edit {
        remove(K_JWT)
        remove(K_USER)
        remove(K_ACTIVITY)
    }

    private companion object {
        const val FILE = "safescan_secure"
        const val K_SERVER = "server_url"
        const val K_DEMO = "demo_mode"
        const val K_STATION = "last_station"
        const val K_JWT = "jwt"
        const val K_USER = "user"
        const val K_ACTIVITY = "last_activity"

        fun open(context: Context): SharedPreferences {
            fun create(): SharedPreferences {
                val key = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
                return EncryptedSharedPreferences.create(
                    context, FILE, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
                )
            }
            return try {
                create()
            } catch (_: Exception) {
                // Keystore key lost (e.g. after a restore): wipe the unreadable file and start fresh.
                context.deleteSharedPreferences(FILE)
                create()
            }
        }
    }
}
