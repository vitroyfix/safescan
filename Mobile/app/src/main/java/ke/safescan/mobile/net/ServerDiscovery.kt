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

    /** "192.168.1." for each private IPv4 network the phone is on, with the phone's own address. */
    fun localNetworks(): List<Pair<String, String>> = runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback && !it.isVirtual }
            .flatMap { nif -> nif.inetAddresses.toList() }
            .filterIsInstance<Inet4Address>()
            .filter { it.isSiteLocalAddress }
            .map { a -> val ip = a.hostAddress ?: ""; ip.substringBeforeLast('.') + "." to ip }
            .filter { it.second.isNotEmpty() }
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
