package ke.safescan.mobile.data

import ke.safescan.mobile.net.ApiException
import ke.safescan.mobile.net.ConfirmRequest
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class DemoRepoTest {
    private fun expect(status: Int, block: suspend () -> Unit) = runBlocking {
        try {
            block(); fail("expected $status")
        } catch (e: ApiException) {
            assertEquals(status, e.status)
        }
    }

    @Test fun demoPatients() = runBlocking {
        val r = DemoRepo()
        r.login("nurse1", "demo1234", "Triage")
        assertEquals("Penicillin", r.scan("DEMO-1").patient.allergies)
        val p2 = r.scan("demo-2").patient
        assertTrue(p2.name_alert)
        assertEquals("Mohammed Aly Hassan", p2.name_alerts.single().other!!.name)
        val p3 = r.scan("DEMO-3").patient
        assertTrue(p3.isInpatient)
        assertTrue(p3.lab_tests!!.any { it.stale })
        assertEquals("Dr. Demo Doctor", r.profile(p3.patient_id).admission!!.admitting_doctor)
        expect(404) { r.scan("DEMO-99") }
    }

    @Test fun recordsNeedReadbackAndUpdateLastSeen() = runBlocking {
        val r = DemoRepo()
        val me = r.login("nurse1", "demo1234", "Ward A").user
        val vitals = buildJsonObject { put("temperature", 39.0); put("pulse", 90) }
        expect(428) { r.addRecord(1, "vitals", vitals) }
        expect(422) { r.confirm("DEMO-1", ConfirmRequest("patient", true, false)) }
        r.confirm("DEMO-1", ConfirmRequest("patient", true, true))
        r.addRecord(1, "vitals", vitals)
        val p = r.scan("DEMO-1").patient
        assertEquals(39.0, p.latest_vitals!!.temperature!!, 0.0)
        assertEquals(me.full_name, p.last_seen_by!!.name)
        assertEquals("Ward A", p.last_seen_by!!.station)
    }

    @Test fun receptionSeesNoClinicalDataAndCannotAdd() = runBlocking {
        val r = DemoRepo()
        r.login("reception1", "demo1234", "Reception")
        val p = r.scan("DEMO-3").patient
        assertFalse(p.clinical_visible)
        assertNull(p.lab_tests)
        assertNull(p.latest_vitals)
        r.confirm("DEMO-3", ConfirmRequest("patient", true, true))
        expect(403) { r.addRecord(3, "note", buildJsonObject { put("text", "x") }) }
    }

    @Test fun labUpdateAndResetClearsEverything() = runBlocking {
        val r = DemoRepo()
        r.login("lab1", "demo1234", "Lab")
        r.confirm("DEMO-3", ConfirmRequest("patient", true, true))
        val stale = r.scan("DEMO-3").patient.lab_tests!!.first { it.stale }
        r.amend(stale.id, buildJsonObject { put("status", "resulted"); put("result", "Hb 13.2") })
        val updated = r.scan("DEMO-3").patient.lab_tests!!.first { it.id == stale.id }
        assertEquals("resulted", updated.status)
        assertFalse(updated.stale)

        r.reset() // logout: demo data back to the start, nobody logged in
        expect(401) { r.scan("DEMO-3") }
        r.login("nurse1", "demo1234", "Triage")
        assertTrue(r.scan("DEMO-3").patient.lab_tests!!.any { it.stale })
        expect(401) { r.login("nurse1", "wrong", "Triage") }
    }
}
