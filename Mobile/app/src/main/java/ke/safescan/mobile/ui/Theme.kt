package ke.safescan.mobile.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ke.safescan.mobile.R

// Clean, white, one brand colour. Red is used ONLY for warnings (allergies, name alert, stale lab, errors).
val Accent = Color(0xFF2563EB)       // brand blue
val AccentDeep = Color(0xFF1D4ED8)
val AccentSoft = Color(0xFFEEF3FF)   // icon circles, selected chips, banners
val Canvas = Color.White             // app background
val CardBg = Color.White
val FieldBg = Color(0xFFF7F8FA)      // inputs, unselected chips, tiles
val Hairline = Color(0xFFEAECF0)     // 1dp borders and dividers
val Danger = Color(0xFFD92D20)
val DangerSoft = Color(0xFFFEF3F2)
val Online = Color(0xFF12B76A)       // connection status dot only
val Ink = Color(0xFF101828)
val Muted = Color(0xFF667085)
val Subtle = Color(0xFF98A2B3)
val Rule = Hairline

val BrandGradient = Brush.linearGradient(listOf(Color(0xFF3B82F6), AccentDeep))

/** Plus Jakarta Sans (variable font, OFL) at the weights the app uses. */
@OptIn(ExperimentalTextApi::class)
private fun jakarta(w: Int) = Font(
    R.font.plus_jakarta_sans,
    weight = FontWeight(w),
    variationSettings = FontVariation.Settings(FontVariation.weight(w)),
)
val Jakarta = FontFamily(jakarta(400), jakarta(500), jakarta(600), jakarta(700), jakarta(800))

private val colors = lightColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    primaryContainer = AccentSoft,
    onPrimaryContainer = AccentDeep,
    secondary = Accent,
    onSecondary = Color.White,
    background = Canvas,
    onBackground = Ink,
    surface = CardBg,
    onSurface = Ink,
    surfaceVariant = FieldBg,
    onSurfaceVariant = Muted,
    surfaceContainer = CardBg,
    surfaceContainerHigh = CardBg,
    surfaceContainerHighest = FieldBg,
    surfaceContainerLow = CardBg,
    surfaceContainerLowest = CardBg,
    error = Danger,
    onError = Color.White,
    outline = Color(0xFFD0D5DD),
    outlineVariant = Hairline,
)

private fun t(size: Int, weight: Int, line: Int, spacing: Double = 0.0) = TextStyle(
    fontFamily = Jakarta, fontSize = size.sp, fontWeight = FontWeight(weight),
    lineHeight = line.sp, letterSpacing = spacing.sp,
)

private val type = Typography(
    displaySmall = t(28, 700, 36, -0.4),
    headlineMedium = t(22, 700, 30, -0.3),
    headlineSmall = t(20, 700, 28, -0.2),
    titleLarge = t(18, 700, 26, -0.1),
    titleMedium = t(16, 600, 24),
    titleSmall = t(14, 600, 20),
    bodyLarge = t(15, 400, 22),
    bodyMedium = t(14, 400, 20),
    bodySmall = t(12, 500, 17),
    labelLarge = t(15, 600, 20),
    labelMedium = t(13, 600, 18),
    labelSmall = t(11, 600, 14, 0.2),
)

private val shapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

@Composable
fun SafeScanTheme(content: @Composable () -> Unit) =
    MaterialTheme(colorScheme = colors, typography = type, shapes = shapes, content = content)
