package ke.safescan.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import ke.safescan.mobile.BuildConfig

/**
 * Frame for every screen: DEMO MODE banner, logged-in user bar, title row with Back,
 * scrollable content, and the "DEMO - synthetic data only" footer.
 */
@Composable
fun AppFrame(
    vm: AppViewModel,
    title: String,
    scroll: Boolean = true,
    actions: @Composable () -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().background(Color.White)) {
        if (vm.demoMode) {
            Text(
                "DEMO MODE - fake patients, no server",
                Modifier.fillMaxWidth().background(Ink).padding(vertical = 6.dp),
                color = Color.White, textAlign = TextAlign.Center, fontWeight = FontWeight.Bold,
                style = MaterialTheme.typography.bodyMedium,
            )
        }
        vm.session?.let { s ->
            Text(
                "${s.user.full_name}  ·  ${s.user.role}  ·  ${s.user.station}",
                Modifier.fillMaxWidth().background(Accent).padding(horizontal = 16.dp, vertical = 8.dp),
                color = Color.White, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold,
            )
        }
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (vm.canGoBack) {
                TextButton(onClick = vm::back) { Text("‹ Back", style = MaterialTheme.typography.labelLarge) }
            } else {
                Spacer(Modifier.size(12.dp))
            }
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
            actions()
        }
        HorizontalDivider(color = Rule)
        val body = Modifier.weight(1f).fillMaxWidth()
        Column(
            if (scroll) body.verticalScroll(rememberScrollState()).padding(16.dp) else body,
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content,
        )
        Text(
            "DEMO - synthetic data only  ·  v${BuildConfig.VERSION_NAME}",
            Modifier.fillMaxWidth().padding(vertical = 4.dp),
            color = Muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall,
        )
    }
}

@Composable
fun BigButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false) {
    Button(
        onClick = onClick,
        enabled = enabled && !busy,
        modifier = modifier.fillMaxWidth().heightIn(min = 60.dp),
        shape = MaterialTheme.shapes.small,
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(24.dp), color = Color.White, strokeWidth = 3.dp)
        else Text(text, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
    }
}

@Composable
fun SecondButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, danger: Boolean = false) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.fillMaxWidth().heightIn(min = 56.dp),
        shape = MaterialTheme.shapes.small,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = if (danger) Danger else Accent),
    ) { Text(text, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center) }
}

/** Red text block for warnings and errors. Red is reserved for this. */
@Composable
fun WarningBox(text: String, modifier: Modifier = Modifier, bold: Boolean = true) {
    Text(
        text,
        modifier.fillMaxWidth().border(2.dp, Danger, MaterialTheme.shapes.small).padding(12.dp),
        color = Danger, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
        style = MaterialTheme.typography.bodyLarge,
    )
}

@Composable
fun NoticeText(n: Notice?) {
    n ?: return
    if (n.isError) WarningBox(n.text, bold = false)
    else Text(n.text, Modifier.fillMaxWidth().border(1.dp, Accent, MaterialTheme.shapes.small).padding(12.dp), style = MaterialTheme.typography.bodyLarge)
}

/** Error with a Retry button, so a failed call never leaves a blank screen. */
@Composable
fun ErrorWithRetry(message: String, onRetry: (() -> Unit)?) {
    WarningBox(message, bold = false)
    if (onRetry != null) SecondButton("Retry", onRetry)
}

@Composable
fun Section(title: String) {
    Spacer(Modifier.height(4.dp))
    Text(title.uppercase(), style = MaterialTheme.typography.bodyMedium, color = Muted, fontWeight = FontWeight.Bold)
    HorizontalDivider(color = Rule)
}

@Composable
fun Field(label: String, value: String?) {
    if (value.isNullOrBlank()) return
    Row(Modifier.fillMaxWidth()) {
        Text("$label  ", style = MaterialTheme.typography.bodyLarge, color = Muted)
        Text(value, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun Loading(text: String = "Loading…") {
    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(28.dp))
        Text("  $text", style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
fun TextInput(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    keyboard: KeyboardType = KeyboardType.Text,
    singleLine: Boolean = true,
    password: Boolean = false,
    minLines: Int = 1,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        modifier = modifier.fillMaxWidth(),
        singleLine = singleLine,
        minLines = minLines,
        textStyle = MaterialTheme.typography.bodyLarge,
        keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else keyboard, autoCorrectEnabled = !password && keyboard == KeyboardType.Text),
        visualTransformation = if (password) androidx.compose.ui.text.input.PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
    )
}

@Composable
fun CheckRow(text: String, checked: Boolean, onChange: (Boolean) -> Unit, enabled: Boolean = true) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = enabled) { onChange(!checked) },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked = checked, onCheckedChange = onChange, enabled = enabled)
        Text(text, style = MaterialTheme.typography.bodyLarge)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Dropdown(label: String, options: List<String>, selected: String, onSelect: (String) -> Unit, display: (String) -> String = { it }) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = open, onExpandedChange = { open = it }) {
        OutlinedTextField(
            value = display(selected),
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            textStyle = MaterialTheme.typography.bodyLarge,
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            modifier = Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach {
                DropdownMenuItem(text = { Text(display(it), style = MaterialTheme.typography.bodyLarge) }, onClick = { onSelect(it); open = false })
            }
        }
    }
}

@Composable
fun Centered(content: @Composable ColumnScope.() -> Unit) =
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Column(horizontalAlignment = Alignment.CenterHorizontally, content = content) }
