import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, BackHandler, ActivityIndicator, Platform, PlatformColor } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather, MaterialIcons, Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setWidgetCity } from 'weather-widget';
import { sendWeatherDataToWidget, getConditionName } from '../utils/widgetService';

interface FavoriteItem {
  name: string;
  isRiver?: boolean;
}

interface CacheData {
  city: string;
  weather?: {
    weather?: {
      temperature: number;
      weatherCode: number;
      high?: number;
      low?: number;
    }
  }
}

export default function PickCityScreen() {
  const router = useRouter();
  const { widgetId } = useLocalSearchParams();
  const targetWidgetId = widgetId ? Number(widgetId) : null;

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  
  const [favorites, setFavorites] = useState<any[]>([]);
  const [gpsData, setGpsData] = useState<any>(null);
  
  const [isConfiguring, setIsConfiguring] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  const { colorScheme } = require('react-native');
  const theme = colorScheme || 'dark';
  const bgColor = theme === 'light' ? '#ffffff' : '#000000';
  const textColor = theme === 'light' ? '#000000' : '#ffffff';
  const mutedTextColor = theme === 'light' ? '#666666' : '#a0a0a0';
  const cardColor = theme === 'light' ? '#f2f2f7' : '#1c1c1e';
  const accentColor = Platform.OS === 'android' && Platform.Version >= 31 ? PlatformColor('@android:color/system_accent1_200') : '#60A5FA';

  useEffect(() => {
    loadCachedData();
  }, []);

  const loadCachedData = async () => {
    try {
      // 1. Load favorites (filter out rivers since widgets only support cities)
      const favsStr = await AsyncStorage.getItem('rainix_favorites');
      if (favsStr) {
        const parsedFavs = JSON.parse(favsStr) as FavoriteItem[];
        const citiesOnly = parsedFavs.filter(f => !f.isRiver);
        
        // Load cached weather for favorites to show current temp
        const loadedFavs = await Promise.all(
          citiesOnly.map(async (fav) => {
            try {
              const cacheKey = `rainix_cache_${fav.name}`;
              const cacheStr = await AsyncStorage.getItem(cacheKey);
              if (cacheStr) {
                const cache = JSON.parse(cacheStr) as CacheData;
                const temp = cache.weather?.weather?.temperature;
                const code = cache.weather?.weather?.weatherCode;
                return {
                  name: fav.name,
                  temp: temp !== undefined ? `${Math.round(temp)}°` : null,
                  code: code !== undefined ? code : null
                };
              }
            } catch (err) {}
            return { name: fav.name, temp: null, code: null };
          })
        );
        setFavorites(loadedFavs);
      }

      // 2. Load cached GPS location details
      const gpsCacheStr = await AsyncStorage.getItem('rainix_cache_gps');
      if (gpsCacheStr) {
        const gpsCache = JSON.parse(gpsCacheStr) as CacheData;
        const cityName = gpsCache.city || 'My Location';
        const tempVal = gpsCache.weather?.weather?.temperature;
        const codeVal = gpsCache.weather?.weather?.weatherCode;
        setGpsData({
          name: cityName,
          temp: tempVal !== undefined ? `${Math.round(tempVal)}°` : '--',
          code: codeVal !== undefined ? codeVal : null
        });
      }
    } catch (e) {
      console.error("Failed to load cached widget data:", e);
    }
  };

  const getWeatherIcon = (codeVal: any) => {
    const code = Number(codeVal);
    if (code === 0) return 'sun';
    if (code >= 1 && code <= 3) return 'cloud';
    if (code === 45 || code === 48) return 'cloud';
    if (code >= 51 && code <= 57) return 'cloud-drizzle';
    if (code >= 61 && code <= 67) return 'cloud-rain';
    if (code >= 71 && code <= 77) return 'cloud-snow';
    if (code >= 80 && code <= 82) return 'cloud-rain';
    if (code >= 85 && code <= 86) return 'cloud-snow';
    if (code >= 95) return 'cloud-lightning';
    return 'cloud';
  };

  // Search logic for open-meteo geocoding
  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const delayDebounce = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(searchQuery.trim())}&count=8`);
        const json = await res.json();
        if (json.results) {
          setSuggestions(json.results);
        } else {
          setSuggestions([]);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setIsSearching(false);
      }
    }, 400);

    return () => clearTimeout(delayDebounce);
  }, [searchQuery]);

  // Handle city selection & native widget configuration
  const handleSelectCity = async (cityName: string, latitude?: number, longitude?: number) => {
    if (isConfiguring || targetWidgetId === null) return;
    setIsConfiguring(true);
    setSuccessMessage('');

    try {
      let nodeApiUrl = process.env.EXPO_PUBLIC_NODE_API_URL || "https://rainix-hq9s.onrender.com";
      let url = `${nodeApiUrl}/api/city/${encodeURIComponent(cityName)}?full=true`;
      
      if (latitude !== undefined && longitude !== undefined) {
        url += `&lat=${latitude}&lon=${longitude}`;
      }

      // Fetch live weather data to populate the widget immediately
      const res = await fetch(url);
      const result = await res.json();

      if (result.success && result.data) {
        // Save the weather variables to Android SharedPreferences
        sendWeatherDataToWidget(cityName, result.data);
        
        // Bind the widget ID to this city
        setWidgetCity(targetWidgetId, cityName);
        
        setSuccessMessage(`Widget bound to ${cityName}!`);
        
        // Wait 1.2 seconds to show confirmation, then close app and return to Home Screen
        setTimeout(() => {
          BackHandler.exitApp();
        }, 1200);
      } else {
        alert("Could not load weather details for this location. Please try again.");
        setIsConfiguring(false);
      }
    } catch (e) {
      console.error(e);
      alert("Network error. Please try again later.");
      setIsConfiguring(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: bgColor }]}>
      <StatusBar style={theme === 'light' ? 'dark' : 'light'} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Feather name="chevron-left" size={28} color={accentColor} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: accentColor }]}>Pick a City</Text>
        <View style={{ width: 28 }} />
      </View>

      {isConfiguring ? (
        <View style={styles.loadingContainer}>
          {successMessage ? (
            <View style={styles.successBox}>
              <Ionicons name="checkmark-circle" size={64} color="#10B981" />
              <Text style={[styles.successTitle, { color: textColor }]}>{successMessage}</Text>
              <Text style={styles.successSub}>Returning to Home Screen...</Text>
            </View>
          ) : (
            <View style={styles.loaderBox}>
              <ActivityIndicator size="large" color={accentColor} />
              <Text style={styles.loadingText}>Fetching weather details...</Text>
            </View>
          )}
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {/* Search Bar */}
          <View style={[styles.searchContainer, { backgroundColor: cardColor, borderColor: theme === 'light' ? '#e5e5ea' : '#2c2c2e' }]}>
            <Ionicons name="search" size={20} color={mutedTextColor} style={styles.searchIcon} />
            <TextInput
              style={[styles.searchInput, { color: textColor }]}
              placeholder="Search for a city..."
              placeholderTextColor={mutedTextColor}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus={true}
              cursorColor={accentColor}
            />
            {isSearching && <ActivityIndicator size="small" color={accentColor} style={styles.searchLoader} />}
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearButton}>
                <Ionicons name="close-circle" size={18} color={mutedTextColor} />
              </TouchableOpacity>
            )}
          </View>

          {/* suggestions list */}
          {searchQuery.trim().length >= 2 ? (
            <ScrollView style={styles.listContainer}>
              {suggestions.map((item, index) => (
                <TouchableOpacity
                  key={index}
                  style={[styles.suggestionRow, { backgroundColor: cardColor, borderColor: theme === 'light' ? '#e5e5ea' : '#2c2c2e' }]}
                  onPress={() => handleSelectCity(item.name, item.latitude, item.longitude)}
                >
                  <MaterialIcons name="location-on" size={24} color={accentColor} style={{ marginRight: 16 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.suggestionName, { color: textColor }]}>{item.name}</Text>
                    <Text style={[styles.suggestionSub, { color: mutedTextColor }]}>
                      {item.admin1 ? `${item.admin1}, ` : ''}{item.country || 'Sri Lanka'}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
              {suggestions.length === 0 && !isSearching && (
                <View style={styles.noResults}>
                  <Text style={[styles.noResultsText, { color: mutedTextColor }]}>No cities found.</Text>
                </View>
              )}
            </ScrollView>
          ) : (
            <ScrollView style={styles.listContainer} contentContainerStyle={{ paddingBottom: 40 }}>
              
              {/* GPS Location Section */}
              {gpsData && (
                <View style={styles.section}>
                  <Text style={[styles.sectionHeader, { color: mutedTextColor }]}>Current Location</Text>
                  <TouchableOpacity
                    style={[styles.card, { backgroundColor: cardColor }]}
                    onPress={() => handleSelectCity(gpsData.name)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.cardLeft}>
                      <View style={{ marginLeft: 4 }}>
                        <Text style={[styles.cityName, { color: textColor }]}>{gpsData.name}</Text>
                        <Text style={[styles.citySub, { color: mutedTextColor }]}>GPS Location</Text>
                      </View>
                    </View>
                    <View style={styles.cardRight}>
                      {gpsData.code !== null && (
                        <Feather name={getWeatherIcon(gpsData.code) as any} size={24} color={textColor} style={{ marginRight: 10 }} />
                      )}
                      <Text style={[styles.tempText, { color: textColor }]}>{gpsData.temp}</Text>
                    </View>
                  </TouchableOpacity>
                </View>
              )}

              {/* Favorites Section */}
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: mutedTextColor }]}>Favorites</Text>
                {favorites.length === 0 ? (
                  <View style={[styles.emptyBox, { backgroundColor: cardColor, borderColor: theme === 'light' ? '#e5e5ea' : '#2c2c2e' }]}>
                    <Text style={[styles.emptyText, { color: mutedTextColor }]}>No favorite cities saved.</Text>
                  </View>
                ) : (
                  favorites.map((item, index) => (
                    <TouchableOpacity
                      key={index}
                      style={[styles.card, { backgroundColor: cardColor }]}
                      onPress={() => handleSelectCity(item.name)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.cardLeft}>
                        <View style={{ marginLeft: 4 }}>
                          <Text style={[styles.cityName, { color: textColor }]}>{item.name}</Text>
                          <Text style={[styles.citySub, { color: mutedTextColor }]}>Favorite City</Text>
                        </View>
                      </View>
                      <View style={styles.cardRight}>
                        {item.code !== null && (
                          <Feather name={getWeatherIcon(item.code) as any} size={24} color={textColor} style={{ marginRight: 10 }} />
                        )}
                        <Text style={[styles.tempText, { color: textColor }]}>{item.temp || '--'}</Text>
                      </View>
                    </TouchableOpacity>
                  ))
                )}
              </View>

            </ScrollView>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    paddingTop: 50,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  backButton: {
    padding: 8,
    marginLeft: -8,
  },
  title: {
    color: '#93C5FD',
    fontSize: 20,
    fontWeight: '600',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1C1C1E',
    borderRadius: 24,
    marginHorizontal: 16,
    paddingHorizontal: 16,
    height: 54,
    marginBottom: 24,
    borderColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    color: 'white',
    fontSize: 16,
    height: '100%',
  },
  searchLoader: {
    marginRight: 6,
  },
  clearButton: {
    padding: 4,
  },
  listContainer: {
    flex: 1,
    paddingHorizontal: 16,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111827',
    borderColor: '#1F2937',
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
  },
  suggestionName: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  suggestionSub: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 2,
  },
  noResults: {
    alignItems: 'center',
    marginTop: 40,
  },
  noResultsText: {
    color: '#6B7280',
    fontSize: 14,
  },
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    color: '#93C5FD',
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 12,
    marginLeft: 4,
    opacity: 0.8,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 104,
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
  },
  cardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  cardRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  emoji: {
    fontSize: 28,
  },
  cityName: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '600',
  },
  citySub: {
    color: '#9CA3AF',
    fontSize: 13,
    marginTop: 4,
  },
  tempText: {
    color: '#FFFFFF',
    fontSize: 36,
    fontWeight: '500',
  },
  emptyBox: {
    backgroundColor: '#111827',
    borderColor: '#1F2937',
    borderWidth: 1,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
  },
  emptyText: {
    color: '#6B7280',
    fontSize: 14,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  loaderBox: {
    alignItems: 'center',
  },
  loadingText: {
    color: '#9CA3AF',
    fontSize: 15,
    marginTop: 16,
  },
  successBox: {
    alignItems: 'center',
  },
  successTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '600',
    marginTop: 16,
    textAlign: 'center',
  },
  successSub: {
    color: '#9CA3AF',
    fontSize: 14,
    marginTop: 8,
  },
});
