package st.cla.sharkord

import android.Manifest
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import android.util.Log

/**
 * Keeps the app alive while nobody looks at it: for the messages, and for the microphone
 * during a call. Android only lets the microphone in while the app is on screen, so its kind
 * is taken when the call begins and not when the screen goes dark.
 */
class LinkService : Service() {
    private var lock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        running = this
        show()
        core.startInBackground()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == HANG_UP) core.hangUp()

        show()

        return START_STICKY
    }

    override fun onDestroy() {
        running = null
        lock?.takeIf { it.isHeld }?.release()
        super.onDestroy()
    }

    private fun show() {
        val call = core.callName
        val notice = core.notices.permanent(call, core.connectedCount, core.linkedCount)
        val hasMicrophone = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val kind = (if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0) or
            (if (call != null && hasMicrophone && Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0)

        try {
            startForeground(Notices.PERMANENT, notice, kind)
        } catch (error: Exception) {
            Log.e(Store.TAG, "the service can not go on like this", error)
            runCatching {
                startForeground(Notices.PERMANENT, notice, if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
            }
        }

        if (call != null && lock == null) {
            lock = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sharkord:call")
                .apply { acquire(12 * 60 * 60_000L) }
        } else if (call == null) {
            lock?.takeIf { it.isHeld }?.release()
            lock = null
        }
    }

    companion object {
        const val HANG_UP = "hang-up"
        private var running: LinkService? = null

        /** Starts it, ends it, or has it show what is new. */
        fun update(context: Context, isNeeded: Boolean) {
            val service = running

            when {
                service != null && isNeeded -> service.show()
                service != null -> {
                    service.stopForeground(STOP_FOREGROUND_REMOVE)
                    service.stopSelf()
                    running = null
                }
                isNeeded -> runCatching { context.startForegroundService(Intent(context, LinkService::class.java)) }
                    .onFailure { Log.w(Store.TAG, "Android does not let the service start now: ${it.message}") }
            }
        }
    }
}

class StartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val store = context.core.store

        if (store.startsWithPhone && context.core.needsService) LinkService.update(context, isNeeded = true)
    }
}
