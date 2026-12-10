package com.rescuenet.core.session

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * La sesión guardada en este dispositivo (CU-01: persiste hasta cerrarla): la del
 * administrador en el teléfono o la del brigadista en el reloj (H5-B).
 */
data class StoredSession(
    /** Servidor que emitió el token: si cambia la dirección, la sesión no sirve. */
    val serverUrl: String,
    val token: String,
    /** Nombre que se muestra: el del administrador, o el indicativo del brigadista en el reloj. */
    val displayName: String,
)

interface SessionStore {
    fun load(): StoredSession?
    fun save(session: StoredSession)
    fun clear()
}

/**
 * Guarda el token **cifrado** (ADR-004, decisión H4-B): AES-GCM con una clave del
 * Android Keystore, que no sale del dispositivo. En `SharedPreferences` solo
 * quedan el vector de inicio y el texto cifrado. Sin dependencias adicionales.
 * Cada app tiene sus propias preferencias y su propia clave: los nombres no chocan.
 */
class KeystoreSessionStore(context: Context) : SessionStore {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    override fun load(): StoredSession? {
        val serverUrl = prefs.getString(KEY_SERVER, null) ?: return null
        val encrypted = prefs.getString(KEY_TOKEN, null) ?: return null
        val token = try {
            decrypt(encrypted)
        } catch (error: GeneralSecurityException) {
            // La clave ya no existe o los datos están dañados: la sesión no se puede recuperar.
            clear()
            return null
        } catch (error: IllegalArgumentException) {
            clear()
            return null
        }
        return StoredSession(serverUrl, token, prefs.getString(KEY_NAME, null).orEmpty())
    }

    override fun save(session: StoredSession) {
        prefs.edit()
            .putString(KEY_SERVER, session.serverUrl)
            .putString(KEY_TOKEN, encrypt(session.token))
            .putString(KEY_NAME, session.displayName)
            .apply()
    }

    override fun clear() {
        prefs.edit().clear().apply()
    }

    private fun key(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    /** Base64 de (vector de inicio de 12 bytes + texto cifrado con su etiqueta). */
    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key()) }
        val body = cipher.doFinal(plain.encodeToByteArray())
        return Base64.encodeToString(cipher.iv + body, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String {
        val bytes = Base64.decode(encoded, Base64.NO_WRAP)
        require(bytes.size > IV_SIZE) { "Datos cifrados incompletos" }
        val cipher = Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, bytes, 0, IV_SIZE))
        }
        return cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE).decodeToString()
    }

    private companion object {
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "rescuenet.session"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_SIZE = 12
        const val TAG_BITS = 128
        const val KEY_SERVER = "serverUrl"
        const val KEY_TOKEN = "token"
        const val KEY_NAME = "displayName"
    }
}
