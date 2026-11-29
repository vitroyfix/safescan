package ke.safescan.mobile.ui

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.withTransform

// Flat, friendly illustrations drawn in code (no image files), each with a little motion.
// Every figure is drawn on a fixed design grid and scaled to the available size.

private val Skin = Color(0xFF9A6342)
private val SkinShade = Color(0xFF7D4E33)
private val Hair = Color(0xFF1E1714)
private val Mouth = Color(0xFF4A2A1C)
private val Coat = Color.White
private val Scrubs = Color(0xFFBFDBFE)
private val Steel = Color(0xFF334155)
private val Cheek = Color(0xFFE88C7D)

/** Draw inside a [w] x [h] design grid, scaled and centred in the canvas. */
private inline fun DrawScope.grid(w: Float, h: Float, block: DrawScope.(u: Float) -> Unit) {
    val u = minOf(size.width / w, size.height / h)
    withTransform({ translate((size.width - w * u) / 2, (size.height - h * u) / 2) }) { block(u) }
}

private fun o(u: Float, x: Float, y: Float) = Offset(x * u, y * u)

// ============================================================================================
// Nurse
// ============================================================================================

/** A smiling nurse with a stethoscope. Blinks, and a small medical cross bobs beside her. */
@Composable
fun NurseFigure(modifier: Modifier, backdrop: Color = Color.White.copy(alpha = 0.16f)) {
    val t = rememberInfiniteTransition(label = "nurse")
    val blink by t.animateFloat(
        1f, 1f,
        infiniteRepeatable(keyframes { durationMillis = 3800; 1f at 3500; 0.1f at 3600; 1f at 3700 }),
        label = "blink",
    )
    val bob by t.animateFloat(-1f, 1f, infiniteRepeatable(tween(1600, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "bob")

    Canvas(modifier) {
        grid(200f, 220f) { u ->
            drawCircle(backdrop, 92 * u, o(u, 100f, 122f))

            // body / white coat
            val coat = Path().apply {
                moveTo(26 * u, 220 * u)
                cubicTo(26 * u, 168 * u, 52 * u, 150 * u, 100 * u, 148 * u)
                cubicTo(148 * u, 150 * u, 174 * u, 168 * u, 174 * u, 220 * u)
                close()
            }
            drawPath(coat, Coat)
            // scrubs V-neck
            drawPath(Path().apply { moveTo(80 * u, 150 * u); lineTo(120 * u, 150 * u); lineTo(100 * u, 186 * u); close() }, Scrubs)
            // lapels
            drawLine(Color(0xFFE2E8F0), o(u, 80f, 151f), o(u, 94f, 214f), 2 * u)
            drawLine(Color(0xFFE2E8F0), o(u, 120f, 151f), o(u, 106f, 214f), 2 * u)

            // neck
            drawRoundRect(SkinShade, o(u, 88f, 124f), Size(24 * u, 30 * u), CornerRadius(8 * u))

            // hair back + bun
            drawCircle(Hair, 14 * u, o(u, 100f, 66f))
            drawOval(Hair, o(u, 66f, 70f), Size(68 * u, 66 * u))
            // ears
            drawCircle(Skin, 6 * u, o(u, 70f, 108f))
            drawCircle(Skin, 6 * u, o(u, 130f, 108f))
            // face
            drawCircle(Skin, 30 * u, o(u, 100f, 106f))
            // fringe
            drawArc(Hair, 180f, 180f, true, o(u, 70f, 76f), Size(60 * u, 40 * u))

            // eyes (blink)
            val eh = 6.5f * blink
            drawOval(Hair, o(u, 86f, 106f - eh / 2), Size(6 * u, eh * u))
            drawOval(Hair, o(u, 108f, 106f - eh / 2), Size(6 * u, eh * u))
            // cheeks + smile
            drawCircle(Cheek.copy(alpha = 0.45f), 4.5f * u, o(u, 83f, 117f))
            drawCircle(Cheek.copy(alpha = 0.45f), 4.5f * u, o(u, 117f, 117f))
            drawArc(Mouth, 20f, 140f, false, o(u, 91f, 110f), Size(18 * u, 14 * u), style = Stroke(2.6f * u, cap = StrokeCap.Round))

            // stethoscope
            val st = Path().apply {
                moveTo(82 * u, 150 * u)
                cubicTo(74 * u, 176 * u, 84 * u, 196 * u, 100 * u, 198 * u)
                cubicTo(116 * u, 196 * u, 126 * u, 176 * u, 118 * u, 150 * u)
            }
            drawPath(st, Steel, style = Stroke(4 * u, cap = StrokeCap.Round))
            drawCircle(Color(0xFF94A3B8), 7 * u, o(u, 100f, 202f))
            drawCircle(Steel, 7 * u, o(u, 100f, 202f), style = Stroke(2.5f * u))

            // name badge
            drawRoundRect(Accent, o(u, 128f, 176f), Size(24 * u, 15 * u), CornerRadius(3 * u))
            drawLine(Color.White, o(u, 132f, 181f), o(u, 146f, 181f), 2 * u, StrokeCap.Round)
            drawLine(Color.White.copy(alpha = 0.6f), o(u, 132f, 186f), o(u, 142f, 186f), 2 * u, StrokeCap.Round)

            // floating medical cross
            val cy = 40f + bob * 5f
            drawCircle(Color.White, 15 * u, o(u, 168f, cy))
            drawRoundRect(Danger, o(u, 165f, cy - 9f), Size(6 * u, 18 * u), CornerRadius(1.5f * u))
            drawRoundRect(Danger, o(u, 159f, cy - 3f), Size(18 * u, 6 * u), CornerRadius(1.5f * u))
            // small heart-dot
            drawCircle(Color.White.copy(alpha = 0.7f), 5 * u, o(u, 30f, 60f - bob * 4f))
        }
    }
}

// ============================================================================================
// Phone scanning a QR code
// ============================================================================================

@Composable
fun PhoneScanFigure(modifier: Modifier, tint: Color = Accent) {
    val t = rememberInfiniteTransition(label = "phone")
    val scan by t.animateFloat(0f, 1f, infiniteRepeatable(tween(1600, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "scan")
    Canvas(modifier) {
        grid(120f, 140f) { u ->
            withTransform({ rotate(-8f, o(u, 60f, 70f)) }) {
                drawRoundRect(Color.White, o(u, 26f, 8f), Size(68 * u, 124 * u), CornerRadius(14 * u))
                drawRoundRect(Color(0xFF0F172A), o(u, 26f, 8f), Size(68 * u, 124 * u), CornerRadius(14 * u), style = Stroke(3 * u))
                drawRoundRect(Color(0xFF0F172A), o(u, 50f, 13f), Size(20 * u, 4 * u), CornerRadius(2 * u))
                // QR pattern
                val cells = listOf(
                    "1110111", "1010101", "1110111", "0001000", "1101011", "0110110", "1011101",
                )
                val start = Offset(39f, 46f)
                val c = 6f
                cells.forEachIndexed { r, row ->
                    row.forEachIndexed { k, ch ->
                        if (ch == '1') drawRect(tint, o(u, start.x + k * c, start.y + r * c), Size(c * u - u, c * u - u))
                    }
                }
                // laser
                val ly = 42f + scan * 48f
                drawLine(Color(0xFF22C55E), o(u, 34f, ly), o(u, 86f, ly), 2.5f * u, StrokeCap.Round)
            }
            // check bubble
            drawCircle(Color(0xFF22C55E), 13 * u, o(u, 100f, 26f))
            drawPath(
                Path().apply { moveTo(94 * u, 26 * u); lineTo(99 * u, 31 * u); lineTo(107 * u, 21 * u) },
                Color.White, style = Stroke(3 * u, cap = StrokeCap.Round),
            )
        }
    }
}

// ============================================================================================
// Wristband with NFC waves
// ============================================================================================

@Composable
fun WristbandFigure(modifier: Modifier) {
    val t = rememberInfiniteTransition(label = "band")
    val p by t.animateFloat(0f, 1f, infiniteRepeatable(tween(1500, easing = LinearEasing)), label = "p")
    Canvas(modifier) {
        grid(140f, 120f) { u ->
            // arm
            drawRoundRect(Skin, o(u, 0f, 62f), Size(104 * u, 36 * u), CornerRadius(18 * u))
            drawCircle(Skin, 22 * u, o(u, 108f, 80f))
            // band
            drawRoundRect(Color.White, o(u, 46f, 56f), Size(26 * u, 48 * u), CornerRadius(6 * u))
            drawRoundRect(Accent, o(u, 51f, 70f), Size(16 * u, 20 * u), CornerRadius(3 * u))
            drawCircle(Color.White, 3 * u, o(u, 59f, 80f))
            // NFC waves
            for (i in 0..2) {
                val k = (p + i / 3f) % 1f
                val r = 14f + k * 40f
                drawArc(
                    Color.White.copy(alpha = (1 - k) * 0.9f), -130f, 80f, false,
                    o(u, 59f - r, 54f - r), Size(2 * r * u, 2 * r * u), style = Stroke(3 * u, cap = StrokeCap.Round),
                )
            }
        }
    }
}

// ============================================================================================
// Read-back speech bubbles
// ============================================================================================

@Composable
fun SpeechFigure(modifier: Modifier) {
    val t = rememberInfiniteTransition(label = "speech")
    val a by t.animateFloat(0f, 1f, infiniteRepeatable(tween(2400, easing = LinearEasing)), label = "a")
    Canvas(modifier) {
        grid(140f, 120f) { u ->
            val pop1 = if (a < 0.5f) 1f + 0.06f * kotlin.math.sin(a * 2 * Math.PI.toFloat() * 2) else 1f
            withTransform({ scale(pop1, pop1, o(u, 50f, 40f)) }) {
                drawRoundRect(Color.White, o(u, 4f, 8f), Size(92 * u, 56 * u), CornerRadius(18 * u))
                drawPath(Path().apply { moveTo(24 * u, 60 * u); lineTo(18 * u, 76 * u); lineTo(38 * u, 62 * u); close() }, Color.White)
                drawLine(Accent, o(u, 18f, 28f), o(u, 78f, 28f), 5 * u, StrokeCap.Round)
                drawLine(Scrubs, o(u, 18f, 44f), o(u, 60f, 44f), 5 * u, StrokeCap.Round)
            }
            val show = a > 0.35f
            if (show) {
                val s = ((a - 0.35f) / 0.15f).coerceIn(0f, 1f)
                withTransform({ scale(s, s, o(u, 104f, 86f)) }) {
                    drawRoundRect(Color(0xFF22C55E), o(u, 74f, 64f), Size(62 * u, 44 * u), CornerRadius(16 * u))
                    drawPath(
                        Path().apply { moveTo(92 * u, 86 * u); lineTo(101 * u, 95 * u); lineTo(118 * u, 76 * u) },
                        Color.White, style = Stroke(5 * u, cap = StrokeCap.Round),
                    )
                }
            }
        }
    }
}

// ============================================================================================
// No connection
// ============================================================================================

@Composable
fun NoWifiFigure(modifier: Modifier) {
    val t = rememberInfiniteTransition(label = "wifi")
    val p by t.animateFloat(0f, 3f, infiniteRepeatable(tween(2100, easing = LinearEasing)), label = "p")
    Canvas(modifier) {
        grid(200f, 200f) { u ->
            drawCircle(AccentSoft.copy(alpha = 0.6f), 96 * u, o(u, 100f, 100f))
            drawCircle(AccentSoft, 70 * u, o(u, 100f, 100f))
            val c = o(u, 100f, 128f)
            for (i in 0..2) {
                val lit = p.toInt() >= i
                val r = (22f + i * 20f) * u
                drawArc(
                    if (lit) Accent else Accent.copy(alpha = 0.2f), -135f, 90f, false,
                    Offset(c.x - r, c.y - r), Size(2 * r, 2 * r), style = Stroke(9 * u, cap = StrokeCap.Round),
                )
            }
            drawCircle(Accent, 7 * u, c)
            // small cross badge
            drawCircle(Color.White, 18 * u, o(u, 142f, 62f))
            drawCircle(Danger, 14 * u, o(u, 142f, 62f))
            drawLine(Color.White, o(u, 137f, 57f), o(u, 147f, 67f), 3 * u, StrokeCap.Round)
            drawLine(Color.White, o(u, 147f, 57f), o(u, 137f, 67f), 3 * u, StrokeCap.Round)
        }
    }
}

/** Small drifting medical shapes (plus, pill, heart-dot) for lively backgrounds. */
@Composable
fun FloatingShapes(modifier: Modifier, color: Color = Accent.copy(alpha = 0.12f)) {
    val t = rememberInfiniteTransition(label = "shapes")
    val k by t.animateFloat(0f, 1f, infiniteRepeatable(tween(6000, easing = LinearEasing), RepeatMode.Reverse), label = "k")
    Canvas(modifier) {
        val w = size.width
        val h = size.height
        fun plus(x: Float, y: Float, s: Float, rot: Float) = rotate(rot, Offset(x, y)) {
            drawRoundRect(color, Offset(x - s / 6, y - s / 2), Size(s / 3, s), CornerRadius(s / 8))
            drawRoundRect(color, Offset(x - s / 2, y - s / 6), Size(s, s / 3), CornerRadius(s / 8))
        }
        fun pill(x: Float, y: Float, s: Float, rot: Float) = rotate(rot, Offset(x, y)) {
            drawRoundRect(color, Offset(x - s, y - s / 2.6f), Size(2 * s, s / 1.3f), CornerRadius(s))
        }
        plus(w * 0.12f, h * (0.22f + 0.04f * k), 26f * density, 20f * k)
        pill(w * 0.86f, h * (0.18f - 0.03f * k), 16f * density, 30f + 40f * k)
        plus(w * 0.82f, h * (0.62f + 0.05f * k), 18f * density, -25f * k)
        drawCircle(color, 7f * density, Offset(w * 0.2f, h * (0.7f - 0.05f * k)))
        pill(w * 0.5f, h * (0.08f + 0.03f * k), 12f * density, -20f + 30f * k)
    }
}

