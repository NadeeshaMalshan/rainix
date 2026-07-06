package com.nadeeshamalshan.app.widget

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build

class WeatherWidgetModule : Module() {
  private val receiver = object : android.content.BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      when (intent.action) {
        RiverLiveService.BROADCAST_REMOVED -> {
          sendEvent("onRiverNotificationRemoved", emptyMap<String, Any>())
        }
        RiverLiveService.BROADCAST_REFRESHED -> {
          val level = intent.getStringExtra("level") ?: ""
          val status = intent.getStringExtra("status") ?: ""
          sendEvent("onRiverNotificationRefreshed", mapOf(
            "level" to level,
            "status" to status
          ))
        }
        RiverLiveService.BROADCAST_OFFLINE -> {
          sendEvent("onRiverNotificationOffline", emptyMap<String, Any>())
        }
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("WeatherWidget")

    Events(
      "onRiverNotificationRemoved",
      "onRiverNotificationRefreshed",
      "onRiverNotificationOffline"
    )

    OnCreate {
      val context = appContext.reactContext ?: return@OnCreate
      val filter = IntentFilter().apply {
        addAction(RiverLiveService.BROADCAST_REMOVED)
        addAction(RiverLiveService.BROADCAST_REFRESHED)
        addAction(RiverLiveService.BROADCAST_OFFLINE)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        context.registerReceiver(receiver, filter)
      }
    }

    OnDestroy {
      val context = appContext.reactContext ?: return@OnDestroy
      try {
        context.unregisterReceiver(receiver)
      } catch (e: Exception) {
        // Ignored if not registered
      }
    }

    Function("setWidgetCity") { widgetId: Int, cityName: String ->
      val context = appContext.reactContext ?: return@Function
      val sharedPref = context.getSharedPreferences("widget_prefs", Context.MODE_PRIVATE)
      with (sharedPref.edit()) {
        putString("widget_city_$widgetId", cityName)
        apply()
      }
      
      // Update widgets to reflect the change immediately
      WeatherWidgetProvider.updateAllWidgets(context)
    }

    Function("updateCityWeatherData") { cityName: String, temp: String, condition: String, highLow: String, color: String, forecastJson: String ->
      val context = appContext.reactContext ?: return@Function
      val sharedPref = context.getSharedPreferences("widget_prefs", Context.MODE_PRIVATE)
      val searchKey = cityName.lowercase().trim()
      with (sharedPref.edit()) {
        putString("widget_temp_$searchKey", temp)
        putString("widget_condition_$searchKey", condition)
        putString("widget_highlow_$searchKey", highLow)
        putString("widget_color_$searchKey", color)
        putString("widget_forecast_$searchKey", forecastJson)
        apply()
      }
      
      // Trigger update of all widgets on home screen
      WeatherWidgetProvider.updateAllWidgets(context)
    }

    AsyncFunction("showOngoingRiverNotification") { params: Map<String, String> ->
      val context = appContext.reactContext ?: return@AsyncFunction null
      val riverName = params["riverName"] ?: ""
      val stationName = params["stationName"] ?: ""
      val level = params["level"] ?: ""
      val status = params["status"] ?: ""
      val trend = params["trend"] ?: ""
      val query = params["query"] ?: ""
      NotificationHelper.showOngoingNotification(context, riverName, stationName, level, status, trend, query)
      null
    }

    AsyncFunction("dismissOngoingRiverNotification") {
      val context = appContext.reactContext ?: return@AsyncFunction null
      NotificationHelper.dismissOngoingNotification(context)
      null
    }
  }
}
