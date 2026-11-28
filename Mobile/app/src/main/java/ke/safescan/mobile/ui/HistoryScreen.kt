package ke.safescan.mobile.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ke.safescan.mobile.domain.Roles
import ke.safescan.mobile.domain.TimeFormat
import ke.safescan.mobile.net.Profile
import ke.safescan.mobile.net.TimelineRecord
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

private data class Entry(val at: String?, val title: String, val detail: String?, val by: String?, val role: String?, val station: String?, val warn: Boolean = false)

@Composable
fun HistoryScreen(vm: AppViewModel) = AppFrame(vm, "History") {
    vm.patient?.summary?.let { Text("${it.name ?: "Patient"}  (${it.patient_number ?: "-"})", style = MaterialTheme.typography.titleMedium) }
    when (val h = vm.history) {
        Loadable.Loading -> Loading()
        is Loadable.Failed -> ErrorWithRetry(h.message, vm::loadHistory)
        is Loadable.Ready -> {
            val entries = entries(h.value)
            if (!h.value.clinical_visible) Text("Clinical entries are not shown for your role.", style = MaterialTheme.typography.bodyMedium, color = Muted)
            if (entries.isEmpty()) Text("Nothing recorded yet.", style = MaterialTheme.typography.bodyLarge)
            entries.forEach { EntryRow(it) }
        }
    }
}

/** Records + visits + read-backs merged into one list, newest first. */
private fun entries(p: Profile): List<Entry> {
    val recs = p.timeline.map { r ->
        Entry(r.created_at, title(r), detail(r), r.created_by_name, r.role, r.station, warn = r.recorded_without_scan)
    }
    val events = p.events.map { Entry(it.at, it.text ?: (it.kind ?: "Event"), null, it.by, it.role, it.station) }
    return (recs + events).sortedByDescending { TimeFormat.parse(it.at) }
}

private fun JsonObject.s(k: String): String? = (this[k] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }

private fun title(r: TimelineRecord): String {
    val d = r.data ?: JsonObject(emptyMap())
    val prefix = if (r.is_correction) "Update: " else ""
    return prefix + when (r.type) {
        "vitals" -> "Vitals"
        "lab_test" -> "Lab: ${d.s("test_name") ?: "test"} - ${Roles.statusLabel(d.s("status"))}"
        "note" -> "Note"
        "medication" -> "Medication: ${d.s("drug") ?: ""}"
        "movement" -> when (d.s("action")) {
            "admit" -> "Admitted"
            "transfer" -> "Transferred"
            "discharge" -> "Discharged"
            else -> "Movement"
        }
        else -> r.type.replaceFirstChar { it.uppercase() }
    }
}

private fun detail(r: TimelineRecord): String? {
    val d = r.data ?: return null
    val text = when (r.type) {
        "vitals" -> listOfNotNull(
            d.s("temperature")?.let { "Temp $it °C" },
            if (d.s("bp_systolic") != null) "BP ${d.s("bp_systolic")}/${d.s("bp_diastolic") ?: "?"}" else null,
            d.s("pulse")?.let { "Pulse $it" },
            d.s("weight")?.let { "Weight $it kg" },
        ).joinToString(", ")
        "lab_test" -> listOfNotNull(d.s("result")?.let { "Result: $it" }, if (d.s("flagged") == "true") "FLAGGED" else null).joinToString("  ")
        "note" -> d.s("text")
        "medication" -> listOfNotNull(d.s("dose"), d.s("route"), d.s("note")).joinToString(", ")
        "movement" -> listOfNotNull(d.s("ward"), d.s("bed"), d.s("to_ward")?.let { "to $it" }, d.s("reason")).joinToString(", ")
        else -> null
    }
    val extra = listOfNotNull(d.s("correction_reason")?.let { "Correction: $it" }, r.override_reason?.let { "Recorded without scan: $it" })
    return (listOfNotNull(text?.ifBlank { null }) + extra).joinToString("\n").ifBlank { null }
}

@Composable
private fun EntryRow(e: Entry) {
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Text(e.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
        e.detail?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = if (e.warn) Danger else Ink) }
        Text(
            listOfNotNull(
                e.by?.let { b -> b + (e.role?.let { " ($it)" } ?: "") },
                e.station,
                TimeFormat.dateTime(e.at).ifBlank { null },
            ).joinToString("  ·  "),
            style = MaterialTheme.typography.bodyMedium, color = Muted,
        )
        HorizontalDivider(color = Rule, modifier = Modifier.padding(top = 6.dp))
    }
}
