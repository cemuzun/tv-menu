package com.vitrin.menuboard

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: "unknown"
        AwakeLog.add("boot signal $action")
        KeepAwakeService.start(context)
        // Credential storage (saved pairing) is not available until the user is unlocked.
        if (action == Intent.ACTION_LOCKED_BOOT_COMPLETED) return
        launchMenu(context)
    }

    companion object {
        fun launchMenu(context: Context) {
            val launch = Intent(context, MainActivity::class.java).addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP,
            )
            try {
                context.startActivity(launch)
            } catch (error: RuntimeException) {
                AwakeLog.add("boot activity start deferred: ${error.javaClass.simpleName}")
                fullScreenLaunch(context, launch)
            }
        }

        private fun fullScreenLaunch(context: Context, launch: Intent) {
            val pending = PendingIntent.getActivity(
                context,
                8,
                launch,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            if (Build.VERSION.SDK_INT >= 26) {
                val channel = NotificationChannel("vitrin-boot", "Vitrin", NotificationManager.IMPORTANCE_HIGH)
                channel.setSound(null, null)
                manager.createNotificationChannel(channel)
            }
            val builder = if (Build.VERSION.SDK_INT >= 26) {
                Notification.Builder(context, "vitrin-boot")
            } else {
                @Suppress("DEPRECATION")
                Notification.Builder(context)
            }
            manager.notify(
                8,
                builder
                    .setSmallIcon(android.R.drawable.ic_lock_idle_charging)
                    .setContentTitle("Vitrin")
                    .setContentText("Menu")
                    .setFullScreenIntent(pending, true)
                    .setContentIntent(pending)
                    .setAutoCancel(true)
                    .build(),
            )
        }
    }
}
