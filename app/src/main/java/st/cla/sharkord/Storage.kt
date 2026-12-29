package st.cla.sharkord

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File

/** How much room the app takes on the phone and for what, and clearing what it can get again. */
class Storage(private val core: Core) {
    private val app = core.app

    private fun size(file: File) = file.walkBottomUp().filter { it.isFile }.sumOf { it.length() }

    /** Of the webviews, without what the pages save for good. */
    private val webCaches: List<File>
        get() = listOf(File(app.cacheDir, "WebView"), File(app.cacheDir, "org.chromium.android_webview")) +
            File(app.dataDir, "app_webview").walkTopDown().maxDepth(4)
                .filter { it.isDirectory && it.name in listOf("Cache", "Code Cache", "GPUCache", "DawnCache", "CacheStorage") }

    private val otherCaches: List<File>
        get() = app.cacheDir.listFiles().orEmpty().filter { file -> webCaches.none { it == file } }

    suspend fun list(): JSONArray = withContext(Dispatchers.IO) {
        val web = webCaches.filterNot { inner -> webCaches.any { it != inner && inner.path.startsWith("${it.path}/") } }.sumOf(::size)

        listOf(
            json("kind" to "pictures", "size" to core.pictures.chatsSize, "mayClear" to true),
            json("kind" to "files", "size" to core.downloads.size, "mayClear" to true),
            json("kind" to "pages", "size" to web, "mayClear" to true),
            json("kind" to "temporary", "size" to otherCaches.sumOf(::size), "mayClear" to true),
            json("kind" to "people", "size" to core.pictures.peopleSize, "mayClear" to false)
        ).toJson()
    }

    suspend fun clear(kinds: List<String>) {
        // the webviews hold on to theirs, so they have to do it themselves
        if ("pages" in kinds) core.stage.clearCache()

        withContext(Dispatchers.IO) {
            if ("pictures" in kinds) core.pictures.clearChats()
            if ("files" in kinds) core.downloads.clear()
            if ("temporary" in kinds) otherCaches.forEach { it.deleteRecursively() }
        }
    }
}
