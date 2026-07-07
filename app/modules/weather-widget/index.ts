import { requireNativeModule, EventEmitter, Subscription } from 'expo';

let WeatherWidget: any;
let emitter: EventEmitter;

try {
  WeatherWidget = requireNativeModule('WeatherWidget');
  emitter = new EventEmitter(WeatherWidget);
} catch (e) {
  console.warn("WeatherWidget native module not found. Make sure to build a new Dev Client APK.");
  WeatherWidget = {
    setWidgetCity: () => {},
    updateCityWeatherData: () => {},
    showOngoingRiverNotification: () => {},
    dismissOngoingRiverNotification: () => {},
  };
  emitter = new EventEmitter({
    addListener: () => ({ remove: () => {} }),
    removeListeners: () => {},
  } as any);
}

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
