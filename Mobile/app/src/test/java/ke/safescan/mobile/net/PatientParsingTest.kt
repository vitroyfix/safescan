package ke.safescan.mobile.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PatientParsingTest {
    private fun parse(json: String) = AppJson.decodeFromString(ScanResponse.serializer(), json)

    @Test fun fullClinicalResponse() {
        // Trimmed copy of a real GET /api/scan/:token reply (nurse1, seed patient 1).
        val r = parse(
            """
            {"ok":true,"token":{"kind":"visit","expires_at":"2026-11-29T20:59:59.999Z"},
             "patient":{"patient_id":1,"patient_number":"GN-2026-000001","name":"Mohammed Ali Hassan","age":41,
              "date_of_birth":"1985-03-14","dob_is_estimated":false,"sex":"male","allergy_status":"known",
              "allergies":"Penicillin","warning":"ALLERGIC TO: Penicillin","patient_type":"outpatient",
              "ward":null,"bed":null,"current_medication":null,
              "last_seen_by":{"name":"Dr. Daniel Kiplagat","role":"doctor","station":"Consultation 1","at":"2026-11-28T20:54:21.417Z","action":"added lab_test"},
              "latest_vitals":{"temperature":36.8,"bp_systolic":142,"bp_diastolic":91,"pulse":78,"weight":82,"at":"2026-11-28T20:24:21.416Z","by":"Joyce Wanjala"},
              "lab_tests":[{"id":21,"test_name":"Random blood sugar","status":"ordered","stale":false,"flagged":false,"result":null,"status_since":"2026-11-28T20:54:21.417Z"}],
              "clinical_visible":true,"name_alert":true,
              "name_alerts":[{"type":"name_alert","why_flagged":"Same or near-identical name","other":{"id":2,"name":"Muhammad Aly Hasan","date_of_birth":"1992-07-02","phone_last4":"5602","ward":null,"bed":null,"last_visit":"x"}}],
              "family_alerts":[],"readback_modes":[{"mode":"patient","needs":["name_confirmed"]}],"some_future_field":{"a":1}},
             "readback_required":true,"scan_session_minutes":10}
            """
        )
        val p = r.patient
        assertEquals(1L, p.patient_id)
        assertEquals("Penicillin", p.allergies)
        assertEquals(142.0, p.latest_vitals!!.bp_systolic!!, 0.0)
        assertEquals("Random blood sugar", p.lab_tests!!.single().test_name)
        assertTrue(p.name_alert)
        assertEquals("5602", p.name_alerts.single().other!!.phone_last4)
        assertEquals("Consultation 1", p.last_seen_by!!.station)
        assertFalse(p.isInpatient)
    }

    @Test fun receptionResponseWithoutClinicalFields() {
        // Reception: the backend leaves out latest_vitals, lab_tests and current_medication entirely.
        val p = parse(
            """{"ok":true,"patient":{"patient_id":5,"name":"Wanjiru Kamau","sex":"female","allergy_status":"none_known",
               "allergies":null,"patient_type":"outpatient","clinical_visible":false,"name_alert":false,"name_alerts":[]}}"""
        ).patient
        assertFalse(p.clinical_visible)
        assertNull(p.latest_vitals)
        assertNull(p.lab_tests)
        assertNull(p.current_medication)
        assertNull(p.last_seen_by)
        assertNull(p.age)
    }

    @Test fun minimalAndNullHeavyResponse() {
        val p = parse("""{"patient":{"patient_id":9,"name":null,"age":null,"lab_tests":[{"id":3}],"last_seen_by":null}}""").patient
        assertEquals(9L, p.patient_id)
        assertNull(p.name)
        assertEquals(1, p.lab_tests!!.size)
        assertFalse(p.lab_tests!![0].stale)
        assertTrue(p.dobOptional) // no DOB -> DOB read-back optional, like the server
        assertTrue(p.name_alerts.isEmpty())
    }

    @Test fun estimatedDobIsOptionalForReadback() {
        val p = parse("""{"patient":{"patient_id":11,"date_of_birth":"1941-01-01","dob_is_estimated":true,"patient_type":"inpatient","ward":"Ward B","bed":"Bed 2"}}""").patient
        assertTrue(p.dobOptional)
        assertTrue(p.isInpatient)
    }

    @Test fun errorBody() {
        val e = AppJson.decodeFromString(ErrorBody.serializer(), """{"error":"Code not recognised.","code":"TOKEN_UNKNOWN"}""")
        assertEquals("TOKEN_UNKNOWN", e.code)
    }
}
