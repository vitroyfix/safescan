package ke.safescan.mobile.nfc

import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.Tag
import android.nfc.tech.Ndef
import ke.safescan.mobile.domain.NdefText

/**
 * READ-ONLY NFC access. The app never writes to tags.
 * Returns the raw text of the first NDEF Text / URI / text MIME record, or null.
 * Runs on the NFC binder thread (reader-mode callback), so it may block briefly.
 */
object NfcTagReader {
    fun readRaw(tag: Tag): String? {
        val ndef = Ndef.get(tag) ?: return null
        val message: NdefMessage = ndef.cachedNdefMessage ?: try {
            ndef.connect()
            ndef.ndefMessage
        } catch (_: Exception) {
            null
        } finally {
            runCatching { ndef.close() }
        } ?: return null
        return message.records.firstNotNullOfOrNull(::textOf)
    }

    private fun textOf(r: NdefRecord): String? = when {
        r.tnf == NdefRecord.TNF_WELL_KNOWN && r.type.contentEquals(NdefRecord.RTD_TEXT) -> NdefText.decode(r.payload)
        r.tnf == NdefRecord.TNF_WELL_KNOWN && r.type.contentEquals(NdefRecord.RTD_URI) -> r.toUri()?.toString()
        r.tnf == NdefRecord.TNF_ABSOLUTE_URI -> r.toUri()?.toString()
        r.tnf == NdefRecord.TNF_MIME_MEDIA && String(r.type, Charsets.US_ASCII).startsWith("text/") -> String(r.payload, Charsets.UTF_8)
        else -> null
    }?.takeIf { it.isNotBlank() }
}

enum class NfcStatus { UNKNOWN, NOT_AVAILABLE, OFF, ON }
