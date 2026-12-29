package st.cla.sharkord

import android.content.Context
import android.content.MutableContextWrapper
import android.graphics.Color
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Places the webviews. The app's screens lie at the bottom with the list of servers on their
 * left. The page of a server lies on top, the menus are above everything.
 *
 * On a phone the page fills the screen all the time and never changes its width. While it shows
 * its channels it leaves the room of the list of servers see-through, and touches there go to
 * the list. The chat slides over both within the page, see ui/inject/phone.js.
 *
 * It belongs to the app and not to the activity, a call goes on when that is closed.
 */
class Stage(private val core: Core) {
    private val context = MutableContextWrapper(core.app)
    private val webs = Webs(core, context)
    private val root = FrameLayout(context)
    private val density = core.app.resources.displayMetrics.density
    private val rail = (RAIL_WIDTH * density).toInt()
    private val pages = LinkedHashMap<String, Slot>()

    private var shell: WebView? = null
    private var menu: WebView? = null
    private var seen: String? = null
    private var rails = HashMap<String, Int>()

    /** Holds a page. `gap` is what it does not cover on its left. */
    private class Slot(context: Context, val web: WebView) : FrameLayout(context) {
        var gap = 0

        init {
            addView(web, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        }

        override fun dispatchTouchEvent(event: MotionEvent): Boolean {
            if (event.actionMasked == MotionEvent.ACTION_DOWN && event.x < gap) return false

            return super.dispatchTouchEvent(event)
        }
    }

    /** The activity on screen, for questions of Android. */
    var activity: MainActivity? = null
        private set

    val loaded: Set<String> get() = pages.keys

    init {
        root.setBackgroundColor(Webs.BACKGROUND)
        root.addOnLayoutChangeListener { _, left, _, right, _, oldLeft, _, oldRight, _ ->
            if (right - left != oldRight - oldLeft) root.post { layout() }
        }
        // the bars of the phone and the keyboard take their room from all of it
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val taken = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )

            view.setPadding(taken.left, taken.top, taken.right, taken.bottom)

            WindowInsetsCompat.CONSUMED
        }
    }

    fun attach(next: MainActivity) {
        activity?.takeIf { it !== next }?.let(::detach)
        activity = next
        context.baseContext = next
        (root.parent as? ViewGroup)?.removeView(root)
        next.setContentView(root)
        ViewCompat.requestApplyInsets(root)
        showShell()
        colorBars()
        layout()
    }

    fun detach(old: MainActivity) {
        if (activity !== old) return

        (root.parent as? ViewGroup)?.removeView(root)
        activity = null
        context.baseContext = core.app
    }

    /** Also without a screen: plugins of the app run in there. */
    fun showShell() {
        if (shell == null) shell = webs.createOwn("shell").also { root.addView(it, 0, full()) }
    }

    fun emit(event: String, payload: Any?) {
        shell?.emit("window.__sharkordEmit?.", event, payload)
    }

    fun openMenu(payload: Any?) {
        val known = menu

        // a new one asks for it itself
        if (known != null) {
            known.emit("window.__sharkordEmit?.", "menu", payload)
        } else {
            menu = webs.createOwn("menu").also {
                it.visibility = View.INVISIBLE
                root.addView(it, full())
            }
        }
    }

    fun showMenu() {
        menu?.run {
            bringToFront()
            visibility = View.VISIBLE
        }
    }

    fun closeMenu() {
        menu?.visibility = View.INVISIBLE
        menu?.emit("window.__sharkordEmit?.", "menu", null)
    }

    /** They come anew in the other language. */
    fun dropMenu() {
        menu?.let(::destroy)
        menu = null
    }

    fun addPage(id: String, origin: String, proxy: Proxy?) {
        val rail = pageRail()
        val slot = Slot(context, webs.createPage(id, origin, proxy, rail)).apply { visibility = View.INVISIBLE }

        rails[id] = rail
        pages[id] = slot
        root.addView(slot, full())
        menu?.bringToFront()
        layout()
    }

    fun removePage(id: String) {
        rails.remove(id)
        pages.remove(id)?.let(::destroy)
        layout()
    }

    fun page(id: String): WebView? = pages[id]?.web

    /** The last one was seen last. */
    fun touchPage(id: String) {
        pages.remove(id)?.let { pages[id] = it }
    }

    private fun destroy(web: WebView) {
        root.removeView(web)
        web.destroy()
    }

    private fun destroy(slot: Slot) {
        slot.animate().cancel()
        root.removeView(slot)
        slot.removeView(slot.web)
        slot.web.destroy()
    }

    /** All of them share a process, and it is gone. */
    /** What the pages would load again. Their logins and settings stay. */
    fun clearCache() {
        val any = shell ?: pages.values.firstOrNull()?.web

        any?.clearCache(true)
    }

    fun dropAll() {
        pages.values.forEach(::destroy)
        pages.clear()
        rails.clear()
        dropMenu()
        shell?.let(::destroy)
        shell = null
        seen = null
    }

    private fun full() = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)

    private fun View.indent(left: Int) {
        val place = layoutParams as FrameLayout.LayoutParams

        if (place.leftMargin != left) {
            place.leftMargin = left
            layoutParams = place
        }
    }

    /** The page has a layout for wide screens too, with the channels always there. */
    private fun isWide(): Boolean = (root.width - root.paddingLeft - root.paddingRight) / density >= WIDE

    /** How much of the list of servers a page has to leave free itself, in its own pixels. */
    private fun pageRail() = if (isWide()) 0 else RAIL_WIDTH

    fun layout() {
        val open = core.pageToSee?.takeIf(pages::containsKey)
        val isChat = core.screen == "messages"
        val isWide = isWide()
        val place = open?.let { core.info(it).place }
        val left = when {
            isChat -> if (isWide) rail + (LIST_WIDTH * density).toInt() else 0
            // before the client is in there is nothing in the page that keeps the room free
            isWide || place == "none" -> rail
            else -> 0
        }

        for ((id, slot) in pages) {
            if (rails[id] != pageRail()) {
                rails[id] = pageRail()
                core.send(id, "rail", pageRail())
            }

            if (id == open || slot.visibility != View.VISIBLE) continue

            // back to the list of all the messages, which lies below
            if (id == seen && open == null && isChat && !isWide && isAttached) {
                slot.animate().translationX(root.width.toFloat()).setDuration(SLIDE).setInterpolator(EASE)
                    .withEndAction { if (id != seen) slot.hide() }
            } else slot.hide()
        }

        val slot = open?.let(pages::get)

        if (slot != null) {
            val isNew = seen != open

            if (isNew) slot.animate().cancel()

            slot.gap = if (!isChat && !isWide && place == "list") rail else 0
            slot.indent(left)
            slot.visibility = View.VISIBLE

            if (isNew && isChat && !isWide && isAttached) {
                slot.translationX = root.width.toFloat()
                slot.animate().translationX(0f).setDuration(SLIDE).setInterpolator(EASE).withEndAction(null)
            } else if (isNew) slot.translationX = 0f
        }

        // the keyboard belongs to what was there before
        if (seen != open) hideKeyboard()

        seen = open

        if (menu?.visibility != View.VISIBLE) (slot?.web ?: shell)?.requestFocus()
    }

    private val isAttached: Boolean get() = activity != null && root.isAttachedToWindow

    private fun Slot.hide() {
        animate().cancel()
        translationX = 0f
        visibility = View.INVISIBLE
    }

    fun hideKeyboard() {
        activity?.window?.let { WindowCompat.getInsetsController(it, root).hide(WindowInsetsCompat.Type.ime()) }
    }

    fun setColor(color: Int) {
        root.setBackgroundColor(color)
        colorBars()
    }

    private fun colorBars() {
        val window = activity?.window ?: return
        val color = (root.background as? android.graphics.drawable.ColorDrawable)?.color ?: Color.BLACK
        val isLight = Color.luminance(color) > 0.5

        WindowCompat.getInsetsController(window, root).run {
            isAppearanceLightStatusBars = isLight
            isAppearanceLightNavigationBars = isLight
        }
    }

    /** Asks what is on screen whether it can go back. */
    fun goBack(otherwise: () -> Unit) {
        if (menu?.visibility == View.VISIBLE) {
            core.closeMenu()

            return
        }

        val web = seen?.let(::page) ?: shell ?: return otherwise()

        web.evaluateJavascript("!!window.__sharkordBack?.()") { if (it != "true") otherwise() }
    }

    companion object {
        /** As in rail.jsx and messages/index.jsx of the desktop client. */
        const val RAIL_WIDTH = 72
        const val LIST_WIDTH = 288
        /** From here on the client has its columns side by side. */
        const val WIDE = 768
        private const val SLIDE = 260L
        private val EASE = PathInterpolator(0.2f, 0f, 0f, 1f)
    }
}
