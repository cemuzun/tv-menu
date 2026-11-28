package com.vitrin.menuboard

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.ArrayDeque
import java.util.Date
import java.util.Locale

object AwakeLog {
    private const val TAG = "VitrinAwake"
    private val lines = ArrayDeque<String>()

    fun add(message: String) {
        val stamp = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        val line = "$stamp $message"
        Log.i(TAG, line)
        synchronized(lines) {
            lines.addLast(line)
            while (lines.size > 30) lines.removeFirst()
        }
    }

    fun snapshot(): List<String> = synchronized(lines) { lines.toList() }
}

object AwakeState {
    @Volatile var serviceRunning: Boolean = false
    @Volatile var activityAlive: Boolean = false
    @Volatile var activityResumed: Boolean = false
    @Volatile var keepScreenOn: Boolean = false
    @Volatile var pausedAtElapsed: Long = 0L
    var screenLock: PowerManager.WakeLock? = null
    var partialLock: PowerManager.WakeLock? = null
}

object AwakeReport {
    fun json(context: Context): String {
        val checks = JSONArray()
        checks.put(check("keepScreenOn", AwakeState.keepScreenOn && AwakeState.activityResumed))
        checks.put(check("wakeLock", (AwakeState.screenLock?.isHeld == true) || (AwakeState.partialLock?.isHeld == true)))
        checks.put(check("foregroundService", AwakeState.serviceRunning))

        val timeout = readSetting(context, Settings.System.SCREEN_OFF_TIMEOUT)
        if (timeout != null) {
            val never = timeout >= 24 * 60 * 60 * 1000 || timeout == Int.MAX_VALUE
            checks.put(check("screenTimeout", never, timeout.toString()))
        }
        val screensaver = readSetting(context, "screensaver_enabled")
        if (screensaver != null) checks.put(check("screensaverSetting", screensaver == 0, screensaver.toString()))
        val cecOff = readSetting(context, "hdmi_control_auto_device_off_enabled")
        if (cecOff != null) checks.put(check("hdmiCecAutoOff", cecOff == 0, cecOff.toString()))
        val pm = context.getSystemService(PowerManager::class.java)
        val unrestricted = try {
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } catch (_: RuntimeException) {
            null
        }
        if (unrestricted != null) checks.put(check("batteryUnrestricted", unrestricted, if (unrestricted) "1" else "0"))

        val warnings = JSONArray()
        if (screensaver == 1) warnings.put("screensaverSetting")
        if (timeout != null && timeout in 1 until 24 * 60 * 60 * 1000) warnings.put("screenTimeout")
        if (cecOff == 1) warnings.put("hdmiCecAutoOff")
        if (unrestricted == false) warnings.put("batteryUnrestricted")

        val log = JSONArray()
        for (line in AwakeLog.snapshot()) log.put(line)
        return JSONObject()
            .put("platform", "android")
            .put("checks", checks)
            .put("warnings", warnings)
            .put("log", log)
            .toString()
    }

    fun batterySettings(context: Context): Intent {
        return Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:${context.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    private fun readSetting(context: Context, name: String): Int? {
        val resolver = context.contentResolver
        try {
            return Settings.System.getInt(resolver, name)
        } catch (_: Settings.SettingNotFoundException) {
            // Look in the other settings tables. Names differ by TV vendor.
        }
        try {
            return Settings.Secure.getInt(resolver, name)
        } catch (_: Settings.SettingNotFoundException) {
            // Continue.
        }
        return try {
            Settings.Global.getInt(resolver, name)
        } catch (_: Settings.SettingNotFoundException) {
            null
        }
    }

    private fun check(id: String, ok: Boolean, detail: String? = null): JSONObject {
        val obj = JSONObject().put("id", id).put("ok", ok)
        if (detail != null) obj.put("detail", detail)
        return obj
    }
}
