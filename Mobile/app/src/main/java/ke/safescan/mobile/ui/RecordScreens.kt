package ke.safescan.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import ke.safescan.mobile.domain.Roles
import ke.safescan.mobile.domain.VitalsCheck
import ke.safescan.mobile.net.LabTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.LocalTime
import java.time.format.DateTimeFormatter

/** Name line at the top of every form, so the nurse can see whose record this is. */
@Composable
private fun ForPatient(vm: AppViewModel) {
    val p = vm.patient?.summary ?: return
    Text("For: ${p.name ?: "patient"}  (${p.patient_number ?: "-"})", style = MaterialTheme.typography.titleMedium)
    if (p.allergy_status == "known") WarningBox("ALLERGIES: ${p.allergies}")
}

@Composable
private fun FormFooter(vm: AppViewModel, saveLabel: String, enabled: Boolean, onSave: () -> Unit) {
    vm.formError?.let { WarningBox(it, bold = false) }
    BigButton(saveLabel, onSave, enabled = enabled, busy = vm.formBusy)
    SecondButton("Cancel", vm::back)
}

@Composable
fun AddVitalsScreen(vm: AppViewModel) = AppFrame(vm, "Add vitals") {
    ForPatient(vm)
    var temp by remember { mutableStateOf("") }
    var sys by remember { mutableStateOf("") }
    var dia by remember { mutableStateOf("") }
    var pulse by remember { mutableStateOf("") }
    var weight by remember { mutableStateOf("") }

    TextInput("Temperature (°C)", temp, { temp = it }, keyboard = KeyboardType.Decimal)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        TextInput("BP systolic", sys, { sys = it }, Modifier.weight(1f), keyboard = KeyboardType.Number)
        TextInput("BP diastolic", dia, { dia = it }, Modifier.weight(1f), keyboard = KeyboardType.Number)
    }
    TextInput("Pulse (beats/min)", pulse, { pulse = it }, keyboard = KeyboardType.Number)
    TextInput("Weight (kg)", weight, { weight = it }, keyboard = KeyboardType.Decimal)

    val raw = listOf(temp, sys, dia, pulse, weight)
    val v = VitalsCheck.Vitals(VitalsCheck.parse(temp), VitalsCheck.parse(sys), VitalsCheck.parse(dia), VitalsCheck.parse(pulse), VitalsCheck.parse(weight))
    val notNumbers = raw.any { it.isNotBlank() && VitalsCheck.parse(it) == null }
    val errors = if (notNumbers) listOf("Use numbers only.") else VitalsCheck.errors(v)
    val warnings = VitalsCheck.warnings(v)
    // Warn, never block, on unusual values.
    warnings.forEach { WarningBox("Check: $it", bold = false) }
    if (raw.any { it.isNotBlank() }) errors.forEach { Text(it, color = Danger, style = MaterialTheme.typography.bodyLarge) }

    FormFooter(vm, if (warnings.isEmpty()) "Save vitals" else "Save anyway", enabled = errors.isEmpty()) {
        vm.addRecord("vitals", buildJsonObject {
            v.temperature?.let { put("temperature", it) }
            v.systolic?.let { put("bp_systolic", it) }
            v.diastolic?.let { put("bp_diastolic", it) }
            v.pulse?.let { put("pulse", it) }
            v.weight?.let { put("weight", it) }
        })
    }
}

@Composable
fun AddLabScreen(vm: AppViewModel) = AppFrame(vm, "Add lab test") {
    ForPatient(vm)
    val role = vm.session?.user?.role
    val statuses = Roles.LAB_STATUSES.filter { it != "resulted" || Roles.canEnterResult(role) }
    var name by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("ordered") }
    var result by remember { mutableStateOf("") }
    var flagged by remember { mutableStateOf(false) }

    TextInput("Test name (e.g. Full blood count)", name, { name = it })
    Dropdown("Status", statuses, status, { status = it }, display = Roles::statusLabel)
    if (status == "sample_taken") Text("Sample taken needs a read-back in the last 5 minutes.", style = MaterialTheme.typography.bodyMedium, color = Muted)
    TextInput(if (status == "resulted") "Result (required)" else "Result (optional)", result, { result = it }, singleLine = false, minLines = 2)
    CheckRow("Flag this test (abnormal / urgent)", flagged, { flagged = it })
    val ok = name.isNotBlank() && (status != "resulted" || result.isNotBlank())
    FormFooter(vm, "Save lab test", ok) {
        vm.addRecord("lab_test", buildJsonObject {
            put("test_name", name.trim())
            put("status", status)
            if (result.isNotBlank()) put("result", result.trim())
            put("flagged", flagged)
        })
    }
}

@Composable
fun UpdateLabScreen(vm: AppViewModel, lab: LabTest) = AppFrame(vm, "Update lab test") {
    ForPatient(vm)
    val role = vm.session?.user?.role
    val statuses = Roles.LAB_STATUSES.filter { it != "resulted" || Roles.canEnterResult(role) }
    var status by remember { mutableStateOf(lab.status ?: "ordered") }
    var result by remember { mutableStateOf(lab.result ?: "") }
    var flagged by remember { mutableStateOf(lab.flagged) }

    Text(lab.test_name ?: "Lab test", style = MaterialTheme.typography.titleLarge)
    Text("Current status: ${Roles.statusLabel(lab.status)}", style = MaterialTheme.typography.bodyLarge)
    if (lab.stale) WarningBox("STALE: no progress for over 24 hours.")
    Dropdown("New status", statuses.ifEmpty { listOf(status) }, status, { status = it }, display = Roles::statusLabel)
    if (!Roles.canEnterResult(role)) Text("Only lab staff or doctors can enter results.", style = MaterialTheme.typography.bodyMedium, color = Muted)
    if (status == "sample_taken") Text("Sample taken needs a read-back in the last 5 minutes.", style = MaterialTheme.typography.bodyMedium, color = Muted)
    if (Roles.canEnterResult(role)) TextInput(if (status == "resulted") "Result (required)" else "Result", result, { result = it }, singleLine = false, minLines = 2)
    CheckRow("Flag this test (abnormal / urgent)", flagged, { flagged = it })

    // The server stores every update as a new row; it needs a real status change.
    val changed = status != lab.status
    val ok = changed && (status != "resulted" || result.isNotBlank())
    if (!changed) Text("Choose a new status to save an update.", style = MaterialTheme.typography.bodyMedium, color = Muted)
    FormFooter(vm, "Save update", ok) {
        vm.amendLab(lab, buildJsonObject {
            put("status", status)
            if (result.isNotBlank() && Roles.canEnterResult(role)) put("result", result.trim())
            put("flagged", flagged)
        })
    }
}

@Composable
fun AddNoteScreen(vm: AppViewModel) = AppFrame(vm, "Add note") {
    ForPatient(vm)
    var text by remember { mutableStateOf("") }
    TextInput("Note", text, { if (it.length <= 1000) text = it }, singleLine = false, minLines = 4)
    Text("${text.length}/1000", style = MaterialTheme.typography.bodySmall, color = Muted)
    FormFooter(vm, "Save note", text.isNotBlank()) {
        vm.addRecord("note", buildJsonObject { put("text", text.trim()) })
    }
}

@Composable
fun AddMedicationScreen(vm: AppViewModel) = AppFrame(vm, "Add medication") {
    ForPatient(vm)
    val p = vm.patient?.summary
    if (p?.allergy_status == "not_recorded") WarningBox("ALLERGIES NOT RECORDED. Ask the patient before giving any medication.")
    var drug by remember { mutableStateOf("") }
    var dose by remember { mutableStateOf("") }
    var route by remember { mutableStateOf("Oral") }
    var time by remember { mutableStateOf(LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm"))) }
    var note by remember { mutableStateOf("") }

    TextInput("Medication name", drug, { drug = it })
    TextInput("Dose (e.g. 500 mg)", dose, { dose = it })
    Dropdown("Route", listOf("Oral", "IV", "IM", "Subcutaneous", "Topical", "Inhaled", "Rectal", "Other"), route, { route = it })
    TextInput("Time given (HH:mm)", time, { time = it }, keyboard = KeyboardType.Number)
    TextInput("Note (optional)", note, { note = it })
    val timeOk = Regex("^([01]?\\d|2[0-3]):[0-5]\\d$").matches(time.trim())
    if (!timeOk) Text("Enter the time as HH:mm, e.g. 14:30.", color = Danger, style = MaterialTheme.typography.bodyLarge)
    Text(
        "The server has no separate \"time given\" field, so the time is saved in the note.",
        style = MaterialTheme.typography.bodySmall, color = Muted, fontWeight = FontWeight.Normal,
    )
    FormFooter(vm, "Save medication", drug.isNotBlank() && timeOk) {
        vm.addRecord("medication", buildJsonObject {
            put("drug", drug.trim())
            if (dose.isNotBlank()) put("dose", dose.trim())
            put("route", route)
            put("given", true)
            put("note", listOf("Given at ${time.trim()}", note.trim()).filter { it.isNotBlank() }.joinToString(". "))
        })
    }
}
