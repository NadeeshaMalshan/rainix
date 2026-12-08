package com.nadeeshamalshan.app.widget

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.concurrent.thread

class RiverLiveService : Service() {

    companion object {
        const val CHANNEL_ID = "river_live_activities"
        const val NOTIFICATION_ID = 918237

        const val ACTION_SHOW = "com.nadeeshamalshan.app.RIVER_LIVE_SHOW"
        const val ACTION_DISMISS = "com.nadeeshamalshan.app.RIVER_LIVE_DISMISS"
        const val ACTION_REFRESH = "com.nadeeshamalshan.app.RIVER_LIVE_REFRESH"

        const val EXTRA_RIVER_NAME = "riverName"
        const val EXTRA_STATION_NAME = "stationName"
        const val EXTRA_LEVEL = "level"
        const val EXTRA_STATUS = "status"
        const val EXTRA_TREND = "trend"
        const val EXTRA_QUERY = "query"

        const val BROADCAST_REMOVED = "com.nadeeshamalshan.app.RIVER_NOTIF_REMOVED"
        const val BROADCAST_REFRESHED = "com.nadeeshamalshan.app.RIVER_NOTIF_REFRESHED"
        const val BROADCAST_OFFLINE = "com.nadeeshamalshan.app.RIVER_NOTIF_OFFLINE"

        private var lastRiverName = ""
        private var lastStationName = ""
        private var lastLevel = ""
        private var lastStatus = ""
        private var lastTrend = ""
        private var lastQuery = ""

        fun createChannel(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val existing = nm.getNotificationChannel(CHANNEL_ID)
                if (existing == null || existing.importance < NotificationManager.IMPORTANCE_DEFAULT) {
                    if (existing != null) nm.deleteNotificationChannel(CHANNEL_ID)
                    val channel = NotificationChannel(
                        CHANNEL_ID,
                        "Live River Levels",
                        NotificationManager.IMPORTANCE_DEFAULT
                    ).apply {
                        description = "Real-time river level updates in the status bar"
                        setShowBadge(false)
                        enableVibration(false)
                        setSound(null, null)
                        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                    }
                    nm.createNotificationChannel(channel)
                }
            }
        }

        fun buildNotification(
            context: Context,
            riverName: String,
            stationName: String,
            level: String,
            status: String,
            trend: String,
            query: String,
            isOffline: Boolean = false
        ): Notification {
            createChannel(context)

            val arrow = when (trend.lowercase().trim()) {
                "rising" -> "↑"
                "falling" -> "↓"
                else -> "—"
            }
            val trendText = when (trend.lowercase().trim()) {
                "rising" -> "Rising"
                "falling" -> "Falling"
                else -> "Stable"
            }

            val title = if (isOffline) {
                "Offline · $riverName"
            } else {
                "$arrow $level · $riverName"
            }
            
            val body = if (isOffline) {
                "Displaying last known: $level ($status)"
            } else {
                "$stationName  •  $trendText  •  $status"
            }

            val queryParam = if (query.isNotEmpty()) query else riverName.lowercase().trim().replace("\\s+".toRegex(), "-")
            val openIntent = Intent(Intent.ACTION_VIEW, Uri.parse("rainix://river?query=${URLEncoder.encode(queryParam, "UTF-8")}")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            val pendingOpenIntent = PendingIntent.getActivity(
                context, 0, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            // Action: Refresh
            val refreshIntent = Intent(context, RiverLiveService::class.java).apply {
                action = ACTION_REFRESH
            }
            val pendingRefreshIntent = PendingIntent.getService(
                context, 1, refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            // Action: Remove
            val removeIntent = Intent(context, RiverLiveService::class.java).apply {
                action = ACTION_DISMISS
            }
            val pendingRemoveIntent = PendingIntent.getService(
                context, 2, removeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val iconName = when (trend.lowercase().trim()) {
                "rising" -> "ic_trend_up"
                "falling" -> "ic_trend_down"
                else -> "ic_trend_stable"
            }
            val iconRes = context.resources.getIdentifier(iconName, "drawable", context.packageName)
            val smallIcon = if (iconRes != 0) iconRes else android.R.drawable.ic_menu_info_details

            val builder = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(smallIcon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(pendingOpenIntent)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setOnlyAlertOnce(true)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .addAction(android.R.drawable.ic_menu_directions, "Open", pendingOpenIntent)
                .addAction(android.R.drawable.ic_popup_sync, "Refresh", pendingRefreshIntent)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Remove", pendingRemoveIntent)

            // Android 16+ Live Updates Promotion (Reflection for compile-time safety)
            if (Build.VERSION.SDK_INT >= 36) {
                try {
                    val setRequestPromotedOngoingMethod = builder.javaClass.getMethod(
                        "setRequestPromotedOngoing",
                        Boolean::class.javaPrimitiveType
                    )
                    setRequestPromotedOngoingMethod.invoke(builder, true)
                } catch (e: Exception) {
                    e.printStackTrace()
                }
            }

            return builder.build()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_DISMISS -> {
                val removeBroadcast = Intent(BROADCAST_REMOVED)
                sendBroadcast(removeBroadcast)
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
            ACTION_SHOW -> {
                val riverName = intent.getStringExtra(EXTRA_RIVER_NAME) ?: ""
                val stationName = intent.getStringExtra(EXTRA_STATION_NAME) ?: ""
                val level = intent.getStringExtra(EXTRA_LEVEL) ?: ""
                val status = intent.getStringExtra(EXTRA_STATUS) ?: ""
                val trend = intent.getStringExtra(EXTRA_TREND) ?: ""
                val query = intent.getStringExtra(EXTRA_QUERY) ?: ""

                lastRiverName = riverName
                lastStationName = stationName
                lastLevel = level
                lastStatus = status
                lastTrend = trend
                lastQuery = query

                val notification = buildNotification(this, riverName, stationName, level, status, trend, query)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
            }
            ACTION_REFRESH -> {
                performApiRefresh()
            }
        }
        return START_STICKY
    }

    private fun performApiRefresh() {
        val query = lastQuery.ifEmpty { lastRiverName }
        val station = lastStationName
        if (query.isEmpty() || station.isEmpty()) return

        thread {
            var conn: HttpURLConnection? = null
            try {
                val baseUrl = "https://rainix-hq9s.onrender.com"
                val urlStr = "$baseUrl/api/city/${URLEncoder.encode(query, "UTF-8")}?full=true"
                val url = URL(urlStr)
                conn = url.openConnection() as HttpURLConnection
                conn.requestMethod = "GET"
                conn.connectTimeout = 8000
                conn.readTimeout = 8000

                if (conn.responseCode == 200) {
                    val responseText = conn.inputStream.bufferedReader().use { it.readText() }
                    val json = JSONObject(responseText)
                    if (json.getBoolean("success")) {
                        val data = json.getJSONObject("data")
                        val rivers = data.getJSONArray("rivers")
                        var found = false
                        for (i in 0 until rivers.length()) {
                            val r = rivers.getJSONObject(i)
                            val rName = r.optString("name")
                            val originalName = r.optString("originalName")
                            if (rName.equals(station, ignoreCase = true) || originalName.equals(station, ignoreCase = true)) {
                                var currentLevel = "--"
                                if (!r.isNull("currentLevel")) {
                                    currentLevel = r.getDouble("currentLevel").toString()
                                } else {
                                    val chart = r.optJSONArray("chart") ?: r.optJSONArray("historicalData")
                                    if (chart != null && chart.length() > 0) {
                                        val lastPoint = chart.getJSONObject(chart.length() - 1)
                                        currentLevel = (lastPoint.optDouble("y", lastPoint.optDouble("value"))).toString()
                                    }
                                }

                                val levels = r.optJSONObject("levels") ?: r.optJSONObject("alertLevels")
                                var status = "NORMAL"
                                if (levels != null) {
                                    val lvl = currentLevel.toDoubleOrNull() ?: 0.0
                                    val alert = levels.optDouble("alert", 0.0)
                                    val minor = levels.optDouble("minor", 0.0)
                                    val major = levels.optDouble("major", 0.0)
                                    if (major > 0 && lvl >= major) status = "MAJOR FLOOD"
                                    else if (minor > 0 && lvl >= minor) status = "MINOR FLOOD"
                                    else if (alert > 0 && lvl >= alert) status = "ALERT"
                                }

                                // Compute trend
                                var trend = "stable"
                                val currentNum = currentLevel.toDoubleOrNull()
                                val prevNum = lastLevel.toDoubleOrNull()
                                if (currentNum != null && prevNum != null) {
                                    if (currentNum > prevNum) trend = "rising"
                                    else if (currentNum < prevNum) trend = "falling"
                                }

                                lastLevel = currentLevel
                                lastStatus = status
                                lastTrend = trend

                                val notification = buildNotification(this@RiverLiveService, lastRiverName, station, currentLevel, status, trend, query)
                                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                                nm.notify(NOTIFICATION_ID, notification)

                                // Send refresh broadcast
                                val refreshedBroadcast = Intent(BROADCAST_REFRESHED).apply {
                                    putExtra("level", currentLevel)
                                    putExtra("status", status)
                                }
                                sendBroadcast(refreshedBroadcast)
                                found = true
                                break
                            }
                        }
                    }
                } else {
                    showOfflineNotification()
                }
            } catch (e: Exception) {
                e.printStackTrace()
                showOfflineNotification()
            } finally {
                conn?.disconnect()
            }
        }
    }

    private fun showOfflineNotification() {
        val notification = buildNotification(this, lastRiverName, lastStationName, lastLevel, lastStatus, lastTrend, lastQuery, isOffline = true)
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIFICATION_ID, notification)

        val offlineBroadcast = Intent(BROADCAST_OFFLINE)
        sendBroadcast(offlineBroadcast)
    }
}
