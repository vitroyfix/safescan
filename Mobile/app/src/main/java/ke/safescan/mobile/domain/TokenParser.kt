package ke.safescan.mobile.domain

/**
 * Turns raw text read from a QR code, an NFC tag or the keyboard into a scan token.
 * The token is opaque: we never try to interpret it, only clean it up.
 *
 * Accepted forms:
 *  - "g3RNrAPOC39dRtAd5OeDKKmd"                plain token
 *  - "  g3RNrAPOC39dRtAd5OeDKKmd \n"           surrounding whitespace / control chars
 *  - "safescan:g3RN..." / "SafeScan://g3RN..."  prefix
 *  - "http://host:4000/scan/g3RN..." or "...?token=g3RN..."  URI record
 *  - "K7QM-3XHP" / "k7qm 3xhp"                 printed fallback code (server normalises case/dash)
 */
object TokenParser {
    private const val MAX_LEN = 100
    private const val PREFIX = "safescan:"
    private val BOM = Char(0xFEFF) // byte-order mark some NFC writer apps prepend

    fun extract(raw: String?): String? {
        if (raw == null) return null
        // Drop BOM, NUL and other control characters NFC writer apps sometimes add.
        var s = raw.filter { !it.isISOControl() && it != BOM }.trim()

        if (s.startsWith(PREFIX, ignoreCase = true)) {
            s = s.substring(PREFIX.length).trimStart('/').trim()
        }
        if (s.startsWith("http://", ignoreCase = true) || s.startsWith("https://", ignoreCase = true)) {
            s = fromUrl(s) ?: return null
        }
        // Typed fallback codes may contain spaces ("K7QM 3XHP").
        s = s.replace(Regex("\\s+"), "")
        if (s.isEmpty() || s.length > MAX_LEN) return null
        // Tokens are URL-safe base64; fallback codes are A-Z 0-9 with a dash.
        if (!s.all { it.isLetterOrDigit() || it == '-' || it == '_' }) return null
        return s
    }

    private fun fromUrl(url: String): String? {
        val query = url.substringAfter('?', "").substringBefore('#')
        for (pair in query.split('&')) {
            val kv = pair.split('=', limit = 2)
            val k = kv[0]
            val v = kv.getOrElse(1) { "" }
            if (k.equals("token", true) || k.equals("t", true)) return v.ifBlank { null }
        }
        val path = url.substringBefore('?').substringBefore('#').substringAfter("://").substringAfter('/', "")
        return path.split('/').lastOrNull { it.isNotBlank() }
    }
}
