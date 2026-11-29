package ke.safescan.mobile.net

import ke.safescan.mobile.domain.ServerAddress
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket

/** A SafeScan backend that answered on the local network. */
data class FoundServer(
    val url: String,
    val hospital: String?,
    val latencyMs: Long,
)

/**
 * Finds SafeScan servers on the phone's Wi-Fi so staff never have to type an IP address.
 *
 * Probes every host of each private /24 the phone is on: a quick TCP connect to the port, then
 * GET /api/health on the ones that are open. Only servers that identify as "safescan" are
 * returned. Private ranges only (10.x, 172.16-31.x, 192.168.x), never mobile data.
 */
object ServerDiscovery {
    private const val CONNECT_TIMEOUT_MS = 400
    private const val PARALLEL = 48

    /**
     * "192.168.1." for each private /24 the phone can reach directly, with the phone's own address.
     * Wider networks (/23, /22, common on hospital Wi-Fi) are split into all of their /24s,
     * own /24 first, so a server on a neighbouring /24 of the same LAN is still found.
     */
    fun localNetworks(): List<Pair<String, String>> = runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback && !it.isVirtual }
            .flatMap { nif -> nif.interfaceAddresses.toList() }
            .filter { (it.address as? Inet4Address)?.isSiteLocalAddress == true }
            .flatMap { ia ->
                val ip = ia.address.hostAddress ?: ""
                val o = ip.split('.').mapNotNull { it.toIntOrNull() }
                if (o.size != 4) return@flatMap emptyList()
                // At most a /22 (4 x /24 = ~1000 hosts) to keep the scan quick.
                val len = ia.networkPrefixLength.toInt().coerceIn(22, 24)
                val count = 1 shl (24 - len)
                val base = o[2] and (0xFF shl (24 - len))
                val thirds = listOf(o[2]) + (base until base + count).filter { it != o[2] }
                thirds.map { t -> "${o[0]}.${o[1]}.$t." to ip }
            }
            .distinctBy { it.first }
    }.getOrDefault(emptyList())

    suspend fun scan(
        port: Int = ServerAddress.DEFAULT_PORT,
        extra: List<String> = emptyList(),
        onFound: (FoundServer) -> Unit = {},
    ): List<FoundServer> = coroutineScope {
        val nets = localNetworks()
        val own = nets.map { it.second }.toSet()
        // Hosts to try: the saved / extra addresses first, then the whole subnet.
        val extraHosts = extra.mapNotNull { ServerAddress.normalise(it) }
        val subnetUrls = nets.flatMap { (prefix, _) -> (1..254).map { "$prefix$it" } }
            .filter { it !in own }
            .map { "http://$it:$port/" }
        val urls = (extraHosts + subnetUrls).distinct()

        val gate = Semaphore(PARALLEL)
        urls.map { url ->
            async(Dispatchers.IO) {
                gate.withPermit { probe(url) }?.also { withContext(Dispatchers.Main) { onFound(it) } }
            }
        }.awaitAll().filterNotNull().sortedBy { it.latencyMs }
    }

    /** Health check of one address. Null when nothing SafeScan-like answers. */
    private suspend fun probe(url: String): FoundServer? {
        val hostPort = url.substringAfter("://").substringBefore('/')
        val host = hostPort.substringBeforeLast(':')
        val port = hostPort.substringAfterLast(':').toIntOrNull() ?: return null
        if (!isOpen(host, port)) return null
        val start = System.nanoTime()
        val h = runCatching { RemoteRepo(url) { null }.health() }.getOrNull() ?: return null
        return FoundServer(url, h.hospital, (System.nanoTime() - start) / 1_000_000)
    }

    private fun isOpen(host: String, port: Int): Boolean = runCatching {
        Socket().use { it.connect(InetSocketAddress(host, port), CONNECT_TIMEOUT_MS) }
        true
    }.getOrDefault(false)
}
