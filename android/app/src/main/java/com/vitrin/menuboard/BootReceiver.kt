package com.vitrin.menuboard

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        AwakeLog.add("boot signal ${intent?.action ?: "unknown"}")
        KeepAwakeService.start(context)
        val launch = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(launch)
        } catch (error: RuntimeException) {
            AwakeLog.add("boot activity start deferred: ${error.javaClass.simpleName}")
        }
    }
}
