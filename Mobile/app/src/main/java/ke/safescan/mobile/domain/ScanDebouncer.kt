package ke.safescan.mobile.domain

/** Ignores repeated reads of the same token for [windowMs], so one scan opens one screen. */
class ScanDebouncer(private val windowMs: Long = 3000, private val clock: () -> Long = System::currentTimeMillis) {
    private var last: String? = null
    private var lastAt = 0L

    @Synchronized
    fun accept(token: String): Boolean {
        val now = clock()
        if (token == last && now - lastAt < windowMs) {
            lastAt = now // keep suppressing while the same code stays in view
            return false
        }
        last = token
        lastAt = now
        return true
    }

    @Synchronized
    fun reset() {
        last = null
        lastAt = 0
    }
}
