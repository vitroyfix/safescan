package ke.safescan.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Air
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Bed
import androidx.compose.material.icons.rounded.Block
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.Face
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FamilyRestroom
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Medication
import androidx.compose.material.icons.rounded.MonitorHeart
import androidx.compose.material.icons.rounded.MonitorWeight
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.RecordVoiceOver
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material.icons.rounded.Thermostat
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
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
        IdentityCard(p, state.isConfirmed)
        if (p.is_temporary_identity) WarningBox("TEMPORARY IDENTITY (unidentified patient). Confirm by band only.", bold = false)

        // ---- allergies: always shown, directly under the name ----
        Allergies(p)

        p.reconciled_to?.let {
            WarningBox("This temporary record has been linked to ${it.name} (${it.patient_number}). ${it.warning ?: ""}", bold = false)
        }

        // ---- name alerts ----
        if (p.name_alerts.isNotEmpty()) NameAlerts(p.name_alerts, "NAME ALERT", "Another patient with a similar name is in the hospital today. Check the details below.", Icons.Rounded.Warning)
        if (p.family_alerts.isNotEmpty()) NameAlerts(p.family_alerts, "FAMILY ALERT", "A twin, sibling or relative is also registered. Do not mix them up.", Icons.Rounded.FamilyRestroom)

        NoticeText(vm.patientNotice)

        // ---- optional camera check (only when the hospital turned the module on) ----
        if (state.faceStatus != "disabled") CameraCheck(vm, state)

        // ---- details ----
        SurfaceCard {
            Field("Date of birth", p.date_of_birth?.let { if (p.dob_is_estimated) "$it (estimated)" else it })
            p.guardian_name?.let { Field("Guardian", it) }
            p.identity_notes?.let { Field("Description", it) }
            if (p.isInpatient) {
                Field("Admitting doctor", state.admittingDoctor)
                if (p.clinical_visible) Field("Current medication", p.current_medication ?: "None recorded")
            }
            LastSeen(p)
        }

        // ---- clinical (hidden when the backend leaves it out for this role) ----
        if (!p.clinical_visible) {
            SurfaceCard {
                Text("Clinical details", style = MaterialTheme.typography.titleMedium)
                Hint("Not shown for your role.")
            }
        } else {
            Vitals(p)
            SectionHeader("Lab tests", "History", vm::openHistory)
            val labs = p.lab_tests.orEmpty()
            val canUpdate = Roles.canAddLab(role) && state.isConfirmed
            if (labs.isEmpty()) SurfaceCard { Hint("No lab tests.") }
            labs.forEach { LabCard(it, canUpdate) { vm.navigate(Screen.UpdateLab(it)) } }
            if (labs.isNotEmpty() && Roles.canAddLab(role)) {
                Hint(if (canUpdate) "Tap a test to update its status or result." else "Confirm identity below to update lab tests.")
            }
        }

        SecondButton("View full history", vm::openHistory, icon = Icons.Rounded.History)

        // ---- read-back (clearly separated) ----
        ReadBack(vm, state)

        // ---- add records (only after confirming) ----
        if (Roles.canAddRecords(role)) {
            if (state.isConfirmed) {
                SectionHeader("Add record")
                val actions = buildList {
                    if (Roles.canAddVitals(role)) add(Triple(Icons.Rounded.MonitorHeart, "Vitals", Screen.AddVitals))
                    if (Roles.canAddLab(role)) add(Triple(Icons.Rounded.Science, "Lab test", Screen.AddLab))
                    if (Roles.canAddNote(role)) add(Triple(Icons.Rounded.EditNote, "Note", Screen.AddNote))
                    if (Roles.canAddMedication(role)) add(Triple(Icons.Rounded.Medication, "Medication", Screen.AddMedication))
                }
                actions.chunked(2).forEach { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        row.forEach { (icon, label, screen) ->
                            IconTile(icon, label, Modifier.weight(1f), sublabel = "Add new", onClick = { vm.navigate(screen) })
                        }
                        if (row.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        } else {
            Hint("Your role (${role ?: "unknown"}) cannot add clinical records.")
        }

        VSpace(4.dp)
        SecondButton("Not the right patient", vm::wrongPatient, danger = true, icon = Icons.Rounded.Block)
        VSpace(8.dp)
    }
}

/** Advisory camera hint. MATCH never replaces the read-back; NO MATCH is a red warning. */
@Composable
private fun CameraCheck(vm: AppViewModel, state: PatientState) {
    SurfaceCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(40.dp).clip(CircleShape).background(AccentSoft), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Face, null, tint = Accent, modifier = Modifier.size(22.dp))
            }
            Column(Modifier.weight(1f)) {
                Text("Camera check", style = MaterialTheme.typography.titleMedium)
                Hint("Optional hint from the camera at the SafeScan PC")
            }
        }
        if (state.faceStatus == "not_enrolled") {
            Hint("This patient is not enrolled for camera checks. Use the read-back.")
            return@SurfaceCard
        }
        SecondButton(
            if (vm.faceBusy) "Looking for a face…" else "Verify with camera",
            vm::verifyFace, enabled = !vm.faceBusy, icon = Icons.Rounded.Face,
        )
        vm.faceResult?.let { r ->
            val label = when (r.result) {
                "match" -> "MATCH"
                "no_match" -> "NO MATCH"
                "unsure" -> "UNSURE"
                "liveness_failed" -> "LIVENESS FAILED"
                "quality_rejected" -> "PICTURE NOT CLEAR"
                "not_enrolled" -> "NOT ENROLLED"
                else -> "CAMERA UNAVAILABLE"
            }
            val text = label + (r.score?.let { " (score ${"%.2f".format(it)})" } ?: "") + "\n" + (r.message ?: "")
            when (r.result) {
                "no_match" -> WarningBox(text)
                "match" -> InfoBox(text, success = true)
                else -> InfoBox(text)
            }
        }
        Hint("The camera never confirms identity. The read-back is still required.")
    }
}

private fun ageText(p: PatientSummary): String? = when {
    p.age != null -> "${p.age} y"
    p.estimated_age_range != null -> "about ${p.estimated_age_range} y"
    else -> null
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IdentityCard(p: PatientSummary, confirmed: Boolean) {
    Column(
        Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large).background(BrandGradient).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Avatar(p.name ?: p.temporary_label, 60.dp, brush = SolidColor(Color.White), textColor = Accent)
            Column(Modifier.weight(1f)) {
                Text(p.name ?: p.temporary_label ?: "Unnamed patient", style = MaterialTheme.typography.headlineMedium, color = Color.White)
                Text(p.patient_number ?: "-", style = MaterialTheme.typography.bodyLarge, color = Color.White.copy(alpha = 0.85f))
            }
        }
        val onBlue = Color.White.copy(alpha = 0.18f)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ageText(p)?.let { Pill(it, Color.White, onBlue) }
            p.sex?.let { Pill(it.replaceFirstChar { c -> c.uppercase() }, Color.White, onBlue) }
            if (p.isInpatient) {
                Pill(listOfNotNull(p.ward, p.bed?.let { "Bed $it" }).joinToString(" · ").ifBlank { "Inpatient" }, Color.White, onBlue, Icons.Rounded.Bed)
            } else {
                Pill("Outpatient", Color.White, onBlue, Icons.Rounded.Person)
            }
            if (confirmed) Pill("Identity confirmed", Accent, Color.White, Icons.Rounded.Verified)
        }
    }
}

@Composable
private fun Allergies(p: PatientSummary) {
    when (p.allergy_status) {
        "known" -> WarningBox("ALLERGIES: ${p.allergies ?: "see record"}")
        "not_recorded" -> WarningBox(p.warning ?: "ALLERGIES NOT RECORDED - ask the patient before giving any medication")
        else -> InfoBox("No known allergies recorded", success = true)
    }
}

@Composable
private fun LastSeen(p: PatientSummary) {
    val ls = p.last_seen_by
    Row(
        Modifier.fillMaxWidth().padding(top = 6.dp).clip(MaterialTheme.shapes.medium).background(FieldBg).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Avatar(ls?.name, 44.dp)
        Column(Modifier.weight(1f)) {
            Text("Last seen by", style = MaterialTheme.typography.bodySmall, color = Muted)
            if (ls?.name == null) {
                Text("No one yet today", style = MaterialTheme.typography.labelLarge)
            } else {
                Text("${ls.name} (${ls.role ?: "staff"})", style = MaterialTheme.typography.labelLarge)
                Text(
                    listOfNotNull(ls.station, TimeFormat.ago(ls.at).ifBlank { null }, ls.action).joinToString("  ·  "),
                    style = MaterialTheme.typography.bodyMedium, color = Muted,
                )
            }
        }
    }
}

@Composable
private fun Vitals(p: PatientSummary) {
    SectionHeader("Latest vitals")
    val v = p.latest_vitals
    if (v == null) {
        SurfaceCard { Hint("No vitals recorded.") }
        return
    }
    val tiles = buildList<@Composable (Modifier) -> Unit> {
        v.temperature?.let { add { m -> StatTile(Icons.Rounded.Thermostat, "Temperature", VitalsCheck.fmt(it), "°C", m) } }
        if (v.bp_systolic != null || v.bp_diastolic != null) add { m ->
            StatTile(Icons.Rounded.MonitorHeart, "Blood pressure", "${v.bp_systolic?.let(VitalsCheck::fmt) ?: "?"}/${v.bp_diastolic?.let(VitalsCheck::fmt) ?: "?"}", "mmHg", m)
        }
        v.pulse?.let { add { m -> StatTile(Icons.Rounded.Favorite, "Pulse", VitalsCheck.fmt(it), "/min", m) } }
        v.spo2?.let { add { m -> StatTile(Icons.Rounded.Air, "SpO2", VitalsCheck.fmt(it), "%", m) } }
        v.weight?.let { add { m -> StatTile(Icons.Rounded.MonitorWeight, "Weight", VitalsCheck.fmt(it), "kg", m) } }
    }
    SurfaceCard(padding = 14.dp) {
        tiles.chunked(2).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                row.forEach { it(Modifier.weight(1f)) }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
        Hint("Taken ${TimeFormat.dateTime(v.at)} (${TimeFormat.ago(v.at)})${v.by?.let { " by $it" } ?: ""}")
    }
}

@Composable
private fun NameAlerts(alerts: List<NameAlert>, title: String, heading: String, icon: ImageVector) {
    Column(
        Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large).background(DangerSoft)
            .border(2.dp, Danger, MaterialTheme.shapes.large).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(36.dp).clip(CircleShape).background(Danger), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp))
            }
            Text(title, color = Danger, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
        }
        Text(heading, color = Danger, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
        alerts.forEach { a ->
            val o = a.other
            Column(
                Modifier.fillMaxWidth().clip(MaterialTheme.shapes.medium).background(CardBg).padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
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
                a.what_would_settle_it?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Muted) }
            }
        }
    }
}

@Composable
private fun LabCard(lab: LabTest, clickable: Boolean, onClick: () -> Unit) {
    SurfaceCard(padding = 16.dp, onClick = if (clickable) onClick else null) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(42.dp).clip(CircleShape).background(AccentSoft), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Science, null, tint = Accent, modifier = Modifier.size(22.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(lab.test_name ?: "Lab test", style = MaterialTheme.typography.labelLarge)
                lab.status_since?.let { Hint(TimeFormat.ago(it)) }
            }
            Pill(Roles.statusLabel(lab.status))
            if (clickable) Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, "Update", tint = Muted)
        }
        if (lab.stale || lab.flagged) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (lab.stale) Pill("STALE", Danger, DangerSoft, Icons.Rounded.Warning)
                if (lab.flagged) Pill("FLAGGED", Danger, DangerSoft, Icons.Rounded.Warning)
            }
        }
        lab.result?.let {
            Text("Result: $it", Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).background(FieldBg).padding(12.dp), style = MaterialTheme.typography.bodyLarge)
        }
    }
}

@Composable
private fun ReadBack(vm: AppViewModel, state: PatientState) {
    val p = state.summary
    SurfaceCard(Modifier.border(2.dp, Accent, MaterialTheme.shapes.large), padding = 20.dp) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(44.dp).clip(CircleShape).background(BrandGradient), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Verified, null, tint = Color.White)
            }
            Column {
                Text("Read-back check", style = MaterialTheme.typography.titleLarge)
                Hint("Required before adding records")
            }
        }
        if (state.isConfirmed) {
            InfoBox(
                "Identity confirmed at ${TimeFormat.clock(state.confirmedAt)}" +
                    (state.confirmExpiresAt?.let { " (valid until ${TimeFormat.clock(it)})" } ?: ""),
                success = true,
            )
            return@SurfaceCard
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
                add(Triple("patient", "Patient", Icons.Rounded.RecordVoiceOver))
                add(Triple("guardian", "Guardian", Icons.Rounded.FamilyRestroom))
            }
            add(Triple("band_only", "Band only", Icons.Rounded.Badge))
        }
        Text("Who answered?", style = MaterialTheme.typography.labelLarge)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            modes.forEach { (m, label, icon) ->
                ModeChip(icon, label, mode == m, Modifier.weight(1f)) { mode = m }
            }
        }
        if (mode == "band_only") {
            Hint("Band only: the patient cannot answer (e.g. unconscious, confused).")
            TextInput("Reason", reason, { reason = it })
        } else {
            CheckRow("Said their correct name", nameOk, { nameOk = it })
            CheckRow(
                "Said their correct date of birth" + if (p.dobOptional) " (optional)" else "",
                dobOk, { dobOk = it },
            )
        }
        vm.confirmError?.let { WarningBox(it, bold = false) }
        val ready = if (mode == "band_only") reason.trim().length >= 3 else nameOk && (dobOk || p.dobOptional)
        BigButton("Confirm identity", { vm.confirm(mode, nameOk, dobOk, if (mode == "band_only") reason else null) }, enabled = ready, busy = vm.confirmBusy, icon = Icons.Rounded.Verified)
    }
}

@Composable
private fun ModeChip(icon: ImageVector, label: String, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.clip(MaterialTheme.shapes.medium).background(if (selected) Accent else FieldBg)
            .clickable(onClick = onClick).padding(vertical = 12.dp, horizontal = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(icon, null, tint = if (selected) Color.White else Accent)
        Text(label, style = MaterialTheme.typography.labelMedium, color = if (selected) Color.White else Ink)
    }
}
