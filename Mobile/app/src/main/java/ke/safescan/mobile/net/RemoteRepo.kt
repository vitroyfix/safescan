package ke.safescan.mobile.net

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

private interface SafeScanApi {
    @GET("api/health") suspend fun health(): Health
    @GET("api/dashboard") suspend fun dashboard(): Dashboard
    @POST("api/patients/{id}/face/verify") suspend fun verifyFace(@Path("id") id: Long, @Body body: FaceVerifyRequest): FaceVerifyResult
    @POST("api/auth/login") suspend fun login(@Body body: LoginRequest): LoginResponse
    @GET("api/scan/{token}") suspend fun scan(@Path("token", encoded = true) token: String): ScanResponse
    @POST("api/scan/{token}/confirm") suspend fun confirm(@Path("token", encoded = true) token: String, @Body body: ConfirmRequest): ConfirmResponse
    @POST("api/scan/{token}/wrong-patient") suspend fun wrongPatient(@Path("token", encoded = true) token: String, @Body body: WrongPatientRequest): JsonObject
    @GET("api/patients/{id}") suspend fun profile(@Path("id") id: Long): Profile
    @POST("api/patients/{id}/records") suspend fun addRecord(@Path("id") id: Long, @Body body: AddRecordRequest): AddRecordResponse
    @POST("api/records/{id}/amend") suspend fun amend(@Path("id") id: Long, @Body body: AmendRequest): JsonObject
}

/**
 * Talks to the real backend. No HTTP logging interceptor on purpose: requests contain
 * scan tokens and responses contain patient data, and neither may reach logcat.
 */
class RemoteRepo(baseUrl: String, private val jwt: () -> String?) : Repo {
    private val client = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val b = chain.request().newBuilder().header("Accept", "application/json")
            jwt()?.let { b.header("Authorization", "Bearer $it") }
            chain.proceed(b.build())
        }
        .build()

    private val api = Retrofit.Builder()
        .baseUrl(baseUrl)
        .client(client)
        .addConverterFactory(AppJson.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(SafeScanApi::class.java)

    // The token is URL-safe already; encode anyway so a stray character can't change the path.
    private fun enc(token: String) = URLEncoder.encode(token, "UTF-8")

    override suspend fun health() = call {
        val h = api.health()
        if (h.service != "safescan") throw ApiException(0, "NOT_SAFESCAN", "That address answered, but it is not a SafeScan server.")
        h
    }

    override suspend fun dashboard() = call { api.dashboard() }
    override suspend fun verifyFace(patientId: Long, token: String) = call { api.verifyFace(patientId, FaceVerifyRequest(token)) }

    override suspend fun login(username: String, password: String, station: String) =
        call { api.login(LoginRequest(username.trim(), password, station)) }

    override suspend fun scan(token: String) = call { api.scan(enc(token)) }
    override suspend fun confirm(token: String, req: ConfirmRequest) = call { api.confirm(enc(token), req) }
    override suspend fun wrongPatient(token: String, detail: String) { call { api.wrongPatient(enc(token), WrongPatientRequest(detail)) } }
    override suspend fun profile(patientId: Long) = call { api.profile(patientId) }
    override suspend fun addRecord(patientId: Long, type: String, data: JsonObject) = call { api.addRecord(patientId, AddRecordRequest(type, data)) }
    override suspend fun amend(recordId: Long, data: JsonObject) { call { api.amend(recordId, AmendRequest(data)) } }

    /** Converts transport and HTTP failures into [NetworkException] / [ApiException]. */
    private suspend fun <T> call(block: suspend () -> T): T = try {
        block()
    } catch (e: HttpException) {
        val body = try {
            e.response()?.errorBody()?.string()?.let { AppJson.decodeFromString(ErrorBody.serializer(), it) }
        } catch (_: Exception) {
            null
        }
        throw ApiException(e.code(), body?.code, body?.error ?: "The server replied with error ${e.code()}.")
    } catch (e: SerializationException) {
        throw ApiException(0, "BAD_RESPONSE", "The server sent an unexpected reply. Check the address is the SafeScan server.")
    } catch (e: IOException) {
        throw NetworkException(e)
    }
}
