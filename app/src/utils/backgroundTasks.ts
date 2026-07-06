import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';

export const BACKGROUND_WEATHER_FETCH_TASK = 'background-weather-fetch';
export const BACKGROUND_LOCATION_TASK = 'background-location-updates';

const BASE_URL = process.env.EXPO_PUBLIC_NODE_API_URL || 'https://rainix-hq9s.onrender.com';

// -------------------------------------------------------------
// HELPER FUNCTIONS & GEOLOCATION DISTANCE
// -------------------------------------------------------------
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; // km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
            Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

// -------------------------------------------------------------
// SAVE & SEND NOTIFICATION HELPER
// -------------------------------------------------------------
export async function saveAndSendNotification(title: string, body: string, data: any) {
  try {
    const stored = await AsyncStorage.getItem('rainix_notifications_list');
    const list = stored ? JSON.parse(stored) : [];
    
    const newNotif = {
      id: Date.now().toString() + '_' + Math.random().toString(36).substr(2, 9),
      title,
      body,
      data,
      timestamp: new Date().toISOString(),
      read: false
    };
    
    list.unshift(newNotif);
    
    if (list.length > 50) {
      list.pop();
    }
    
    await AsyncStorage.setItem('rainix_notifications_list', JSON.stringify(list));
    DeviceEventEmitter.emit('notifications_updated', list);
    
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
      },
      trigger: null,
    });
  } catch (e) {
    console.error("saveAndSendNotification error:", e);
    // Fallback scheduling
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
      },
      trigger: null,
    });
  }
}

// -------------------------------------------------------------
// SCENARIO 1: Gov Meteo Daily Forecast English Alert
// -------------------------------------------------------------
async function checkGovMeteoDailyForecast() {
  try {
    const res = await fetch(`${BASE_URL}/api/meteo`);
    const json = await res.json();
    if (json.success && json.data) {
      const forecastText = json.data.public_weather_forecast;
      if (forecastText) {
        const englishIndex = forecastText.toUpperCase().indexOf("WEATHER FORECAST");
        let englishForecast = forecastText;
        if (englishIndex !== -1) {
          const tempText = forecastText.substring(englishIndex);
          const tamilRegex = /[\u0B80-\u0BFF]/;
          const match = tempText.search(tamilRegex);
          if (match !== -1) {
            englishForecast = tempText.substring(0, match).trim();
          } else {
            englishForecast = tempText.trim();
          }
        }
        
        englishForecast = englishForecast.replace(/\r\n\r\n+/g, '\n').trim();

        const lastForecast = await AsyncStorage.getItem('last_gov_meteo_forecast');
        if (lastForecast !== englishForecast) {
          await AsyncStorage.setItem('last_gov_meteo_forecast', englishForecast);
          await saveAndSendNotification(
            "Official Weather Forecast",
            englishForecast.length > 150 ? englishForecast.substring(0, 150) + "..." : englishForecast,
            { type: 'gov_forecast', fullText: englishForecast }
          );
        }
      }
    }
  } catch (e) {
    console.error("Check Gov Meteo Forecast error:", e);
  }
}

// -------------------------------------------------------------
// SCENARIO 2: Favorite River Warnings threshold alerts
// -------------------------------------------------------------
async function checkRiverAlerts() {
  try {
    const savedFavs = await AsyncStorage.getItem('rainix_favorites');
    if (!savedFavs) return;
    const favorites = JSON.parse(savedFavs);
    
    const favoriteRivers = favorites.filter((f: any) => f.isRiver);
    if (favoriteRivers.length === 0) return;

    for (const r of favoriteRivers) {
      const res = await fetch(`${BASE_URL}/api/city/${encodeURIComponent(r.name)}?full=true`);
      const json = await res.json();
      if (json.success && json.data && json.data.rivers) {
        const activeRiver = json.data.rivers.find((river: any) => river.name === r.name || river.originalName === r.name);
        if (activeRiver) {
          let currentLevel = activeRiver.currentLevel;
          if (currentLevel === null || currentLevel === undefined) {
            const chartArr = activeRiver.chart || activeRiver.historicalData;
            if (chartArr && chartArr.length > 0) {
              const lastPoint = chartArr[chartArr.length - 1];
              currentLevel = lastPoint.y !== undefined ? lastPoint.y : lastPoint.value;
            }
          }

          if (currentLevel !== null && currentLevel !== undefined) {
            const levels = activeRiver.levels || activeRiver.alertLevels;
            if (levels) {
              const { alert, minor, major, critical } = levels;
              let alertStatus = "SAFE";
              let thresholdValue = 0;
              let alertName = "";

              if (critical && currentLevel >= critical) {
                alertStatus = "CRITICAL";
                thresholdValue = critical;
                alertName = "Critical Flood Level";
              } else if (major && currentLevel >= major) {
                alertStatus = "MAJOR";
                thresholdValue = major;
                alertName = "Major Flood Level";
              } else if (minor && currentLevel >= minor) {
                alertStatus = "MINOR";
                thresholdValue = minor;
                alertName = "Minor Flood Level";
              } else if (alert && currentLevel >= alert) {
                alertStatus = "ALERT";
                thresholdValue = alert;
                alertName = "Alert Level";
              } else if (major && currentLevel >= (major - 0.5)) {
                alertStatus = "APPROACHING_MAJOR";
                thresholdValue = major;
                alertName = "Major Flood Level";
              }

              const lastSentAlertKey = `last_alert_sent_${activeRiver.name}`;
              const lastSentAlert = await AsyncStorage.getItem(lastSentAlertKey);

              if (alertStatus !== "SAFE" && lastSentAlert !== alertStatus) {
                await AsyncStorage.setItem(lastSentAlertKey, alertStatus);
                
                let bodyMessage = "";
                if (alertStatus === "APPROACHING_MAJOR") {
                  bodyMessage = `${activeRiver.name} (${activeRiver.originalName || ''}) level is ${currentLevel}m, approaching ${alertName} of ${thresholdValue}m.`;
                } else {
                  bodyMessage = `${activeRiver.name} (${activeRiver.originalName || ''}) has exceeded ${alertName} of ${thresholdValue}m. Current level: ${currentLevel}m.`;
                }

                await saveAndSendNotification(
                  `River Warning: ${activeRiver.name}`,
                  bodyMessage,
                  { type: 'river_alert', riverName: activeRiver.name }
                );
              } else if (alertStatus === "SAFE" && lastSentAlert && lastSentAlert !== "SAFE") {
                await AsyncStorage.setItem(lastSentAlertKey, "SAFE");
                await saveAndSendNotification(
                  `River Warning Cleared: ${activeRiver.name}`,
                  `${activeRiver.name} level has receded below Alert Level to ${currentLevel}m.`,
                  { type: 'river_alert', riverName: activeRiver.name }
                );
              }
            }
          }
        }
      }
    }
  } catch (e) {
    console.error("Check River Alerts error:", e);
  }
}

// -------------------------------------------------------------
// SCENARIO 3: Hourly Location Weather Summary
// -------------------------------------------------------------
async function getLocationWithFallback(): Promise<{ latitude: number; longitude: number } | null> {
  // Try last known position first (fast, no GPS spin-up)
  try {
    const last = await Location.getLastKnownPositionAsync({});
    if (last) return last.coords;
  } catch {}

  // Fallback: request fresh position with 10s timeout
  try {
    const fresh = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    if (fresh) return fresh.coords;
  } catch {}

  return null;
}

async function checkHourlyWeather() {
  try {
    const lastHourlyTimeStr = await AsyncStorage.getItem('last_hourly_weather_time');
    const now = Date.now();
    if (lastHourlyTimeStr) {
      const lastTime = parseInt(lastHourlyTimeStr);
      // 45 min lock (not 60) so we don't miss the background fetch window
      if (now - lastTime < 45 * 60 * 1000) {
        return;
      }
    }

    const coords = await getLocationWithFallback();
    if (!coords) {
      console.log('[checkHourlyWeather] No location available, skipping.');
      return;
    }

    const { latitude: lat, longitude: lon } = coords;

    const res = await fetch(`${BASE_URL}/api/city/My%20Location?full=true&lat=${lat}&lon=${lon}`);
    const json = await res.json();

    if (!json.success || !json.data) return;

    const city = json.data.city || 'Your Location';

    // Update widget
    try {
      const { sendWeatherDataToWidget } = require('./widgetService');
      sendWeatherDataToWidget(city, json.data);
      sendWeatherDataToWidget('My Location', json.data);
    } catch (err) {}

    // Navigate the correct data path — supports both nested and flat structures
    const weatherObj = json.data.weather?.weather ?? json.data.weather ?? {};
    const temp = Math.round(weatherObj.temperature ?? weatherObj.temp ?? 0);
    const humidity = weatherObj.humidity ?? 0;
    const feelsLike = Math.round(weatherObj.feelsLike ?? weatherObj.apparent_temperature ?? temp);

    const weatherCode = weatherObj.weatherCode ?? weatherObj.weather_code ?? -1;
    let condition = 'Cloudy';
    if (weatherCode === 0) condition = 'Sunny';
    else if (weatherCode >= 1 && weatherCode <= 3) condition = 'Partly Cloudy';
    else if (weatherCode >= 51 && weatherCode <= 67) condition = 'Rainy';
    else if (weatherCode >= 95) condition = 'Thunderstorm';

    await AsyncStorage.setItem('last_hourly_weather_time', now.toString());

    await saveAndSendNotification(
      `Weather Update: ${city}`,
      `${temp}°C, ${condition}. Feels like: ${feelsLike}°C. Humidity: ${humidity}%.`,
      { type: 'hourly_weather' }
    );
  } catch (e) {
    console.error('Check Hourly Weather error:', e);
  }
}

// -------------------------------------------------------------
// SCENARIO 4: Gov Meteo Severe Weather advisories (PDF changes)
// -------------------------------------------------------------
async function checkGovMeteoSevereAdvisories() {
  try {
    const res = await fetch(`${BASE_URL}/api/meteo`);
    const json = await res.json();
    if (json.success && json.data && json.data.severe_weather_advisory) {
      const advisories = json.data.severe_weather_advisory;
      const keysToCheck = ['land_pdf', 'sea_pdf', 'lighting_pdf', 'tsunami_pdf', 'heat_pdf'];

      for (const key of keysToCheck) {
        const pdfPath = advisories[key];
        if (pdfPath) {
          const lastPdfPathKey = `last_pdf_path_${key}`;
          const lastPdfPath = await AsyncStorage.getItem(lastPdfPathKey);

          if (lastPdfPath !== pdfPath) {
            const pdfRes = await fetch(`${BASE_URL}/api/meteo/pdf?path=${encodeURIComponent(pdfPath)}`);
            const pdfJson = await pdfRes.json();
            
            if (pdfJson.success && pdfJson.text) {
              await AsyncStorage.setItem(lastPdfPathKey, pdfPath);
              const warningText = pdfJson.text.trim();
              const title = `Severe Weather Alert (${key.replace('_pdf', '').toUpperCase()})`;
              const body = warningText.length > 150 ? warningText.substring(0, 150) + "..." : warningText;

              await saveAndSendNotification(
                title,
                body,
                { type: 'severe_alert', fullText: warningText }
              );
            }
          }
        }
      }
    }
  } catch (e) {
    console.error("Check Gov Meteo Severe Advisories error:", e);
  }
}

// -------------------------------------------------------------
// SCENARIO 5: Rain warning for the next hour
// -------------------------------------------------------------
async function checkRainWarning() {
  try {
    const coords = await getLocationWithFallback();
    if (!coords) return;

    const { latitude: lat, longitude: lon } = coords;

    const res = await fetch(`${BASE_URL}/api/city/My%20Location?full=true&lat=${lat}&lon=${lon}`);
    const json = await res.json();
    
    if (json.success && json.data && json.data.weather) {
      const weatherData = json.data.weather;
      try {
        const { sendWeatherDataToWidget } = require('./widgetService');
        const city = json.data.city || 'My Location';
        sendWeatherDataToWidget(city, json.data);
        sendWeatherDataToWidget('My Location', json.data);
      } catch (err) {}
      const hourlyForecasts = weatherData.weather?.hourly || weatherData.hourly || [];
      if (hourlyForecasts.length > 0) {
        const nextHourForecast = hourlyForecasts[0];
        const secondHourForecast = hourlyForecasts[1];

        const nextHourProb = nextHourForecast?.precipitationProbability || 0;
        const secondHourProb = secondHourForecast?.precipitationProbability || 0;

        if (nextHourProb >= 70 || secondHourProb >= 70) {
          const lastRainWarningTimeStr = await AsyncStorage.getItem('last_rain_warning_time');
          const now = Date.now();
          if (lastRainWarningTimeStr) {
            const lastTime = parseInt(lastRainWarningTimeStr);
            if (now - lastTime < 3 * 60 * 60 * 1000) {
              return;
            }
          }

          const prob = Math.max(nextHourProb, secondHourProb);
          await AsyncStorage.setItem('last_rain_warning_time', now.toString());

          await saveAndSendNotification(
            "Incoming Rain Warning 🌧️",
            `High probability of rain (${prob}%) expected in your area within the next hour. Take precautions.`,
            { type: 'rain_warning' }
          );
        }
      }
    }
  } catch (e) {
    console.error("Check Rain Warning error:", e);
  }
}

// -------------------------------------------------------------
// SCENARIO 6: Location change detection weather summary
// -------------------------------------------------------------
async function handleLocationChange(coords: { latitude: number; longitude: number }) {
  try {
    const lastLocationStr = await AsyncStorage.getItem('last_notified_location');
    let shouldNotify = true;
    
    if (lastLocationStr) {
      const lastCoords = JSON.parse(lastLocationStr);
      const dist = getDistance(coords.latitude, coords.longitude, lastCoords.latitude, lastCoords.longitude);
      if (dist < 2.0) {
        shouldNotify = false;
      }
    }

    if (shouldNotify) {
      const res = await fetch(`${BASE_URL}/api/city/My%20Location?full=true&lat=${coords.latitude}&lon=${coords.longitude}`);
      const json = await res.json();
      if (json.success && json.data && json.data.weather) {
        const city = json.data.city || 'Your Location';
        try {
          const { sendWeatherDataToWidget } = require('./widgetService');
          sendWeatherDataToWidget(city, json.data);
          sendWeatherDataToWidget('My Location', json.data);
        } catch (err) {}
        const weather = json.data.weather.weather;
        const temp = Math.round(weather.temperature);
        
        await AsyncStorage.setItem('last_notified_location', JSON.stringify({ latitude: coords.latitude, longitude: coords.longitude }));

        await saveAndSendNotification(
          `Location Changed: ${city}`,
          `You are now in ${city}. The current weather is ${temp}°C.`,
          { type: 'location_change_weather' }
        );
      }
    }
  } catch (e) {
    console.error("Handle Location Change error:", e);
  }
}

// -------------------------------------------------------------
// SCENARIO 7: Tomorrow's weather warning
// -------------------------------------------------------------
async function checkGovMeteoTomorrowWarning() {
  try {
    const res = await fetch(`${BASE_URL}/api/meteo`);
    const json = await res.json();
    if (json.success && json.data) {
      const forecastText = json.data.public_weather_forecast;
      if (forecastText) {
        const englishIndex = forecastText.toUpperCase().indexOf("WEATHER FORECAST");
        let englishForecast = forecastText;
        if (englishIndex !== -1) {
          const tempText = forecastText.substring(englishIndex);
          const tamilRegex = /[\u0B80-\u0BFF]/;
          const match = tempText.search(tamilRegex);
          if (match !== -1) {
            englishForecast = tempText.substring(0, match).trim();
          } else {
            englishForecast = tempText.trim();
          }
        }
        
        const lowerForecast = englishForecast.toLowerCase();
        const containsWarning = lowerForecast.includes("heavy") || 
                               lowerForecast.includes("strong wind") || 
                               lowerForecast.includes("thundershower") || 
                               lowerForecast.includes("warning") || 
                               lowerForecast.includes("caution");

        if (containsWarning) {
          const lastTomorrowWarningSentDate = await AsyncStorage.getItem('last_tomorrow_warning_sent_date');
          const todayDateStr = new Date().toDateString();

          if (lastTomorrowWarningSentDate !== todayDateStr) {
            await AsyncStorage.setItem('last_tomorrow_warning_sent_date', todayDateStr);
            
            let summary = "Severe weather conditions predicted for tomorrow. Check the app for details.";
            const lines = englishForecast.split('\n');
            const warningLines = lines.filter((l: string) => l.toLowerCase().includes("heavy") || l.toLowerCase().includes("strong") || l.toLowerCase().includes("caution"));
            if (warningLines.length > 0) {
              summary = warningLines[0].trim();
            }

            await saveAndSendNotification(
              "Tomorrow's Weather Warning ⚠️",
              summary.length > 150 ? summary.substring(0, 150) + "..." : summary,
              { type: 'tomorrow_warning' }
            );
          }
        }
      }
    }
  } catch (e) {
    console.error("Check Gov Meteo Tomorrow Warning error:", e);
  }
}

// -------------------------------------------------------------
// SCENARIO 8: Daily 8:00 AM forecast summary
// -------------------------------------------------------------
async function checkDailyEightAMForecast() {
  try {
    const now = new Date();
    const hours = now.getHours();
    
    if (hours < 8 || hours >= 12) return;

    const todayDateStr = now.toDateString();
    const lastDailySummarySentDate = await AsyncStorage.getItem('last_daily_summary_sent_date');

    if (lastDailySummarySentDate === todayDateStr) {
      return; 
    }

    const coords = await getLocationWithFallback();
    let summaryText = "";
    if (coords) {
      const { latitude: lat, longitude: lon } = coords;
      const res = await fetch(`${BASE_URL}/api/city/My%20Location?full=true&lat=${lat}&lon=${lon}`);
      const json = await res.json();
      if (json.success && json.data && json.data.weather) {
        const city = json.data.city || 'My Location';
        try {
          const { sendWeatherDataToWidget } = require('./widgetService');
          sendWeatherDataToWidget(city, json.data);
          sendWeatherDataToWidget('My Location', json.data);
        } catch (err) {}
        
        const weatherObj = json.data.weather.weather ?? json.data.weather ?? {};
        const temp = Math.round(weatherObj.temperature ?? weatherObj.temp ?? 0);
        const high = Math.round(weatherObj.high ?? weatherObj.temp_max ?? temp);
        const low = Math.round(weatherObj.low ?? weatherObj.temp_min ?? temp);
        
        const weatherCode = weatherObj.weatherCode ?? weatherObj.weather_code ?? -1;
        let condition = 'Cloudy';
        if (weatherCode === 0) condition = 'Sunny';
        else if (weatherCode >= 1 && weatherCode <= 3) condition = 'Partly Cloudy';
        else if (weatherCode >= 51 && weatherCode <= 67) condition = 'Rainy';
        else if (weatherCode >= 95) condition = 'Thunderstorm';

        summaryText = `${city}: ${temp}°C, ${condition}. Today's range: ${low}°C - ${high}°C.`;
      }
    }

    if (summaryText) {
      await AsyncStorage.setItem('last_daily_summary_sent_date', todayDateStr);

      await saveAndSendNotification(
        "Good Morning! Daily Weather ☀️",
        summaryText,
        { type: 'daily_summary' }
      );
    }
  } catch (e) {
    console.error("Check Daily 8AM Forecast error:", e);
  }
}

async function updatePinnedRiverNotification() {
  try {
    const pinned = await AsyncStorage.getItem('pinned_river_notif');
    if (!pinned) return;
    
    const configStr = await AsyncStorage.getItem('pinned_river_config');
    if (!configStr) return;
    
    const config = JSON.parse(configStr);
    
    const res = await fetch(`${BASE_URL}/api/city/${encodeURIComponent(config.query)}?full=true`);
    const json = await res.json();
    
    if (json.success && json.data && json.data.rivers) {
      const activeRiver = json.data.rivers.find((river: any) => river.name === config.stationName || river.originalName === config.stationName);
      if (activeRiver) {
        let currentRiverLevel: string | number = '--';
        if (activeRiver.currentLevel !== null && activeRiver.currentLevel !== undefined) {
          currentRiverLevel = activeRiver.currentLevel;
        } else {
          const chartArr = activeRiver.chart || activeRiver.historicalData;
          if (chartArr && chartArr.length > 0) {
            const lastPoint = chartArr[chartArr.length - 1];
            if (lastPoint && lastPoint.y !== null && lastPoint.y !== undefined) currentRiverLevel = lastPoint.y;
            else if (lastPoint && lastPoint.value !== null && lastPoint.value !== undefined) currentRiverLevel = lastPoint.value;
          }
        }
        
        if (currentRiverLevel !== '--') {
          const chartArr = activeRiver.chart || activeRiver.historicalData || [];
          let trend = 'stable';
          if (chartArr.length > 1) {
            const lastVal = parseFloat(String(currentRiverLevel));
            const prevPoint = chartArr[chartArr.length - 2];
            const prevVal = parseFloat(String(prevPoint.y !== undefined ? prevPoint.y : prevPoint.value));
            if (!isNaN(lastVal) && !isNaN(prevVal)) {
              trend = lastVal > prevVal ? 'rising' : (lastVal < prevVal ? 'falling' : 'stable');
            }
          }
          
          const levels = activeRiver.levels || activeRiver.alertLevels || {};
          const { alert, minor, major } = levels;
          const lvl = parseFloat(String(currentRiverLevel));
          let riverStatus = 'SAFE';
          if (major && lvl >= major) riverStatus = 'MAJOR FLOOD';
          else if (minor && lvl >= minor) riverStatus = 'MINOR FLOOD';
          else if (alert && lvl >= alert) riverStatus = 'ALERT';
          
          const { showOngoingRiverNotification } = require('weather-widget');
          showOngoingRiverNotification(
            config.riverName,
            `${config.stationName} Station`,
            `${currentRiverLevel}m`,
            riverStatus,
            trend
          );
        }
      }
    }
  } catch (e) {
    console.error("updatePinnedRiverNotification error:", e);
  }
}

// -------------------------------------------------------------
// TASK EXECUTION DEFINITIONS
// -------------------------------------------------------------
TaskManager.defineTask(BACKGROUND_WEATHER_FETCH_TASK, async () => {
  try {
    console.log("Background weather fetch task running...");
    await checkGovMeteoDailyForecast();
    await checkGovMeteoSevereAdvisories();
    await checkGovMeteoTomorrowWarning();
    await checkRiverAlerts();
    await checkRainWarning();
    await checkHourlyWeather();
    await checkDailyEightAMForecast();
    await updatePinnedRiverNotification();
    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch (error) {
    console.error("Background task failed:", error);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.error("Location background task error:", error);
    return;
  }
  if (data) {
    const { locations } = data as { locations: Location.LocationObject[] };
    if (locations && locations.length > 0) {
      const location = locations[0];
      await handleLocationChange(location.coords);
    }
  }
});

// -------------------------------------------------------------
// REGISTRATION INITIALIZER
// -------------------------------------------------------------
export async function registerBackgroundTasksAsync() {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldSetBadge: false,
      }),
    });

    const { status: notifStatus } = await Notifications.requestPermissionsAsync();
    if (notifStatus !== 'granted') {
      console.log("Notification permission not granted, but proceeding with background task registration.");
    } else {
      // Send a welcome test notification on the first launch of the app to confirm notifications work
      const firstLaunchKey = 'rainix_has_sent_welcome_notif';
      const hasSent = await AsyncStorage.getItem(firstLaunchKey);
      if (!hasSent) {
        await saveAndSendNotification(
          "Welcome to rainiX! 🌦️",
          "Weather notifications and river alerts are now active.",
          { type: 'welcome' }
        );
        await AsyncStorage.setItem(firstLaunchKey, 'true');
      }

      // Restore pinned river monitoring if active
      const pinned = await AsyncStorage.getItem('pinned_river_notif');
      if (pinned) {
        const configStr = await AsyncStorage.getItem('pinned_river_config');
        if (configStr) {
          try {
            const config = JSON.parse(configStr);
            const lastLevel = await AsyncStorage.getItem(`last_known_level_${pinned}`) || '--';
            const lastStatus = await AsyncStorage.getItem(`last_known_status_${pinned}`) || 'NORMAL';
            const { showOngoingRiverNotification } = require('weather-widget');
            showOngoingRiverNotification(
              pinned,
              `${config.stationName} Station`,
              `${lastLevel}m`,
              lastStatus,
              'stable',
              config.query
            );
          } catch (e) {
            console.error("Failed to restore pinned river notification", e);
          }
        }
      }
    }

    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_WEATHER_FETCH_TASK);
    if (!isRegistered) {
      await BackgroundFetch.registerTaskAsync(BACKGROUND_WEATHER_FETCH_TASK, {
        minimumInterval: 15 * 60, // 15 minutes
        stopOnTerminate: false,
        startOnBoot: true,
      });
      console.log("Registered background weather fetch task");
    }

    const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
    if (foregroundStatus === 'granted') {
      const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
      if (backgroundStatus === 'granted') {
        const isLocRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_LOCATION_TASK);
        if (!isLocRegistered) {
          await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 10 * 60 * 1000, // 10 minutes
            distanceInterval: 2000, // 2 kilometers
            foregroundService: {
              notificationTitle: "rainiX is running",
              notificationBody: "Tracking location for weather diagnostics.",
              notificationColor: "#000000"
            }
          });
          console.log("Registered background location task");
        }
      }
    }
  } catch (error) {
    console.error("Background task registration error:", error);
  }
}

// -------------------------------------------------------------
// SIMULATIONS & INTEGRATION TESTING
// -------------------------------------------------------------
export async function simulateNotification(scenarioId: number) {
  switch (scenarioId) {
    case 1:
      await saveAndSendNotification(
        "Official Weather Forecast",
        "Showers or thundershowers will occur at times in Western, Sabaragamuwa and Southern provinces. Heavy showers above 100mm are expected.",
        { type: 'gov_forecast', fullText: "Showers or thundershowers will occur at times in Western, Sabaragamuwa and Southern provinces. Heavy showers above 100mm are expected." }
      );
      break;
    case 2:
      await saveAndSendNotification(
        "River Warning: Kalu Ganga",
        "Kalu Ganga (Ratnapura) has exceeded Minor Flood Level of 5.2m. Current level: 5.42m.",
        { type: 'river_alert', riverName: 'Kalu Ganga' }
      );
      break;
    case 3:
      await saveAndSendNotification(
        "Weather Update: Ratnapura",
        "28°C, Thunderstorm. Feels like: 31°C. Humidity: 85%.",
        { type: 'hourly_weather' }
      );
      break;
    case 4:
      await saveAndSendNotification(
        "Severe Weather Alert (LIGHTNING)",
        "CAUTION: Strong lightning and temporary strong winds expected. Seek shelter immediately.",
        { type: 'severe_alert', fullText: "CAUTION: Strong lightning and temporary strong winds expected. Seek shelter immediately." }
      );
      break;
    case 5:
      await saveAndSendNotification(
        "Incoming Rain Warning 🌧️",
        "High probability of rain (85%) expected in your area within the next hour. Take precautions.",
        { type: 'rain_warning' }
      );
      break;
    case 6:
      await saveAndSendNotification(
        "Location Changed: Colombo",
        "You are now in Colombo. The current weather is 30°C.",
        { type: 'location_change_weather' }
      );
      break;
    case 7:
      await saveAndSendNotification(
        "Tomorrow's Weather Warning ⚠️",
        "Heavy rainfall of about 150mm is predicted tomorrow in Western and Sabaragamuwa provinces.",
        { type: 'tomorrow_warning' }
      );
      break;
    case 8:
      await saveAndSendNotification(
        "Good Morning! Daily Weather ☀️",
        "Colombo: 27°C, Partly Cloudy. Today's range: 25°C - 31°C.",
        { type: 'daily_summary' }
      );
      break;
    default:
      console.log("Unknown simulation scenario ID");
  }
}

export async function runRealBackgroundCheck() {
  console.log("Manually running background fetch check...");
  await checkGovMeteoDailyForecast();
  await checkGovMeteoSevereAdvisories();
  await checkGovMeteoTomorrowWarning();
  await checkRiverAlerts();
  await checkRainWarning();
  await checkHourlyWeather();
  await checkDailyEightAMForecast();
}
