package ke.safescan.mobile.domain

/** Normalises what staff type in the "server address" box into a base URL. */
object ServerAddress {
    const val DEFAULT_PORT = 4000

    /** "192.168.1.20:4000" -> "http://192.168.1.20:4000/". Returns null if unusable. */
    fun normalise(input: String): String? {
        var s = input.trim().trimEnd('/')
        if (s.isEmpty()) return null
        if (!s.contains("://")) s = "http://$s"
        val scheme = s.substringBefore("://").lowercase()
        if (scheme != "http" && scheme != "https") return null
        // Drop any path the user pasted, e.g. ".../api/health".
        var hostPort = s.substringAfter("://").substringBefore('/')
        if (hostPort.isEmpty() || hostPort.any { it.isWhitespace() }) return null
        if (host(hostPort).isEmpty()) return null
        val port = hostPort.substringAfterLast(']').substringAfter(':', "")
        if (port.isEmpty()) hostPort = "${hostPort.trimEnd(':')}:$DEFAULT_PORT"
        else if (port.toIntOrNull() !in 1..65535) return null
        return "$scheme://$hostPort/"
    }

    /**
     * Cleartext HTTP is only acceptable on the local network. True for private IPv4
     * ranges, localhost, link-local and *.local / *.lan names.
     */
    fun isLocal(baseUrl: String): Boolean {
        val host = host(baseUrl.substringAfter("://").substringBefore('/')).lowercase()
        if (host == "localhost" || host.endsWith(".local") || host.endsWith(".lan")) return true
        val parts = host.split('.')
        if (parts.size != 4) return false
        val n = parts.map { it.toIntOrNull() ?: return false }
        if (n.any { it !in 0..255 }) return false
        val a = n[0]
        val b = n[1]
        return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254)
    }

    private fun host(hostPort: String): String =
        if (hostPort.startsWith("[")) hostPort.substringBefore(']').trimStart('[') else hostPort.substringBefore(':')
}
