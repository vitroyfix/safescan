package ke.safescan.mobile.domain

/**
 * What each role may add, matching ROLE_RECORD_TYPES in Desktop/server/services/records.js.
 * The server enforces this too; the app only hides buttons that would be refused.
 */
object Roles {
    fun canAddRecords(role: String?) = role in setOf("nurse", "doctor", "lab")
    fun canAddVitals(role: String?) = role in setOf("nurse", "doctor")
    fun canAddMedication(role: String?) = role in setOf("nurse", "doctor")
    fun canAddLab(role: String?) = role in setOf("nurse", "doctor", "lab")
    fun canAddNote(role: String?) = role in setOf("nurse", "doctor", "lab")

    /** Only lab staff and doctors may enter a "resulted" lab result. */
    fun canEnterResult(role: String?) = role in setOf("lab", "doctor")

    val LAB_STATUSES = listOf("ordered", "sample_taken", "processing", "resulted")

    fun statusLabel(s: String?) = when (s) {
        "ordered" -> "Ordered"
        "sample_taken" -> "Sample taken"
        "processing" -> "Processing"
        "resulted" -> "Resulted"
        null -> "Unknown"
        else -> s.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }
}
