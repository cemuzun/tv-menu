package com.vitrin.menuboard

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RestartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        AwakeLog.add("restart alarm fired")
        KeepAwakeService.start(context)
        if (!AwakeState.activityAlive) {
            val launch = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(launch)
            } catch (error: RuntimeException) {
                AwakeLog.add("restart activity blocked: ${error.javaClass.simpleName}")
            }
        }
    }
}
