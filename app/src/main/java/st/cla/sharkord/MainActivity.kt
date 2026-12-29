package st.cla.sharkord

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.provider.Settings
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import org.json.JSONObject
import java.io.File

/** Shows the stage, and asks the user what only Android can ask. */
class MainActivity : ComponentActivity() {
    private var onFiles: ValueCallback<Array<Uri>>? = null
    private var photo: Uri? = null
    private val onDevices = ArrayList<() -> Unit>()

    private val files = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val data = result.data
        val clip = data?.clipData
        val found = when {
            result.resultCode != RESULT_OK -> emptyList()
            clip != null -> (0 until clip.itemCount).map { clip.getItemAt(it).uri }
            data?.data != null -> listOf(data.data!!)
            else -> listOfNotNull(photo)
        }

        onFiles?.onReceiveValue(found.toTypedArray())
        onFiles = null
        photo = null
    }

    private val devices = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        onDevices.toList().also { onDevices.clear() }.forEach { it() }
    }

    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { core.publish() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false

        core.stage.attach(this)
        onBackPressedDispatcher.addCallback(this) { core.stage.goBack { moveTaskToBack(true) } }

        // not again when Android brings the activity back
        if (savedInstanceState == null) take(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    override fun onStart() {
        super.onStart()
        core.setForeground(true)
    }

    override fun onResume() {
        super.onResume()
        // the settings of the phone may have changed
        core.publish()
    }

    override fun onStop() {
        core.setForeground(false)
        super.onStop()
    }

    override fun onDestroy() {
        onFiles?.onReceiveValue(null)
        core.stage.detach(this)
        super.onDestroy()
    }

    private fun take(intent: Intent) {
        intent.data?.takeIf { it.scheme == "sharkord" }?.let { link ->
            Address.fromLink(link.toString())?.let(core::suggest)

            return
        }

        // these come from the app's own notifications. an intent of another app could name them too,
        // all it can do with that is to open a chat
        val target = intent.getStringExtra("target")?.let { runCatching { JSONObject(it) }.getOrNull() }

        intent.getStringExtra("server")?.let { core.openMessage(it, target) }
        intent.getStringExtra("plugin")?.let { core.openPluginMessage(it, target) }
    }

    fun chooseFiles(params: WebChromeClient.FileChooserParams, done: ValueCallback<Array<Uri>>) {
        onFiles?.onReceiveValue(null)
        onFiles = done

        val types = params.acceptTypes.flatMap { it.split(',') }.map(String::trim).filter { '/' in it }
        val pick = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).apply {
            type = types.singleOrNull() ?: "*/*"
            if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        }
        val takesPictures = types.isEmpty() || types.any { it.startsWith("image/") || it == "*/*" }
        // Android lets an app that may use the camera take pictures only once it is allowed to
        val camera = if (takesPictures && hasCamera(this)) takePicture() else null
        val chooser = Intent.createChooser(pick, null).apply {
            if (camera != null) putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
        }

        runCatching { files.launch(chooser) }.onFailure {
            onFiles = null
            done.onReceiveValue(null)
        }
    }

    private fun takePicture(): Intent {
        val folder = File(cacheDir, "camera").apply { mkdirs() }

        folder.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 24 * 60 * 60_000L }?.forEach(File::delete)

        val uri = Downloads.share(this, File(folder, "photo-${System.currentTimeMillis()}.jpg"))

        photo = uri

        return Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    fun askForDevices(wantsCamera: Boolean, done: (hasAudio: Boolean, hasVideo: Boolean) -> Unit) {
        val wanted = buildList {
            add(if (wantsCamera) Manifest.permission.CAMERA else Manifest.permission.RECORD_AUDIO)
            // a headset is a device nearby
            if (!wantsCamera && Build.VERSION.SDK_INT >= 31) add(Manifest.permission.BLUETOOTH_CONNECT)
        }.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        val answer = { done(hasMicrophone(this), hasCamera(this)) }

        if (wanted.isEmpty()) {
            answer()

            return
        }

        onDevices.add(answer)
        if (onDevices.size == 1) devices.launch(wanted.toTypedArray())
    }

    @SuppressLint("InlinedApi")
    fun askToNotify() {
        if (core.notices.mayAsk()) notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    fun openNotificationSettings() {
        if (core.notices.mayAsk() && shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            askToNotify()

            return
        }

        startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
    }

    @SuppressLint("BatteryLife")
    fun askForBattery() {
        val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))

        runCatching { startActivity(ask) }
            .onFailure { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
    }

    companion object {
        private fun has(context: Context, name: String) = context.checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED

        fun hasMicrophone(context: Context) = has(context, Manifest.permission.RECORD_AUDIO)
        fun hasCamera(context: Context) = has(context, Manifest.permission.CAMERA)
    }
}
