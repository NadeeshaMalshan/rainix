export function setWidgetCity(widgetId: number, cityName: string): void;
export function updateCityWeatherData(
  cityName: string,
  temp: string,
  condition: string,
  highLow: string,
  color: string,
  forecastJson: string
): void;
export function showOngoingRiverNotification(
  riverName: string,
  stationName: string,
  level: string,
  status: string,
  trend: string,
  query: string
): void;
export function dismissOngoingRiverNotification(): void;

import { Subscription } from 'expo';
export function addNotificationRemovedListener(listener: () => void): Subscription;
export function addNotificationRefreshedListener(listener: (event: { level: string; status: string }) => void): Subscription;
export function addNotificationOfflineListener(listener: () => void): Subscription;
