import { updateCityWeatherData } from 'weather-widget';

// Map weather code/condition to a premium background color hex code
export function getWidgetColorForCondition(weatherCode: number, condition: string): string {
  const code = Number(weatherCode);
  const cond = (condition || '').toLowerCase();
  
  if (code === 0 || cond.includes("sunny") || cond.includes("clear")) {
    return "#1D4ED8"; // Royal Blue (Sunny/Clear)
  }
  if ((code >= 1 && code <= 3) || cond.includes("partly")) {
    return "#3B82F6"; // Soft Blue (Partly Cloudy)
  }
  if (code === 45 || code === 48 || cond.includes("cloudy") || cond.includes("overcast") || cond.includes("mist") || cond.includes("fog")) {
    return "#475569"; // Slate (Cloudy)
  }
  if ((code >= 51 && code <= 67) || cond.includes("rain") || cond.includes("drizzle") || cond.includes("shower") || cond.includes("wessa")) {
    return "#0F766E"; // Teal (Rainy)
  }
  if (code >= 95 || cond.includes("storm") || cond.includes("thunder") || cond.includes("lightning") || cond.includes("thundershower")) {
    return "#581C87"; // Dark Purple (Thunderstorm)
  }
  return "#0A192F"; // Default Midnight Blue
}

// Convert Open-Meteo weather code to condition text
export function getConditionName(codeVal: any): string {
  const code = Number(codeVal);
  if (code === 0) return "Clear";
  if (code === 1 || code === 2 || code === 3) return "Partly Cloudy";
  if (code === 45 || code === 48) return "Foggy";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rainy";
  if (code >= 71 && code <= 77) return "Snowy";
  if (code >= 80 && code <= 82) return "Showers";
  if (code >= 85 && code <= 86) return "Snow Showers";
  if (code >= 95) return "Thunderstorm";
  return "Cloudy";
}

// Process and send weather details to the Android widget provider
export function sendWeatherDataToWidget(cityName: string, weatherData: any) {
  try {
    if (!cityName || !weatherData) return;

    // Get current weather variables
    const current = weatherData.weather || weatherData;
    const tempVal = current.temperature !== undefined ? current.temperature : current.temp;
    const tempStr = tempVal !== undefined ? `${Math.round(tempVal)}°` : "--";
    
    const weatherCode = current.weatherCode !== undefined ? current.weatherCode : current.code;
    const condition = current.condition || getConditionName(weatherCode);
    const color = getWidgetColorForCondition(weatherCode, condition);

    const high = current.high !== undefined ? current.high : (tempVal !== undefined ? Math.round(tempVal + 4) : 32);
    const low = current.low !== undefined ? current.low : (tempVal !== undefined ? Math.round(tempVal - 3) : 22);
    const highLowStr = `↑${Math.round(high)}° / ↓${Math.round(low)}°`;

    // Process forecast (first 4 days)
    const dailyForecasts = weatherData.forecast14Days || weatherData.forecast || [];
    const forecastArray = dailyForecasts.slice(0, 4).map((day: any) => {
      const dateObj = new Date(day.date || Date.now());
      const weekday = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
      
      const dayCode = day.weatherCode !== undefined ? day.weatherCode : 0;
      const dayCond = getConditionName(dayCode);
      
      return {
        day: weekday,
        condition: dayCond,
        tempRange: `${Math.round(day.high || tempVal + 3)}° ${Math.round(day.low || tempVal - 2)}°`
      };
    });

    const forecastJson = JSON.stringify(forecastArray);

    // Call native Kotlin module function
    updateCityWeatherData(cityName, tempStr, condition, highLowStr, color, forecastJson);
    console.log(`Successfully pushed widget data update for city: ${cityName}`);
  } catch (e) {
    console.error("sendWeatherDataToWidget error:", e);
  }
}
