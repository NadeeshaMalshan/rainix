package com.nadeeshamalshan.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONArray
import com.nadeeshamalshan.app.widget.R

open class WeatherWidgetProvider(
    private val layoutId: Int,
    private val widgetType: String
) : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val sharedPref = context.getSharedPreferences("widget_prefs", Context.MODE_PRIVATE)
        
        for (widgetId in appWidgetIds) {
            val cityName = sharedPref.getString("widget_city_$widgetId", null)
            
            val remoteViews = if (cityName == null) {
                // Not configured: load widget_add_city
                RemoteViews(context.packageName, R.layout.widget_add_city).apply {
                    setTextViewText(R.id.widget_title, "rainiX")
                    setTextViewText(R.id.widget_message, "Add a city")
                    try {
                        setInt(R.id.widget_background_image, "setColorFilter", Color.parseColor("#1C1C1E"))
                    } catch (e: Exception) {
                        e.printStackTrace()
                    }
                }
            } else {
                // Configured: load the specific layout (2x1, 2x2, etc.)
                val searchKey = cityName.lowercase().trim()
                RemoteViews(context.packageName, layoutId).apply {
                    val temp = sharedPref.getString("widget_temp_$searchKey", "--") ?: "--"
                    val condition = sharedPref.getString("widget_condition_$searchKey", "Clear") ?: "Clear"
                    val highLow = sharedPref.getString("widget_highlow_$searchKey", "-- / --") ?: "-- / --"
                    val colorHex = sharedPref.getString("widget_color_$searchKey", "#071F36") ?: "#071F36"
                    val forecastJsonStr = sharedPref.getString("widget_forecast_$searchKey", "[]") ?: "[]"

                    setTextViewText(R.id.widget_city, cityName)
                    setTextViewText(R.id.widget_temp, temp)
                    
                    val conditionId = context.resources.getIdentifier("widget_condition", "id", context.packageName)
                    if (conditionId != 0) {
                        setTextViewText(conditionId, condition)
                    }

                    val highLowId = context.resources.getIdentifier("widget_high_low", "id", context.packageName)
                    if (highLowId != 0) {
                        setTextViewText(highLowId, highLow)
                    }

                    val iconId = context.resources.getIdentifier("widget_icon", "id", context.packageName)
                    if (iconId != 0) {
                        val drawableId = getWeatherDrawable(condition)
                        setImageViewResource(iconId, drawableId)
                    }

                    // Apply tinted background
                    try {
                        setInt(R.id.widget_background_image, "setColorFilter", Color.parseColor(colorHex))
                    } catch (e: Exception) {
                        e.printStackTrace()
                    }

                    // Populate forecast if it is 4x2
                    if (widgetType == "4x2") {
                        populateForecast(context, this, forecastJsonStr)
                    }
                }
            }

            // Bind click to deep-link activity configuration
            val configIntent = Intent(Intent.ACTION_VIEW, Uri.parse("rainix://pick-city?widgetId=$widgetId")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            
            val pendingIntent = PendingIntent.getActivity(
                context, 
                widgetId, 
                configIntent, 
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            
            remoteViews.setOnClickPendingIntent(R.id.widget_root, pendingIntent)

            appWidgetManager.updateAppWidget(widgetId, remoteViews)
        }
    }

    private fun getWeatherDrawable(condition: String): Int {
        val cond = condition.lowercase().trim()
        return when {
            cond.contains("sunny") || cond.contains("clear") -> R.drawable.ic_sun
            cond.contains("partly") || cond.contains("scattered") -> R.drawable.ic_cloud
            cond.contains("cloudy") || cond.contains("overcast") || cond.contains("mist") || cond.contains("fog") -> R.drawable.ic_cloud
            cond.contains("rain") || cond.contains("drizzle") || cond.contains("shower") || cond.contains("showers") || cond.contains("wessa") -> R.drawable.ic_cloud_rain
            cond.contains("storm") || cond.contains("thunder") || cond.contains("lightning") || cond.contains("thundershower") -> R.drawable.ic_cloud_lightning
            cond.contains("snow") || cond.contains("snowy") -> R.drawable.ic_cloud_snow
            else -> R.drawable.ic_cloud
        }
    }

    private fun populateForecast(context: Context, remoteViews: RemoteViews, forecastJsonStr: String) {
        try {
            val jsonArray = JSONArray(forecastJsonStr)
            val maxRows = Math.min(jsonArray.length(), 4)
            for (i in 0 until maxRows) {
                val rowObj = jsonArray.getJSONObject(i)
                val day = rowObj.optString("day", "")
                val cond = rowObj.optString("condition", "")
                val tempRange = rowObj.optString("tempRange", "")

                val index = i + 1
                val dayId = context.resources.getIdentifier("widget_forecast_day$index", "id", context.packageName)
                val iconId = context.resources.getIdentifier("widget_forecast_icon$index", "id", context.packageName)
                val tempId = context.resources.getIdentifier("widget_forecast_temp$index", "id", context.packageName)

                if (dayId != 0) remoteViews.setTextViewText(dayId, day)
                if (iconId != 0) remoteViews.setImageViewResource(iconId, getWeatherDrawable(cond))
                if (tempId != 0) remoteViews.setTextViewText(tempId, tempRange)
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }


    companion object {
        fun updateAllWidgets(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            
            val provider2x1 = ComponentName(context, WeatherWidget2x1::class.java)
            val ids2x1 = manager.getAppWidgetIds(provider2x1)
            if (ids2x1.isNotEmpty()) {
                val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
                    component = provider2x1
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids2x1)
                }
                context.sendBroadcast(intent)
            }

            val provider2x2 = ComponentName(context, WeatherWidget2x2::class.java)
            val ids2x2 = manager.getAppWidgetIds(provider2x2)
            if (ids2x2.isNotEmpty()) {
                val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
                    component = provider2x2
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids2x2)
                }
                context.sendBroadcast(intent)
            }

            val provider4x1 = ComponentName(context, WeatherWidget4x1::class.java)
            val ids4x1 = manager.getAppWidgetIds(provider4x1)
            if (ids4x1.isNotEmpty()) {
                val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
                    component = provider4x1
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids4x1)
                }
                context.sendBroadcast(intent)
            }

            val provider4x2 = ComponentName(context, WeatherWidget4x2::class.java)
            val ids4x2 = manager.getAppWidgetIds(provider4x2)
            if (ids4x2.isNotEmpty()) {
                val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
                    component = provider4x2
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids4x2)
                }
                context.sendBroadcast(intent)
            }
        }
    }
}

// Subclasses matching AndroidManifest declarations
class WeatherWidget2x1 : WeatherWidgetProvider(R.layout.widget_2x1, "2x1")
class WeatherWidget2x2 : WeatherWidgetProvider(R.layout.widget_2x2, "2x2")
class WeatherWidget4x1 : WeatherWidgetProvider(R.layout.widget_4x1, "4x1")
class WeatherWidget4x2 : WeatherWidgetProvider(R.layout.widget_4x2, "4x2")
