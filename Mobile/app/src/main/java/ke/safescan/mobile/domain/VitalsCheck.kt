package ke.safescan.mobile.domain

/**
 * Warning thresholds for vitals. Warnings never block saving.
 * Hard limits mirror the backend's accepted ranges (Desktop/server/services/records.js),
 * so impossible values are caught before the request is sent.
 */
object VitalsCheck {
    const val TEMP_HIGH = 38.5
    const val TEMP_LOW = 35.0
    const val SYS_HIGH = 180.0
    const val SYS_LOW = 90.0
    const val DIA_HIGH = 110.0
    const val DIA_LOW = 50.0
    const val PULSE_HIGH = 120.0
    const val PULSE_LOW = 50.0

    data class Vitals(
        val temperature: Double? = null,
        val systolic: Double? = null,
        val diastolic: Double? = null,
        val pulse: Double? = null,
        val weight: Double? = null,
    ) {
        val isEmpty get() = listOf(temperature, systolic, diastolic, pulse, weight).all { it == null }
    }

    /** Unusual but possible values: show a red warning, still allow saving. */
    fun warnings(v: Vitals): List<String> {
        val out = mutableListOf<String>()
        v.temperature?.let {
            if (it > TEMP_HIGH) out += "Temperature ${fmt(it)} °C is high (above ${fmt(TEMP_HIGH)})."
            if (it < TEMP_LOW) out += "Temperature ${fmt(it)} °C is low (below ${fmt(TEMP_LOW)})."
        }
        v.systolic?.let {
            if (it > SYS_HIGH) out += "Systolic BP ${fmt(it)} is very high (above ${fmt(SYS_HIGH)})."
            if (it < SYS_LOW) out += "Systolic BP ${fmt(it)} is low (below ${fmt(SYS_LOW)})."
        }
        v.diastolic?.let {
            if (it > DIA_HIGH) out += "Diastolic BP ${fmt(it)} is very high (above ${fmt(DIA_HIGH)})."
            if (it < DIA_LOW) out += "Diastolic BP ${fmt(it)} is low (below ${fmt(DIA_LOW)})."
        }
        if (v.systolic != null && v.diastolic != null && v.diastolic >= v.systolic) {
            out += "Diastolic is not lower than systolic. Check the blood pressure."
        }
        v.pulse?.let {
            if (it > PULSE_HIGH) out += "Pulse ${fmt(it)} is high (above ${fmt(PULSE_HIGH)})."
            if (it < PULSE_LOW) out += "Pulse ${fmt(it)} is low (below ${fmt(PULSE_LOW)})."
        }
        return out
    }

    /** Values the server would reject (outside the physical range). These block saving. */
    fun errors(v: Vitals): List<String> {
        val out = mutableListOf<String>()
        fun range(name: String, x: Double?, min: Double, max: Double) {
            if (x != null && (x < min || x > max)) out += "$name must be between ${fmt(min)} and ${fmt(max)}."
        }
        range("Temperature", v.temperature, 25.0, 45.0)
        range("Systolic BP", v.systolic, 40.0, 300.0)
        range("Diastolic BP", v.diastolic, 20.0, 200.0)
        range("Pulse", v.pulse, 20.0, 250.0)
        range("Weight", v.weight, 0.3, 400.0)
        if (v.isEmpty) out += "Enter at least one vital sign."
        return out
    }

    /** Parses a numeric field; accepts a comma as the decimal separator. Blank or invalid -> null. */
    fun parse(text: String): Double? = text.trim().replace(',', '.').toDoubleOrNull()

    fun fmt(d: Double): String = if (d % 1.0 == 0.0) d.toLong().toString() else d.toString()
}
