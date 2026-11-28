package ke.safescan.mobile.domain

import ke.safescan.mobile.domain.VitalsCheck.Vitals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VitalsCheckTest {
    @Test fun normalValuesGiveNoWarnings() =
        assertTrue(VitalsCheck.warnings(Vitals(36.8, 120.0, 80.0, 72.0, 70.0)).isEmpty())

    @Test fun temperatureThresholds() {
        assertTrue(VitalsCheck.warnings(Vitals(temperature = 38.5)).isEmpty()) // boundary is not "above"
        assertTrue(VitalsCheck.warnings(Vitals(temperature = 35.0)).isEmpty())
        assertTrue(VitalsCheck.warnings(Vitals(temperature = 38.6)).single().contains("high"))
        assertTrue(VitalsCheck.warnings(Vitals(temperature = 34.9)).single().contains("low"))
    }

    @Test fun bloodPressureAndPulseThresholds() {
        assertEquals(1, VitalsCheck.warnings(Vitals(systolic = 190.0, diastolic = 90.0)).size)
        assertEquals(1, VitalsCheck.warnings(Vitals(systolic = 85.0, diastolic = 60.0)).size)
        assertEquals(1, VitalsCheck.warnings(Vitals(systolic = 120.0, diastolic = 115.0)).size)
        assertEquals(1, VitalsCheck.warnings(Vitals(pulse = 130.0)).size)
        assertEquals(1, VitalsCheck.warnings(Vitals(pulse = 45.0)).size)
    }

    @Test fun swappedBloodPressureWarns() =
        assertTrue(VitalsCheck.warnings(Vitals(systolic = 80.0, diastolic = 120.0)).any { it.contains("not lower") })

    @Test fun warningsDoNotBlockButOutOfRangeErrorsDo() {
        assertTrue(VitalsCheck.errors(Vitals(temperature = 39.5)).isEmpty())
        assertEquals(1, VitalsCheck.errors(Vitals(temperature = 50.0)).size)
        assertEquals(1, VitalsCheck.errors(Vitals(weight = 0.0)).size)
        assertEquals(listOf("Enter at least one vital sign."), VitalsCheck.errors(Vitals()))
    }

    @Test fun parsesNumbers() {
        assertEquals(37.2, VitalsCheck.parse("37.2")!!, 0.0)
        assertEquals(37.2, VitalsCheck.parse(" 37,2 ")!!, 0.0)
        assertNull(VitalsCheck.parse(""))
        assertNull(VitalsCheck.parse("abc"))
    }
}
