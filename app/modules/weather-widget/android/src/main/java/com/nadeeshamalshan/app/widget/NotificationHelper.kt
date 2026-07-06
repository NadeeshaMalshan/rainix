package com.nadeeshamalshan.app.widget

import android.content.Context
import android.content.Intent
import android.os.Build

object NotificationHelper {

    fun showOngoingNotification(
        context: Context,
        riverName: String,
        stationName: String,
        level: String,
        status: String,
        trend: String,
        query: String
    ) {
        RiverLiveService.createChannel(context)
        val intent = Intent(context, RiverLiveService::class.java).apply {
            action = RiverLiveService.ACTION_SHOW
            putExtra(RiverLiveService.EXTRA_RIVER_NAME, riverName)
            putExtra(RiverLiveService.EXTRA_STATION_NAME, stationName)
            putExtra(RiverLiveService.EXTRA_LEVEL, level)
            putExtra(RiverLiveService.EXTRA_STATUS, status)
            putExtra(RiverLiveService.EXTRA_TREND, trend)
            putExtra(RiverLiveService.EXTRA_QUERY, query)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
    }

    fun dismissOngoingNotification(context: Context) {
        val intent = Intent(context, RiverLiveService::class.java).apply {
            action = RiverLiveService.ACTION_DISMISS
        }
        context.startService(intent)
    }
}
