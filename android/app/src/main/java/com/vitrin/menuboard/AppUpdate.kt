package com.vitrin.menuboard

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

object AppUpdate {
    fun offer(activity: Activity, apkUrl: String) {
        if (activity.isFinishing) return
        AlertDialog.Builder(activity)
            .setTitle(activity.getString(R.string.update_title))
            .setMessage(activity.getString(R.string.update_body))
            .setPositiveButton(activity.getString(R.string.update_install)) { _, _ ->
                if (needsUnknownSources(activity)) {
                    val intent = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${activity.packageName}"),
                    )
                    activity.startActivity(intent)
                    return@setPositiveButton
                }
                Thread {
                    try {
                        val file = download(activity, apkUrl)
                        activity.runOnUiThread { install(activity, file) }
                    } catch (error: Exception) {
                        AwakeLog.add("update download failed: ${error.javaClass.simpleName}")
                    }
                }.start()
            }
            .setNegativeButton(activity.getString(R.string.update_later), null)
            .show()
    }

    private fun needsUnknownSources(activity: Activity): Boolean {
        return Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()
    }

    private fun download(activity: Activity, apkUrl: String): File {
        val connection = URL(apkUrl).openConnection() as HttpURLConnection
        connection.instanceFollowRedirects = true
        connection.connectTimeout = 20_000
        connection.readTimeout = 120_000
        connection.connect()
        if (connection.responseCode !in 200..299) {
            throw IllegalStateException("http ${connection.responseCode}")
        }
        val file = File(activity.cacheDir, "vitrin-update.apk")
        connection.inputStream.use { input ->
            file.outputStream().use { output -> input.copyTo(output) }
        }
        connection.disconnect()
        return file
    }

    private fun install(activity: Activity, file: File) {
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", file)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(intent)
    }
}
