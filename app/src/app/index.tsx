import React, { useState, useEffect, useRef } from 'react';
import { View, ScrollView, TouchableOpacity, Dimensions, DeviceEventEmitter, LogBox } from 'react-native';

LogBox.ignoreLogs([
  "InteractionManager has been deprecated"
]);
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { MaterialIcons } from '@expo/vector-icons';
import LandingScreen from '../components/LandingScreen';
import WeatherScreen from '../components/WeatherScreen';
import RiverScreen from '../components/RiverScreen';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function App() {
  const [hasGps, setHasGps] = useState(false);
  const [favorites, setFavorites] = useState<any[]>([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [isSearchOverlayOpen, setIsSearchOverlayOpen] = useState(false);
  const currentPageRef = useRef(0);
  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);
  const [isLoaded, setIsLoaded] = useState(false);
  const searchReturnPageRef = useRef<number | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  
  useEffect(() => {
    const loadData = async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        setHasGps(status === 'granted');
        
        const savedFavs = await AsyncStorage.getItem('rainix_favorites');
        if (savedFavs) {
          setFavorites(JSON.parse(savedFavs));
        }
      } catch (e) {}
      setIsLoaded(true);
    };
    loadData();

    const listener = DeviceEventEmitter.addListener('favorites_updated', (newFavs) => {
      setFavorites(newFavs);
    });
    
    const gpsListener = DeviceEventEmitter.addListener('gps_granted', () => {
      setHasGps(true);
      setTimeout(() => {
        scrollToPage(1);
        setCurrentPage(1);
      }, 150);
    });

    const removeGpsListener = DeviceEventEmitter.addListener('remove_gps', () => {
      setHasGps(false);
    });

    const openSearchListener = DeviceEventEmitter.addListener('open_search_overlay', () => {
      setIsSearchOverlayOpen(true);
      searchReturnPageRef.current = currentPageRef.current;
      if (scrollRef.current) {
        scrollRef.current.scrollTo({ x: 0, animated: true });
      }
    });

    const closeSearchListener = DeviceEventEmitter.addListener('close_search_overlay', () => {
      setIsSearchOverlayOpen(false);
      if (searchReturnPageRef.current !== null && scrollRef.current) {
        scrollRef.current.scrollTo({ x: searchReturnPageRef.current * SCREEN_WIDTH, animated: true });
        searchReturnPageRef.current = null;
      }
    });

    return () => {
      listener.remove();
      gpsListener.remove();
      removeGpsListener.remove();
      openSearchListener.remove();
      closeSearchListener.remove();
    };
  }, []);

  const pages: { type: string; id: string; name?: string; isRiver?: boolean }[] = [{ type: 'landing', id: 'landing' }];
  if (hasGps) pages.push({ type: 'gps', id: 'gps' });
  favorites.forEach(fav => pages.push({ type: 'fav', name: fav.name, id: `fav-${fav.name}`, isRiver: fav.isRiver }));

  // Set the initial current page when data finishes loading
  useEffect(() => {
    if (isLoaded && pages.length > 1 && currentPage === 0) {
      setCurrentPage(1);
    }
  }, [isLoaded]);

  if (!isLoaded) {
    return <View style={{ flex: 1, backgroundColor: 'black' }} />;
  }

  const handleScroll = (e: any) => {
    const offsetX = e.nativeEvent.contentOffset.x;
    const pageIndex = Math.round(offsetX / SCREEN_WIDTH);
    if (pageIndex !== currentPage) {
      setCurrentPage(pageIndex);
    }
  };

  const scrollToPage = (index: number) => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ x: index * SCREEN_WIDTH, animated: true });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: 'black' }}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: (pages.length > 1 ? 1 : 0) * SCREEN_WIDTH, y: 0 }}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        bounces={false}
      >
        {pages.map((p, i) => (
          <View key={p.id} style={{ width: SCREEN_WIDTH, height: '100%', overflow: 'hidden' }}>
            {p.type === 'landing' && <LandingScreen pages={pages} scrollToPage={scrollToPage} favorites={favorites} setFavorites={setFavorites} />}
            {p.type === 'gps' && <WeatherScreen isGps={true} isActive={currentPage === i} />}
            {p.type === 'fav' && (
              p.isRiver ? <RiverScreen query={p.name} /> : <WeatherScreen city={p.name} isActive={currentPage === i} />
            )}
          </View>
        ))}
      </ScrollView>

      {/* Pagination Indicator */}
      {!isSearchOverlayOpen && (
        <View style={{ position: 'absolute', bottom: 24, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, zIndex: 999, elevation: 100 }} pointerEvents="box-none">
          {pages.map((p, idx) => {
            const isActive = currentPage === idx;
            
            if (p.type === 'landing') {
              return (
                <TouchableOpacity key={idx} onPress={() => scrollToPage(idx)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: isActive ? 'white' : 'rgba(255,255,255,0.4)' }} />
                </TouchableOpacity>
              );
            }
            
            if (p.type === 'gps') {
              return (
                <TouchableOpacity key={idx} onPress={() => scrollToPage(idx)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <MaterialIcons 
                    name="location-on" 
                    size={14} 
                    color={isActive ? "white" : "rgba(255,255,255,0.4)"} 
                  />
                </TouchableOpacity>
              );
            }
            
            return (
              <TouchableOpacity key={idx} onPress={() => scrollToPage(idx)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: isActive ? 'white' : 'rgba(255,255,255,0.4)' }} />
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}
