package ke.safescan.mobile.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NdefTextTest {
    private fun textRecord(text: String, lang: String = "en", utf16: Boolean = false): ByteArray {
        val langBytes = lang.toByteArray(Charsets.US_ASCII)
        val textBytes = if (utf16) text.toByteArray(Charsets.UTF_16) else text.toByteArray(Charsets.UTF_8)
        val status = (if (utf16) 0x80 else 0) or langBytes.size
        return byteArrayOf(status.toByte()) + langBytes + textBytes
    }

    @Test fun decodesUtf8WithLanguage() =
        assertEquals("g3RNrAPOC39dRtAd5OeDKKmd", NdefText.decode(textRecord("g3RNrAPOC39dRtAd5OeDKKmd")))

    @Test fun decodesLongLanguageCode() =
        assertEquals("abc", NdefText.decode(textRecord("abc", lang = "en-US")))

    @Test fun decodesUtf16() = assertEquals("token123", NdefText.decode(textRecord("token123", utf16 = true)))

    @Test fun nfcTextThenTokenParserGivesToken() =
        assertEquals("tok_123", TokenParser.extract(NdefText.decode(textRecord(" safescan:tok_123\n"))))

    @Test fun rejectsBrokenPayload() {
        assertNull(NdefText.decode(byteArrayOf()))
        assertNull(NdefText.decode(byteArrayOf(5, 'e'.code.toByte())))
    }
}
