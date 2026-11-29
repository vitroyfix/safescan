package ke.safescan.mobile

import android.nfc.NfcAdapter
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import android.graphics.Color
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.windowInsetsTopHeight
import ke.safescan.mobile.ui.Accent
import ke.safescan.mobile.ui.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.core.view.WindowCompat
import androidx.lifecycle.lifecycleScope
import ke.safescan.mobile.nfc.NfcStatus
import ke.safescan.mobile.nfc.NfcTagReader
import ke.safescan.mobile.ui.AddLabScreen
import ke.safescan.mobile.ui.AddMedicationScreen
import ke.safescan.mobile.ui.AddNoteScreen
import ke.safescan.mobile.ui.AddVitalsScreen
import ke.safescan.mobile.ui.AppViewModel
import ke.safescan.mobile.ui.HistoryScreen
import ke.safescan.mobile.ui.LaunchScreen
import ke.safescan.mobile.ui.LoginScreen
import ke.safescan.mobile.ui.PatientScreen
import ke.safescan.mobile.ui.SafeScanTheme
import ke.safescan.mobile.ui.ScanScreen
import ke.safescan.mobile.ui.Screen
import ke.safescan.mobile.ui.ServerSetupScreen
import ke.safescan.mobile.ui.ServerAddressScreen
import ke.safescan.mobile.ui.UpdateLabScreen
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()
    private var nfc: NfcAdapter? = null
    private var readerOn = false
    private var isResumedNow = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Create the ViewModel here, on the main thread, before any snapshotFlow or composition
        // touches it (creating it inside a read-only snapshot crashed the app on start).
        vm.onAppResumed()
        // Debug builds only: `adb shell am start -n ke.safescan.mobile/.MainActivity -e server 192.168.1.20:4000`
        // pins the server when auto-discovery picks the wrong one (several servers on one LAN).
        if (BuildConfig.DEBUG) intent?.getStringExtra("server")?.let { vm.saveServer(it); vm.retryConnection() }
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        nfc = NfcAdapter.getDefaultAdapter(this)

        setContent {
            SafeScanTheme {
                // Status-bar strip is blue above blue headers; the bottom strip is white under the
                // tab bar (blue only on the launch screen).
                val blueTop = vm.screen == Screen.Launch || vm.screen == Screen.Scan
                val blueBottom = vm.screen == Screen.Launch
                Column(Modifier.fillMaxSize()) {
                    Spacer(Modifier.fillMaxWidth().background(if (blueTop) Accent else Canvas).windowInsetsTopHeight(WindowInsets.statusBars))
                    Box(
                        Modifier.weight(1f).fillMaxWidth().background(if (blueBottom) Accent else Canvas)
                            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)),
                    ) { AppRoot(vm) }
                }
            }
        }

        // FLAG_SECURE on every screen that shows patient data: no screenshots, no screen
        // recording, and a blank thumbnail in the recent-apps list.
        lifecycleScope.launch {
            snapshotFlow { vm.screen.isSecure }.collect { secure ->
                if (secure) window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            }
        }
        // White status-bar icons on the blue launch screen, dark ones on the light screens.
        lifecycleScope.launch {
            snapshotFlow { (vm.screen == Screen.Launch || vm.screen == Screen.Scan) to (vm.screen == Screen.Launch) }.collect { (blueTop, blueBottom) ->
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !blueTop
                    isAppearanceLightNavigationBars = !blueBottom
                }
            }
        }
        // NFC reader mode only while the Scan screen is open.
        lifecycleScope.launch { snapshotFlow { vm.wantsNfc }.collect { updateReader() } }
    }

    override fun onResume() {
        super.onResume()
        isResumedNow = true
        vm.onAppResumed()
        vm.nfcStatus = when {
            nfc == null -> NfcStatus.NOT_AVAILABLE
            nfc?.isEnabled == true -> NfcStatus.ON
            else -> NfcStatus.OFF
        }
        updateReader()
    }

    override fun onPause() {
        isResumedNow = false
        updateReader()
        vm.onAppPaused()
        super.onPause()
    }

    // Any touch or key press counts as "in use" for the auto-logout timer.
    override fun onUserInteraction() {
        super.onUserInteraction()
        vm.touch()
    }

    private fun updateReader() {
        val adapter = nfc ?: return
        val want = isResumedNow && vm.wantsNfc && adapter.isEnabled
        if (want && !readerOn) {
            val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or NfcAdapter.FLAG_READER_NFC_F or
                NfcAdapter.FLAG_READER_NFC_V or NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
            adapter.enableReaderMode(this, { tag ->
                // Binder thread: read the tag here, then hand the text to the UI thread.
                val raw = runCatching { NfcTagReader.readRaw(tag) }.getOrNull()
                runOnUiThread { if (raw == null) vm.onNfcEmpty() else vm.onCodeRead(raw) }
            }, flags, Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 300) })
            readerOn = true
        } else if (!want && readerOn) {
            runCatching { adapter.disableReaderMode(this) }
            readerOn = false
        }
    }
}

@Composable
private fun AppRoot(vm: AppViewModel) {
    BackHandler(enabled = vm.canGoBack) { vm.back() }
    when (val s = vm.screen) {
        Screen.Launch -> LaunchScreen(vm)
        Screen.ServerSetup -> ServerSetupScreen(vm)
        Screen.Login -> LoginScreen(vm)
        Screen.Scan -> ScanScreen(vm)
        Screen.Patient -> PatientScreen(vm)
        Screen.AddVitals -> AddVitalsScreen(vm)
        Screen.AddLab -> AddLabScreen(vm)
        is Screen.UpdateLab -> UpdateLabScreen(vm, s.lab)
        Screen.AddNote -> AddNoteScreen(vm)
        Screen.AddMedication -> AddMedicationScreen(vm)
        Screen.History -> HistoryScreen(vm)
        Screen.ServerAddress -> ServerAddressScreen(vm)
    }
}
