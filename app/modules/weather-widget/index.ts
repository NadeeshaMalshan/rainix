import { requireNativeModule, EventEmitter, Subscription } from 'expo';

const WeatherWidget = requireNativeModule('WeatherWidget');
const emitter = new EventEmitter(WeatherWidget);

export function setWidgetCity(widgetId: number, cityName: string): void {
  WeatherWidget.setWidgetCity(widgetId, cityName);
}

export function updateCityWeatherData(
  cityName: string,
  temp: string,
  condition: string,
  highLow: string,
  color: string,
  forecastJson: string
): void {
  WeatherWidget.updateCityWeatherData(cityName, temp, condition, highLow, color, forecastJson);
}

export function showOngoingRiverNotification(
  riverName: string,
  stationName: string,
  level: string,
  status: string,
  trend: string,
  query: string
): void {
  WeatherWidget.showOngoingRiverNotification({ riverName, stationName, level, status, trend, query });
}

export function dismissOngoingRiverNotification(): void {
  WeatherWidget.dismissOngoingRiverNotification();
}

export function addNotificationRemovedListener(listener: () => void): Subscription {
  return emitter.addListener('onRiverNotificationRemoved', listener);
}

export function addNotificationRefreshedListener(listener: (event: { level: string; status: string }) => void): Subscription {
  return emitter.addListener('onRiverNotificationRefreshed', listener);
}

export function addNotificationOfflineListener(listener: () => void): Subscription {
  return emitter.addListener('onRiverNotificationOffline', listener);
}
