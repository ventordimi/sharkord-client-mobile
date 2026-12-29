package st.cla.sharkord

import android.net.Uri
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * What the webviews can ask for, by the names of `commands.rs` in the desktop client. The two
 * groups are apart: the page of a server gets nothing of what is for the app's own screens.
 */
class Commands(private val core: Core) {
    private var pictureFrom: String? = null
    private var pictureAt = 0L

    private val JSONObject.id: String get() = getString("id")

    suspend fun ofShell(command: String, args: JSONObject): Any? {
        val store = core.store

        when (command) {
            "get_state" -> return core.everything()
            "add_server" -> core.add(args.getString("address"), args.optJSONObject("proxy"))
            "select_server" -> core.select(args.id, opensList = true)
            "move_server" -> store.move(args.id, args.getInt("index")).also { core.publish() }
            "show_server_menu" -> core.openMenu(Core.Menu("server", args.id))
            "set_server_proxy" -> core.setProxy(args.id, args.optJSONObject("proxy"))
            "get_menu" -> return core.menuForScreen()
            "show_menu" -> if (core.menu != null) core.stage.showMenu()
            "close_menu" -> core.closeMenu()
            "choose_in_menu" -> choose(args.getString("action"), args.long("minutes"))
            "set_screen" -> core.showScreen(args.getString("screen"))
            "show_conversation" -> core.showConversation(args.getString("serverId"), args.getLong("userId"))
            "close_conversation" -> core.leaveConversation()
            "show_contact_menu" -> core.openMenu(
                Core.Menu(mapOf("main" to "main-account", "linked" to "account")[args.text("role")] ?: "contact", args.getString("key"))
            )
            "show_chat_menu" -> core.openMenu(Core.Menu("chat", args.getJSONObject("chat")))
            "show_items_menu" -> showItems(null, args.getJSONObject("items"))
            "page_picture" -> copyPicture(SHELL, args.getString("png"))
            "get_plugins" -> return core.plugins.list()
            "get_plugin_catalog" -> return core.plugins.catalog()
            "install_plugin" -> return core.plugins.install(args.id, args.getString("version")).also { publishPlugins() }
            "install_plugin_archive" -> return core.plugins.installUpload(args.body) {
                publishPlugins()
                core.programs.end(it)
            }.also { publishPlugins() }
            "set_plugin_enabled" -> {
                core.plugins.setEnabled(args.id, args.getBoolean("enabled"))
                publishPlugins()
                if (args.getBoolean("enabled")) core.deltaChat.start() else core.programs.end(args.id)
            }
            "remove_plugin" -> {
                core.plugins.setEnabled(args.id, false)
                publishPlugins()
                core.programs.end(args.id)
                core.plugins.remove(args.id)
            }
            "update_settings" -> updateSettings(args.getJSONObject("settings"), args.optBoolean("autoStart"))
            "allow_notifications" -> core.stage.activity?.openNotificationSettings()
            "allow_battery" -> core.stage.activity?.askForBattery()
            "set_bar_color" -> core.stage.setColor(0xff000000.toInt() or (args.getInt("color") and 0xffffff))
            "set_shared" -> share(null, args.getJSONObject("values"), onlyMissing = false)
            "set_theme" -> setTheme(args.getJSONObject("theme"))
            "set_links" -> {
                store.update { it.put("links", Shared.tidyLinks(args.getJSONArray("links"))) }
                core.publish()
            }
            "ask_page" -> return core.ask(args.getString("serverId"), args.getString("kind"), args.optJSONObject("args") ?: JSONObject())
            "get_storage" -> return core.storage.list()
            "clear_storage" -> {
                core.storage.clear(args.list("kinds").strings())

                return core.storage.list()
            }
            "set_picture_limit" -> {
                store.update { it.getJSONObject("settings").put("pictureLimit", args.getLong("limit")) }
                core.scope.launch(Dispatchers.IO) { core.pictures.trim() }
                core.publish()
            }
            "get_app_plugins" -> return core.plugins.enabledInApp()
            "plugin_call" -> return core.deltaChat.onAsked(args.getString("plugin"), args.getString("method"), args.opt("params")).run { core.programs.call(args.getString("plugin"), args.getString("method"), args.opt("params") ?: JSONArray()) }
            "plugin_put_file" -> return core.programs.takePart(
                args.getString("plugin"), args.id, args.getString("name"), args.body, args.text("first") == "1"
            )
            "plugin_drop_file" -> core.programs.dropFile(args.getString("plugin"), args.id)
            "plugin_save_file" -> {
                val file = core.programs.ownFile(args.getString("plugin"), args.getString("path")) ?: throw Exception("no such file")

                val type = Downloads.kindOf(args.getString("name"), Hosts.kindOf(file.name))
                val isAsked = core.downloads.wasAsked()

                // it is on the phone already. what can be seen in the chat is only tapped to have it elsewhere
                if (isAsked || type.substringBefore('/') in listOf("image", "video", "audio")) {
                    core.downloads.save(file, args.getString("name"), type, key = file.path)
                } else {
                    core.downloads.open(file, args.getString("name"))
                }
            }
            "plugin_export_folder" -> return exportFolder().apply { mkdirs() }.path
            "plugin_saved" -> tellSaved(File(args.getString("path")))
            // those of Delta Chat come from DeltaChat.kt, whether its screens run or not
            "transfer_scan" -> return core.transfer.scan(args.getString("code"), args.list("notes"))
            "backup_create" -> return core.transfer.backUp(args.getString("password"), args.list("notes"))
            "backup_put_part" -> core.transfer.takePart(args.body, args.text("first") == "1")
            "backup_restore" -> return core.transfer.restore(args.getString("password"))
            "save_file" -> core.downloads.save(args.body, java.net.URLDecoder.decode(args.getString("name"), "UTF-8"), args.text("type"))
            "plugin_notify" -> if (!core.deltaChat.handles(args.getString("plugin"))) notifyOfPlugin(args)
            "phone_open_chat" -> core.openPluginChat = args.text("chat")
            "plugin_letter" -> if (!core.deltaChat.handles(args.getString("plugin"))) notifyOfPlugin(args.getString("plugin"), args.getJSONObject("letter"))
            "plugin_clear_letter" -> core.notices.clearChat(args.getString("plugin"), args.getString("chat"))
            "plugin_answer_letter" -> core.answer(args.getString("plugin"), args.getLong("id"), null, args.text("error"))
            "plugin_in_call" -> core.setInAppCall(args.getBoolean("active"))
            // a phone has nothing of these
            "show_text_menu", "set_share_settings", "answer_pick", "show_picker" -> {}
            "share_start" -> return null
            else -> throw Exception("there is no $command")
        }

        return null
    }

    suspend fun ofPage(id: String, command: String, args: JSONObject): Any? {
        val info = core.info(id)
        val isOpen = core.openServer == id

        when (command) {
            "page_connected" -> {
                info.mismatch = null
                // a page that was loaded again still has the first ones
                core.send(id, "muted", core.isSilent(id))
                core.send(id, "theme", core.store.theme)
                core.send(id, "plugins", core.plugins.enabled())
                core.publish()
            }
            "page_mismatch" -> {
                info.mismatch = args.getString("mismatch").takeIf { it in listOf("server-outdated", "app-outdated") }
                core.publish()
            }
            "page_unread" -> {
                info.count = args.getJSONObject("unread").optInt("count")
                info.isMentioned = args.getJSONObject("unread").optBoolean("mentioned")
                core.publish()
            }
            "page_connection" -> core.tellConnection(id, args.getString("connection").take(20))
            "page_voice" -> core.tellVoice(id, args.getBoolean("active"))
            "page_place" -> core.tellPlace(id, args.getString("place"))
            "page_session" -> core.tellSession(id, args.getJSONObject("value"))
            "page_shared" -> takeShared(id, args.getJSONObject("values"), isOpen)
            "page_direct_messages" -> core.tellDirectMessages(
                id, Reported.directMessages(args.getJSONObject("value"), if (core.store.server(id)?.has("proxy") == true) core.pictureUrl(id) else null)
            )
            "page_left_conversation" -> core.leftConversation(id)
            "page_answer" -> core.answer(id, args.getLong("id"), args.opt("value"), args.text("error"))
            "page_picture" -> copyPicture(id, args.getString("png"))
            "rail_visible" -> return true
            "open_settings" -> if (isOpen) core.showScreen("settings")
            // on a phone the servers are where the channels are
            "toggle_rail" -> if (isOpen) core.send(id, "open-list", null)
            "notify" -> core.notify(id, letterOf(args))
            "page_read" -> args.long("channelId")?.let { core.notices.clearChat(id, "$it") }
            "show_buttons_menu" -> if (isOpen) showButtons(id, args.list("buttons"))
            "show_items_menu" -> if (isOpen) showItems(id, args.getJSONObject("items"))
            "save_file" -> if (isOpen && core.downloads.mayBegin(id)) {
                core.downloads.save(args.body, args.text("name") ?: "file", args.text("type"))
            }
            "set_hotkeys" -> return JSONArray()
            "close_menu" -> core.closeMenu()
            "show_text_menu", "share_stop" -> {}
            "share_start" -> return null
            else -> throw Exception("there is no $command")
        }

        return null
    }

    fun publishPlugins() {
        core.sendToOthers(null, "plugins", core.plugins.enabled())
        core.stage.emit("app-plugins", core.plugins.enabledInApp())
        core.publish()
    }

    private fun updateSettings(settings: JSONObject, startsWithPhone: Boolean) {
        val store = core.store
        val language = store.settings.text("language")
        val connectedAll = store.connectsAll

        store.update {
            it.put("settings", json(
                "connectAll" to settings.optBoolean("connectAll", true),
                "language" to settings.text("language"),
                "pictureLimit" to store.settings.long("pictureLimit")
            ))
            it.put("startsWithPhone", startsWithPhone)
        }

        if (settings.text("language") != language) {
            core.stage.dropMenu()
            core.notices.makeChannels()
            core.sendToOthers(null, "language", Language.ofPages(settings.text("language")))
        }

        if (store.connectsAll != connectedAll) core.setConnectsAll() else core.publish()
    }

    /** `from` is the page they come from, if any. */
    fun share(from: String?, values: JSONObject, onlyMissing: Boolean) {
        val changed = core.store.update { Shared.merge(it.getJSONObject("shared"), Shared.tidy(values), onlyMissing) }

        if (changed.length() == 0) return

        core.sendToOthers(from, "shared", changed)
        core.publish()
    }

    /** A server in the background only fills in what is missing, and nobody but its own server changes a call. */
    private fun takeShared(id: String, values: JSONObject, isOpen: Boolean) {
        val isOtherInVoice = core.stage.loaded.any { it != id && core.info(it).inVoice }

        if (!isOpen || isOtherInVoice) Shared.leaveDevices(values)

        share(id, values, onlyMissing = !isOpen)
    }

    fun setTheme(theme: JSONObject) {
        val tidy = json(
            "colors" to theme.text("colors").orEmpty(),
            "motion" to theme.text("motion").orEmpty(),
            "animatesPopups" to theme.optBoolean("animatesPopups")
        )

        if (core.store.theme.toString() == tidy.toString()) return

        core.store.update { it.put("theme", tidy) }
        core.sendToOthers(null, "theme", tidy)
    }

    // menus

    private fun showItems(source: String?, items: JSONObject) {
        val actions = items.list("actions").strings()
        val url = items.text("url").orEmpty()
        val text = items.text("text").orEmpty()

        if (actions.isEmpty() || url.length > 8 * 1024 || text.length > 256 * 1024) return

        core.openMenu(Core.Menu("items", json("actions" to actions.toJson()), source, text, url))
    }

    /** The page keeps the buttons and is told which one was chosen. */
    private fun showButtons(source: String, buttons: JSONArray) {
        val shown = buttons.objects().take(12).map {
            json("label" to it.text("label").orEmpty().take(80), "icon" to it.text("icon")?.take(40))
        }

        if (shown.isNotEmpty()) core.openMenu(Core.Menu("buttons", shown.toJson(), source))
    }

    private suspend fun choose(action: String, minutes: Long?) {
        val menu = core.menu ?: return

        core.closeMenu()

        when (menu.kind) {
            "server" -> chooseForServer(menu.id as String, action, minutes)
            "buttons" -> action.toIntOrNull()?.let { index -> menu.source?.let { core.send(it, "press-button", index) } }
            "chat" -> {
                val chat = menu.id as JSONObject

                if (action in chat.list("actions").strings()) {
                    core.stage.emit("contact-action", json("key" to chat.text("key"), "action" to action, "minutes" to minutes))
                }
            }
            "items" -> if (action in (menu.id as JSONObject).list("actions").strings()) chooseItem(menu, action)
            else -> if (action in listOf("link", "unlink", "make-main")) {
                core.stage.emit("contact-action", json("key" to menu.id, "action" to action))
            }
        }
    }

    private suspend fun chooseForServer(id: String, action: String, minutes: Long?) {
        when (action) {
            "reload" -> core.reload(id)
            "connection" -> {
                core.leaveConversation()
                core.store.selectedId = id
                core.showScreen("connection")
            }
            "mute" -> core.setMuted(id, json("until" to minutes?.let { System.currentTimeMillis() + it * 60_000 }))
            "unmute" -> core.setMuted(id, null)
            "remove" -> core.remove(id)
        }
    }

    private fun chooseItem(menu: Core.Menu, action: String) {
        when (action) {
            "copy-text", "copy-name" -> core.downloads.copyText(menu.text)
            "save-text" -> core.stage.emit("save-text", menu.text)
            "copy-link" -> core.downloads.copyText(menu.url)
            "open-link" -> core.openInBrowser(Uri.parse(menu.url))
            // whoever put the menu together does it, and has the file or the way to it
            else -> {
                if (action == "download") core.downloads.ask()
                if (action == "copy-picture") {
                    pictureFrom = menu.source ?: SHELL
                    pictureAt = System.currentTimeMillis()
                }

                if (menu.source != null) core.send(menu.source, "menu-action", action) else core.stage.emit("menu-action", action)
            }
        }
    }

    /** A page reaches the clipboard only after that was picked in the menu. */
    private suspend fun copyPicture(from: String, png: String) {
        check(pictureFrom == from && System.currentTimeMillis() - pictureAt < 30_000) { "nobody asked for a picture" }

        pictureFrom = null
        core.downloads.copyPicture(Base64.decode(png, Base64.DEFAULT))
    }

    // plugins

    private fun exportFolder() = File(core.app.cacheDir, "export")

    /** A program can not write where the user finds it, so that is done for it. */
    private suspend fun tellSaved(file: File) {
        if (file.canonicalPath.startsWith(exportFolder().canonicalPath + "/") && file.isFile) {
            core.downloads.save(file, file.name, null)
            file.delete()
        }
    }

    /** What the client says, and who it is from if the page could tell. */
    private fun letterOf(args: JSONObject): Letter {
        val target = args.optJSONObject("target")
        val sender = args.optJSONObject("sender")
        val title = args.text("title").orEmpty()
        val isDirect = target?.optBoolean("isDm") == true

        return Letter(
            chat = target?.long("channelId")?.toString(),
            place = args.text("channel")?.takeIf { sender != null && !isDirect }?.let { "#$it" },
            sender = sender?.text("name") ?: title,
            senderId = sender?.long("id")?.toString() ?: title,
            picture = sender?.text("picture"),
            text = args.text("body").orEmpty(),
            target = target,
            hasButtons = target?.long("channelId") != null
        )
    }

    /** As every plugin can, with a title and a text. */
    private fun notifyOfPlugin(args: JSONObject) {
        val title = args.text("title").orEmpty()
        val target = args.opt("target") as? JSONObject

        core.notices.message(
            args.getString("plugin"), null,
            Letter(target?.long("userId")?.toString(), null, title, title, null, args.text("body").orEmpty(), target, hasButtons = false),
            isOfPlugin = true
        )
    }

    /** For one that knows of phones, see ui/src/notices.js. */
    private fun notifyOfPlugin(plugin: String, letter: JSONObject) = core.notices.message(
        plugin, letter.text("account"),
        Letter(
            chat = letter.getString("chat"),
            place = letter.text("group"),
            sender = letter.text("sender").orEmpty(),
            senderId = letter.text("senderId").orEmpty(),
            picture = letter.text("picture"),
            text = letter.text("text").orEmpty(),
            target = letter.optJSONObject("target"),
            hasButtons = true
        ),
        letter.text("groupPicture"), isOfPlugin = true
    )

    private companion object {
        const val SHELL = "shell"
    }
}
