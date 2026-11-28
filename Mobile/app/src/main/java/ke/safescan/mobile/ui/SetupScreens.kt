package ke.safescan.mobile.ui

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import ke.safescan.mobile.BuildConfig

/** Shared by the first-run screen and Settings: address box, Test connection, Save. */
@Composable
private fun ServerAddressBlock(vm: AppViewModel, onSaved: () -> Unit) {
    var address by rememberSaveable {
        mutableStateOf(vm.serverUrl?.removePrefix("http://")?.removeSuffix("/") ?: "")
    }
    LaunchedEffect(Unit) { vm.resetConnState() }
    TextInput("Server address (e.g. 192.168.1.20:4000)", address, { address = it; vm.resetConnState() }, keyboard = KeyboardType.Uri)
    Text(
        "Shown in the footer of the SafeScan desktop app as \"Mobile app server\".",
        style = MaterialTheme.typography.bodyMedium, color = Muted,
    )
    SecondButton("Test connection", { vm.testConnection(address) }, enabled = vm.connState != ConnState.Testing)
    when (val c = vm.connState) {
        ConnState.Testing -> Loading("Testing…")
        is ConnState.Ok -> Text("✓ ${c.message}", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = Accent)
        is ConnState.Failed -> WarningBox(c.message, bold = false)
        ConnState.Idle -> {}
    }
    BigButton("Save address", { if (vm.saveServer(address)) onSaved() }, enabled = address.isNotBlank())
}

@Composable
fun ServerSetupScreen(vm: AppViewModel) = AppFrame(vm, "Connect to SafeScan") {
    Text(
        "Enter the address of the SafeScan PC on the hospital Wi-Fi. The phone and the PC must be on the same network.",
        style = MaterialTheme.typography.bodyLarge,
    )
    ServerAddressBlock(vm) {}
    Section("No Wi-Fi?")
    Text("You can use Demo mode with built-in fake patients and no server.", style = MaterialTheme.typography.bodyLarge)
    SecondButton("Use Demo mode", { vm.setDemo(true) })
}

@Composable
fun LoginScreen(vm: AppViewModel) = AppFrame(vm, "Log in", actions = {
    androidx.compose.material3.TextButton(onClick = { vm.navigate(Screen.Settings) }) { Text("Settings") }
}) {
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") } // not saveable: never survives a restart
    var station by rememberSaveable { mutableStateOf(vm.lastStation) }
    LaunchedEffect(vm.demoMode, vm.serverUrl) { vm.loadStations() }

    NoticeText(vm.loginNotice)
    TextInput("Username", username, { username = it })
    TextInput("Password", password, { password = it }, password = true)
    Dropdown("Station (where you are working now)", vm.stations.ifEmpty { listOf(station) }, station, { station = it })
    BigButton("Log in", { vm.login(username, password, station) }, busy = vm.loginBusy)
    Text(
        if (vm.demoMode) "Demo mode: no server is used." else "Server: ${vm.serverUrl?.removeSuffix("/") ?: "not set"}",
        style = MaterialTheme.typography.bodyMedium, color = Muted,
    )
}

@Composable
fun SettingsScreen(vm: AppViewModel) = AppFrame(vm, "Settings") {
    val s = vm.session

    Section("Server")
    if (vm.demoMode) Text("Demo mode is on, so the server is not used.", style = MaterialTheme.typography.bodyMedium, color = Muted)
    ServerAddressBlock(vm) { if (vm.canGoBack) vm.back() }

    Section("Logged in")
    if (s == null) {
        Text("Not logged in.", style = MaterialTheme.typography.bodyLarge)
    } else {
        Field("Name", s.user.full_name)
        Field("Role", s.user.role)
        Field("Station", s.user.station)
        ChangeStation(vm)
        Text("Auto logout after $AUTO_LOGOUT_MINUTES minutes without use.", style = MaterialTheme.typography.bodyMedium, color = Muted)
        SecondButton("Log out", { vm.logout(Notice("You have logged out.")) }, danger = true)
    }

    Section("Demo mode")
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            "Use built-in fake patients (DEMO-1, DEMO-2, DEMO-3, DEMO-4) without a server",
            Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge,
        )
        Switch(checked = vm.demoMode, onCheckedChange = vm::setDemo)
    }
    Text("Switching logs you out.", style = MaterialTheme.typography.bodyMedium, color = Muted)

    Section("About")
    Field("App version", BuildConfig.VERSION_NAME)
    Text("DEMO - synthetic data only. Patient data is never stored on this phone.", style = MaterialTheme.typography.bodyMedium, color = Muted)
}

/** The station is part of the login on the server, so changing it means re-entering the password. */
@Composable
private fun ChangeStation(vm: AppViewModel) {
    var open by remember { mutableStateOf(false) }
    var station by remember { mutableStateOf(vm.session?.user?.station ?: vm.lastStation) }
    var password by remember { mutableStateOf("") }
    if (!open) {
        SecondButton("Change station", { open = true; vm.formError = null })
        return
    }
    Dropdown("New station", vm.stations, station, { station = it })
    TextInput("Your password (to confirm)", password, { password = it }, password = true)
    vm.formError?.let { WarningBox(it, bold = false) }
    BigButton("Switch station", { vm.changeStation(password, station) { open = false; password = "" } }, busy = vm.formBusy, enabled = password.isNotBlank())
    SecondButton("Cancel", { open = false; password = "" })
}
