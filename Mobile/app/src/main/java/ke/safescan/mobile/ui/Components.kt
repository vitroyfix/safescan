package ke.safescan.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBackIos
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.Image
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.res.painterResource
import ke.safescan.mobile.R
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog

// ============================================================================================
// Screen frame
// ============================================================================================

/** Standard screen: white background, back chevron, centred title, actions on the right. */
@Composable
fun AppFrame(
    vm: AppViewModel,
    title: String,
    scroll: Boolean = true,
    actions: @Composable RowScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().background(Canvas)) {
        TopBar(title, onBack = if (vm.canGoBack) vm::back else null, actions = actions)
        val body = Modifier.weight(1f).fillMaxWidth()
        Column(
            if (scroll) body.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp) else body,
            verticalArrangement = Arrangement.spacedBy(16.dp),
            content = content,
        )
    }
}

@Composable
fun TopBar(title: String, onBack: (() -> Unit)?, actions: @Composable RowScope.() -> Unit = {}) {
    Box(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 8.dp)) {
        if (onBack != null) {
            IconButton(onClick = onBack, modifier = Modifier.align(Alignment.CenterStart)) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBackIos, "Back", tint = Ink, modifier = Modifier.size(20.dp))
            }
        }
        Text(
            title, Modifier.align(Alignment.Center).widthIn(max = 240.dp),
            style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
        Row(Modifier.align(Alignment.CenterEnd), verticalAlignment = Alignment.CenterVertically, content = actions)
    }
}

// ============================================================================================
// Surfaces
// ============================================================================================

/** White card with a 1dp hairline border; no heavy shadows. */
@Composable
fun SurfaceCard(
    modifier: Modifier = Modifier,
    padding: Dp = 16.dp,
    background: Color = CardBg,
    border: Color = Hairline,
    onClick: (() -> Unit)? = null,
    spacing: Dp = 12.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val shape = MaterialTheme.shapes.medium
    Column(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(background)
            .border(1.dp, border, shape)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(spacing),
        content = content,
    )
}

/** "Category      See all" row. */
@Composable
fun SectionHeader(title: String, action: String? = null, onAction: (() -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        if (action != null && onAction != null) {
            Text(
                action,
                Modifier.clip(CircleShape).clickable(onClick = onAction).padding(horizontal = 6.dp, vertical = 4.dp),
                color = Accent, style = MaterialTheme.typography.labelMedium,
            )
        }
    }
}

@Composable
fun Section(title: String) = SectionHeader(title)

@Composable
fun ListDivider(inset: Dp = 0.dp) = HorizontalDivider(Modifier.padding(start = inset), thickness = 1.dp, color = Hairline)

// ============================================================================================
// Buttons
// ============================================================================================

@Composable
fun BigButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    busy: Boolean = false,
    icon: ImageVector? = null,
) {
    Button(
        onClick = onClick,
        enabled = enabled && !busy,
        modifier = modifier.fillMaxWidth().height(54.dp),
        shape = CircleShape,
        colors = ButtonDefaults.buttonColors(
            containerColor = Accent,
            disabledContainerColor = Accent.copy(alpha = 0.4f),
            disabledContentColor = Color.White,
        ),
        elevation = ButtonDefaults.buttonElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(22.dp), color = Color.White, strokeWidth = 2.5.dp)
        } else {
            if (icon != null) {
                Icon(icon, null, Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
            }
            Text(text, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
        }
    }
}

/** Outlined pill: white with a blue (or red for danger) border. */
@Composable
fun SecondButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    danger: Boolean = false,
    icon: ImageVector? = null,
) {
    val fg = if (danger) Danger else Accent
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.fillMaxWidth().height(54.dp),
        shape = CircleShape,
        border = BorderStroke(1.dp, if (enabled) fg else Hairline),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = fg, disabledContentColor = Subtle),
    ) {
        if (icon != null) {
            Icon(icon, null, Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
    }
}

@Composable
fun TextLink(text: String, onClick: () -> Unit, color: Color = Accent) =
    Text(
        text,
        Modifier.clip(CircleShape).clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 6.dp),
        color = color, style = MaterialTheme.typography.labelMedium,
    )

/** Plain round icon button for top bars. */
@Composable
fun RoundIconButton(
    icon: ImageVector,
    description: String,
    onClick: () -> Unit,
    container: Color = Color.Transparent,
    tint: Color = Ink,
    size: Dp = 44.dp,
) {
    Box(
        Modifier.size(size).clip(CircleShape).background(container).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, description, tint = tint, modifier = Modifier.size(22.dp)) }
}

@Composable
fun TopAction(icon: ImageVector, description: String, onClick: () -> Unit) =
    RoundIconButton(icon, description, onClick)

// ============================================================================================
// Messages
// ============================================================================================

/** Red rounded block for warnings and errors. Red is reserved for this. */
@Composable
fun WarningBox(text: String, modifier: Modifier = Modifier, bold: Boolean = true) {
    Row(
        modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).background(DangerSoft)
            .border(1.dp, Danger.copy(alpha = 0.25f), MaterialTheme.shapes.small).padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Rounded.WarningAmber, null, tint = Danger, modifier = Modifier.size(20.dp))
        Text(
            text, Modifier.weight(1f),
            color = Danger, fontWeight = if (bold) FontWeight.Bold else FontWeight.Medium,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

/** Soft blue information block. */
@Composable
fun InfoBox(text: String, modifier: Modifier = Modifier, success: Boolean = false) {
    Row(
        modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).background(AccentSoft).padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(if (success) Icons.Outlined.CheckCircle else Icons.Outlined.Info, null, tint = Accent, modifier = Modifier.size(20.dp))
        Text(text, Modifier.weight(1f), color = AccentDeep, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }
}

@Composable
fun NoticeText(n: Notice?) {
    n ?: return
    if (n.isError) WarningBox(n.text, bold = false) else InfoBox(n.text)
}

@Composable
fun ErrorWithRetry(message: String, onRetry: (() -> Unit)?) {
    WarningBox(message, bold = false)
    if (onRetry != null) SecondButton("Try again", onRetry)
}

@Composable
fun Hint(text: String, modifier: Modifier = Modifier, color: Color = Muted) =
    Text(text, modifier, style = MaterialTheme.typography.bodyMedium, color = color)

/** Centred success dialog ("Welcome back"). */
@Composable
fun SuccessDialog(title: String, text: String, button: String, onDismiss: () -> Unit) {
    Dialog(onDismissRequest = onDismiss) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(CardBg).padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(88.dp).clip(CircleShape).background(AccentSoft), contentAlignment = Alignment.Center) {
                Box(Modifier.size(56.dp).clip(CircleShape).background(Accent), contentAlignment = Alignment.Center) {
                    Icon(Icons.Rounded.Check, null, tint = Color.White, modifier = Modifier.size(30.dp))
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            Text(text, style = MaterialTheme.typography.bodyMedium, color = Muted, textAlign = TextAlign.Center)
            Spacer(Modifier.height(4.dp))
            BigButton(button, onDismiss, Modifier.widthIn(max = 220.dp))
        }
    }
}

// ============================================================================================
// Data display
// ============================================================================================

@Composable
fun Field(label: String, value: String?) {
    if (value.isNullOrBlank()) return
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.Top) {
        Text(label, Modifier.weight(0.45f), style = MaterialTheme.typography.bodyMedium, color = Muted)
        Text(value, Modifier.weight(0.55f), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End)
    }
}

fun initials(name: String?): String =
    name.orEmpty().split(' ', '-').filter { it.isNotBlank() && it.first().isLetter() }
        .take(2).joinToString("") { it.first().uppercase() }.ifBlank { "?" }

@Composable
fun Avatar(name: String?, size: Dp = 48.dp, brush: Brush = SolidColor(AccentSoft), textColor: Color = Accent) {
    Box(Modifier.size(size).clip(CircleShape).background(brush), contentAlignment = Alignment.Center) {
        Text(
            initials(name), color = textColor, fontWeight = FontWeight.Bold,
            style = if (size >= 60.dp) MaterialTheme.typography.headlineSmall else MaterialTheme.typography.titleSmall,
        )
    }
}

@Composable
fun Pill(text: String, color: Color = Accent, background: Color = AccentSoft, icon: ImageVector? = null) {
    Row(
        Modifier.clip(CircleShape).background(background).padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (icon != null) Icon(icon, null, tint = color, modifier = Modifier.size(14.dp))
        Text(text, color = color, style = MaterialTheme.typography.labelSmall, maxLines = 1)
    }
}

@Composable
fun StatusDot(text: String, color: Color, modifier: Modifier = Modifier) {
    Row(
        modifier.clip(CircleShape).background(FieldBg).padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Text(text, style = MaterialTheme.typography.labelMedium, color = Ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Round icon with a small label underneath, like a category picker. */
@Composable
fun CategoryItem(
    icon: ImageVector,
    label: String,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    tint: Color = Accent,
    onClick: (() -> Unit)? = null,
) {
    Column(
        modifier.clip(MaterialTheme.shapes.small)
            .then(if (onClick != null) Modifier.bouncyClick(onClick) else Modifier)
            .padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(
            Modifier.size(60.dp).clip(CircleShape).background(if (selected) Accent else AccentSoft),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, label, tint = if (selected) Color.White else tint, modifier = Modifier.size(26.dp)) }
        Text(label, style = MaterialTheme.typography.bodySmall, color = Ink, textAlign = TextAlign.Center, maxLines = 2)
    }
}

/** Older tile API, now drawn as a category item. */
@Composable
fun IconTile(
    icon: ImageVector,
    label: String,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    sublabel: String? = null,
    tint: Color = Accent,
    onClick: (() -> Unit)? = null,
) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        CategoryItem(icon, label, Modifier.fillMaxWidth(), selected, tint, onClick)
        if (sublabel != null) Text(sublabel, style = MaterialTheme.typography.labelSmall, color = Subtle, textAlign = TextAlign.Center)
    }
}

@Composable
fun StatTile(icon: ImageVector, label: String, value: String, unit: String, modifier: Modifier = Modifier) {
    Column(
        modifier.clip(MaterialTheme.shapes.medium).border(1.dp, Hairline, MaterialTheme.shapes.medium).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(AccentSoft), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = Accent, modifier = Modifier.size(18.dp))
        }
        Text(label, style = MaterialTheme.typography.bodySmall, color = Muted)
        Row(verticalAlignment = Alignment.Bottom) {
            Text(value, style = MaterialTheme.typography.headlineSmall)
            Text(" $unit", Modifier.padding(bottom = 3.dp), style = MaterialTheme.typography.bodySmall, color = Muted)
        }
    }
}

/** The SafeScan logo (navy cross, red heartbeat orbit) on a white rounded tile. [inverted] = all-white logo, no tile. */
@Composable
fun BrandMark(size: Dp = 64.dp, inverted: Boolean = false) {
    if (inverted) {
        Image(painterResource(R.drawable.logo_mark_white), "SafeScan", Modifier.size(size))
        return
    }
    Box(
        Modifier.size(size).shadow(size * 0.12f, RoundedCornerShape(size * 0.28f), ambientColor = Accent.copy(alpha = 0.25f), spotColor = Accent.copy(alpha = 0.3f))
            .clip(RoundedCornerShape(size * 0.28f)).background(Color.White),
        contentAlignment = Alignment.Center,
    ) { Image(painterResource(R.drawable.logo_mark), "SafeScan", Modifier.size(size * 0.82f)) }
}

@Composable
fun Loading(text: String = "Loading…") {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.5.dp)
        Text(text, style = MaterialTheme.typography.bodyMedium, color = Muted)
    }
}

// ============================================================================================
// Settings-style list rows
// ============================================================================================

@Composable
fun SettingsGroup(content: @Composable ColumnScope.() -> Unit) =
    SurfaceCard(padding = 0.dp, spacing = 0.dp, content = content)

@Composable
fun SettingsRow(
    icon: ImageVector,
    title: String,
    subtitle: String? = null,
    value: String? = null,
    tint: Color = Ink,
    chevron: Boolean = true,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(38.dp).clip(CircleShape).background(if (tint == Danger) DangerSoft else FieldBg), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = tint, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = if (tint == Danger) Danger else Ink)
            if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (value != null) Text(value, style = MaterialTheme.typography.bodyMedium, color = Muted, maxLines = 1)
        trailing?.invoke()
        if (chevron && onClick != null) Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Subtle)
    }
}

// ============================================================================================
// Inputs
// ============================================================================================

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = Color.White,
    unfocusedContainerColor = FieldBg,
    disabledContainerColor = FieldBg,
    errorContainerColor = DangerSoft,
    focusedBorderColor = Accent,
    unfocusedBorderColor = Hairline,
    disabledBorderColor = Hairline,
    cursorColor = Accent,
    focusedLeadingIconColor = Accent,
    unfocusedLeadingIconColor = Subtle,
)

/** Label above, rounded field with a placeholder (instead of floating labels). */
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
    leadingIcon: ImageVector? = null,
    placeholder: String? = null,
    showLabel: Boolean = true,
) {
    var shown by remember { mutableStateOf(false) }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (showLabel) Text(label, style = MaterialTheme.typography.labelMedium, color = Ink)
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            placeholder = { Text(placeholder ?: label, color = Subtle, style = MaterialTheme.typography.bodyLarge) },
            modifier = Modifier.fillMaxWidth(),
            singleLine = singleLine,
            minLines = minLines,
            shape = RoundedCornerShape(14.dp),
            colors = fieldColors(),
            textStyle = MaterialTheme.typography.bodyLarge,
            leadingIcon = leadingIcon?.let { { Icon(it, null, modifier = Modifier.size(20.dp)) } },
            trailingIcon = if (password) {
                {
                    IconButton(onClick = { shown = !shown }) {
                        Icon(
                            if (shown) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                            if (shown) "Hide password" else "Show password", tint = Subtle, modifier = Modifier.size(20.dp),
                        )
                    }
                }
            } else null,
            keyboardOptions = KeyboardOptions(
                keyboardType = if (password) KeyboardType.Password else keyboard,
                autoCorrectEnabled = !password && keyboard == KeyboardType.Text,
            ),
            visualTransformation = if (password && !shown) PasswordVisualTransformation() else VisualTransformation.None,
        )
    }
}

@Composable
fun CheckRow(text: String, checked: Boolean, onChange: (Boolean) -> Unit, enabled: Boolean = true) {
    val shape = MaterialTheme.shapes.small
    Row(
        Modifier.fillMaxWidth().heightIn(min = 54.dp).clip(shape)
            .background(if (checked) AccentSoft else Color.White)
            .border(1.dp, if (checked) Accent else Hairline, shape)
            .clickable(enabled = enabled) { onChange(!checked) }
            .padding(end = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(
            checked = checked, onCheckedChange = onChange, enabled = enabled,
            colors = CheckboxDefaults.colors(checkedColor = Accent, uncheckedColor = Subtle),
        )
        Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }
}

/** Pill chips, one selected. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ChoiceChips(options: List<String>, selected: String, onSelect: (String) -> Unit, display: (String) -> String = { it }) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { o ->
            val on = o == selected
            Text(
                display(o),
                Modifier.clip(CircleShape)
                    .background(if (on) Accent else Color.White)
                    .border(1.dp, if (on) Accent else Hairline, CircleShape)
                    .clickable { onSelect(o) }
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                color = if (on) Color.White else Ink,
                style = MaterialTheme.typography.labelMedium,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Dropdown(label: String, options: List<String>, selected: String, onSelect: (String) -> Unit, display: (String) -> String = { it }) {
    var open by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium)
        ExposedDropdownMenuBox(expanded = open, onExpandedChange = { open = it }) {
            OutlinedTextField(
                value = display(selected),
                onValueChange = {},
                readOnly = true,
                shape = RoundedCornerShape(14.dp),
                colors = fieldColors(),
                textStyle = MaterialTheme.typography.bodyLarge,
                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
                modifier = Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
            )
            ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }, containerColor = CardBg) {
                options.forEach {
                    DropdownMenuItem(text = { Text(display(it), style = MaterialTheme.typography.bodyLarge) }, onClick = { onSelect(it); open = false })
                }
            }
        }
    }
}

@Composable
fun Centered(content: @Composable ColumnScope.() -> Unit) =
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Column(horizontalAlignment = Alignment.CenterHorizontally, content = content) }

@Composable
fun VSpace(h: Dp) = Spacer(Modifier.height(h))
