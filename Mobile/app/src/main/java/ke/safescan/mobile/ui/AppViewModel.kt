package ke.safescan.mobile.ui

import android.app.Application
import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import ke.safescan.mobile.data.DemoRepo
import ke.safescan.mobile.data.SecurePrefs
import ke.safescan.mobile.domain.ScanDebouncer
import ke.safescan.mobile.domain.ServerAddress
import ke.safescan.mobile.domain.TimeFormat
import ke.safescan.mobile.domain.TokenParser
import ke.safescan.mobile.net.ApiException
import ke.safescan.mobile.net.ConfirmRequest
import ke.safescan.mobile.net.LabTest
import ke.safescan.mobile.net.NetworkException
import ke.safescan.mobile.net.PatientSummary
import ke.safescan.mobile.net.Profile
import ke.safescan.mobile.net.RemoteRepo
import ke.safescan.mobile.net.Repo
import ke.safescan.mobile.net.User
import ke.safescan.mobile.nfc.NfcStatus
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import java.time.Instant

/** Auto logout after this many minutes without a touch. */
const val AUTO_LOGOUT_MINUTES = 5L
private const val AUTO_LOGOUT_MS = AUTO_LOGOUT_MINUTES * 60_000

const val MSG_NETWORK = "Cannot reach the server. Check you are on the hospital Wi-Fi and the address in Settings."
const val MSG_UNKNOWN_CODE = "This code is not recognised. Ask reception to reprint the receipt."

sealed interface Screen {
    data object ServerSetup : Screen
    data object Login : Screen
    data object Scan : Screen
    data object Patient : Screen
    data object AddVitals : Screen
    data object AddLab : Screen
    data class UpdateLab(val lab: LabTest) : Screen
    data object AddNote : Screen
    data object AddMedication : Screen
    data object History : Screen
    data object Settings : Screen

    /** Screens that show patient data: screenshots and screen recording are blocked. */
    val isSecure get() = this is Patient || this is AddVitals || this is AddLab || this is UpdateLab ||
        this is AddNote || this is AddMedication || this is History
}

data class Session(val jwt: String, val user: User)

/** The scanned patient. Held in memory only, never written to disk. */
data class PatientState(
    val token: String,
    val summary: PatientSummary,
    val admittingDoctor: String? = null,
    val confirmedAt: String? = null,
    val confirmExpiresAt: String? = null,
) {
    val isConfirmed get() = confirmedAt != null &&
        (TimeFormat.parse(confirmExpiresAt)?.isAfter(Instant.now()) ?: true)
}

data class Notice(val text: String, val isError: Boolean = false)

sealed interface ConnState {
    data object Idle : ConnState
    data object Testing : ConnState
    data class Ok(val message: String) : ConnState
    data class Failed(val message: String) : ConnState
}

sealed interface Loadable<out T> {
    data object Loading : Loadable<Nothing>
    data class Ready<T>(val value: T) : Loadable<T>
    data class Failed(val message: String) : Loadable<Nothing>
}

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val prefs = SecurePrefs(app)
    private val demoRepo = DemoRepo()
    private var remote: RemoteRepo? = null
    private var remoteUrl: String? = null
    private val debouncer = ScanDebouncer(3000)

    // Startup values are computed as plain values first and only then wrapped in state.
    // The constructor must not WRITE to Compose state: the ViewModel may be created inside a
    // read-only snapshot (e.g. from a snapshotFlow), where writes throw IllegalStateException.
    private val restoredSession: Session? = restoreSession()

    var serverUrl by mutableStateOf(prefs.serverUrl); private set
    var demoMode by mutableStateOf(prefs.demoMode); private set
    var session by mutableStateOf(restoredSession); private set
    var stack by mutableStateOf(
        listOf(
            when {
                !prefs.demoMode && prefs.serverUrl == null -> Screen.ServerSetup
                restoredSession != null -> Screen.Scan
                else -> Screen.Login
            }
        )
    ); private set
    val screen: Screen get() = stack.last()

    var stations by mutableStateOf(DemoRepo.DEFAULT_STATIONS); private set
    var lastStation by mutableStateOf(prefs.lastStation ?: "Triage"); private set
    var loginNotice by mutableStateOf<Notice?>(null)
    var connState by mutableStateOf<ConnState>(ConnState.Idle); private set

    // Scan screen
    var scanBusy by mutableStateOf(false); private set
    var scanError by mutableStateOf<Notice?>(null); private set
    /** Set after a network failure, so the Scan screen can offer Retry. */
    var retryToken by mutableStateOf<String?>(null); private set
    var nfcStatus by mutableStateOf(NfcStatus.UNKNOWN)
    var cameraPermissionAsked by mutableStateOf(false)
    /** Camera/NFC reads are ignored until this time, so Back from a patient doesn't re-open them at once. */
    private var ignoreReadsUntil = 0L

    // Patient screen (memory only)
    var patient by mutableStateOf<PatientState?>(null); private set
    var patientNotice by mutableStateOf<Notice?>(null)
    var confirmBusy by mutableStateOf(false); private set
    var confirmError by mutableStateOf<String?>(null); private set

    // Add-record forms
    var formBusy by mutableStateOf(false); private set
    var formError by mutableStateOf<String?>(null)

    // History
    var history by mutableStateOf<Loadable<Profile>>(Loadable.Loading); private set

    private var lastActivity = System.currentTimeMillis()
    private var lastPersisted = 0L
    private var job: Job? = null

    /** NFC reader mode is on only while the Scan screen is showing and nothing is loading. */
    val wantsNfc get() = session != null && screen == Screen.Scan && !scanBusy

    private val repo: Repo
        get() {
            if (demoMode) return demoRepo
            val url = serverUrl ?: "http://127.0.0.1:4000/"
            if (remote == null || remoteUrl != url) {
                remote = RemoteRepo(url) { session?.jwt }
                remoteUrl = url
            }
            return remote!!
        }

    /** Restores a saved login if it is recent enough; otherwise clears it. No state writes here. */
    private fun restoreSession(): Session? {
        val saved = prefs.loadSession()
        val idleFor = System.currentTimeMillis() - prefs.lastActivityAt
        if (saved != null && !prefs.demoMode && idleFor in 0 until AUTO_LOGOUT_MS) {
            return Session(saved.first, saved.second)
        }
        prefs.clearSession() // expired, or demo session (demo data does not survive a restart)
        return null
    }

    init {
        // Auto-logout watchdog.
        viewModelScope.launch {
            while (true) {
                delay(10_000)
                checkIdle()
            }
        }
    }

    // ---------- navigation ----------

    fun navigate(s: Screen) {
        formError = null
        stack = stack + s
    }

    fun back() {
        formError = null
        if (stack.size > 1) stack = stack.dropLast(1)
        if (screen == Screen.Scan) {
            patient = null // leaving the patient: drop the data from memory
            ignoreReadsUntil = System.currentTimeMillis() + 2000
        }
    }

    val canGoBack get() = stack.size > 1

    // ---------- activity / auto logout ----------

    fun touch() {
        lastActivity = System.currentTimeMillis()
        if (session != null && lastActivity - lastPersisted > 30_000) {
            prefs.lastActivityAt = lastActivity
            lastPersisted = lastActivity
        }
    }

    fun onAppResumed() = checkIdle()

    fun onAppPaused() {
        if (session != null) prefs.lastActivityAt = lastActivity
    }

    private fun checkIdle() {
        if (session != null && System.currentTimeMillis() - lastActivity > AUTO_LOGOUT_MS) {
            logout(Notice("You were logged out after $AUTO_LOGOUT_MINUTES minutes without use."))
        }
    }

    // ---------- server setup ----------

    fun testConnection(input: String) {
        val url = ServerAddress.normalise(input)
        if (url == null) {
            connState = ConnState.Failed("Enter an address like 192.168.1.20:4000")
            return
        }
        connState = ConnState.Testing
        viewModelScope.launch {
            connState = try {
                val h = RemoteRepo(url) { null }.health()
                if (h.stations.isNotEmpty()) stations = h.stations
                val warn = if (url.startsWith("http://") && !ServerAddress.isLocal(url))
                    " Warning: this is not a local network address and the connection is not encrypted." else ""
                ConnState.Ok("Connected to SafeScan at ${url.removeSuffix("/")}.$warn")
            } catch (e: Exception) {
                ConnState.Failed(
                    if (e is NetworkException) "Cannot reach $url. Check the phone is on the same Wi-Fi as the SafeScan PC, the address, and the PC firewall (port 4000)."
                    else describe(e)
                )
            }
        }
    }

    /** Saves the address. Returns false if it is not a usable address. */
    fun saveServer(input: String): Boolean {
        val url = ServerAddress.normalise(input) ?: run {
            connState = ConnState.Failed("Enter an address like 192.168.1.20:4000")
            return false
        }
        if (url != serverUrl && session != null && !demoMode) logout(Notice("Server changed. Please log in again."))
        prefs.serverUrl = url
        serverUrl = url
        if (screen == Screen.ServerSetup && stack.size == 1) stack = listOf(Screen.Login)
        return true
    }

    fun resetConnState() { connState = ConnState.Idle }

    // ---------- login / logout ----------

    fun loadStations() {
        viewModelScope.launch {
            runCatching { repo.health() }.onSuccess { if (it.stations.isNotEmpty()) stations = it.stations }
        }
    }

    var loginBusy by mutableStateOf(false); private set

    fun login(username: String, password: String, station: String) {
        if (username.isBlank() || password.isBlank()) {
            loginNotice = Notice("Enter your username and password.", true)
            return
        }
        loginBusy = true
        loginNotice = null
        viewModelScope.launch {
            try {
                val r = repo.login(username, password, station)
                startSession(r.token, r.user)
                stack = listOf(Screen.Scan)
            } catch (e: Exception) {
                loginNotice = Notice(describe(e), true)
            } finally {
                loginBusy = false
            }
        }
    }

    private fun startSession(jwt: String, user: User) {
        session = Session(jwt, user)
        lastStation = user.station
        prefs.lastStation = user.station
        if (!demoMode) prefs.saveSession(jwt, user)
        touch()
        prefs.lastActivityAt = lastActivity
    }

    /**
     * The backend puts the station into the login token, so a station change is a fresh login
     * with the same username. Records created afterwards carry the new station.
     */
    fun changeStation(password: String, station: String, onDone: () -> Unit) {
        val s = session ?: return
        formBusy = true
        formError = null
        viewModelScope.launch {
            try {
                val r = repo.login(s.user.username, password, station)
                startSession(r.token, r.user)
                onDone()
            } catch (e: Exception) {
                formError = describe(e)
            } finally {
                formBusy = false
            }
        }
    }

    /** Clears everything except the server address and demo toggle. */
    fun logout(notice: Notice? = null) {
        job?.cancel()
        prefs.clearSession()
        session = null
        patient = null
        history = Loadable.Loading
        patientNotice = null
        scanError = null
        scanBusy = false
        formBusy = false
        confirmBusy = false
        debouncer.reset()
        demoRepo.reset()
        remote = null
        stack = listOf(if (!demoMode && serverUrl == null) Screen.ServerSetup else Screen.Login)
        loginNotice = notice
    }

    fun setDemo(on: Boolean) {
        if (on == demoMode) return
        prefs.demoMode = on
        demoMode = on
        logout(Notice(if (on) "Demo mode is ON: built-in fake patients, no server. Log in as nurse1 (password demo1234)." else "Demo mode is off. Log in to the real server."))
    }

    /** 401 from any call except login: send the user back to the login screen. */
    private fun handleAuth(e: Exception): Boolean {
        if (e is ApiException && e.isAuthExpired) {
            logout(Notice("Your login has expired. Please log in again."))
            return true
        }
        return false
    }

    // ---------- scanning ----------

    /** Called with raw text from the camera, NFC or the keyboard. */
    fun onCodeRead(raw: String?, typed: Boolean = false) {
        if (session == null || scanBusy || screen != Screen.Scan) return
        if (!typed && System.currentTimeMillis() < ignoreReadsUntil) return
        val token = TokenParser.extract(raw)
        if (token == null) {
            if (typed || raw != null) scanError = Notice("This is not a SafeScan code. Scan the receipt QR code or the patient's band.", true)
            return
        }
        if (!typed && !debouncer.accept(token)) return
        vibrate()
        lookup(token)
    }

    fun onNfcEmpty() {
        if (session != null && screen == Screen.Scan && !scanBusy) {
            scanError = Notice("This NFC tag has no SafeScan code on it.", true)
        }
    }

    fun retryScan() = retryToken?.let { lookup(it) }

    fun clearScanError() { scanError = null }

    private fun lookup(token: String) {
        scanBusy = true
        scanError = null
        retryToken = null
        job = viewModelScope.launch {
            try {
                val r = repo.scan(token)
                patient = PatientState(token, r.patient)
                patientNotice = null
                confirmError = null
                stack = listOf(Screen.Scan, Screen.Patient)
                // Admitting doctor is only in the full profile; fetch it for inpatients.
                if (r.patient.isInpatient && r.patient.clinical_visible) refreshPatient(quiet = true)
            } catch (e: Exception) {
                if (!handleAuth(e)) {
                    scanError = Notice(describe(e), true)
                    if (e is NetworkException) retryToken = token
                }
            } finally {
                scanBusy = false
            }
        }
    }

    private fun vibrate() {
        val ctx = getApplication<Application>()
        val v: Vibrator? = if (Build.VERSION.SDK_INT >= 31) {
            (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION") ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
        runCatching { v?.vibrate(VibrationEffect.createOneShot(80, VibrationEffect.DEFAULT_AMPLITUDE)) }
    }

    // ---------- patient ----------

    fun confirm(mode: String, nameOk: Boolean, dobOk: Boolean, reason: String?) {
        val p = patient ?: return
        confirmBusy = true
        confirmError = null
        viewModelScope.launch {
            try {
                val r = repo.confirm(p.token, ConfirmRequest(mode, nameOk, dobOk, reason?.trim()?.ifBlank { null }))
                patient = patient?.copy(
                    confirmedAt = r.scan_session?.created_at ?: Instant.now().toString(),
                    confirmExpiresAt = r.scan_session?.expires_at,
                )
                refreshPatient(quiet = true) // "last seen by" is now me
            } catch (e: Exception) {
                if (!handleAuth(e)) confirmError = describe(e)
            } finally {
                confirmBusy = false
            }
        }
    }

    fun wrongPatient() {
        val p = patient ?: return
        viewModelScope.launch {
            try {
                repo.wrongPatient(p.token, "Mobile app: staff pressed \"Not the right patient\" after scanning")
                back()
                scanError = Notice("Logged as a near-miss. Check the receipt or band and scan again.")
            } catch (e: Exception) {
                if (!handleAuth(e)) patientNotice = Notice(describe(e), true)
            }
        }
    }

    /** Re-reads the patient after a change. Uses the profile so it does not count as a new scan. */
    fun refreshPatient(quiet: Boolean = false) {
        val p = patient ?: return
        viewModelScope.launch {
            try {
                val prof = repo.profile(p.summary.patient_id)
                val cur = patient ?: return@launch
                if (cur.token != p.token) return@launch
                val s = cur.summary
                patient = cur.copy(
                    admittingDoctor = prof.admission?.admitting_doctor,
                    summary = s.copy(
                        last_seen_by = prof.last_seen_by ?: s.last_seen_by,
                        allergy_status = prof.patient.allergy_status ?: s.allergy_status,
                        allergies = prof.patient.allergies,
                        warning = prof.patient.warning,
                        ward = prof.admission?.ward ?: s.ward,
                        bed = prof.admission?.bed ?: s.bed,
                        current_medication = if (prof.clinical_visible) prof.admission?.current_medication else s.current_medication,
                        latest_vitals = if (prof.clinical_visible) prof.latest_vitals else s.latest_vitals,
                        lab_tests = if (prof.clinical_visible) prof.lab_tests else s.lab_tests,
                    ),
                )
            } catch (e: Exception) {
                if (!handleAuth(e) && !quiet) patientNotice = Notice("Could not refresh: ${describe(e)}", true)
            }
        }
    }

    // ---------- records ----------

    /** Adds a record; on success returns to the Patient screen with fresh data. */
    fun addRecord(type: String, data: JsonObject) = submit { p ->
        val r = repo.addRecord(p.summary.patient_id, type, data)
        r.warnings
    }

    fun amendLab(lab: LabTest, data: JsonObject) = submit { _ ->
        repo.amend(lab.id, data)
        emptyList()
    }

    private fun submit(block: suspend (PatientState) -> List<String>) {
        val p = patient ?: return
        if (!p.isConfirmed) {
            patient = p.copy(confirmedAt = null)
            formError = "The read-back has expired. Go back and confirm the patient's name and date of birth again."
            return
        }
        formBusy = true
        formError = null
        viewModelScope.launch {
            try {
                val warnings = block(p)
                refreshPatient()
                stack = listOf(Screen.Scan, Screen.Patient)
                patientNotice = Notice((listOf("Saved.") + warnings).joinToString(" "), warnings.isNotEmpty())
            } catch (e: Exception) {
                if (!handleAuth(e)) {
                    if (e is ApiException && (e.code == "SCAN_REQUIRED" || e.code == "RECENT_SCAN_REQUIRED")) {
                        patient = patient?.copy(confirmedAt = null)
                    }
                    formError = describe(e)
                }
            } finally {
                formBusy = false
            }
        }
    }

    // ---------- history ----------

    fun openHistory() {
        navigate(Screen.History)
        loadHistory()
    }

    fun loadHistory() {
        val p = patient ?: return
        history = Loadable.Loading
        viewModelScope.launch {
            history = try {
                Loadable.Ready(repo.profile(p.summary.patient_id))
            } catch (e: Exception) {
                if (handleAuth(e)) return@launch
                Loadable.Failed(describe(e))
            }
        }
    }

    // ---------- messages ----------

    /** Plain-language message for any failure. Never includes patient data or tokens. */
    fun describe(e: Throwable): String = when (e) {
        is NetworkException -> MSG_NETWORK
        is ApiException -> when (e.code) {
            "TOKEN_UNKNOWN" -> MSG_UNKNOWN_CODE
            "SCAN_REQUIRED", "RECENT_SCAN_REQUIRED" ->
                (e.message ?: "") + " Go back to the patient and confirm the read-back again."
            "FORBIDDEN" -> "Your role cannot do this. " + (e.message ?: "")
            else -> e.message ?: "Something went wrong (error ${e.status})."
        }
        else -> "Something went wrong (${e.javaClass.simpleName}). Try again."
    }
}
