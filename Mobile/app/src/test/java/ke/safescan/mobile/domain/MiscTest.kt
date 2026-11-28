package ke.safescan.mobile.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class ServerAddressTest {
    @Test fun addsSchemeAndDefaultPort() {
        assertEquals("http://192.168.1.20:4000/", ServerAddress.normalise("192.168.1.20:4000"))
        assertEquals("http://192.168.1.20:4000/", ServerAddress.normalise("192.168.1.20"))
        assertEquals("http://192.168.1.20:4000/", ServerAddress.normalise(" http://192.168.1.20:4000/api/health "))
        assertEquals("https://safescan.local:8443/", ServerAddress.normalise("https://safescan.local:8443"))
    }

    @Test fun rejectsBadInput() {
        assertNull(ServerAddress.normalise(""))
        assertNull(ServerAddress.normalise("ftp://x"))
        assertNull(ServerAddress.normalise("192.168.1.20:99999"))
        assertNull(ServerAddress.normalise("my server"))
    }

    @Test fun localAddresses() {
        assertTrue(ServerAddress.isLocal("http://192.168.1.20:4000/"))
        assertTrue(ServerAddress.isLocal("http://10.0.0.5:4000/"))
        assertTrue(ServerAddress.isLocal("http://172.20.10.2:4000/")) // iPhone hotspot range
        assertTrue(ServerAddress.isLocal("http://localhost:4000/"))
        assertFalse(ServerAddress.isLocal("http://8.8.8.8:4000/"))
        assertFalse(ServerAddress.isLocal("http://172.32.0.1:4000/"))
        assertFalse(ServerAddress.isLocal("http://example.com:4000/"))
    }
}

class ScanDebouncerTest {
    @Test fun ignoresSameTokenWithinWindow() {
        var now = 0L
        val d = ScanDebouncer(3000) { now }
        assertTrue(d.accept("A"))
        now = 500; assertFalse(d.accept("A"))
        now = 1000; assertTrue(d.accept("B")) // a different code goes through at once
        now = 5000; assertTrue(d.accept("B")) // window passed
    }

    @Test fun codeHeldInViewStaysSuppressed() {
        var now = 0L
        val d = ScanDebouncer(3000) { now }
        assertTrue(d.accept("A"))
        for (t in 1..10) { now = t * 1000L; assertFalse(d.accept("A")) }
        d.reset()
        assertTrue(d.accept("A"))
    }
}

class TimeFormatTest {
    private val now = Instant.parse("2026-11-29T12:00:00Z")

    @Test fun ago() {
        assertEquals("just now", TimeFormat.ago("2026-11-29T11:59:40Z", now))
        assertEquals("5 min ago", TimeFormat.ago("2026-11-29T11:55:00Z", now))
        assertEquals("2 h 30 min ago", TimeFormat.ago("2026-11-29T09:30:00.000Z", now))
        assertEquals("3 days ago", TimeFormat.ago("2026-11-26T11:00:00Z", now))
        assertEquals("", TimeFormat.ago(null, now))
        assertEquals("", TimeFormat.ago("garbage", now))
    }
}
