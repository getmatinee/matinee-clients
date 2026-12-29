// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module MatineeDownloads, the JS face of the native download queue and of the offline documents under the data root

package ch.matinee.mobile.downloads

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.StatFs
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import ch.matinee.mobile.media.JsonValues
import ch.matinee.mobile.media.MatineeMediaService
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import org.json.JSONObject

class DownloadsModule : Module(), DownloadCore.Listener {
  private var core: DownloadCore? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val queue: DownloadCore
    get() = core ?: attach(context)

  private val dataRoot: File
    get() = context.filesDir

  override fun definition() = ModuleDefinition {
    Name("MatineeDownloads")

    Events("downloadProgress", "downloadCompleted", "downloadFailed", "downloadCancelled", "downloadResumed", "openDownloads")

    OnCreate {
      appContext.reactContext?.let { attach(it) }
    }

    OnDestroy {
      core?.removeListener(this@DownloadsModule)
    }

    // Foreground activities may always start the foreground service, so deferred jobs retry here, and the foreground also renews the Android 15 dataSync budget
    OnActivityEntersForeground {
      queue.foregrounded()
      if (queue.resumeDeferred()) {
        launch()
      }
    }

    // Reports deferred when Android refused the foreground start, so the JS layer keeps the item queued
    AsyncFunction("enqueue") { jobs: List<Map<String, Any?>> ->
      if (jobs.isEmpty()) {
        throw CodedException("ERR_DOWNLOAD_JOBS", "jobs array required", null)
      }
      val parsed = try {
        jobs.map { DownloadJob.fromJson(JSONObject(it)) }
      } catch (e: Exception) {
        throw CodedException("ERR_DOWNLOAD_JOBS", "invalid job payload: ${e.message}", e)
      }
      queue.enqueue(parsed)
      mapOf("deferred" to !launch())
    }

    // Also resumes the deferred jobs that lost their headers to process death
    AsyncFunction("refreshHeaders") { owner: String, headers: Map<String, String> ->
      queue.refreshHeaders(owner, HashMap(headers))
      mapOf("deferred" to (queue.resumeDeferred() && !launch()))
    }

    AsyncFunction("setUnmeteredOnly") { enabled: Boolean ->
      if (queue.setUnmeteredOnly(enabled)) {
        launch()
      }
    }

    AsyncFunction("isUnmeteredOnly") {
      queue.isUnmeteredOnly
    }

    AsyncFunction("getFreeSpace") { path: String ->
      freeBytes(path)
    }

    AsyncFunction("cancel") { id: String, keepPartial: Boolean ->
      queue.cancel(id, keepPartial)
      // The parked queue's notification has no service behind it, so nothing else would take it down
      if (!queue.hasUnfinished()) {
        NotificationManagerCompat.from(context).cancel(DownloadService.NOTIFICATION_ID)
      }
    }

    AsyncFunction("getState") {
      mapOf("running" to queue.isRunning, "jobs" to JsonValues.toList(queue.stateSnapshot))
    }

    AsyncFunction("acknowledge") { ids: List<String> ->
      queue.acknowledge(ids)
    }

    // Persisted so the download service shows translated notifications after the JS runtime is gone
    AsyncFunction("setStrings") { strings: Map<String, String> ->
      val editor = context.getSharedPreferences(DownloadService.STRINGS_PREFS, Context.MODE_PRIVATE).edit()
      for ((key, value) in strings) {
        editor.putString(key, value)
      }
      editor.apply()
    }

    // Android 13 made notifications opt-in, and without them the download service runs invisible
    AsyncFunction("requestNotificationPermission") { promise: Promise ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        promise.resolve(true)
        return@AsyncFunction
      }
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
        promise.resolve(true)
        return@AsyncFunction
      }
      val permissions = appContext.permissions
      if (permissions == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      Permissions.askForPermissionsWithPermissionsManager(
        permissions,
        object : Promise {
          override fun resolve(value: Any?) {
            promise.resolve(
              ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            )
          }

          override fun reject(code: String?, message: String?, cause: Throwable?) {
            promise.resolve(false)
          }
        },
        Manifest.permission.POST_NOTIFICATIONS
      )
    }

    AsyncFunction("readDocument") { path: String ->
      OfflineDocuments.read(dataRoot, path)
    }

    AsyncFunction("writeDocument") { path: String, data: String ->
      OfflineDocuments.write(dataRoot, path, data)
      MatineeMediaService.documentWritten(path)
    }

    AsyncFunction("deleteDocument") { path: String ->
      OfflineDocuments.delete(dataRoot, path)
    }

    AsyncFunction("listDocuments") { path: String ->
      OfflineDocuments.list(dataRoot, path)
    }

    AsyncFunction("documentInfo") { path: String ->
      val file = OfflineDocuments.resolve(dataRoot, path)
      mapOf(
        "exists" to file.exists(),
        "isDirectory" to file.isDirectory,
        "sizeBytes" to (if (file.isFile) file.length().toDouble() else 0.0),
      )
    }

    Function("fileUri") { path: String ->
      Uri.fromFile(OfflineDocuments.resolve(dataRoot, path)).toString()
    }

    Function("dataRoot") {
      dataRoot.absolutePath
    }
  }

  @Synchronized
  private fun attach(context: Context): DownloadCore =
    core ?: DownloadCore.getInstance(context).also {
      it.addListener(this)
      core = it
    }

  private fun launch(): Boolean = DownloadService.launch(context, queue)

  // Free bytes on the volume of path, or -1 when it cannot be read. A relative path counts from the data root
  private fun freeBytes(path: String): Double {
    var dir = when {
      path.isEmpty() -> dataRoot
      path.startsWith("file://") -> File(Uri.parse(path).path ?: "")
      path.startsWith("/") -> File(path)
      else -> File(dataRoot, path)
    }
    while (!dir.exists()) {
      dir = dir.parentFile ?: return -1.0
    }
    return try {
      StatFs(dir.absolutePath).availableBytes.toDouble()
    } catch (e: IllegalArgumentException) {
      -1.0
    }
  }

  override fun onProgress(job: DownloadJob) {
    sendEvent(
      "downloadProgress",
      mapOf(
        "id" to job.id,
        "mediaId" to job.mediaId,
        "phase" to job.phase,
        "progress" to job.progress,
        "bytes" to job.bytesDownloaded.toDouble(),
        "total" to job.totalBytes.toDouble(),
      )
    )
  }

  override fun onTerminal(job: DownloadJob) {
    when (job.state) {
      DownloadJob.STATE_COMPLETED -> sendEvent(
        "downloadCompleted",
        mapOf(
          "id" to job.id,
          "mediaId" to job.mediaId,
          "finalPath" to job.finalPath,
          "sizeBytes" to job.sizeBytes.toDouble(),
          "container" to job.container,
        )
      )
      DownloadJob.STATE_CANCELLED -> sendEvent(
        "downloadCancelled",
        mapOf("id" to job.id, "mediaId" to job.mediaId, "retryable" to job.retryable)
      )
      else -> sendEvent("downloadFailed", failure(job))
    }
  }

  // The job stays with the native queue and resumes once the network is back, so acknowledging it changes nothing
  override fun onParked(job: DownloadJob) {
    sendEvent("downloadFailed", failure(job))
  }

  override fun onResumed(job: DownloadJob) {
    sendEvent("downloadResumed", mapOf("id" to job.id, "mediaId" to job.mediaId))
  }

  private fun failure(job: DownloadJob): Map<String, Any?> {
    val data = mutableMapOf<String, Any?>(
      "id" to job.id,
      "mediaId" to job.mediaId,
      "error" to (job.error ?: "download failed"),
      "retryable" to job.retryable,
    )
    job.reason?.let { data["reason"] = it }
    return data
  }
}
