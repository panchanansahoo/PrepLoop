package com.preploop.app.di

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import dagger.hilt.android.qualifiers.ApplicationContext
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Thread-safe token and session cache backed by SharedPreferences
 * encrypted at rest via Android Keystore AES-256-GCM so OkHttp interceptors
 * and ViewModels share persisted auth state safely.
 */
@Singleton
class TokenManager @Inject constructor(
    @ApplicationContext context: Context,
) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    @Volatile
    var accessToken: String? = readDecrypted(KEY_ACCESS_TOKEN)
        private set

    @Volatile
    var refreshToken: String? = readDecrypted(KEY_REFRESH_TOKEN)
        private set

    @Volatile
    var userJson: String? = readDecrypted(KEY_USER_JSON)
        private set

    @Synchronized
    fun saveSession(accessToken: String, refreshToken: String?, userJson: String?) {
        val cleanAccess = accessToken.takeIf { it.isNotBlank() }
        val cleanRefresh = refreshToken?.takeIf { it.isNotBlank() }
        val cleanUser = userJson?.takeIf { it.isNotBlank() }
        this.accessToken = cleanAccess
        this.refreshToken = cleanRefresh
        this.userJson = cleanUser
        prefs.edit().apply {
            writeEncrypted(this, KEY_ACCESS_TOKEN, cleanAccess)
            writeEncrypted(this, KEY_REFRESH_TOKEN, cleanRefresh)
            writeEncrypted(this, KEY_USER_JSON, cleanUser)
        }.apply()
    }

    @Synchronized
    fun updateTokens(accessToken: String, refreshToken: String?) {
        val cleanAccess = accessToken.takeIf { it.isNotBlank() }
        val cleanRefresh = refreshToken?.takeIf { it.isNotBlank() } ?: this.refreshToken
        this.accessToken = cleanAccess
        this.refreshToken = cleanRefresh
        prefs.edit().apply {
            writeEncrypted(this, KEY_ACCESS_TOKEN, cleanAccess)
            writeEncrypted(this, KEY_REFRESH_TOKEN, cleanRefresh)
        }.apply()
    }

    @Synchronized
    fun updateUserJson(userJson: String) {
        val cleanUser = userJson.takeIf { it.isNotBlank() }
        this.userJson = cleanUser
        prefs.edit().apply {
            writeEncrypted(this, KEY_USER_JSON, cleanUser)
        }.apply()
    }

    @Synchronized
    fun clearSession() {
        accessToken = null
        refreshToken = null
        userJson = null
        prefs.edit().clear().apply()
    }

    private fun writeEncrypted(
        editor: android.content.SharedPreferences.Editor,
        key: String,
        value: String?,
    ) {
        if (value.isNullOrBlank()) {
            editor.remove(key)
        } else {
            val encrypted = encrypt(value)
            if (encrypted != null) {
                editor.putString(key, encrypted)
            } else {
                editor.remove(key)
            }
        }
    }

    private fun readDecrypted(key: String): String? {
        val stored = prefs.getString(key, null)?.takeIf { it.isNotBlank() } ?: return null
        if (!stored.startsWith(CIPHER_PREFIX)) {
            // Migrate legacy unencrypted value to encrypted storage on first read
            val migrated = encrypt(stored)
            if (migrated != null) {
                prefs.edit().putString(key, migrated).apply()
            }
            return stored
        }
        return decrypt(stored) ?: run {
            prefs.edit().remove(key).apply()
            null
        }
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    private fun encrypt(plaintext: String): String? = try {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val packed = ByteBuffer.allocate(4 + iv.size + ciphertext.size)
            .putInt(iv.size)
            .put(iv)
            .put(ciphertext)
            .array()
        CIPHER_PREFIX + Base64.encodeToString(packed, Base64.NO_WRAP)
    } catch (_: Exception) {
        null
    }

    private fun decrypt(encoded: String): String? = try {
        val payload = Base64.decode(encoded.removePrefix(CIPHER_PREFIX), Base64.NO_WRAP)
        val buffer = ByteBuffer.wrap(payload)
        val ivLength = buffer.int
        if (ivLength <= 0 || ivLength > 32 || ivLength > buffer.remaining()) {
            null
        } else {
            val iv = ByteArray(ivLength)
            buffer.get(iv)
            val ciphertext = ByteArray(buffer.remaining())
            buffer.get(ciphertext)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        }
    } catch (_: Exception) {
        null
    }

    private companion object {
        const val PREFS_NAME = "preploop_session"
        const val KEY_ACCESS_TOKEN = "access_token"
        const val KEY_REFRESH_TOKEN = "refresh_token"
        const val KEY_USER_JSON = "user_json"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "preploop_token_aes_key"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val CIPHER_PREFIX = "v1:"
    }
}
