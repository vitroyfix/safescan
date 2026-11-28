package ke.safescan.mobile.domain

import java.nio.charset.Charset

/** Decodes the payload of an NDEF Text record (NFC Forum RTD-Text). Pure, so it is unit-tested. */
object NdefText {
    fun decode(payload: ByteArray): String? {
        if (payload.isEmpty()) return null
        val status = payload[0].toInt()
        val utf16 = status and 0x80 != 0
        val langLen = status and 0x3F
        if (1 + langLen > payload.size) return null
        val charset = if (utf16) Charset.forName("UTF-16") else Charsets.UTF_8
        return String(payload, 1 + langLen, payload.size - 1 - langLen, charset)
    }
}
