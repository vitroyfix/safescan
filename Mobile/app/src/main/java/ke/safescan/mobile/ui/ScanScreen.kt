package ke.safescan.mobile.ui

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import ke.safescan.mobile.nfc.NfcStatus
import java.util.concurrent.Executors

@Composable
fun ScanScreen(vm: AppViewModel) = AppFrame(vm, "Scan patient", scroll = false, actions = {
    TextButton(onClick = { vm.navigate(Screen.Settings) }) { Text("Settings") }
}) {
    val context = LocalContext.current
    val view = LocalView.current
    // Keep the screen on while scanning.
    DisposableEffect(Unit) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }

    var hasCamera by remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
    }
    val asked = vm.cameraPermissionAsked
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { hasCamera = it; vm.cameraPermissionAsked = true }
    // Ask once per app run; after that the buttons below let the user ask again.
    LaunchedEffect(Unit) { if (!hasCamera && !vm.cameraPermissionAsked) launcher.launch(Manifest.permission.CAMERA) }

    var torch by remember { mutableStateOf(false) }
    var torchAvailable by remember { mutableStateOf(false) }
    var typing by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Text(
            "Scan a QR code or hold the phone against an NFC tag.",
            style = MaterialTheme.typography.titleMedium,
        )
        Spacer(Modifier.padding(4.dp))

        if (hasCamera) {
            Box(Modifier.fillMaxWidth().aspectRatio(1f)) {
                QrCamera(torch, onTorchAvailable = { torchAvailable = it }, onCode = { vm.onCodeRead(it) })
                if (vm.scanBusy) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text("Looking up…", Modifier.padding(8.dp), color = Color.White, style = MaterialTheme.typography.titleLarge)
                    }
                }
            }
            if (torchAvailable) {
                SecondButton(if (torch) "Torch off" else "Torch on (poor light)", { torch = !torch })
            }
        } else {
            WarningBox(
                "The camera is not allowed, so QR codes cannot be scanned. SafeScan uses the camera only to read the code on the receipt; it never takes photos. NFC tags and typed codes still work.",
                bold = false,
            )
            val activity = context as? Activity
            val permanentlyDenied = asked && activity != null &&
                !activity.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
            if (permanentlyDenied) {
                SecondButton("Open app settings to allow the camera", {
                    context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
                })
            } else {
                SecondButton("Allow camera", { launcher.launch(Manifest.permission.CAMERA) })
            }
        }
        Spacer(Modifier.padding(4.dp))

        when (vm.nfcStatus) {
            NfcStatus.NOT_AVAILABLE -> Text("This phone has no NFC. Use the camera or type the code.", style = MaterialTheme.typography.bodyMedium, color = Muted)
            NfcStatus.OFF -> {
                WarningBox("NFC is off, so patient bands cannot be read.", bold = false)
                SecondButton("Turn on NFC", { context.startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) })
            }
            NfcStatus.ON -> Text("NFC is on: hold the back of the phone against the tag.", style = MaterialTheme.typography.bodyMedium, color = Muted)
            NfcStatus.UNKNOWN -> {}
        }

        vm.scanError?.let {
            Spacer(Modifier.padding(4.dp))
            NoticeText(it)
            if (vm.retryToken != null) SecondButton("Retry", { vm.retryScan() })
            Row { TextButton(onClick = vm::clearScanError) { Text("Dismiss") } }
        }
        if (vm.scanBusy) Loading("Looking up patient…")

        Spacer(Modifier.padding(4.dp))
        if (!typing) {
            SecondButton("Type code", { typing = true })
        } else {
            TypeCode(vm.scanBusy) { vm.onCodeRead(it, typed = true) }
        }
    }
}

@Composable
private fun TypeCode(busy: Boolean, onSubmit: (String) -> Unit) {
    var code by remember { mutableStateOf("") }
    Text("Type the code printed under the QR code (for example K7QM-3XHP), or the full token.", style = MaterialTheme.typography.bodyMedium)
    OutlinedTextField(
        value = code,
        onValueChange = { code = it },
        label = { Text("Code") },
        singleLine = true,
        textStyle = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold, textAlign = TextAlign.Start),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Go),
        keyboardActions = KeyboardActions(onGo = { if (code.isNotBlank()) onSubmit(code) }),
        modifier = Modifier.fillMaxWidth(),
    )
    Spacer(Modifier.width(8.dp))
    BigButton("Look up", { onSubmit(code) }, enabled = code.isNotBlank(), busy = busy)
}

/** Live camera preview that scans QR codes continuously (ML Kit bundled model, offline). */
@androidx.annotation.OptIn(ExperimentalGetImage::class)
@Composable
private fun QrCamera(torch: Boolean, onTorchAvailable: (Boolean) -> Unit, onCode: (String) -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val currentOnCode by rememberUpdatedState(onCode)
    val previewView = remember { PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER } }
    var camera by remember { mutableStateOf<Camera?>(null) }

    DisposableEffect(owner) {
        val executor = Executors.newSingleThreadExecutor()
        val scanner: BarcodeScanner = BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        )
        val future = ProcessCameraProvider.getInstance(context)
        var provider: ProcessCameraProvider? = null
        var disposed = false
        future.addListener({
            if (disposed) return@addListener // screen left before the camera was ready
            val p = runCatching { future.get() }.getOrNull() ?: return@addListener
            provider = p
            val preview = Preview.Builder().build().also { it.surfaceProvider = previewView.surfaceProvider }
            val analysis = ImageAnalysis.Builder()
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
            analysis.setAnalyzer(executor) { proxy ->
                val img = proxy.image
                if (img == null) {
                    proxy.close()
                    return@setAnalyzer
                }
                try {
                    scanner.process(InputImage.fromMediaImage(img, proxy.imageInfo.rotationDegrees))
                        .addOnSuccessListener { codes ->
                            if (!disposed) codes.firstNotNullOfOrNull { it.rawValue }?.let { currentOnCode(it) }
                        }
                        .addOnCompleteListener { proxy.close() }
                } catch (_: Exception) {
                    proxy.close() // scanner already closed while leaving the screen
                }
            }
            try {
                p.unbindAll()
                camera = p.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                onTorchAvailable(camera?.cameraInfo?.hasFlashUnit() == true)
            } catch (_: Exception) {
                onTorchAvailable(false)
            }
        }, ContextCompat.getMainExecutor(context))
        onDispose {
            disposed = true
            provider?.unbindAll()
            camera = null
            scanner.close()
            executor.shutdown()
        }
    }
    LaunchedEffect(torch, camera) { camera?.cameraControl?.enableTorch(torch) }
    AndroidView({ previewView }, Modifier.fillMaxSize())
}
