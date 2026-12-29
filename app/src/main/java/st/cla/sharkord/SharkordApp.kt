package st.cla.sharkord

import android.app.Application
import android.content.Context

class SharkordApp : Application() {
    /** Everything the app knows. It outlives the screen: a call and the connections go on. */
    val core by lazy { Core(this) }
}

val Context.core: Core get() = (applicationContext as SharkordApp).core
