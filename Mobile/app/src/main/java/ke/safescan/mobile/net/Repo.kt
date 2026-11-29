package ke.safescan.mobile.net

import kotlinx.serialization.json.JsonObject

/** Everything the app asks of the backend. Implemented by [RemoteRepo] (real server) and DemoRepo. */
interface Repo {
    suspend fun health(): Health
    suspend fun dashboard(): Dashboard
    suspend fun login(username: String, password: String, station: String): LoginResponse
    suspend fun scan(token: String): ScanResponse
    suspend fun confirm(token: String, req: ConfirmRequest): ConfirmResponse
    suspend fun wrongPatient(token: String, detail: String)
    suspend fun profile(patientId: Long): Profile
    suspend fun addRecord(patientId: Long, type: String, data: JsonObject): AddRecordResponse
    suspend fun amend(recordId: Long, data: JsonObject)
    suspend fun verifyFace(patientId: Long, token: String): FaceVerifyResult
}

/** A reply from the server with an error status. [code] is the backend's error code, e.g. TOKEN_UNKNOWN. */
class ApiException(val status: Int, val code: String?, message: String) : Exception(message) {
    val isAuthExpired get() = status == 401 && code != "BAD_LOGIN"
}

/** The server could not be reached at all (wrong Wi-Fi, wrong address, firewall). */
class NetworkException(cause: Throwable? = null) : Exception("network", cause)
