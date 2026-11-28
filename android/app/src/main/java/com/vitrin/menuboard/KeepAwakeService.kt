package com.vitrin.menuboard

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock

class KeepAwakeService : Service() {
    private val watchdog = android.os.Handler(android.os.Looper.getMainLooper())
    private val tick = object : Runnable {
        override fun run() {
            ensureActivity()
            reacquirePartialLock()
            watchdog.postDelayed(this, WATCHDOG_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startInForeground()
        reacquirePartialLock()
        AwakeLog.add("foreground service created, partial wake lock requested")
        watchdog.post(tick)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startInForeground()
        reacquirePartialLock()
        if (!AwakeState.activityAlive) {
            AwakeLog.add("service bringing the menu activity forward")
            bringActivity()
        }
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        AwakeLog.add("task removed, scheduling restart")
        scheduleRestart(applicationContext)
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        AwakeState.serviceRunning = false
        watchdog.removeCallbacks(tick)
        releasePartial()
        AwakeLog.add("foreground service destroyed, scheduling restart")
        scheduleRestart(applicationContext)
        super.onDestroy()
    }

    private fun startInForeground() {
        val notification = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            AwakeState.serviceRunning = true
        } catch (error: RuntimeException) {
            AwakeState.serviceRunning = false
            AwakeLog.add("startForeground failed: ${error.javaClass.simpleName}")
        }
    }

    private fun buildNotification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL_ID, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW)
            channel.setSound(null, null)
            manager.createNotificationChannel(channel)
        }
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(getString(R.string.notif_text))
            .setSmallIcon(android.R.drawable.ic_lock_idle_charging)
            .setContentIntent(open)
            .setOngoing(true)
            .apply {
                if (Build.VERSION.SDK_INT >= 26) setOnlyAlertOnce(true)
            }
            .build()
    }

    private fun reacquirePartialLock() {
        val pm = getSystemService(PowerManager::class.java)
        val existing = AwakeState.partialLock
        if (existing?.isHeld == true) return
        val lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "vitrin:partial")
        lock.setReferenceCounted(false)
        lock.acquire()
        AwakeState.partialLock = lock
    }

    private fun releasePartial() {
        val lock = AwakeState.partialLock
        if (lock?.isHeld == true) lock.release()
        AwakeState.partialLock = null
    }

    private fun ensureActivity() {
        if (!AwakeState.activityAlive) {
            AwakeLog.add("watchdog: activity is gone, restarting")
            bringActivity()
            return
        }
        val pausedFor = SystemClock.elapsedRealtime() - AwakeState.pausedAtElapsed
        if (!AwakeState.activityResumed && AwakeState.pausedAtElapsed > 0 && pausedFor > RETURN_AFTER_MS) {
            AwakeLog.add("watchdog: menu was left for ${pausedFor / 1000}s, returning")
            bringActivity()
        }
    }

    private fun bringActivity() {
        val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            startActivity(intent)
        } catch (error: RuntimeException) {
            AwakeLog.add("could not start activity: ${error.javaClass.simpleName}")
        }
    }

    companion object {
        private const val NOTIFICATION_ID = 7
        private const val CHANNEL_ID = "vitrin-awake"
        private const val WATCHDOG_MS = 30_000L
        private const val RETURN_AFTER_MS = 120_000L

        fun start(context: Context) {
            val intent = Intent(context, KeepAwakeService::class.java)
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
            else context.startService(intent)
        }

        fun scheduleRestart(context: Context) {
            val alarm = context.getSystemService(AlarmManager::class.java)
            val pending = PendingIntent.getBroadcast(
                context,
                3,
                Intent(context, RestartReceiver::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val at = SystemClock.elapsedRealtime() + 4_000L
            alarm.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending)
            AwakeLog.add("restart alarm set")
        }
    }
}
