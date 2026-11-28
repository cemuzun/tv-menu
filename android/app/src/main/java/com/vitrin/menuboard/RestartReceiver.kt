package com.vitrin.menuboard

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RestartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        AwakeLog.add("restart alarm fired")
        KeepAwakeService.start(context)
        if (!AwakeState.activityAlive) BootReceiver.launchMenu(context)
    }
}
