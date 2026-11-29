package ke.safescan.mobile.ui

import android.content.Intent
import android.provider.Settings as AndroidSettings
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

private fun displayAddress(url: String?) = url?.removePrefix("http://")?.removeSuffix("/") ?: ""


// ============================================================================================
// Launch
// ============================================================================================

/** Branded start screen, shown while the app reconnects to the hospital server. */
@Composable
fun LaunchScreen(vm: AppViewModel) {
    LaunchedEffect(Unit) { vm.startup() }
    Box(Modifier.fillMaxSize().background(Accent)) {
        Column(
            Modifier.align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            BrandMark(112.dp)
            Text("SafeScan", style = MaterialTheme.typography.displaySmall, color = Color.White)
        }
        Column(
            Modifier.align(Alignment.BottomCenter).padding(bottom = 48.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            CircularProgressIndicator(Modifier.size(22.dp), color = Color.White, strokeWidth = 2.dp)
        }
    }
}

// ============================================================================================
// Illustration
// ============================================================================================

/** Soft concentric circles with a large icon: the illustration style for intro and empty states. */
@Composable
fun Illustration(icon: ImageVector, size: Int = 240) {
    Box(Modifier.size(size.dp), contentAlignment = Alignment.Center) {
        Box(Modifier.size(size.dp).clip(CircleShape).background(AccentSoft.copy(alpha = 0.6f)))
        Box(Modifier.size((size * 0.72).dp).clip(CircleShape).background(AccentSoft))
        Box(Modifier.size((size * 0.46).dp).clip(CircleShape).background(Accent), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = Color.White, modifier = Modifier.size((size * 0.22).dp))
        }
        Box(Modifier.align(Alignment.TopEnd).offset((-18).dp, 26.dp).size(14.dp).clip(CircleShape).background(Accent.copy(alpha = 0.35f)))
        Box(Modifier.align(Alignment.BottomStart).offset(22.dp, (-30).dp).size(10.dp).clip(CircleShape).background(Accent.copy(alpha = 0.5f)))
        Box(Modifier.align(Alignment.CenterStart).offset(2.dp, (-40).dp).size(6.dp).clip(CircleShape).background(Accent.copy(alpha = 0.3f)))
    }
}

// ============================================================================================
// No connection (shown only when the hospital server cannot be reached)
// ============================================================================================

/** Plain "No connection" screen, like any consumer app. Nothing technical is shown. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ServerSetupScreen(vm: AppViewModel) {
    val context = LocalContext.current
    LaunchedEffect(Unit) { if (vm.foundServers.isEmpty()) vm.retryConnection() }
    Column(
        Modifier.fillMaxSize().background(Canvas).padding(horizontal = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        // Long-press the picture: hidden manual setup for hospital IT staff.
        Box(Modifier.combinedClickable(onClick = {}, onLongClick = { vm.navigate(Screen.ServerAddress) })) {
            NoWifiFigure(Modifier.size(210.dp))
        }
        Spacer(Modifier.height(28.dp))
        Text("No connection", style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
        Spacer(Modifier.height(10.dp))
        Text(
            "Make sure your phone is connected to the hospital Wi-Fi, then try again.",
            style = MaterialTheme.typography.bodyLarge, color = Muted, textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(32.dp))
        BigButton("Try again", vm::retryConnection, busy = vm.discovering)
        Spacer(Modifier.height(12.dp))
        SecondButton("Wi-Fi settings", { context.startActivity(Intent(AndroidSettings.ACTION_WIFI_SETTINGS)) }, icon = Icons.Outlined.Wifi)
    }
}

/** Hidden setup for IT staff: type the server address by hand. */
@Composable
fun ServerAddressScreen(vm: AppViewModel) = AppFrame(vm, "Server setup") {
    var address by rememberSaveable { mutableStateOf(displayAddress(vm.serverUrl)) }
    LaunchedEffect(Unit) { vm.resetConnState() }
    Hint("For hospital IT staff. Enter the address shown on the SafeScan PC.")
    TextInput("Server address", address, { address = it; vm.resetConnState() }, keyboard = KeyboardType.Uri, leadingIcon = Icons.Outlined.Edit, placeholder = "192.168.1.20:4000")
    when (val c = vm.connState) {
        ConnState.Testing -> Loading("Testing connection…")
        is ConnState.Ok -> InfoBox(c.message, success = true)
        is ConnState.Failed -> WarningBox(c.message, bold = false)
        ConnState.Idle -> {}
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        SecondButton("Test", { vm.testConnection(address) }, Modifier.weight(1f), enabled = address.isNotBlank() && vm.connState != ConnState.Testing)
        BigButton("Save", { if (vm.saveServer(address)) vm.connectedManually() }, Modifier.weight(1f), enabled = address.isNotBlank())
    }
}

// ============================================================================================
// Login
// ============================================================================================

@Composable
fun LoginScreen(vm: AppViewModel) {
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") } // not saveable: never survives a restart
    var station by rememberSaveable { mutableStateOf(vm.lastStation) }
    LaunchedEffect(vm.serverUrl) { vm.loadStations() }

    Column(
        Modifier.fillMaxSize().background(Canvas).verticalScroll(rememberScrollState()).imePadding()
            .padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        Spacer(Modifier.height(12.dp))
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.fillMaxWidth().height(210.dp), contentAlignment = Alignment.Center) {
                FloatingShapes(Modifier.fillMaxSize())
                NurseFigure(Modifier.size(width = 180.dp, height = 200.dp).floating(5.dp), backdrop = AccentSoft)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                BrandMark(28.dp)
                Text("SafeScan", style = MaterialTheme.typography.titleMedium, color = Accent)
            }
            Text("Welcome back", style = MaterialTheme.typography.headlineMedium)
            Hint("Log in to continue")
        }
        NoticeText(vm.loginNotice)
        TextInput("Username", username, { username = it }, leadingIcon = Icons.Outlined.Person, placeholder = "Enter your username")
        TextInput("Password", password, { password = it }, password = true, leadingIcon = Icons.Outlined.Lock, placeholder = "Enter your password")
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Station", style = MaterialTheme.typography.labelMedium)
            ChoiceChips(vm.stations.ifEmpty { listOf(station) }, station, { station = it })
        }
        Spacer(Modifier.height(4.dp))
        BigButton("Log in", { vm.login(username, password, station) }, busy = vm.loginBusy, enabled = username.isNotBlank() && password.isNotBlank())
        Text(
            "You are logged out automatically after $AUTO_LOGOUT_MINUTES minutes without use.",
            Modifier.fillMaxWidth().padding(bottom = 24.dp),
            style = MaterialTheme.typography.bodySmall, color = Subtle, textAlign = TextAlign.Center,
        )
    }
}

