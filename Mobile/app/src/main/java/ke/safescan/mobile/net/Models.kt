package ke.safescan.mobile.net

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

// JSON shapes of the SafeScan backend (Desktop/server). Every field has a default so a
// missing field (e.g. clinical data hidden from reception) never breaks parsing.

val AppJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    isLenient = true
}

@Serializable
data class Health(
    val ok: Boolean = false,
    val service: String? = null,
    val demo: Boolean = false,
    val stations: List<String> = emptyList(),
    val hospital: String? = null,
)

/** Hospital-wide counts for today (GET /api/dashboard). No patient details. */
@Serializable
data class Dashboard(
    val scans_today: Int = 0,
    val visits_today: Int = 0,
    val registered_today: Int = 0,
    val inpatients_admitted: Int = 0,
    val name_alerts_today: Int = 0,
    val near_misses_today: Int = 0,
)

@Serializable
data class LoginRequest(val username: String, val password: String, val station: String)

@Serializable
data class User(
    val id: Long = 0,
    val username: String = "",
    val full_name: String = "",
    val role: String = "",
    val station: String = "",
)

@Serializable
data class LoginResponse(val token: String, val user: User)

@Serializable
data class LastSeen(
    val name: String? = null,
    val role: String? = null,
    val station: String? = null,
    val at: String? = null,
    val action: String? = null,
)

@Serializable
data class Vitals(
    val temperature: Double? = null,
    val bp_systolic: Double? = null,
    val bp_diastolic: Double? = null,
    val pulse: Double? = null,
    val weight: Double? = null,
    val resp_rate: Double? = null,
    val spo2: Double? = null,
    val at: String? = null,
    val by: String? = null,
)

@Serializable
data class LabTest(
    val id: Long = 0,
    val test_name: String? = null,
    val status: String? = null,
    val stale: Boolean = false,
    val flagged: Boolean = false,
    val result: String? = null,
    val status_since: String? = null,
)

@Serializable
data class OtherPatient(
    val id: Long = 0,
    val patient_number: String? = null,
    val name: String? = null,
    val sex: String? = null,
    val date_of_birth: String? = null,
    val dob_is_estimated: Boolean = false,
    val age: Int? = null,
    val phone_last4: String? = null,
    val national_id_last4: String? = null,
    val guardian_name: String? = null,
    val ward: String? = null,
    val bed: String? = null,
)

@Serializable
data class NameAlert(
    val type: String? = null,
    val family_kind: String? = null,
    val why_flagged: String? = null,
    val what_would_settle_it: String? = null,
    val other: OtherPatient? = null,
)

@Serializable
data class Reconciled(
    val patient_id: Long = 0,
    val patient_number: String? = null,
    val name: String? = null,
    val warning: String? = null,
)

/** GET /api/scan/:token -> patient. Clinical fields are absent for reception/admin. */
@Serializable
data class PatientSummary(
    val patient_id: Long = 0,
    val patient_number: String? = null,
    val name: String? = null,
    val age: Int? = null,
    val date_of_birth: String? = null,
    val dob_is_estimated: Boolean = false,
    val estimated_age_range: String? = null,
    val sex: String? = null,
    val is_temporary_identity: Boolean = false,
    val temporary_label: String? = null,
    val identity_notes: String? = null,
    val guardian_name: String? = null,
    val is_minor: Boolean = false,
    val allergy_status: String? = null,
    val allergies: String? = null,
    val warning: String? = null,
    val patient_type: String? = null,
    val ward: String? = null,
    val bed: String? = null,
    val current_medication: String? = null,
    val last_seen_by: LastSeen? = null,
    val latest_vitals: Vitals? = null,
    val lab_tests: List<LabTest>? = null,
    val clinical_visible: Boolean = false,
    val name_alert: Boolean = false,
    val name_alerts: List<NameAlert> = emptyList(),
    val family_alerts: List<NameAlert> = emptyList(),
    val reconciled_to: Reconciled? = null,
) {
    val isInpatient get() = patient_type == "inpatient"

    /** DOB read-back is optional on the server when the DOB is missing or estimated. */
    val dobOptional get() = date_of_birth.isNullOrBlank() || dob_is_estimated
}

@Serializable
data class TokenInfo(val kind: String? = null, val expires_at: String? = null)

@Serializable
data class ScanResponse(
    val ok: Boolean = false,
    val token: TokenInfo? = null,
    val patient: PatientSummary = PatientSummary(),
    val instructions: String? = null,
    val scan_session_minutes: Int = 10,
    /** Optional camera module: "enrolled" | "not_enrolled" | "disabled". A flag only, never face data. */
    val face_status: String = "disabled",
)

@Serializable
data class FaceVerifyRequest(val token: String)

/** Advisory camera hint. Never confirms identity: the read-back is always still required. */
@Serializable
data class FaceVerifyResult(
    val result: String = "",
    val score: Double? = null,
    val liveness: String? = null,
    val provider: String? = null,
    val message: String? = null,
    val readback_still_required: Boolean = true,
)

@Serializable
data class ConfirmRequest(
    val mode: String,
    val name_confirmed: Boolean,
    val dob_confirmed: Boolean,
    val reason: String? = null,
)

@Serializable
data class ScanSession(val id: Long = 0, val created_at: String? = null, val expires_at: String? = null)

@Serializable
data class ConfirmResponse(val ok: Boolean = false, val scan_session: ScanSession? = null)

@Serializable
data class WrongPatientRequest(val detail: String)

@Serializable
data class AddRecordRequest(val type: String, val data: JsonObject)

@Serializable
data class AddRecordResponse(val warnings: List<String> = emptyList())

@Serializable
data class AmendRequest(val data: JsonObject, val reason: String? = null)

// ---- GET /api/patients/:id (profile + timeline) ----

@Serializable
data class ProfilePatient(
    val id: Long = 0,
    val patient_number: String? = null,
    val name: String? = null,
    val sex: String? = null,
    val date_of_birth: String? = null,
    val age: Int? = null,
    val allergy_status: String? = null,
    val allergies: String? = null,
    val warning: String? = null,
    val patient_type: String? = null,
)

@Serializable
data class Admission(
    val ward: String? = null,
    val bed: String? = null,
    val admitting_doctor: String? = null,
    val admitted_at: String? = null,
    val current_medication: String? = null,
)

@Serializable
data class TimelineRecord(
    val id: Long = 0,
    val type: String = "",
    val data: JsonObject? = null,
    val created_by_name: String? = null,
    val role: String? = null,
    val station: String? = null,
    val created_at: String? = null,
    val is_correction: Boolean = false,
    val recorded_without_scan: Boolean = false,
    val override_reason: String? = null,
)

@Serializable
data class TimelineEvent(
    val kind: String? = null,
    val at: String? = null,
    val text: String? = null,
    val by: String? = null,
    val role: String? = null,
    val station: String? = null,
)

@Serializable
data class Alerts(
    val name_alerts: List<NameAlert> = emptyList(),
    val possible_duplicates: List<NameAlert> = emptyList(),
)

@Serializable
data class Profile(
    val patient: ProfilePatient = ProfilePatient(),
    val clinical_visible: Boolean = false,
    val admission: Admission? = null,
    val last_seen_by: LastSeen? = null,
    val timeline: List<TimelineRecord> = emptyList(),
    val events: List<TimelineEvent> = emptyList(),
    val lab_tests: List<LabTest> = emptyList(),
    val latest_vitals: Vitals? = null,
    val alerts: Alerts = Alerts(),
)

@Serializable
data class ErrorBody(val error: String? = null, val code: String? = null)
