package com.mingming.app.plugins

import android.app.Activity
import android.util.Base64
import android.util.Log
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.zip.ZipInputStream

@TauriPlugin
class FileSystemPlugin(private val activity: Activity) : Plugin(activity) {

    companion object {
        private const val TAG = "FileSystemPlugin"
        private const val DB_DIR = "local-databases"
        private const val MAX_DEPTH = 4
        private val DB_EXTENSIONS = setOf(".db", ".sqlite", ".sqlite3", ".bin")
        private val SKIP_DIRS = setOf("media", "media-E", "media-e", "Images", "images", "Image", "image", "Picture", "pictures", "Pictures", "__MACOSX")
    }

    private fun getBaseDir(): File? {
        return activity.getExternalFilesDir(null)
    }

    private fun getLocalDatabasesDir(): File? {
        val base = getBaseDir() ?: return null
        val dir = File(base, DB_DIR)
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    @Command
    fun list_databases(invoke: Invoke) {
        try {
            val baseDir = getBaseDir()
            Log.d(TAG, "list_databases: baseDir=$baseDir")
            val dbDir = getLocalDatabasesDir()
            if (dbDir == null) {
                Log.w(TAG, "list_databases: getLocalDatabasesDir() returned null")
                invoke.resolve(JSObject().apply { put("resources", JSArray()); put("count", 0) })
                return
            }
            Log.d(TAG, "list_databases: dbDir=$dbDir exists=${dbDir.exists()}")
            if (!dbDir.exists()) {
                invoke.resolve(JSObject().apply { put("resources", JSArray()); put("count", 0) })
                return
            }
            val resources = JSArray()
            val dirs = dbDir.listFiles { f -> f.isDirectory && !SKIP_DIRS.contains(f.name) } ?: emptyArray()
            Log.d(TAG, "list_databases: found ${dirs.size} resource dirs")
            for (dir in dirs) {
                val resource = scanResourceDir(dir)
                if (resource != null) {
                    Log.d(TAG, "list_databases: found resource ${dir.name}")
                    resources.put(resource)
                }
            }
            val result = JSObject()
            result.put("resources", resources)
            result.put("count", resources.length())
            invoke.resolve(result)
        } catch (e: Exception) {
            Log.e(TAG, "list_databases failed", e)
            invoke.reject("list_databases failed: ${e.message}")
        }
    }

    private fun scanResourceDir(dir: File): JSObject? {
        val dbFiles = dir.listFiles { f -> f.isFile && DB_EXTENSIONS.contains(f.extension.lowercase().let { ".$it" }) } ?: emptyArray()
        if (dbFiles.isEmpty()) return null
        val primaryDb = dbFiles.minByOrNull { it.name } ?: dbFiles[0]
        val resourceId = dir.name
        val allFiles = mutableListOf<String>()
        dir.walk().maxDepth(MAX_DEPTH).forEach { f ->
            if (f.isFile) {
                val rel = f.relativeTo(dir).path.replace("\\", "/")
                allFiles.add(rel)
            }
        }
        val metadata = JSObject()
        val metadataFile = File(dir, "metadata.json")
        if (metadataFile.exists()) {
            try {
                val text = metadataFile.readText()
                val meta = JSObject(text)
                for (key in meta.keys()) {
                    metadata.put(key, meta.get(key))
                }
            } catch (_: Exception) {}
        }
        val name = metadata.optString("name", titleFromId(resourceId))
        val type = metadata.optString("type", guessType(resourceId, allFiles))
        val category = metadata.optString("category", type)
        val resource = JSObject()
        resource.put("id", resourceId)
        resource.put("resourceId", resourceId)
        resource.put("name", name)
        resource.put("type", type)
        resource.put("category", category)
        resource.put("platform", "android")
        resource.put("storage_path", "/local-databases/$resourceId/")
        resource.put("localFile", "$resourceId/${primaryDb.name}")
        resource.put("primaryDb", primaryDb.name)
        val filesArray = JSArray()
        for (f in allFiles) filesArray.put(f)
        resource.put("files", filesArray)
        resource.put("isAndroidFilesystem", true)
        return resource
    }

    @Command
    fun read_file(invoke: Invoke) {
        try {
            val args = invoke.getArgs()
            val path = args.optString("path", "")
            Log.d(TAG, "read_file: path=$path")
            if (path.isBlank()) {
                invoke.reject("path is required")
                return
            }
            val base = getLocalDatabasesDir() ?: getBaseDir()
            Log.d(TAG, "read_file: base=$base")
            val safePath = safeResolve(base, path) ?: run {
                Log.w(TAG, "read_file: safeResolve failed for path=$path base=$base")
                invoke.reject("FILE_NOT_FOUND: $path")
                return
            }
            Log.d(TAG, "read_file: safePath=$safePath exists=${safePath.exists()} isFile=${safePath.isFile}")
            if (!safePath.exists() || !safePath.isFile) {
                invoke.reject("FILE_NOT_FOUND: $path")
                return
            }
            val bytes = FileInputStream(safePath).use { it.readBytes() }
            val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
            val result = JSObject()
            result.put("data", base64)
            result.put("size", bytes.size)
            Log.d(TAG, "read_file: success size=${bytes.size}")
            invoke.resolve(result)
        } catch (e: Exception) {
            Log.e(TAG, "read_file failed", e)
            invoke.reject("read_file failed: ${e.message}")
        }
    }

    @Command
    fun import_zip(invoke: Invoke) {
        try {
            val args = invoke.getArgs()
            val dataArray = args.optJSONArray("data") ?: run {
                Log.w(TAG, "import_zip: data arg missing")
                invoke.reject("data (byte array) is required")
                return
            }
            val name = args.optString("name", "import.zip")
            Log.d(TAG, "import_zip: name=$name size=${dataArray.length()} bytes")
            val bytes = ByteArray(dataArray.length())
            for (i in bytes.indices) bytes[i] = dataArray.getInt(i).toByte()
            val dbDir = getLocalDatabasesDir() ?: run {
                Log.w(TAG, "import_zip: cannot access external storage")
                invoke.reject("Cannot access external storage")
                return
            }
            Log.d(TAG, "import_zip: dbDir=$dbDir")
            val cacheDir = activity.cacheDir
            val tempFile = File(cacheDir, "zip_import_${System.currentTimeMillis()}_$name")
            try {
                FileOutputStream(tempFile).use { it.write(bytes) }
                Log.d(TAG, "import_zip: wrote temp file ${tempFile.length()} bytes")
                val result = extractZip(tempFile, dbDir)
                Log.d(TAG, "import_zip: success resourceId=${result.optString("resourceId", "")}")
                invoke.resolve(result)
            } finally {
                if (tempFile.exists()) tempFile.delete()
            }
        } catch (e: Exception) {
            Log.e(TAG, "import_zip failed", e)
            invoke.reject("import_zip failed: ${e.message}")
        }
    }

    @Command
    fun get_external_files_dir(invoke: Invoke) {
        try {
            val dir = getBaseDir()
            Log.d(TAG, "get_external_files_dir: ${dir?.absolutePath}")
            val result = JSObject()
            result.put("path", dir?.absolutePath ?: "")
            invoke.resolve(result)
        } catch (e: Exception) {
            Log.e(TAG, "get_external_files_dir failed", e)
            invoke.reject("get_external_files_dir failed: ${e.message}")
        }
    }

    private fun extractZip(zipFile: File, destDir: File): JSObject {
        Log.d(TAG, "extractZip: zipFile=$zipFile destDir=$destDir")
        val zipBytes = FileInputStream(zipFile).use { it.readBytes() }
        val zis = ZipInputStream(ByteArrayInputStream(zipBytes))
        val entries = mutableListOf<Pair<String, ByteArray>>()
        var entry = zis.nextEntry
        while (entry != null) {
            if (!entry.isDirectory) {
                val name = entry.name.replace("\\", "/")
                if (!name.contains("__MACOSX")) {
                    val data = zis.readBytes()
                    entries.add(name to data)
                }
            }
            zis.closeEntry()
            entry = zis.nextEntry
        }
        zis.close()
        Log.d(TAG, "extractZip: ${entries.size} entries read")
        if (entries.isEmpty()) throw Exception("ZIP file is empty")
        val topFolders = mutableSetOf<String>()
        for ((name, _) in entries) {
            val parts = name.split("/")
            if (parts.size >= 2) topFolders.add(parts[0])
        }
        if (topFolders.size != 1) throw Exception("ZIP must contain exactly one top-level folder, found ${topFolders.size}")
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
                throw e
            }
        } else {
            doExtract(entries, resourceId, targetDir)
        }
        val extractedFiles = mutableListOf<String>()
        targetDir.walk().maxDepth(MAX_DEPTH).forEach { f ->
            if (f.isFile) {
                extractedFiles.add(f.relativeTo(targetDir).path.replace("\\", "/"))
            }
        }
        val dbFiles = extractedFiles.filter { DB_EXTENSIONS.contains("." + it.substringAfterLast(".")) }
        val primaryDb = dbFiles.minByOrNull { it.length } ?: extractedFiles.firstOrNull() ?: ""
        val result = JSObject()
        result.put("resourceId", resourceId)
        result.put("type", guessType(resourceId, extractedFiles))
        val filesArray = JSArray()
        for (f in extractedFiles) filesArray.put(f)
        result.put("files", filesArray)
        result.put("primaryDb", primaryDb)
        return result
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

    private fun safeResolve(base: File?, path: String): File? {
        if (base == null) return null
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
}
