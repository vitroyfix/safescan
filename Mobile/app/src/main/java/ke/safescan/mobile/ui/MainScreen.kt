package ke.safescan.mobile.ui

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings as AndroidSettings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.material.icons.outlined.Bed
import androidx.compose.material.icons.outlined.GppMaybe
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.PersonAddAlt
import androidx.compose.material.icons.outlined.ReportProblem
import kotlinx.coroutines.delay
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.HelpOutline
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.outlined.FlashlightOff
import androidx.compose.material.icons.outlined.FlashlightOn
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Keyboard
import androidx.compose.material.icons.outlined.LockClock
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.NoPhotography
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.RecordVoiceOver
import androidx.compose.material.icons.outlined.Screenshot
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.core.content.ContextCompat
import ke.safescan.mobile.BuildConfig
import ke.safescan.mobile.nfc.NfcStatus

private val PageBg = Color(0xFFF4F6FA)

private fun greeting(): String = when (java.time.LocalTime.now().hour) {
    in 5..11 -> "Good morning"
    in 12..16 -> "Good afternoon"
    else -> "Good evening"
}

private fun firstName(full: String?): String =
    full.orEmpty().split(' ').firstOrNull { it.isNotBlank() && !it.endsWith('.') } ?: full.orEmpty()

/** Main screen after login: bottom navigation with Home, Scan and Me. */
@Composable
fun ScanScreen(vm: AppViewModel) {
    val view = LocalView.current
    DisposableEffect(Unit) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    BackHandler(enabled = vm.tab != Tab.Home) { vm.tab = Tab.Home }

    vm.welcomeName?.let { name ->
        SuccessDialog(
            "Welcome back, $name!",
            "You're signed in at ${vm.session?.user?.station ?: "your station"}. Scan a patient to begin.",
            "Get started", vm::dismissWelcome,
        )
    }

    Box(Modifier.fillMaxSize().background(PageBg)) {
        AnimatedContent(
            vm.tab,
            transitionSpec = {
                val dir = if (targetState.ordinal > initialState.ordinal) 1 else -1
                (fadeIn(tween(220)) + slideInHorizontally(tween(260)) { it / 6 * dir }) togetherWith fadeOut(tween(150))
            },
            label = "tab",
            modifier = Modifier.fillMaxSize(),
        ) { tab ->
            when (tab) {
                Tab.Home -> HomeTab(vm)
                Tab.Scan -> ScanTab(vm)
                Tab.Me -> MeTab(vm)
            }
        }
        BottomBar(vm.tab, Modifier.align(Alignment.BottomCenter)) { vm.tab = it }
    }
}

// ============================================================================================
// Bottom navigation
// ============================================================================================

/** Floating pill navigation bar; the selected tab grows into a blue pill with its label. */
@Composable
private fun BottomBar(selected: Tab, modifier: Modifier, onSelect: (Tab) -> Unit) {
    Row(
        modifier.padding(horizontal = 20.dp, vertical = 14.dp).fillMaxWidth()
            .shadow(24.dp, CircleShape, ambientColor = Accent.copy(alpha = 0.25f), spotColor = Accent.copy(alpha = 0.3f))
            .clip(CircleShape).background(Color.White).padding(8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        NavItem(Icons.Outlined.Home, Icons.Filled.Home, "Home", selected == Tab.Home) { onSelect(Tab.Home) }
        NavItem(Icons.Rounded.QrCodeScanner, Icons.Rounded.QrCodeScanner, "Scan", selected == Tab.Scan) { onSelect(Tab.Scan) }
        NavItem(Icons.Outlined.Person, Icons.Filled.Person, "Me", selected == Tab.Me) { onSelect(Tab.Me) }
    }
}

@Composable
private fun NavItem(icon: ImageVector, selectedIcon: ImageVector, label: String, selected: Boolean, onClick: () -> Unit) {
    val bg by animateColorAsState(if (selected) Accent else Color.Transparent, tween(250), label = "navbg")
    val fg by animateColorAsState(if (selected) Color.White else Muted, tween(250), label = "navfg")
    Row(
        Modifier.clip(CircleShape).background(bg).bouncyClick(onClick).animateContentSize(spring(dampingRatio = 0.7f))
            .padding(horizontal = 18.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(if (selected) selectedIcon else icon, label, tint = fg, modifier = Modifier.size(24.dp))
        if (selected) {
            Spacer(Modifier.width(8.dp))
            Text(label, style = MaterialTheme.typography.labelLarge, color = fg, maxLines = 1)
        }
    }
}

// ============================================================================================
// Shared pieces
// ============================================================================================

/** Blue brand header with soft decorative circles and rounded bottom corners. */
@Composable
private fun BrandHeader(content: @Composable ColumnScope.() -> Unit) {
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(bottomStart = 28.dp, bottomEnd = 28.dp)).background(BrandGradient).decor(),
    ) {
        Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 24.dp), content = content)
    }
}

/** Soft translucent circles painted behind the content; they never change the layout size. */
private fun Modifier.decor() = drawBehind {
    drawCircle(Color.White.copy(alpha = 0.07f), radius = 110.dp.toPx(), center = Offset(size.width + 30.dp.toPx(), 40.dp.toPx()))
    drawCircle(Color.White.copy(alpha = 0.06f), radius = 80.dp.toPx(), center = Offset(-10.dp.toPx(), size.height + 20.dp.toPx()))
}

/** White rounded card used on the tab pages. */
@Composable
private fun PageCard(title: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Color.White).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (title != null) Text(title, style = MaterialTheme.typography.titleMedium)
        content()
    }
}

/** Plain-language info dialog (no technical details). */
@Composable
private fun InfoDialog(icon: ImageVector, title: String, text: String, onDismiss: () -> Unit) {
    Dialog(onDismissRequest = onDismiss) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Color.White).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(64.dp).clip(CircleShape).background(AccentSoft), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = Accent, modifier = Modifier.size(30.dp))
            }
            Text(title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            Text(text, style = MaterialTheme.typography.bodyMedium, color = Muted, textAlign = TextAlign.Center)
            Spacer(Modifier.height(4.dp))
            BigButton("OK", onDismiss)
        }
    }
}

@Composable
private fun ScanFeedback(vm: AppViewModel) {
    if (vm.scanBusy) Loading("Looking up patient…")
    vm.scanError?.let {
        NoticeText(it)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (vm.retryToken != null) BigButton("Try again", { vm.retryScan() }, Modifier.weight(1f))
            SecondButton("Dismiss", vm::clearScanError, Modifier.weight(1f))
        }
    }
}

// ============================================================================================
// Home
// ============================================================================================

private data class Tip(val title: String, val text: String, val colors: List<Color>, val figure: @Composable (Modifier) -> Unit)

private val tips = listOf(
    Tip("Right patient,\nright record", "Scan before every vital, test or medication.", listOf(Color(0xFF3B82F6), Color(0xFF1D4ED8))) { PhoneScanFigure(it, Color(0xFF1D4ED8)) },
    Tip("Let the patient\nsay it", "Ask for their full name and date of birth. Never read it out.", listOf(Color(0xFF0EA5E9), Color(0xFF2563EB))) { SpeechFigure(it) },
    Tip("Inpatient?\nTap the band", "Hold the back of the phone against the NFC wristband.", listOf(Color(0xFF6366F1), Color(0xFF2563EB))) { WristbandFigure(it) },
)

@Composable
private fun HomeTab(vm: AppViewModel) {
    val user = vm.session?.user
    val context = LocalContext.current
    var code by remember { mutableStateOf("") }
    var help by remember { mutableStateOf(false) }

    // Live numbers: load now and refresh every 30 s while Home is open.
    LaunchedEffect(Unit) {
        while (true) {
            vm.loadDashboard()
            delay(30_000)
        }
    }

    if (help) InfoDialog(
        Icons.Outlined.RecordVoiceOver, "How to confirm a patient",
        "1. Scan the receipt or band.\n2. Ask the patient to say their full name and date of birth.\n3. Tick what they said, then press Confirm.\n4. Now you can add records.",
    ) { help = false }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        BrandHeader {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.clip(CircleShape).bouncyClick { vm.tab = Tab.Me }) {
                    Avatar(user?.full_name, 44.dp, brush = SolidColor(Color.White), textColor = Accent)
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("${greeting()},", style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.8f))
                    Text(firstName(user?.full_name), style = MaterialTheme.typography.headlineSmall, color = Color.White)
                }
                Row(
                    Modifier.clip(CircleShape).background(Color.White.copy(alpha = 0.18f)).padding(horizontal = 10.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PulseDot(Color(0xFF4ADE80), 6.dp)
                    Text(user?.station ?: "", style = MaterialTheme.typography.labelMedium, color = Color.White)
                }
            }
            Row(verticalAlignment = Alignment.Bottom) {
                Column(Modifier.weight(1f).padding(bottom = 18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Ready to care", style = MaterialTheme.typography.displaySmall, color = Color.White)
                    Text("Scan a receipt or band to open the right patient.", style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.85f))
                }
                NurseFigure(Modifier.size(width = 130.dp, height = 150.dp).floating(4.dp))
            }
            HeartbeatLine(Modifier.fillMaxWidth().height(26.dp).offset(y = (-6).dp))
            TextField(
                value = code,
                onValueChange = { code = it },
                placeholder = { Text("Type patient code", color = Subtle) },
                leadingIcon = { Icon(Icons.Outlined.Search, null, tint = Muted) },
                trailingIcon = {
                    Box(Modifier.padding(end = 6.dp).size(40.dp).clip(CircleShape).background(Accent).bouncyClick { vm.tab = Tab.Scan }, contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.QrCodeScanner, "Scan", tint = Color.White, modifier = Modifier.size(20.dp))
                    }
                },
                singleLine = true,
                shape = CircleShape,
                colors = TextFieldDefaults.colors(
                    focusedContainerColor = Color.White, unfocusedContainerColor = Color.White,
                    focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, cursorColor = Accent,
                ),
                textStyle = MaterialTheme.typography.bodyLarge,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { if (code.isNotBlank()) vm.onCodeRead(code, typed = true) }),
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            ScanFeedback(vm)

            Box(Modifier.appear(0)) {
                PageCard("Identify a patient") {
                    Row(Modifier.fillMaxWidth()) {
                        CategoryItem(Icons.Rounded.QrCodeScanner, "Scan QR", Modifier.weight(1f), onClick = { vm.tab = Tab.Scan })
                        CategoryItem(
                            Icons.Outlined.Nfc, if (vm.nfcStatus == NfcStatus.OFF) "Turn on NFC" else "NFC band", Modifier.weight(1f),
                            tint = if (vm.nfcStatus == NfcStatus.OFF) Danger else Accent,
                            onClick = { if (vm.nfcStatus == NfcStatus.OFF) context.startActivity(Intent(AndroidSettings.ACTION_NFC_SETTINGS)) },
                        )
                        CategoryItem(Icons.Outlined.Keyboard, "Type code", Modifier.weight(1f), onClick = { vm.tab = Tab.Scan })
                        CategoryItem(Icons.AutoMirrored.Outlined.HelpOutline, "How to", Modifier.weight(1f), onClick = { help = true })
                    }
                }
            }

            Box(Modifier.appear(1)) { TodayCard(vm) }

            val pager = rememberPagerState { tips.size }
            LaunchedEffect(pager) {
                while (true) {
                    delay(4500)
                    pager.animateScrollToPage((pager.currentPage + 1) % tips.size, animationSpec = tween(600))
                }
            }
            Column(Modifier.appear(2), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SectionHeader("Safety tips")
                HorizontalPager(pager, pageSpacing = 12.dp) { i -> TipBanner(tips[i]) }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) {
                    repeat(tips.size) { i ->
                        val on = i == pager.currentPage
                        val w by animateDpAsState(if (on) 20.dp else 6.dp, label = "dot")
                        Box(Modifier.height(6.dp).width(w).clip(CircleShape).background(if (on) Accent else Color(0xFFD0D5DD)))
                    }
                }
            }
            Spacer(Modifier.height(96.dp))
        }
    }
}

private data class TodayItem(val icon: ImageVector, val label: String, val value: Int, val warn: Boolean = false)

/** Hospital-wide numbers for today, counting up and refreshing live. */
@Composable
private fun TodayCard(vm: AppViewModel) {
    val d = vm.dashboard
    PageCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Today at the hospital", style = MaterialTheme.typography.titleMedium)
                Text(java.time.LocalDate.now().format(java.time.format.DateTimeFormatter.ofPattern("EEEE, d MMMM")), style = MaterialTheme.typography.bodySmall, color = Muted)
            }
            Row(
                Modifier.clip(CircleShape).background(Color(0xFFECFDF3)).padding(start = 4.dp, end = 10.dp, top = 2.dp, bottom = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PulseDot(Online, 6.dp)
                Text("Live", style = MaterialTheme.typography.labelMedium, color = Color(0xFF067647))
            }
        }
        if (d == null) {
            Loading("Loading today's numbers…")
        } else {
            val items = listOf(
                TodayItem(Icons.Rounded.QrCodeScanner, "Scans", d.scans_today),
                TodayItem(Icons.Outlined.Groups, "Visits", d.visits_today),
                TodayItem(Icons.Outlined.Bed, "Inpatients", d.inpatients_admitted),
                TodayItem(Icons.Outlined.PersonAddAlt, "New patients", d.registered_today),
                TodayItem(Icons.Outlined.ReportProblem, "Name alerts", d.name_alerts_today, warn = d.name_alerts_today > 0),
                TodayItem(Icons.Outlined.GppMaybe, "Near-misses", d.near_misses_today, warn = d.near_misses_today > 0),
            )
            items.chunked(3).forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    row.forEach { TodayTile(it, Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun TodayTile(t: TodayItem, modifier: Modifier) {
    val fg = if (t.warn) Danger else Accent
    val bg = if (t.warn) DangerSoft else AccentSoft
    Column(
        modifier.clip(RoundedCornerShape(16.dp)).background(bg.copy(alpha = 0.6f)).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(Color.White), contentAlignment = Alignment.Center) {
            Icon(t.icon, null, tint = fg, modifier = Modifier.size(18.dp))
        }
        CountUp(t.value, MaterialTheme.typography.headlineSmall, Ink)
        Text(t.label, style = MaterialTheme.typography.bodySmall, color = Muted, maxLines = 1)
    }
}

@Composable
private fun TipBanner(t: Tip) {
    Box(
        Modifier.fillMaxWidth().height(156.dp).clip(RoundedCornerShape(22.dp)).background(Brush.linearGradient(t.colors)).decor(),
    ) {
        Row(Modifier.fillMaxSize().padding(start = 20.dp, end = 8.dp, top = 16.dp, bottom = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(t.title, style = MaterialTheme.typography.titleLarge, color = Color.White)
                Text(t.text, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.85f))
            }
            t.figure(Modifier.size(120.dp))
        }
    }
}

@Composable
private fun Stat(value: String, label: String, modifier: Modifier, color: Color = Ink, sub: Color = Muted) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(value, style = MaterialTheme.typography.titleSmall, color = color, maxLines = 1, textAlign = TextAlign.Center)
        Text(label, style = MaterialTheme.typography.bodySmall, color = sub)
    }
}

// ============================================================================================
// Scan
// ============================================================================================

@Composable
private fun ScanTab(vm: AppViewModel) {
    val context = LocalContext.current
    var hasCamera by remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
    }
    val asked = vm.cameraPermissionAsked
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { hasCamera = it; vm.cameraPermissionAsked = true }
    LaunchedEffect(Unit) { if (!hasCamera && !vm.cameraPermissionAsked) launcher.launch(Manifest.permission.CAMERA) }

    var torch by remember { mutableStateOf(false) }
    var torchAvailable by remember { mutableStateOf(false) }
    var typing by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        BrandHeader {
            Text("Scan patient", style = MaterialTheme.typography.headlineMedium, color = Color.White)
            Text("Hold the QR code inside the frame", style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.8f))
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (hasCamera) {
                Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(24.dp)).background(Color(0xFF0B1424))) {
                    QrCamera(torch, onTorchAvailable = { torchAvailable = it }, onCode = { vm.onCodeRead(it) })
                    ScanFrame(Modifier.fillMaxSize().padding(44.dp))
                    if (!vm.scanBusy) ScanLaser(Modifier.fillMaxSize().padding(44.dp))
                    if (vm.scanBusy) {
                        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f)), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = Color.White, strokeWidth = 3.dp, modifier = Modifier.size(44.dp))
                        }
                    }
                }
            } else {
                PageCard {
                    Box(Modifier.size(52.dp).clip(CircleShape).background(AccentSoft), contentAlignment = Alignment.Center) {
                        Icon(Icons.Outlined.NoPhotography, null, tint = Accent)
                    }
                    Text("Allow the camera", style = MaterialTheme.typography.titleMedium)
                    Hint("SafeScan uses the camera only to read the code on the receipt. It never takes photos.")
                    val activity = context as? Activity
                    val permanentlyDenied = asked && activity != null &&
                        !activity.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
                    if (permanentlyDenied) {
                        BigButton("Open app settings", {
                            context.startActivity(Intent(AndroidSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
                        })
                    } else {
                        BigButton("Allow camera", { launcher.launch(Manifest.permission.CAMERA) }, icon = Icons.Outlined.PhotoCamera)
                    }
                }
            }

            ScanFeedback(vm)

            PageCard {
                Row(Modifier.fillMaxWidth()) {
                    CategoryItem(
                        Icons.Outlined.Nfc, if (vm.nfcStatus == NfcStatus.OFF) "Turn on NFC" else "NFC band", Modifier.weight(1f),
                        tint = if (vm.nfcStatus == NfcStatus.OFF) Danger else Accent,
                        onClick = { if (vm.nfcStatus == NfcStatus.OFF) context.startActivity(Intent(AndroidSettings.ACTION_NFC_SETTINGS)) },
                    )
                    CategoryItem(Icons.Outlined.Keyboard, "Type code", Modifier.weight(1f), selected = typing, onClick = { typing = !typing })
                    if (hasCamera && torchAvailable) {
                        CategoryItem(
                            if (torch) Icons.Outlined.FlashlightOn else Icons.Outlined.FlashlightOff, "Torch",
                            Modifier.weight(1f), selected = torch, onClick = { torch = !torch },
                        )
                    }
                }
                if (vm.nfcStatus == NfcStatus.ON) Hint("Or hold the back of the phone against the patient's band.", color = Subtle)
            }
            if (typing) TypeCode(vm.scanBusy) { vm.onCodeRead(it, typed = true) }
            Spacer(Modifier.height(96.dp))
        }
    }
}

// ============================================================================================
// Me
// ============================================================================================

private data class MeInfo(val icon: ImageVector, val title: String, val text: String)

@Composable
private fun MeTab(vm: AppViewModel) {
    val user = vm.session?.user
    var info by remember { mutableStateOf<MeInfo?>(null) }
    info?.let { InfoDialog(it.icon, it.title, it.text) { info = null } }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        BrandHeader {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.size(76.dp).floating(3.dp).clip(CircleShape).border(3.dp, Color.White.copy(alpha = 0.5f), CircleShape).padding(4.dp)) {
                    Avatar(user?.full_name, 68.dp, brush = SolidColor(Color.White), textColor = Accent)
                }
                Column(Modifier.weight(1f)) {
                    Text(user?.full_name ?: "", style = MaterialTheme.typography.headlineSmall, color = Color.White)
                    Text(user?.username?.let { "@$it" } ?: "", style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.8f))
                }
            }
            Spacer(Modifier.height(22.dp))
            Row(Modifier.fillMaxWidth()) {
                Stat(user?.role?.replaceFirstChar { it.uppercase() } ?: "-", "Role", Modifier.weight(1f), Color.White, Color.White.copy(alpha = 0.75f))
                Stat(user?.station ?: "-", "Station", Modifier.weight(1f), Color.White, Color.White.copy(alpha = 0.75f))
                Stat("$AUTO_LOGOUT_MINUTES min", "Auto lock", Modifier.weight(1f), Color.White, Color.White.copy(alpha = 0.75f))
            }
        }

        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            PageCard("Security & privacy") {
                Row(Modifier.fillMaxWidth()) {
                    val items = listOf(
                        MeInfo(Icons.Outlined.LockClock, "Auto lock", "You are logged out after $AUTO_LOGOUT_MINUTES minutes without use, so nobody else can use your login."),
                        MeInfo(Icons.Outlined.Screenshot, "Screen protection", "Screenshots and screen recording are blocked while a patient is open."),
                        MeInfo(Icons.Outlined.Shield, "Patient data", "Patient details are never saved on this phone. They disappear when you leave the patient."),
                        MeInfo(Icons.Outlined.VerifiedUser, "Read-back", "Before adding a record you confirm the patient said their own name and date of birth."),
                    )
                    items.forEach { m -> CategoryItem(m.icon, m.title, Modifier.weight(1f), onClick = { info = m }) }
                }
            }
            PageCard("Support") {
                Row(Modifier.fillMaxWidth()) {
                    CategoryItem(Icons.AutoMirrored.Outlined.HelpOutline, "Help", Modifier.weight(1f), onClick = {
                        info = MeInfo(
                            Icons.AutoMirrored.Outlined.HelpOutline, "Need help?",
                            "Ask your ward supervisor or the hospital IT desk. For login problems, ask them to reset your password.",
                        )
                    })
                    CategoryItem(Icons.Outlined.RecordVoiceOver, "How to", Modifier.weight(1f), onClick = {
                        info = MeInfo(
                            Icons.Outlined.RecordVoiceOver, "How to confirm a patient",
                            "1. Scan the receipt or band.\n2. Ask the patient to say their full name and date of birth.\n3. Tick what they said, then press Confirm.",
                        )
                    })
                    CategoryItem(Icons.Outlined.Info, "About", Modifier.weight(1f), onClick = {
                        info = MeInfo(Icons.Outlined.Info, "SafeScan", "Right patient, right record.\nVersion ${BuildConfig.VERSION_NAME}")
                    })
                    Spacer(Modifier.weight(1f))
                }
            }
            SecondButton("Log out", { vm.logout(Notice("You have logged out.")) }, danger = true, icon = Icons.AutoMirrored.Outlined.Logout)
            Text(
                "SafeScan  ·  Version ${BuildConfig.VERSION_NAME}",
                Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodySmall, color = Subtle, textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(96.dp))
        }
    }
}

