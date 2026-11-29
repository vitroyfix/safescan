package ke.safescan.mobile.data

import ke.safescan.mobile.net.AddRecordResponse
import ke.safescan.mobile.net.Admission
import ke.safescan.mobile.net.Alerts
import ke.safescan.mobile.net.ApiException
import ke.safescan.mobile.net.ConfirmRequest
import ke.safescan.mobile.net.ConfirmResponse
import ke.safescan.mobile.net.Health
import ke.safescan.mobile.net.LabTest
import ke.safescan.mobile.net.LastSeen
import ke.safescan.mobile.net.LoginResponse
import ke.safescan.mobile.net.NameAlert
import ke.safescan.mobile.net.OtherPatient
import ke.safescan.mobile.net.PatientSummary
import ke.safescan.mobile.net.Profile
import ke.safescan.mobile.net.ProfilePatient
import ke.safescan.mobile.net.Repo
import ke.safescan.mobile.net.ScanResponse
import ke.safescan.mobile.net.ScanSession
import ke.safescan.mobile.net.TimelineEvent
import ke.safescan.mobile.net.TimelineRecord
import ke.safescan.mobile.net.TokenInfo
import ke.safescan.mobile.net.User
import ke.safescan.mobile.net.Vitals
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.time.Duration
import java.time.Instant

/**
 * DEMO MODE: built-in fake patients, no server. Everything lives in memory and is
 * thrown away on logout or when demo mode is switched off. All data is invented.
 *
 * DEMO-1  Amina Njeri Otieno     outpatient, ALLERGIC TO PENICILLIN
 * DEMO-2  Mohamed Ali Hasan      outpatient, NAME ALERT with DEMO-4
 * DEMO-3  Joseph Kariuki Mwangi  inpatient (Ward A, Bed 4), STALE full blood count
 * DEMO-4  Mohammed Aly Hassan    outpatient, the other half of the name alert
 */
class DemoRepo : Repo {
    private class DemoPatient(
        val id: Long, val token: String, val number: String, val name: String, val sex: String,
        val dob: String, val allergyStatus: String, val allergies: String?,
        val type: String = "outpatient", val admission: Admission? = null, val phone: String,
    ) {
        var lastSeen: LastSeen? = null
        val records = mutableListOf<TimelineRecord>()
        val events = mutableListOf<TimelineEvent>()
        val labs = mutableListOf<DemoLab>()
    }

    private class DemoLab(val id: Long, var name: String, var status: String, var result: String?, var flagged: Boolean, var since: Instant)

    private val users = mapOf(
        "reception1" to User(101, "reception1", "Demo Receptionist", "reception", "Reception"),
        "nurse1" to User(102, "nurse1", "Demo Nurse", "nurse", "Triage"),
        "nurse2" to User(103, "nurse2", "Demo Nurse Two", "nurse", "Ward A"),
        "doctor1" to User(104, "doctor1", "Dr. Demo Doctor", "doctor", "Consultation 1"),
        "lab1" to User(105, "lab1", "Demo Lab Tech", "lab", "Lab"),
        "admin" to User(106, "admin", "Demo Administrator", "admin", "Admin Office"),
    )
    private var user: User? = null
    private var nextId = 1000L
    private val confirmations = mutableMapOf<Long, Instant>() // patientId -> read-back time (this user)
    private val patients = mutableListOf<DemoPatient>()

    init { seed() }

    private fun seed() {
        val now = Instant.now()
        fun ago(h: Long) = now.minus(Duration.ofMinutes(h * 60))
        patients.clear()
        confirmations.clear()
        val p1 = DemoPatient(1, "DEMO-1", "DEMO-000001", "Amina Njeri Otieno", "female", "1990-05-12", "known", "Penicillin", phone = "0700000101")
        val p2 = DemoPatient(2, "DEMO-2", "DEMO-000002", "Mohamed Ali Hasan", "male", "1988-02-03", "none_known", null, phone = "0700000202")
        val p3 = DemoPatient(
            3, "DEMO-3", "DEMO-000003", "Joseph Kariuki Mwangi", "male", "1956-08-30", "none_known", null, "inpatient",
            Admission("Ward A", "Bed 4", "Dr. Demo Doctor", ago(50).toString(), "Metformin 500 mg twice daily"), phone = "0700000303",
        )
        val p4 = DemoPatient(4, "DEMO-4", "DEMO-000004", "Mohammed Aly Hassan", "male", "1995-11-21", "none_known", null, phone = "0700004410")
        patients += listOf(p1, p2, p3, p4)

        val nurse = users.getValue("nurse1")
        addVitals(p1, nurse, ago(1), 36.9, 118.0, 76.0, 80.0, 64.0)
        p1.labs += DemoLab(nextId++, "Malaria RDT", "resulted", "Negative", false, ago(1))
        addVitals(p2, nurse, ago(2), 37.1, 130.0, 85.0, 74.0, 78.0)
        addVitals(p3, users.getValue("nurse2"), ago(5), 37.8, 150.0, 92.0, 88.0, 70.0)
        p3.labs += DemoLab(nextId++, "Full blood count", "processing", null, false, ago(30)) // STALE (> 24 h)
        p3.labs += DemoLab(nextId++, "Urea & electrolytes", "resulted", "Within normal limits", false, ago(20))
        p3.records += rec(p3, "movement", buildJsonObject { put("action", "admit"); put("ward", "Ward A"); put("bed", "Bed 4") }, users.getValue("nurse2"), ago(50))
        addVitals(p4, nurse, ago(3), 36.6, 122.0, 78.0, 70.0, 81.0)
        for (p in patients) p.events += TimelineEvent("visit", ago(6).toString(), "Visit started at Reception")
    }

    private fun rec(p: DemoPatient, type: String, data: JsonObject, u: User, at: Instant) =
        TimelineRecord(nextId++, type, data, u.full_name, u.role, u.station, at.toString())

    private fun addVitals(p: DemoPatient, u: User, at: Instant, t: Double, s: Double, d: Double, pulse: Double, w: Double) {
        p.records += rec(p, "vitals", buildJsonObject {
            put("temperature", t); put("bp_systolic", s); put("bp_diastolic", d); put("pulse", pulse); put("weight", w)
        }, u, at)
        p.lastSeen = LastSeen(u.full_name, u.role, u.station, at.toString(), "added vitals")
    }

    /** Called on logout / demo toggle so nothing survives between sessions. */
    fun reset() {
        user = null
        seed()
    }

    private fun me() = user ?: throw ApiException(401, "BAD_TOKEN", "Session expired, please log in again")
    private fun clinical() = me().role in setOf("nurse", "doctor", "lab")
    private fun byToken(t: String) = patients.firstOrNull { it.token.equals(t, ignoreCase = true) }
        ?: throw ApiException(404, "TOKEN_UNKNOWN", "Code not recognised.")
    private fun byId(id: Long) = patients.firstOrNull { it.id == id } ?: throw ApiException(404, "NOT_FOUND", "Patient not found")

    override suspend fun dashboard(): ke.safescan.mobile.net.Dashboard {
        delay(200)
        return ke.safescan.mobile.net.Dashboard(scans_today = 12, visits_today = 9, registered_today = 4, inpatients_admitted = 3, name_alerts_today = 2, near_misses_today = 1)
    }

    override suspend fun verifyFace(patientId: Long, token: String) =
        ke.safescan.mobile.net.FaceVerifyResult("camera_unavailable", message = "Demo mode has no camera. Use the read-back.")

    override suspend fun health(): Health {
        delay(200)
        return Health(ok = true, service = "safescan", demo = true, stations = DEFAULT_STATIONS)
    }

    override suspend fun login(username: String, password: String, station: String): LoginResponse {
        delay(300)
        val u = users[username.trim().lowercase()]
        if (u == null || password != "demo1234") throw ApiException(401, "BAD_LOGIN", "Wrong username or password")
        user = u.copy(station = station)
        return LoginResponse("demo-jwt", user!!)
    }

    override suspend fun scan(token: String): ScanResponse {
        delay(250)
        me()
        val p = byToken(token)
        return ScanResponse(ok = true, token = TokenInfo(if (p.type == "inpatient") "admission" else "visit"), patient = summary(p))
    }

    private fun age(dob: String) = runCatching {
        java.time.Period.between(java.time.LocalDate.parse(dob), java.time.LocalDate.now()).years
    }.getOrNull()

    private fun labTests(p: DemoPatient) = p.labs.sortedByDescending { it.id }.map {
        val hours = Duration.between(it.since, Instant.now()).toHours()
        LabTest(it.id, it.name, it.status, (it.status == "ordered" || it.status == "processing") && hours > 24, it.flagged, it.result, it.since.toString())
    }

    private fun latestVitals(p: DemoPatient): Vitals? = p.records.lastOrNull { it.type == "vitals" }?.let { r ->
        fun n(k: String) = r.data?.get(k)?.jsonPrimitive?.doubleOrNull
        Vitals(n("temperature"), n("bp_systolic"), n("bp_diastolic"), n("pulse"), n("weight"), at = r.created_at, by = r.created_by_name)
    }

    private fun alerts(p: DemoPatient): List<NameAlert> {
        val other = when (p.id) { 2L -> byId(4); 4L -> byId(2); else -> return emptyList() }
        return listOf(
            NameAlert(
                "name_alert", null,
                "Same or near-identical name (spelling variants of Mohammed / Ali / Hassan), but date of birth and phone differ.",
                "Always confirm date of birth at read-back. Identify by patient number and scan, never by name alone.",
                OtherPatient(other.id, other.number, other.name, other.sex, other.dob, false, age(other.dob), other.phone.takeLast(4)),
            )
        )
    }

    private fun summary(p: DemoPatient): PatientSummary {
        val c = clinical()
        return PatientSummary(
            patient_id = p.id, patient_number = p.number, name = p.name, age = age(p.dob), date_of_birth = p.dob, sex = p.sex,
            allergy_status = p.allergyStatus, allergies = p.allergies,
            warning = if (p.allergyStatus == "known") "ALLERGIC TO: ${p.allergies}" else null,
            patient_type = p.type, ward = p.admission?.ward, bed = p.admission?.bed,
            current_medication = if (c) p.admission?.current_medication else null,
            last_seen_by = p.lastSeen,
            latest_vitals = if (c) latestVitals(p) else null,
            lab_tests = if (c) labTests(p) else null,
            clinical_visible = c,
            name_alert = alerts(p).isNotEmpty(), name_alerts = alerts(p),
        )
    }

    override suspend fun confirm(token: String, req: ConfirmRequest): ConfirmResponse {
        delay(200)
        val u = me()
        val p = byToken(token)
        if (req.mode == "band_only") {
            if ((req.reason?.trim()?.length ?: 0) < 3) throw ApiException(400, "REASON_REQUIRED", "Band-only confirmation needs a reason (e.g. \"unconscious\")")
        } else if (!req.name_confirmed || !req.dob_confirmed) {
            throw ApiException(422, "FAILED_READBACK", "Read-back failed. Do not continue. Check the receipt/band and the patient again.")
        }
        val now = Instant.now()
        confirmations[p.id] = now
        p.lastSeen = LastSeen(u.full_name, u.role, u.station, now.toString(), "read-back (${req.mode})")
        p.events += TimelineEvent("readback", now.toString(), "Identity confirmed (${req.mode.replace('_', ' ')})", u.full_name, u.role, u.station)
        return ConfirmResponse(true, ScanSession(nextId++, now.toString(), now.plus(Duration.ofMinutes(10)).toString()))
    }

    override suspend fun wrongPatient(token: String, detail: String) {
        delay(150)
        byToken(token).let { confirmations.remove(it.id) }
    }

    override suspend fun profile(patientId: Long): Profile {
        delay(250)
        val c = clinical()
        val p = byId(patientId)
        return Profile(
            patient = ProfilePatient(p.id, p.number, p.name, p.sex, p.dob, age(p.dob), p.allergyStatus, p.allergies, null, p.type),
            clinical_visible = c,
            admission = p.admission?.let { if (c) it else it.copy(current_medication = null) },
            last_seen_by = p.lastSeen,
            timeline = if (c) p.records.toList() else p.records.filter { it.type == "movement" },
            events = p.events.toList(),
            lab_tests = if (c) labTests(p) else emptyList(),
            latest_vitals = if (c) latestVitals(p) else null,
            alerts = Alerts(name_alerts = alerts(p)),
        )
    }

    /** Same scan gate as the server: a confirmed read-back by this user within 10 minutes. */
    private fun gate(p: DemoPatient, withinMinutes: Long = 10) {
        val at = confirmations[p.id]
        if (at == null || Duration.between(at, Instant.now()).toMinutes() >= withinMinutes) {
            throw ApiException(428, "SCAN_REQUIRED", "Scan the patient's code and confirm the read-back first.")
        }
    }

    override suspend fun addRecord(patientId: Long, type: String, data: JsonObject): AddRecordResponse {
        delay(250)
        val u = me()
        if (!clinical()) throw ApiException(403, "FORBIDDEN", "This action needs role: nurse or doctor or lab")
        if (u.role == "lab" && type !in setOf("lab_test", "note")) throw ApiException(403, "FORBIDDEN", "Role lab cannot add $type")
        val p = byId(patientId)
        val status = data["status"]?.jsonPrimitive?.content
        gate(p, if (status == "sample_taken") 5 else 10)
        val now = Instant.now()
        p.records += rec(p, type, data, u, now)
        if (type == "lab_test") {
            p.labs += DemoLab(nextId++, data["test_name"]?.jsonPrimitive?.content ?: "Lab test", status ?: "ordered",
                data["result"]?.jsonPrimitive?.content, data["flagged"]?.jsonPrimitive?.content == "true", now)
        }
        p.lastSeen = LastSeen(u.full_name, u.role, u.station, now.toString(), "added $type")
        val warnings = if (type == "medication" && p.allergyStatus == "known") listOf("Patient is allergic to: ${p.allergies}") else emptyList()
        return AddRecordResponse(warnings)
    }

    override suspend fun amend(recordId: Long, data: JsonObject) {
        delay(250)
        val u = me()
        if (!clinical()) throw ApiException(403, "FORBIDDEN", "This action needs role: nurse or doctor or lab")
        val p = patients.firstOrNull { pt -> pt.labs.any { it.id == recordId } } ?: throw ApiException(404, "NOT_FOUND", "Record not found")
        val lab = p.labs.first { it.id == recordId }
        val status = data["status"]?.jsonPrimitive?.content ?: lab.status
        if (status == "resulted" && u.role == "nurse") throw ApiException(403, "FORBIDDEN", "Only lab staff or doctors can enter results")
        gate(p, if (status == "sample_taken") 5 else 10)
        val now = Instant.now()
        if (status != lab.status) lab.since = now
        lab.status = status
        data["result"]?.jsonPrimitive?.content?.takeIf { it.isNotBlank() }?.let { lab.result = it }
        data["flagged"]?.let { lab.flagged = it.jsonPrimitive.content == "true" }
        p.records += rec(p, "lab_test", buildJsonObject {
            put("test_name", lab.name); put("status", status); lab.result?.let { put("result", it) }
        }, u, now).copy(is_correction = true)
        p.lastSeen = LastSeen(u.full_name, u.role, u.station, now.toString(), "added lab_test")
    }

    companion object {
        /** Same list the backend returns from /api/health; used as fallback before the server answers. */
        val DEFAULT_STATIONS = listOf(
            "Reception", "Triage", "Waiting Room", "Lab", "Consultation 1", "Consultation 2", "Pharmacy",
            "Ward A", "Ward B", "Maternity", "Casualty", "Admin Office",
        )
    }
}
