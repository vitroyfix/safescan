package ke.safescan.mobile.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Fade + slide up when first shown, staggered by [index]. */
fun Modifier.appear(index: Int = 0): Modifier = composed {
    val alpha = remember { Animatable(0f) }
    val shift = remember { Animatable(28f) }
    LaunchedEffect(Unit) {
        delay(60L * index)
        launch { alpha.animateTo(1f, tween(420, easing = FastOutSlowInEasing)) }
        shift.animateTo(0f, spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessLow))
    }
    graphicsLayer { this.alpha = alpha.value; translationY = shift.value * density }
}

/** Clickable that springs down slightly while pressed. */
fun Modifier.bouncyClick(onClick: () -> Unit): Modifier = composed {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.92f else 1f, spring(dampingRatio = 0.45f, stiffness = Spring.StiffnessMedium), label = "press")
    graphicsLayer { scaleX = scale; scaleY = scale }.clickable(interactionSource = source, indication = null, onClick = onClick)
}

/** Gentle endless up-and-down float. */
fun Modifier.floating(amplitude: Dp = 6.dp, periodMs: Int = 2600): Modifier = composed {
    val t = rememberInfiniteTransition(label = "float")
    val y by t.animateFloat(-1f, 1f, infiniteRepeatable(tween(periodMs, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "y")
    graphicsLayer { translationY = y * amplitude.toPx() }
}

/** Number that counts up to its value. */
@Composable
fun CountUp(value: Int, style: TextStyle, color: Color, modifier: Modifier = Modifier) {
    val shown by animateIntAsState(value, tween(900, easing = FastOutSlowInEasing), label = "count")
    Text(shown.toString(), modifier, style = style, color = color)
}

/** Dot with an expanding ring, for "Live" indicators. */
@Composable
fun PulseDot(color: Color, size: Dp = 8.dp) {
    val t = rememberInfiniteTransition(label = "pulse")
    val p by t.animateFloat(0f, 1f, infiniteRepeatable(tween(1400, easing = LinearEasing)), label = "p")
    Box(Modifier.size(size * 2.6f), contentAlignment = Alignment.Center) {
        Box(Modifier.size(size * (1f + 1.6f * p)).clip(CircleShape).drawBehind { drawCircle(color.copy(alpha = 0.35f * (1 - p))) })
        Box(Modifier.size(size).clip(CircleShape).drawBehind { drawCircle(color) })
    }
}

/** Endless ECG heartbeat line sweeping across. */
@Composable
fun HeartbeatLine(modifier: Modifier, color: Color = Color.White.copy(alpha = 0.35f), stroke: Dp = 2.dp) {
    val t = rememberInfiniteTransition(label = "ecg")
    val phase by t.animateFloat(0f, 1f, infiniteRepeatable(tween(2600, easing = LinearEasing)), label = "phase")
    Canvas(modifier) {
        val w = size.width
        val h = size.height
        val mid = h / 2
        val beat = w / 2.2f
        val path = Path()
        var x = -beat + (phase * beat)
        path.moveTo(x, mid)
        while (x < w + beat) {
            path.lineTo(x + beat * 0.30f, mid)
            path.lineTo(x + beat * 0.36f, mid - h * 0.12f)
            path.lineTo(x + beat * 0.42f, mid)
            path.lineTo(x + beat * 0.48f, mid)
            path.lineTo(x + beat * 0.53f, mid - h * 0.45f)
            path.lineTo(x + beat * 0.58f, mid + h * 0.35f)
            path.lineTo(x + beat * 0.63f, mid)
            path.lineTo(x + beat * 0.74f, mid)
            path.lineTo(x + beat * 0.80f, mid - h * 0.16f)
            path.lineTo(x + beat * 0.88f, mid)
            path.lineTo(x + beat, mid)
            x += beat
        }
        drawPath(
            path,
            Brush.horizontalGradient(listOf(Color.Transparent, color, color, Color.Transparent)),
            style = Stroke(stroke.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
    }
}

/** Moving scan line for the camera frame. */
@Composable
fun ScanLaser(modifier: Modifier, color: Color = Color(0xFF60A5FA)) {
    val t = rememberInfiniteTransition(label = "laser")
    val y by t.animateFloat(0.08f, 0.92f, infiniteRepeatable(tween(1800, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "y")
    Canvas(modifier) {
        val ly = size.height * y
        drawRect(
            Brush.verticalGradient(listOf(Color.Transparent, color.copy(alpha = 0.25f)), startY = ly - 60.dp.toPx(), endY = ly),
            topLeft = Offset(0f, ly - 60.dp.toPx()), size = androidx.compose.ui.geometry.Size(size.width, 60.dp.toPx()),
        )
        drawLine(color, Offset(12.dp.toPx(), ly), Offset(size.width - 12.dp.toPx(), ly), 3.dp.toPx(), StrokeCap.Round)
    }
}
