package com.mingming.app.plugins

import android.app.Activity
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.zip.ZipInputStream

class FileSystemBridge(private val activity: Activity) {

    companion object {
        private const val TAG = "FileSystemBridge"
        private const val DB_DIR = "local-databases"
        private const val MAX_DEPTH = 4
        private val DB_EXTENSIONS = setOf(".db", ".sqlite", ".sqlite3", ".bin")
        private val SKIP_DIRS = setOf("media", "media-E", "media-e", "Images", "images", "Image", "image", "Picture", "pictures", "Pictures", "__MACOSX")
    }

    private fun getInternalDir(): File? = activity.filesDir

    private fun getExternalDir(): File? = activity.getExternalFilesDir(null)

    private fun getBaseDir(): File? = getExternalDir()

    private fun getLocalDatabasesDir(): File {
        // External first — matches user-visible path (Android/data/<pkg>/files/local-databases)
        // and Rust hardcoded candidates in get_local_databases_dir().
        val externalBase = getExternalDir()
        if (externalBase != null) {
            val external = File(externalBase, DB_DIR)
            if (external.exists()) return external
        }
        // Backward compat: check old internal location
        val internalBase = getInternalDir()
        if (internalBase != null) {
            val internal = File(internalBase, "MingMing/$DB_DIR")
            if (internal.exists()) return internal
        }
        // Default: create in external so import lands at the expected path
        val fallback = File(externalBase ?: internalBase ?: return File("."), DB_DIR)
        if (!fallback.exists()) fallback.mkdirs()
        return fallback
    }

    @JavascriptInterface
    fun listDatabases(): String {
        try {
            val dbDir = getLocalDatabasesDir()
            if (!dbDir.exists()) return jsonResult("resources" to JSONArray(), "count" to 0)
            val resources = JSONArray()
            val dirs = dbDir.listFiles { f -> f.isDirectory && !SKIP_DIRS.contains(f.name) } ?: emptyArray()
            for (dir in dirs) {
                val resource = scanResourceDir(dir) ?: continue
                resources.put(resource)
            }
            return jsonResult("resources" to resources, "count" to resources.length())
        } catch (e: Exception) {
            Log.e(TAG, "listDatabases failed", e)
            return jsonResult("error" to e.message)
        }
    }

    private fun scanResourceDir(dir: File): JSONObject? {
        val dbFiles = dir.listFiles { f -> f.isFile && DB_EXTENSIONS.contains("." + f.extension.lowercase()) } ?: emptyArray()
        if (dbFiles.isEmpty()) return null
        val resourceId = dir.name
        val allFiles = mutableListOf<String>()
        dir.walk().maxDepth(MAX_DEPTH).forEach { f ->
            if (f.isFile) allFiles.add(f.relativeTo(dir).path.replace("\\", "/"))
        }
        // v0.15: read manifest.json when present so Android discovery carries
        // the same publisher/description/icon/primaryDb data as the desktop
        // Rust path. A broken manifest is ignored here (discovery is lenient);
        // import-time validation is what enforces the schema.
        val manifestObj: JSONObject? = try {
            val mf = File(dir, "manifest.json")
            if (mf.exists()) JSONObject(mf.readText()) else null
        } catch (_: Exception) { null }
        val manifestPrimary = manifestObj?.optString("primaryDb", "")?.trim().orEmpty()
        val primaryDb = if (manifestPrimary.isNotEmpty() && allFiles.contains(manifestPrimary)) {
            File(dir, manifestPrimary)
        } else {
            dbFiles.minByOrNull { it.name } ?: dbFiles[0]
        }
        val metadata = JSONObject()
        val metadataFile = File(dir, "metadata.json")
        if (metadataFile.exists()) {
            try { metadata.put("__raw", metadataFile.readText()) } catch (_: Exception) {}
        }
        val name = manifestObj?.optString("displayName", "")?.takeIf { it.isNotBlank() }
            ?: metadata.optString("name", titleFromId(resourceId))
        val type = manifestObj?.optString("type", "")?.takeIf { it.isNotBlank() }
            ?: guessType(resourceId, allFiles)
        val filesArray = JSONArray()
        for (f in allFiles) filesArray.put(f)
        val resource = JSONObject()
        resource.put("id", resourceId)
        resource.put("resourceId", resourceId)
        resource.put("name", name)
        resource.put("type", type)
        resource.put("category", type)
        // `platform` is content metadata, NOT the adapter key and NOT the host
        // device — "android" used to be written here, which conflated a device
        // fact with a content-platform field. The device marker is
        // `isAndroidFilesystem` below. Mirrors the Rust/JS discovery paths.
        val manifestPlatform = manifestObj?.optString("platform", "")?.takeIf { it.isNotBlank() }
        resource.put("platform", manifestPlatform ?: "other")
        manifestObj?.optString("adapter", "")?.takeIf { it.isNotBlank() }?.let { resource.put("adapter", it) }
        resource.put("storage_path", "/local-databases/$resourceId/")
        resource.put("localFile", primaryDb.name)
        resource.put("primaryDb", primaryDb.name)
        resource.put("files", filesArray)
        resource.put("isAndroidFilesystem", true)
        if (manifestObj != null) resource.put("manifest", manifestObj)
        // Surface the manifest's version when present (buildImportedResource also
        // reads it, but keeping it top-level matches the Rust discovery shape).
        manifestObj?.optString("version", "")?.takeIf { it.isNotBlank() }?.let { resource.put("version", it) }
        return resource
    }

    @JavascriptInterface
    fun readFile(path: String): String {
        try {
            Log.d(TAG, "readFile: path=$path")
            val base = getLocalDatabasesDir()
            val safePath = safeResolve(base, path) ?: return jsonResult("error" to "FILE_NOT_FOUND:$path")
            if (!safePath.exists() || !safePath.isFile) return jsonResult("error" to "FILE_NOT_FOUND:$path")
            val bytes = FileInputStream(safePath).use { it.readBytes() }
            val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
            Log.d(TAG, "readFile: success size=${bytes.size}")
            return jsonResult("data" to base64, "size" to bytes.size)
        } catch (e: Exception) {
            Log.e(TAG, "readFile failed", e)
            return jsonResult("error" to e.message)
        }
    }

    @JavascriptInterface
    fun importZip(dataJson: String, fileName: String?): String {
        try {
            val arr = JSONArray(dataJson)
            val name = fileName?.takeIf { it.isNotBlank() } ?: "import.zip"
            val bytes = ByteArray(arr.length())
            for (i in bytes.indices) bytes[i] = arr.getInt(i).toByte()
            Log.d(TAG, "importZip: size=${bytes.size}")
            val dbDir = getLocalDatabasesDir()
            val cacheDir = activity.cacheDir
            val tempFile = File(cacheDir, "zip_import_${System.currentTimeMillis()}_$name")
            try {
                FileOutputStream(tempFile).use { it.write(bytes) }
                val result = extractZip(tempFile, dbDir)
                return result
            } finally {
                if (tempFile.exists()) tempFile.delete()
            }
        } catch (e: Exception) {
            Log.e(TAG, "importZip failed", e)
            return jsonResult("error" to e.message)
        }
    }

    @JavascriptInterface
    fun copyUriToTemp(uri: String): String {
        // The dialog plugin returns content:// URIs on Android (scoped
        // storage); std::fs cannot read those. Stage ONE streaming copy of
        // the picked document into the app cache and hand the real path to
        // the Rust import command — the ZIP never goes through base64 IPC
        // (ROADMAP §P2c item 6).
        try {
            Log.d(TAG, "copyUriToTemp: uri=$uri")
            val resolver = activity.contentResolver
            val incoming = File(activity.cacheDir, "incoming")
            if (!incoming.exists()) incoming.mkdirs()
            val tempFile = File(incoming, "zip_import_${System.currentTimeMillis()}.zip")
            resolver.openInputStream(android.net.Uri.parse(uri))?.use { input ->
                FileOutputStream(tempFile).use { output -> input.copyTo(output) }
            } ?: run {
                tempFile.delete()
                return jsonResult("error" to "OPEN_URI_FAILED")
            }
            if (tempFile.length() <= 0L) {
                tempFile.delete()
                return jsonResult("error" to "EMPTY_URI_STREAM")
            }
            Log.d(TAG, "copyUriToTemp: success size=${tempFile.length()}")
            return jsonResult("path" to tempFile.absolutePath)
        } catch (e: Exception) {
            Log.e(TAG, "copyUriToTemp failed", e)
            return jsonResult("error" to "URI_COPY_FAILED:${e.message}")
        }
    }

    @JavascriptInterface
    fun deleteTempFile(path: String): String {
        // Only files this bridge staged are deletable — restricted to the
        // app cache dir.
        try {
            val f = File(path)
            val cachePath = activity.cacheDir.canonicalPath
            if (!f.canonicalPath.startsWith(cachePath)) return jsonResult("error" to "NOT_A_TEMP_FILE")
            val deleted = !f.exists() || f.delete()
            return jsonResult("deleted" to deleted)
        } catch (e: Exception) {
            return jsonResult("error" to "DELETE_FAILED:${e.message}")
        }
    }

    @JavascriptInterface
    fun saveToDownloads(filename: String, data: String): String {
        try {
            val bytes = Base64.decode(data, Base64.NO_WRAP)
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                val resolver = activity.contentResolver
                val contentValues = android.content.ContentValues().apply {
                    put(android.provider.MediaStore.Downloads.DISPLAY_NAME, filename)
                    put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/json")
                    put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS)
                }
                val uri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, contentValues)
                    ?: return jsonResult("error" to "Failed to create Downloads entry")
                resolver.openOutputStream(uri)?.use { it.write(bytes) }
                    ?: return jsonResult("error" to "Failed to open output stream")
                return jsonResult("uri" to uri.toString(), "filename" to filename)
            } else {
                @Suppress("DEPRECATION")
                val downloadsDir = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS)
                if (!downloadsDir.exists()) downloadsDir.mkdirs()
                val outFile = File(downloadsDir, filename)
                FileOutputStream(outFile).use { it.write(bytes) }
                return jsonResult("uri" to outFile.absolutePath, "filename" to filename)
            }
        } catch (e: Exception) {
            Log.e(TAG, "saveToDownloads failed", e)
            return jsonResult("error" to e.message)
        }
    }

    @JavascriptInterface
    fun getExternalFilesDir(): String {
        val dir = getBaseDir()
        return jsonResult("path" to (dir?.absolutePath ?: ""))
    }

    private fun extractZip(zipFile: File, destDir: File): String {
        val zipBytes = FileInputStream(zipFile).use { it.readBytes() }
        val zis = ZipInputStream(ByteArrayInputStream(zipBytes))
        val entries = mutableListOf<Pair<String, ByteArray>>()
        var entry = zis.nextEntry
        while (entry != null) {
            if (!entry.isDirectory) {
                val name = entry.name.replace("\\", "/")
                if (!name.contains("__MACOSX")) {
                    entries.add(name to zis.readBytes())
                }
            }
            zis.closeEntry()
            entry = zis.nextEntry
        }
        zis.close()
        if (entries.isEmpty()) return jsonResult("error" to "ZIP file is empty")
        val topFolders = mutableSetOf<String>()
        for ((name, _) in entries) {
            val parts = name.split("/")
            if (parts.size >= 2) topFolders.add(parts[0])
        }
        if (topFolders.size != 1) return jsonResult("error" to "ZIP must contain exactly one top-level folder, found ${topFolders.size}")
        val resourceId = sanitizeResourceId(topFolders.first())
        val targetDir = File(destDir, resourceId)
        if (targetDir.exists()) {
            val backupDir = File(destDir, "${resourceId}_backup_${System.currentTimeMillis()}")
            targetDir.renameTo(backupDir)
            try {
                doExtract(entries, resourceId, targetDir)
                backupDir.deleteRecursively()
            } catch (e: Exception) {
                targetDir.deleteRecursively()
                backupDir.renameTo(targetDir)
                return jsonResult("error" to e.message)
            }
        } else {
            doExtract(entries, resourceId, targetDir)
        }
        val extractedFiles = mutableListOf<String>()
        targetDir.walk().maxDepth(MAX_DEPTH).forEach { f ->
            if (f.isFile) extractedFiles.add(f.relativeTo(targetDir).path.replace("\\", "/"))
        }
        val dbFiles = extractedFiles.filter { DB_EXTENSIONS.contains("." + it.substringAfterLast(".")) }
        val primaryDb = dbFiles.minByOrNull { it.length } ?: extractedFiles.firstOrNull() ?: ""
        val filesArray = JSONArray()
        for (f in extractedFiles) filesArray.put(f)
        return jsonResult(
            "resourceId" to resourceId,
            "type" to guessType(resourceId, extractedFiles),
            "files" to filesArray,
            "primaryDb" to primaryDb
        )
    }

    private fun doExtract(entries: List<Pair<String, ByteArray>>, resourceId: String, targetDir: File) {
        targetDir.mkdirs()
        for ((name, data) in entries) {
            val parts = name.split("/")
            val relPath = parts.drop(1).joinToString("/")
            if (relPath.isBlank()) continue
            val safeRel = sanitizePath(relPath)
            val outFile = safeResolve(targetDir, safeRel) ?: continue
            outFile.parentFile?.mkdirs()
            FileOutputStream(outFile).use { it.write(data) }
        }
    }

    private fun safeResolve(base: File, path: String): File? {
        val clean = path.replace("\\", "/").trimStart('/')
        val resolved = File(base, clean).canonicalFile
        return if (resolved.startsWith(base.canonicalFile)) resolved else null
    }

    private fun sanitizePath(path: String): String {
        return path.replace(File.separatorChar, '/')
            .split("/")
            .filter { it.isNotBlank() && it != "." && it != ".." }
            .joinToString("/")
    }

    private fun sanitizeResourceId(name: String): String {
        return name.lowercase()
            .replace(Regex("[^a-z0-9-]"), "-")
            .replace(Regex("-{2,}"), "-")
            .trim('-')
    }

    private fun guessType(resourceId: String, files: List<String>): String {
        for (f in files) {
            val low = f.lowercase()
            if (low.contains("flashcard") || low.contains("anki")) return "flashcard"
            if (low.contains("library") || low.contains("textbook")) return "library"
            if (low.contains("uptodate")) return "uptodate"
        }
        return "qbank"
    }

    private fun titleFromId(id: String): String {
        return id.split("-").joinToString(" ") { it.replaceFirstChar { c -> c.uppercase() } }
    }

    private fun jsonResult(vararg pairs: Pair<String, Any?>): String {
        val obj = JSONObject()
        for ((k, v) in pairs) {
            when (v) {
                is String -> obj.put(k, v)
                is Int -> obj.put(k, v)
                is Long -> obj.put(k, v)
                is Boolean -> obj.put(k, v)
                is Double -> obj.put(k, v)
                is JSONArray -> obj.put(k, v)
                is JSONObject -> obj.put(k, v)
                null -> obj.put(k, JSONObject.NULL)
                else -> obj.put(k, v.toString())
            }
        }
        return obj.toString()
    }
}
