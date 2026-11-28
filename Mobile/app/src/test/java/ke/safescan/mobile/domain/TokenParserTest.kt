package ke.safescan.mobile.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TokenParserTest {
    private val tok = "g3RNrAPOC39dRtAd5OeDKKmd"

    @Test fun plainToken() = assertEquals(tok, TokenParser.extract(tok))

    @Test fun tokenWithUrlSafeChars() =
        assertEquals("6k-xHXbDh-JSc_YuS-af52m6", TokenParser.extract("6k-xHXbDh-JSc_YuS-af52m6"))

    @Test fun surroundingWhitespaceIsTrimmed() {
        assertEquals(tok, TokenParser.extract("  $tok \n"))
        assertEquals(tok, TokenParser.extract("\t$tok\r\n"))
    }

    @Test fun controlCharsAndBomFromNfcAppsAreRemoved() =
        assertEquals(tok, TokenParser.extract("${Char(0xFEFF)}$tok${Char(0)}"))

    @Test fun safescanPrefixIsRemoved() {
        assertEquals(tok, TokenParser.extract("safescan:$tok"))
        assertEquals(tok, TokenParser.extract("SAFESCAN:$tok"))
        assertEquals(tok, TokenParser.extract(" safescan: $tok "))
        assertEquals(tok, TokenParser.extract("safescan://$tok"))
    }

    @Test fun uriRecords() {
        assertEquals(tok, TokenParser.extract("http://192.168.1.20:4000/scan/$tok"))
        assertEquals(tok, TokenParser.extract("https://safescan.local/s?token=$tok"))
        assertEquals(tok, TokenParser.extract("http://x/?t=$tok#frag"))
    }

    @Test fun typedFallbackCode() {
        assertEquals("K7QM-3XHP", TokenParser.extract(" K7QM-3XHP "))
        assertEquals("k7qm3xhp", TokenParser.extract("k7qm 3xhp"))
    }

    @Test fun rejectsEmptyAndGarbage() {
        assertNull(TokenParser.extract(null))
        assertNull(TokenParser.extract(""))
        assertNull(TokenParser.extract("   "))
        assertNull(TokenParser.extract("safescan:"))
        assertNull(TokenParser.extract("not/a token?"))
        assertNull(TokenParser.extract("{\"name\":\"x\"}"))
        assertNull(TokenParser.extract("a".repeat(101)))
    }
}
