package ke.safescan.mobile.net

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * End-to-end test of the app's real network code ([RemoteRepo]) against a running backend.
 * Skipped unless SAFESCAN_IT_URL is set, e.g.
 *   $env:SAFESCAN_IT_URL="http://localhost:4000/"; .\gradlew.bat testDebugUnitTest
 * Run `npm run seed` in Desktop/ first: it changes data (adds vitals, labs, scans).
 */
class LiveBackendTest {
    private val base = System.getenv("SAFESCAN_IT_URL")

    private class Login(base: String, user: String, station: String) {
        var jwt: String? = null
        val repo = RemoteRepo(base) { jwt }
        val me: User = runBlocking { repo.login(user, "demo1234", station) }.also { jwt = it.token }.user
    }

    /** Raw GET with a JWT, for things the app itself never needs (finding a token, reading the audit log). */
    private fun rawGet(path: String, jwt: String): JsonObject {
        val req = Request.Builder().url(base + path).header("Authorization", "Bearer $jwt").build()
        OkHttpClient().newCall(req).execute().use { return AppJson.parseToJsonElement(it.body!!.string()).jsonObject }
    }

    private fun tokenFor(name: String, jwt: String): Pair<Long, String> {
        val q = java.net.URLEncoder.encode(name, "UTF-8")
        val hit = rawGet("api/patients?q=$q", jwt)["results"]!!.jsonArray
            .first { it.jsonObject["name"]!!.jsonPrimitive.content == name }.jsonObject
        val id = hit["id"]!!.jsonPrimitive.long
        val token = rawGet("api/patients/$id", jwt)["current_token"]!!.jsonObject["token"]!!.jsonPrimitive.content
        return id to token
    }

    private inline fun expectApiError(status: Int, code: String? = null, block: () -> Unit) {
        try {
            block()
            fail("expected HTTP $status")
        } catch (e: ApiException) {
            assertEquals(status, e.status)
            if (code != null) assertEquals(code, e.code)
        }
    }

    @Test fun fullMobileFlow() = runBlocking {
        assumeTrue("SAFESCAN_IT_URL not set", base != null)

        // Health (Test connection button)
        val h = RemoteRepo(base!!) { null }.health()
        assertTrue(h.ok)
        assertTrue(h.stations.contains("Triage"))

        // nurse1 logs in at a chosen station
        val nurse = Login(base, "nurse1", "Ward A")
        assertEquals("nurse", nurse.me.role)
        assertEquals("Ward A", nurse.me.station)

        // Scan Mohammed Ali Hassan: allergy + name alert vs Muhammad Aly Hasan
        val (pid, token) = tokenFor("Mohammed Ali Hassan", nurse.jwt!!)
        val scan = nurse.repo.scan(token).patient
        assertEquals(pid, scan.patient_id)
        assertEquals("Penicillin", scan.allergies)
        assertTrue(scan.name_alert)
        assertTrue(scan.name_alerts.any { it.other?.name == "Muhammad Aly Hasan" })
        assertNotNull(scan.latest_vitals)
        assertNotNull(scan.lab_tests)

        // Typed fallback code and the "safescan:" NFC prefix resolve to the same patient
        val shortCode = rawGet("api/patients/$pid", nurse.jwt!!)["current_token"]!!.jsonObject["short_code"]!!.jsonPrimitive.content
        assertEquals(pid, nurse.repo.scan(ke.safescan.mobile.domain.TokenParser.extract(shortCode.lowercase())!!).patient.patient_id)
        assertEquals(pid, nurse.repo.scan(ke.safescan.mobile.domain.TokenParser.extract(" safescan:$token\n")!!).patient.patient_id)

        // "Not the right patient" closes any read-back session left over from an earlier run
        // (it also logs a near-miss, which is what the button is for).
        nurse.repo.wrongPatient(token, "LiveBackendTest: reset before testing the scan gate")

        // Adding vitals before the read-back is refused by the scan gate
        val vitals = buildJsonObject { put("temperature", 37.4); put("bp_systolic", 128); put("bp_diastolic", 82); put("pulse", 76); put("weight", 81.5) }
        expectApiError(428, "SCAN_REQUIRED") { nurse.repo.addRecord(pid, "vitals", vitals) }

        // Read-back with a missing DOB tick fails (and the server logs a near-miss)
        expectApiError(422, "FAILED_READBACK") { nurse.repo.confirm(token, ConfirmRequest("patient", true, false)) }

        // Read-back confirm, then vitals are accepted
        val conf = nurse.repo.confirm(token, ConfirmRequest("patient", name_confirmed = true, dob_confirmed = true))
        assertTrue(conf.ok)
        assertNotNull(conf.scan_session?.expires_at)
        nurse.repo.addRecord(pid, "vitals", vitals)
        val afterNurse = nurse.repo.profile(pid)
        assertEquals(37.4, afterNurse.latest_vitals!!.temperature!!, 0.0)
        assertEquals("Joyce Wanjala", afterNurse.last_seen_by!!.name)
        assertEquals("Ward A", afterNurse.last_seen_by!!.station)

        // Medication with a known allergy returns a warning
        val med = nurse.repo.addRecord(pid, "medication", buildJsonObject { put("drug", "Paracetamol"); put("dose", "1 g"); put("route", "Oral"); put("given", true); put("note", "Given at 10:00") })
        assertTrue(med.warnings.any { it.contains("Penicillin") })

        // lab1: scan, confirm, add a lab test, move it to processing then resulted
        val lab = Login(base, "lab1", "Lab")
        lab.repo.scan(token)
        lab.repo.confirm(token, ConfirmRequest("patient", true, true))
        lab.repo.addRecord(pid, "lab_test", buildJsonObject { put("test_name", "Malaria RDT (mobile test)"); put("status", "ordered"); put("flagged", false) })
        val test = lab.repo.profile(pid).lab_tests.first { it.test_name == "Malaria RDT (mobile test)" }
        assertEquals("ordered", test.status)
        lab.repo.amend(test.id, buildJsonObject { put("status", "processing"); put("flagged", false) })
        lab.repo.amend(test.id, buildJsonObject { put("status", "resulted"); put("result", "Negative"); put("flagged", false) })
        val resulted = lab.repo.profile(pid).lab_tests.first { it.id == test.id }
        assertEquals("resulted", resulted.status)
        assertEquals("Negative", resulted.result)

        // Nurse cannot enter a result
        expectApiError(403, "FORBIDDEN") { nurse.repo.amend(test.id, buildJsonObject { put("status", "resulted"); put("result", "x") }) }

        // A new scan shows the updated "last seen by"
        val again = nurse.repo.scan(token).patient
        assertEquals("Brian Odera", again.last_seen_by!!.name)
        assertEquals("Lab", again.last_seen_by!!.station)

        // Reception: allergies yes, clinical sections missing, cannot add records
        val rec = Login(base, "reception1", "Reception")
        val rs = rec.repo.scan(token).patient
        assertFalse(rs.clinical_visible)
        assertEquals("Penicillin", rs.allergies)
        assertNull(rs.latest_vitals)
        assertNull(rs.lab_tests)
        rec.repo.confirm(token, ConfirmRequest("patient", true, true))
        expectApiError(403) { rec.repo.addRecord(pid, "vitals", vitals) }
        assertTrue(rec.repo.profile(pid).timeline.all { it.type == "movement" })

        // Unknown code and expired login
        expectApiError(404, "TOKEN_UNKNOWN") { nurse.repo.scan("NOPE-NOPE") }
        try {
            RemoteRepo(base) { "not-a-jwt" }.scan(token)
            fail("expected 401")
        } catch (e: ApiException) {
            assertTrue(e.isAuthExpired)
        }

        // Inpatient: ward/bed in the scan, admitting doctor + timeline in the profile
        val (kid, ktoken) = tokenFor("Kiprotich Sang", nurse.jwt!!)
        val k = nurse.repo.scan(ktoken).patient
        assertTrue(k.isInpatient)
        assertEquals("Ward B", k.ward)
        assertTrue(k.dobOptional)
        assertEquals("not_recorded", k.allergy_status)
        val kp = nurse.repo.profile(kid)
        assertNotNull(kp.admission?.admitting_doctor)
        assertTrue(kp.timeline.any { it.type == "movement" })

        // Admin audit log shows the phone's scans and read-back confirmations
        val admin = Login(base, "admin", "Admin Office")
        val audit = rawGet("api/audit?action=scan&patient=$pid", admin.jwt!!)
        val rows = audit["entries"]!!.jsonArray.map { it.jsonObject }
        fun result(row: JsonObject) = AppJson.parseToJsonElement(row["detail"]!!.jsonPrimitive.content).jsonObject["result"]?.jsonPrimitive?.content
        val nurseRows = rows.filter { it["user_name"]?.jsonPrimitive?.content == "nurse1" && it["station"]?.jsonPrimitive?.content == "Ward A" }
        assertTrue(nurseRows.any { result(it) == "ok" })                 // the scan
        assertTrue(nurseRows.any { result(it) == "readback_confirmed" }) // the confirmation
        assertTrue(rows.any { it["user_name"]?.jsonPrimitive?.content == "lab1" && result(it) == "readback_confirmed" })
    }

    @Test fun wrongAddressGivesNetworkError() = runBlocking {
        assumeTrue(base != null)
        try {
            RemoteRepo("http://127.0.0.1:1/") { null }.health()
            fail("expected NetworkException")
        } catch (_: NetworkException) {
        }
    }
}
