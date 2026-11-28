package ke.safescan.mobile.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ke.safescan.mobile.domain.Roles
import ke.safescan.mobile.domain.TimeFormat
import ke.safescan.mobile.domain.VitalsCheck
import ke.safescan.mobile.net.LabTest
import ke.safescan.mobile.net.NameAlert
import ke.safescan.mobile.net.PatientSummary

@Composable
fun PatientScreen(vm: AppViewModel) {
    val state = vm.patient
    if (state == null) {
        // Never a blank screen: e.g. after process death the in-memory patient is gone.
        AppFrame(vm, "Patient") {
            WarningBox("No patient loaded. Scan the code again.", bold = false)
            BigButton("Back to Scan", vm::back)
        }
        return
    }
    val p = state.summary
    val role = vm.session?.user?.role
    AppFrame(vm, "Patient") {
        // ---- identity ----
        Text(p.name ?: p.temporary_label ?: "Unnamed patient", style = MaterialTheme.typography.headlineMedium)
        Text(
            listOfNotNull(p.patient_number, ageText(p), p.sex?.replaceFirstChar { it.uppercase() }).joinToString("  ·  "),
            style = MaterialTheme.typography.titleMedium,
        )
        Field("Date of birth", p.date_of_birth?.let { if (p.dob_is_estimated) "$it (estimated)" else it })
        if (p.is_temporary_identity) WarningBox("TEMPORARY IDENTITY (unidentified patient). Confirm by band only.", bold = false)
        p.identity_notes?.let { Field("Description", it) }
        p.guardian_name?.let { Field("Guardian", it) }

        // ---- allergies: always shown, directly under the name ----
        Allergies(p)

        p.reconciled_to?.let {
            WarningBox("This temporary record has been linked to ${it.name} (${it.patient_number}). ${it.warning ?: ""}", bold = false)
        }

        // ---- name alerts ----
        if (p.name_alerts.isNotEmpty()) NameAlerts(p.name_alerts, "NAME ALERT: another patient with a similar name is in the hospital today. Check the details below.")
        if (p.family_alerts.isNotEmpty()) NameAlerts(p.family_alerts, "FAMILY ALERT: a twin, sibling or relative is also registered. Do not mix them up.")

        NoticeText(vm.patientNotice)

        // ---- last seen by ----
        Section("Last seen by")
        val ls = p.last_seen_by
        if (ls?.name == null) {
            Text("No one yet today.", style = MaterialTheme.typography.bodyLarge)
        } else {
            Text("${ls.name} (${ls.role ?: "staff"})", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
            Text(
                listOfNotNull(ls.station, TimeFormat.ago(ls.at).ifBlank { null }, ls.action).joinToString("  ·  "),
                style = MaterialTheme.typography.bodyLarge,
            )
        }

        // ---- patient type ----
        Section(if (p.isInpatient) "Inpatient" else "Outpatient")
        if (p.isInpatient) {
            Field("Ward", p.ward)
            Field("Bed", p.bed)
            Field("Admitting doctor", state.admittingDoctor)
            if (p.clinical_visible) Field("Current medication", p.current_medication ?: "None recorded")
        } else {
            Text("Outpatient visit", style = MaterialTheme.typography.bodyLarge)
        }

        // ---- clinical (hidden when the backend leaves it out for this role) ----
        if (!p.clinical_visible) {
            Section("Clinical details")
            Text("Not shown for your role.", style = MaterialTheme.typography.bodyLarge, color = Muted)
        } else {
            Section("Latest vitals")
            val v = p.latest_vitals
            if (v == null) {
                Text("No vitals recorded.", style = MaterialTheme.typography.bodyLarge)
            } else {
                v.temperature?.let { Field("Temperature", "${VitalsCheck.fmt(it)} °C") }
                if (v.bp_systolic != null || v.bp_diastolic != null) {
                    Field("Blood pressure", "${v.bp_systolic?.let(VitalsCheck::fmt) ?: "?"}/${v.bp_diastolic?.let(VitalsCheck::fmt) ?: "?"} mmHg")
                }
                v.pulse?.let { Field("Pulse", "${VitalsCheck.fmt(it)} /min") }
                v.weight?.let { Field("Weight", "${VitalsCheck.fmt(it)} kg") }
                v.spo2?.let { Field("SpO2", "${VitalsCheck.fmt(it)} %") }
                Text(
                    "Taken ${TimeFormat.dateTime(v.at)} (${TimeFormat.ago(v.at)})${v.by?.let { " by $it" } ?: ""}",
                    style = MaterialTheme.typography.bodyMedium, color = Muted,
                )
            }

            Section("Lab tests")
            val labs = p.lab_tests.orEmpty()
            if (labs.isEmpty()) Text("No lab tests.", style = MaterialTheme.typography.bodyLarge)
            val canUpdate = Roles.canAddLab(role) && state.isConfirmed
            labs.forEach { LabRow(it, canUpdate) { vm.navigate(Screen.UpdateLab(it)) } }
            if (labs.isNotEmpty() && Roles.canAddLab(role)) {
                Text(
                    if (canUpdate) "Tap a test to update its status or result." else "Confirm identity below to update lab tests.",
                    style = MaterialTheme.typography.bodyMedium, color = Muted,
                )
            }
        }

        SecondButton("View full history", vm::openHistory)

        // ---- read-back (clearly separated) ----
        Spacer(Modifier.height(8.dp))
        HorizontalDivider(thickness = 3.dp, color = Accent)
        ReadBack(vm, state)

        // ---- add records (only after confirming) ----
        if (Roles.canAddRecords(role)) {
            if (state.isConfirmed) {
                Section("Add record")
                if (Roles.canAddVitals(role)) BigButton("Add vitals", { vm.navigate(Screen.AddVitals) })
                if (Roles.canAddLab(role)) BigButton("Add lab test", { vm.navigate(Screen.AddLab) })
                if (Roles.canAddNote(role)) BigButton("Add note", { vm.navigate(Screen.AddNote) })
                if (Roles.canAddMedication(role)) BigButton("Add medication", { vm.navigate(Screen.AddMedication) })
            }
        } else {
            Text("Your role (${role ?: "unknown"}) cannot add clinical records.", style = MaterialTheme.typography.bodyMedium, color = Muted)
        }

        Spacer(Modifier.height(8.dp))
        SecondButton("Not the right patient", vm::wrongPatient, danger = true)
    }
}

private fun ageText(p: PatientSummary): String? = when {
    p.age != null -> "${p.age} y"
    p.estimated_age_range != null -> "about ${p.estimated_age_range} y"
    else -> null
}

@Composable
private fun Allergies(p: PatientSummary) {
    when (p.allergy_status) {
        "known" -> WarningBox("ALLERGIES: ${p.allergies ?: "see record"}")
        "not_recorded" -> WarningBox(p.warning ?: "ALLERGIES NOT RECORDED - ask the patient before giving any medication")
        else -> Text("No known allergies recorded", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun NameAlerts(alerts: List<NameAlert>, heading: String) {
    Column(
        Modifier.fillMaxWidth().border(3.dp, Danger, MaterialTheme.shapes.small).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(heading, color = Danger, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyLarge)
        alerts.forEach { a ->
            val o = a.other
            HorizontalDivider(color = Danger)
            if (o != null) {
                Text("${o.name ?: "Unnamed"}  (${o.patient_number ?: "-"})", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyLarge)
                val details = listOfNotNull(
                    o.date_of_birth?.let { "Born $it" + if (o.dob_is_estimated) " (est.)" else "" },
                    o.age?.let { "$it y" },
                    o.sex,
                    o.phone_last4?.let { "phone ends $it" },
                    o.ward?.let { w -> "$w${o.bed?.let { ", $it" } ?: ""}" },
                    o.guardian_name?.let { "guardian $it" },
                )
                Text(details.joinToString("  ·  "), style = MaterialTheme.typography.bodyLarge)
            }
            a.what_would_settle_it?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

@Composable
private fun LabRow(lab: LabTest, clickable: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = clickable, onClick = onClick).padding(vertical = 6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(lab.test_name ?: "Lab test", Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
            if (clickable) Text("Update ›", color = Accent, style = MaterialTheme.typography.bodyMedium)
        }
        Row {
            Text(Roles.statusLabel(lab.status), style = MaterialTheme.typography.bodyLarge)
            lab.status_since?.let { Text("  ·  ${TimeFormat.ago(it)}", style = MaterialTheme.typography.bodyLarge, color = Muted) }
            if (lab.stale) Text("   STALE", color = Danger, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyLarge)
            if (lab.flagged) Text("   FLAGGED", color = Danger, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyLarge)
        }
        lab.result?.let { Text("Result: $it", style = MaterialTheme.typography.bodyLarge) }
        HorizontalDivider(color = Rule, modifier = Modifier.padding(top = 6.dp))
    }
}

@Composable
private fun ReadBack(vm: AppViewModel, state: PatientState) {
    val p = state.summary
    Text("READ-BACK CHECK", style = MaterialTheme.typography.titleLarge)
    if (state.isConfirmed) {
        Text(
            "✓ Identity confirmed at ${TimeFormat.clock(state.confirmedAt)}" +
                (state.confirmExpiresAt?.let { " (valid until ${TimeFormat.clock(it)})" } ?: ""),
            style = MaterialTheme.typography.titleMedium, color = Accent,
        )
        return
    }
    Text(
        if (p.is_temporary_identity) "Unidentified patient: confirm by band only and give a reason."
        else "Ask the patient (or guardian) to SAY their full name and date of birth. Do not read them out yourself.",
        style = MaterialTheme.typography.bodyLarge,
    )
    var mode by remember(state.token) { mutableStateOf(if (p.is_temporary_identity) "band_only" else "patient") }
    var nameOk by remember(state.token) { mutableStateOf(false) }
    var dobOk by remember(state.token) { mutableStateOf(false) }
    var reason by remember(state.token) { mutableStateOf("") }

    val modes = buildList {
        if (!p.is_temporary_identity) {
            add("patient" to "Patient answered")
            add("guardian" to "Guardian answered")
        }
        add("band_only" to "Band only (cannot answer)")
    }
    modes.forEach { (m, label) ->
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected = mode == m, onClick = { mode = m }),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RadioButton(selected = mode == m, onClick = { mode = m })
            Text(label, style = MaterialTheme.typography.bodyLarge)
        }
    }
    if (mode == "band_only") {
        TextInput("Reason (e.g. unconscious, confused)", reason, { reason = it })
    } else {
        CheckRow("Patient said their correct name", nameOk, { nameOk = it })
        CheckRow(
            "Patient said their correct date of birth" + if (p.dobOptional) " (optional: DOB unknown or estimated)" else "",
            dobOk, { dobOk = it },
        )
    }
    vm.confirmError?.let { WarningBox(it, bold = false) }
    val ready = if (mode == "band_only") reason.trim().length >= 3 else nameOk && (dobOk || p.dobOptional)
    BigButton("Confirm", { vm.confirm(mode, nameOk, dobOk, if (mode == "band_only") reason else null) }, enabled = ready, busy = vm.confirmBusy)
}
