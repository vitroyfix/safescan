package ke.safescan.mobile.domain

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Formats the backend's ISO-8601 UTC timestamps for display. */
object TimeFormat {
    private val clockFmt = DateTimeFormatter.ofPattern("HH:mm")
    private val dateTimeFmt = DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm")

    fun parse(iso: String?): Instant? = try {
        iso?.let(Instant::parse)
    } catch (_: Exception) {
        null
    }

    fun ago(iso: String?, now: Instant = Instant.now()): String {
        val t = parse(iso) ?: return ""
        val mins = Duration.between(t, now).toMinutes()
        return when {
            mins < 1 -> "just now"
            mins < 60 -> "$mins min ago"
            mins < 60 * 24 -> "${mins / 60} h ${mins % 60} min ago"
            mins < 60 * 48 -> "1 day ago"
            else -> "${mins / (60 * 24)} days ago"
        }
    }

    fun clock(iso: String?, zone: ZoneId = ZoneId.systemDefault()): String =
        parse(iso)?.atZone(zone)?.format(clockFmt) ?: ""

    fun dateTime(iso: String?, zone: ZoneId = ZoneId.systemDefault()): String =
        parse(iso)?.atZone(zone)?.format(dateTimeFmt) ?: ""
}
