package st.cla.sharkord

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.BroadcastReceiver
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.net.Uri
import android.os.Build
import android.util.Log
import android.util.LruCache
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.LocusIdCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

/** A message as its notification needs it. */
class Letter(
    /** Within the server or the plugin, those of one chat are shown together. */
    val chat: String?,
    /** The channel or the group, null between two people. */
    val place: String?,
    val sender: String,
    val senderId: String,
    val picture: String?,
    val text: String,
    /** Comes back with a tap. */
    val target: JSONObject?,
    /** It can be answered and marked as read. */
    val hasButtons: Boolean
)

/**
 * Notifications, in the way of Delta Chat for Android: one for each chat with its last messages
 * and the pictures of who wrote them, to answer and to mark as read without opening the app. Those
 * of a server lie together, and a burst of messages makes one sound.
 */
class Notices(
    private val app: Context,
    private val scope: CoroutineScope,
    private val loadPicture: suspend (from: String, address: String) -> ByteArray?,
    private val isRussian: () -> Boolean
) {
    private class Shown(
        val from: String,
        val server: String?,
        val isOfPlugin: Boolean,
        var letter: Letter,
        var chatPicture: Bitmap,
        val messages: ArrayDeque<NotificationCompat.MessagingStyle.Message> = ArrayDeque()
    )

    private val manager = app.getSystemService(NotificationManager::class.java)
    private val shown = ArrayList<Pair<String, Long>>()
    /** By the tag of the notification. */
    private val chats = HashMap<String, Shown>()
    /** Those being answered, which also reads the chat. They go a moment later. */
    private val answered = HashSet<String>()
    private val pictures = LruCache<String, Bitmap>(60)
    /** One after the other, or a picture that takes long would turn the order around. */
    private val order = Mutex()
    private var lastSoundAt = 0L
    private var lastId = 100

    fun say(russian: String, english: String) = if (isRussian()) russian else english

    val isAllowed: Boolean get() = manager.areNotificationsEnabled()

    init {
        makeChannels()
    }

    fun makeChannels() {
        manager.createNotificationChannels(
            listOf(
                NotificationChannel(MESSAGES, say("Сообщения", "Messages"), NotificationManager.IMPORTANCE_HIGH),
                NotificationChannel(FILES, say("Файлы", "Files"), NotificationManager.IMPORTANCE_LOW),
                NotificationChannel(CALL, say("Звонок", "Call"), NotificationManager.IMPORTANCE_LOW),
                NotificationChannel(LINK, say("Связь с серверами", "Connection to the servers"), NotificationManager.IMPORTANCE_MIN)
                    .apply { setShowBadge(false) }
            )
        )
    }

    fun mayAsk() = Build.VERSION.SDK_INT >= 33 &&
        app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

    private fun intent(id: Int, extras: Map<String, String>): PendingIntent = PendingIntent.getActivity(
        app,
        id,
        Intent(app, MainActivity::class.java)
            .setAction("open-$id")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .apply { extras.forEach(::putExtra) },
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    private fun builder(channel: String) = NotificationCompat.Builder(app, channel).setSmallIcon(R.drawable.ic_notify).setColor(COLOR)

    /** A server can not flood the phone, ten in ten seconds are enough. */
    private fun mayShow(from: String): Boolean {
        val now = System.currentTimeMillis()

        shown.removeAll { now - it.second > 10_000 }

        if (shown.count { it.first == from } >= 10) return false

        shown.add(from to now)

        return true
    }

    /** `from` is a server or a plugin, `server` the name to tell it by. */
    fun message(from: String, server: String?, letter: Letter, chatPicture: String? = null, isOfPlugin: Boolean = false) {
        if (!mayShow(from)) return

        scope.launch {
            order.withLock {
                val face = letter.picture?.let { picture(from, it) } ?: initial(letter.sender)
                val large = if (letter.place == null) face else {
                    chatPicture?.let { picture(from, it) } ?: initial(letter.place.removePrefix("#"))
                }

                lastId += 1
                add("$from/${letter.chat ?: lastId}", face, Shown(from, server, isOfPlugin, letter, large))
            }
        }
    }

    private suspend fun picture(from: String, address: String): Bitmap? {
        // the part behind it changes with every login
        val key = "$from ${address.substringBefore('?')}"

        pictures[key]?.let { return it }

        val made = withTimeoutOrNull(PICTURE_PATIENCE) {
            runCatching { loadPicture(from, address)?.let { withContext(Dispatchers.Default) { round(it) } } }.getOrNull()
        }

        return made?.also { pictures.put(key, it) }
    }

    /** Small and round. */
    private fun round(bytes: ByteArray): Bitmap? {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }

        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)

        val side = minOf(size.outWidth, size.outHeight)

        if (side <= 0) return null

        val options = BitmapFactory.Options().apply { inSampleSize = Integer.highestOneBit(maxOf(1, side / PICTURE)) }
        val whole = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
        val result = Bitmap.createBitmap(PICTURE, PICTURE, Bitmap.Config.ARGB_8888)
        val scale = PICTURE.toFloat() / minOf(whole.width, whole.height)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
            shader = BitmapShader(whole, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                setLocalMatrix(Matrix().apply {
                    setScale(scale, scale)
                    postTranslate((PICTURE - whole.width * scale) / 2, (PICTURE - whole.height * scale) / 2)
                })
            }
        }

        Canvas(result).drawCircle(PICTURE / 2f, PICTURE / 2f, PICTURE / 2f, paint)

        return result
    }

    /** For those without a picture. The same name always has the same colour. */
    private fun initial(name: String): Bitmap {
        val result = Bitmap.createBitmap(PICTURE, PICTURE, Bitmap.Config.ARGB_8888)
        val center = PICTURE / 2f
        val canvas = Canvas(result)
        val first = name.trim().let { if (it.isEmpty()) "?" else it.substring(0, it.offsetByCodePoints(0, 1)) }.uppercase()
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.HSVToColor(floatArrayOf(Math.floorMod(name.hashCode(), 360).toFloat(), 0.55f, 0.65f))
        }

        canvas.drawCircle(center, center, center, paint)
        paint.color = Color.WHITE
        paint.textSize = PICTURE * 0.5f
        paint.textAlign = Paint.Align.CENTER
        canvas.drawText(first, center, center - (paint.ascent() + paint.descent()) / 2, paint)

        return result
    }

    private fun add(tag: String, face: Bitmap, next: Shown) {
        val letter = next.letter
        val from = next.from
        val chat = chats.getOrPut(tag) { next }
        val person = Person.Builder()
            .setName(letter.sender.take(120).ifBlank { "?" })
            .setKey("$from-${letter.senderId}")
            .setIcon(IconCompat.createWithBitmap(face))
            .build()
        val text = letter.text.take(2000).ifEmpty { say("Вложение", "An attachment") }
        val now = System.currentTimeMillis()
        val isLoud = now - lastSoundAt > SOUND_PAUSE

        if (isLoud) lastSoundAt = now

        chat.letter = letter
        chat.chatPicture = next.chatPicture
        chat.messages.addLast(NotificationCompat.MessagingStyle.Message(text, now, person))
        while (chat.messages.size > MAX_MESSAGES) chat.messages.removeFirst()

        show(tag, chat, isLoud)
    }

    private fun show(tag: String, chat: Shown, isLoud: Boolean) {
        val letter = chat.letter
        val style = NotificationCompat.MessagingStyle(Person.Builder().setName(say("Вы", "You")).build())
            .setConversationTitle(letter.place?.take(120))
            .setGroupConversation(letter.place != null)
        val last = chat.messages.last()
        val target = buildMap {
            put(if (chat.isOfPlugin) "plugin" else "server", chat.from)
            letter.target?.let { put("target", it.toString()) }
        }

        chat.messages.forEach(style::addMessage)

        val builder = builder(MESSAGES)
            .setContentTitle((letter.place ?: letter.sender).take(120))
            .setContentText(last.text)
            .setSubText(chat.server?.take(60))
            .setStyle(style)
            .setLargeIcon(chat.chatPicture)
            .setNumber(chat.messages.size)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(!isLoud)
            .setSilent(!isLoud)
            .setAutoCancel(true)
            .setGroup(chat.from)
            .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
            .setContentIntent(intent(tag.hashCode(), target))
            .setDeleteIntent(button(NoticeReceiver.GONE, tag, chat, PendingIntent.FLAG_IMMUTABLE))

        if (letter.hasButtons) {
            val label = say("Ответить", "Reply")

            builder
                .addAction(
                    // Android writes the answer into the intent
                    NotificationCompat.Action.Builder(
                        0, label,
                        button(NoticeReceiver.REPLY, tag, chat, if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    )
                        .addRemoteInput(RemoteInput.Builder(NoticeReceiver.TEXT).setLabel(label).build())
                        .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
                        .setShowsUserInterface(false)
                        .setAllowGeneratedReplies(true)
                        .build()
                )
                .addAction(
                    NotificationCompat.Action.Builder(
                        0, say("Прочитано", "Mark as read"), button(NoticeReceiver.READ, tag, chat, PendingIntent.FLAG_IMMUTABLE)
                    )
                        .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ)
                        .setShowsUserInterface(false)
                        .build()
                )
        }

        if (letter.chat != null) shortcut(tag, chat, target)?.let(builder::setShortcutInfo)

        manager.notify(tag, MESSAGE, builder.build())
        // what the others are gathered under
        manager.notify(
            chat.from,
            SUMMARY,
            builder(MESSAGES)
                .setContentTitle(chat.server ?: "Sharkord")
                .setSubText(chat.server?.take(60))
                .setGroup(chat.from)
                .setGroupSummary(true)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                .setSilent(true)
                .setAutoCancel(true)
                .setContentIntent(intent(chat.from.hashCode(), target - "target"))
                .build()
        )
    }

    /**
     * With one Android takes it for a conversation, and shows the person instead of the app.
     * It is also in the menu of the app's icon then.
     */
    private fun shortcut(tag: String, chat: Shown, target: Map<String, String>): ShortcutInfoCompat? = runCatching {
        val letter = chat.letter
        val name = (letter.place ?: letter.sender).take(60).ifBlank { "?" }
        val info = ShortcutInfoCompat.Builder(app, tag)
            .setShortLabel(name)
            .setLongLived(true)
            .setLocusId(LocusIdCompat(tag))
            .setIcon(IconCompat.createWithBitmap(chat.chatPicture))
            .setIntent(
                Intent(app, MainActivity::class.java).setAction(Intent.ACTION_VIEW).apply {
                    target.forEach { (key, value) -> putExtra(key, value) }
                }
            )
            .apply { if (letter.place == null) chat.messages.lastOrNull { it.person?.key?.startsWith(chat.from) == true }?.person?.let(::setPerson) }
            .build()

        info.takeIf { ShortcutManagerCompat.pushDynamicShortcut(app, it) }
    }.getOrNull()

    /** Of a server that was taken out. */
    fun forget(from: String) {
        clear(from)

        val gone = ShortcutManagerCompat.getDynamicShortcuts(app).map { it.id }.filter { it.startsWith("$from/") }

        if (gone.isNotEmpty()) ShortcutManagerCompat.removeLongLivedShortcuts(app, gone)
    }

    private fun button(action: String, tag: String, chat: Shown, flags: Int): PendingIntent {
        val notice = json("tag" to tag, "from" to chat.from, "target" to chat.letter.target)

        return PendingIntent.getBroadcast(
            app,
            tag.hashCode(),
            Intent(app, NoticeReceiver::class.java).setAction(action).putExtra(NoticeReceiver.NOTICE, notice.toString()),
            PendingIntent.FLAG_UPDATE_CURRENT or flags
        )
    }

    /** Among the messages, everything else is easily missed and Android shows the answer as if it was sent. */
    private fun tellUnsent(tag: String, text: String) {
        // the app may have ended since, then there is nothing to show it with
        val chat = chats[tag] ?: return drop(tag)
        val app = Person.Builder().setName("Sharkord").setKey("sharkord").setImportant(true).build()
        val warning = "⚠ ${say("Не отправлено", "Not sent")}: $text"

        chat.messages.addLast(NotificationCompat.MessagingStyle.Message(warning, System.currentTimeMillis(), app))
        show(tag, chat, isLoud = true)
    }

    /** Does what a button asks for, which throws when it can not be done, and takes the notification away. */
    suspend fun answering(tag: String, text: String?, answer: suspend () -> Unit) {
        answered.add(tag)

        try {
            val sent = text?.let { showSent(tag, it) }

            answer()

            if (sent != null) takeSentAway(tag, sent) else drop(tag)
        } catch (error: Exception) {
            Log.w(Store.TAG, "could not answer: ${error.message}")

            if (text != null) tellUnsent(tag, text) else drop(tag)
        } finally {
            answered.remove(tag)
        }
    }

    private class Sent(val message: NotificationCompat.MessagingStyle.Message, val at: Long)

    /**
     * Android waits for one that was answered to be shown anew. When it is only taken away
     * instead it stays until the user swipes it off. So it is shown at once, with the answer.
     */
    private fun showSent(tag: String, text: String): Sent? {
        val chat = chats[tag] ?: return null
        val own = NotificationCompat.MessagingStyle.Message(text, System.currentTimeMillis(), null as Person?)

        chat.messages.addLast(own)
        show(tag, chat, isLoud = false)

        return Sent(own, System.currentTimeMillis())
    }

    private suspend fun takeSentAway(tag: String, sent: Sent) {
        delay(maxOf(300, sent.at + ANSWER_STAYS - System.currentTimeMillis()))

        // unless something new came in
        if (chats[tag]?.messages?.lastOrNull() === sent.message) drop(tag)
    }

    fun drop(tag: String) {
        val from = chats.remove(tag)?.from ?: tag.substringBefore('/')

        manager.cancel(tag, MESSAGE)

        val others = manager.activeNotifications.any { it.id == MESSAGE && it.tag != tag && it.tag?.startsWith("$from/") == true }

        if (!others && chats.values.none { it.from == from }) manager.cancel(from, SUMMARY)
    }

    /** What was read elsewhere. */
    fun clearChat(from: String, chat: String) = clearAll { it == "$from/$chat" }

    /** Whoever opens a server has seen what there was. */
    fun clear(from: String) = clearAll { it.startsWith("$from/") }

    private fun clearAll(isMeant: (tag: String) -> Boolean) {
        // one that waits for its picture is over as well
        scope.launch {
            order.withLock {
                val active = manager.activeNotifications.filter { it.id == MESSAGE }.mapNotNull { it.tag }

                (chats.keys + active).toSet().filter { isMeant(it) && it !in answered }.forEach(::drop)
            }
        }
    }

    fun nextFile(): Int {
        lastId += 1

        return lastId
    }

    fun loading(number: Int, name: String, done: Long, all: Long) = manager.notify(
        "file",
        number,
        builder(FILES)
            .setContentTitle(say("Скачивается", "Downloading"))
            .setContentText(name)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setProgress(100, if (all > 0) (done * 100 / all).toInt() else 0, all <= 0)
            .build()
    )

    /** `isKept`: by the app itself, and not in the folder for downloads. */
    fun file(name: String, uri: Uri?, type: String, number: Int = nextFile(), isKept: Boolean = false) {
        val title = when {
            uri == null -> say("Файл не скачался", "The download failed")
            isKept -> say("Файл скачан, нажмите, чтобы открыть", "Downloaded, tap to open it")
            else -> say("Файл сохранён", "The file was saved")
        }
        val builder = builder(FILES).setContentTitle(title).setContentText(name).setAutoCancel(true)

        if (uri != null) {
            builder.setContentIntent(
                PendingIntent.getActivity(app, number, Downloads.viewer(uri, type), PendingIntent.FLAG_IMMUTABLE)
            )
        }

        manager.notify("file", number, builder.build())
    }

    /** The one the service needs. `call` is the name of the server or the person there is a call with. */
    fun permanent(call: String?, connected: Int, all: Int): Notification {
        val builder = builder(if (call != null) CALL else LINK)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setContentIntent(intent(1, emptyMap()))

        if (call != null) {
            val end = PendingIntent.getService(
                app,
                2,
                Intent(app, LinkService::class.java).setAction(LinkService.HANG_UP),
                PendingIntent.FLAG_IMMUTABLE
            )

            return builder
                .setContentTitle(say("Идёт звонок", "In a call"))
                .setContentText(call)
                .setCategory(Notification.CATEGORY_CALL)
                .addAction(0, say("Завершить", "Hang up"), end)
                .build()
        }

        return builder
            .setContentTitle("Sharkord")
            .setContentText(
                if (all == 0) say("Готов к сообщениям", "Ready for messages")
                else say("На связи: $connected из $all", "Connected: $connected of $all")
            )
            .build()
    }

    companion object {
        const val PERMANENT = 1
        private const val MESSAGE = 2
        private const val SUMMARY = 3
        private const val MAX_MESSAGES = 12
        private const val PICTURE = 128
        private const val PICTURE_PATIENCE = 3_000L
        private const val ANSWER_STAYS = 3_000L
        private const val SOUND_PAUSE = 2_000L
        /** Behind the white shark, on the systems that colour it. */
        private const val COLOR = 0xff3b82f6.toInt()
        private const val MESSAGES = "messages"
        private const val FILES = "files"
        private const val CALL = "call"
        private const val LINK = "link"
    }
}

/** The buttons of a notification, and that it was swiped away. */
class NoticeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val notice = intent.getStringExtra(NOTICE)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return
        val tag = notice.getString("tag")
        val core = context.core

        if (intent.action == GONE) return core.notices.drop(tag)

        val text = if (intent.action == REPLY) {
            RemoteInput.getResultsFromIntent(intent)?.getCharSequence(TEXT)?.toString()?.trim()?.ifEmpty { null } ?: return
        } else null

        // Android may have ended the app since
        core.startInBackground()
        core.scope.launch { core.notices.answering(tag, text) { core.answerNotice(notice, text) } }
    }

    companion object {
        const val REPLY = "reply"
        const val READ = "read"
        const val GONE = "gone"
        const val NOTICE = "notice"
        const val TEXT = "text"
    }
}
