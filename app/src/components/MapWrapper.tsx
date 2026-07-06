import React from 'react';
import { View, Text } from 'react-native';
import { WebView } from 'react-native-webview';

export default function MapWrapper({ coordinates, radarUrl }: { coordinates: any, radarUrl?: string }) {
  if (!coordinates) return null;

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
      <style>
        body { margin: 0; padding: 0; background-color: #111827; overflow: hidden; }
        #map { width: 100vw; height: 100vh; }
        .leaflet-bar { border: none !important; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.3) !important; }
        .leaflet-bar a { background-color: #1f2937 !important; color: #f9fafb !important; border: 1px solid rgba(255, 255, 255, 0.1) !important; }
        .leaflet-bar a:hover { background-color: #374151 !important; }
        .leaflet-control-zoom { margin: 12px !important; }
        .leaflet-control-attribution { display: none !important; }
      </style>
    </head>
    <body>
      <div id="map"></div>
      <script>
        var lat = ${coordinates.latitude};
        var lon = ${coordinates.longitude};
        
        var map = L.map('map', {
          zoomControl: true,
          attributionControl: false
        }).setView([lat, lon], 9);

        // CartoDB Dark Matter tiles for premium dark aesthetic
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
          maxZoom: 19
        }).addTo(map);

        // Simple marker for location
        var marker = L.marker([lat, lon]).addTo(map);

        ${radarUrl ? `
          var radarUrl = "${radarUrl}";
          
          var tempUrl = radarUrl.replace('{layer}', 'temp_new') + '&palette=-65:821692;-55:821692;-45:821692;-40:821692;-30:8257db;-20:208cec;-10:20c4e8;0:23dddd;10:00ff00;20:ff8800;25:ff4400;30:fc8014';
          L.tileLayer(tempUrl, { opacity: 0.35, maxZoom: 19 }).addTo(map);
          
          var cloudsUrl = radarUrl.replace('{layer}', 'clouds_new');
          L.tileLayer(cloudsUrl, { opacity: 0.6, maxZoom: 19 }).addTo(map);
          
          var windUrl = radarUrl.replace('{layer}', 'wind_new');
          L.tileLayer(windUrl, { opacity: 0.5, maxZoom: 19 }).addTo(map);
          
          var precUrl = radarUrl.replace('{layer}', 'precipitation_new');
          L.tileLayer(precUrl, { opacity: 0.9, maxZoom: 19 }).addTo(map);
        ` : ''}
      </script>
    </body>
    </html>
  `;

  return (
    <View className="w-full mt-2">
      <View className="bg-white/10 rounded-3xl p-4 md:p-6 mb-4 h-[400px] overflow-hidden">
        <View className="flex-row justify-between items-center mb-4">
          <View className="flex-row items-center gap-2">
            <Text className="text-white font-semibold text-lg tracking-wide">Live Weather Radar</Text>
            <View className="bg-black/20 px-3 py-1 rounded-full">
               <Text className="text-[10px] text-white/50">OpenStreetMap</Text>
            </View>
          </View>
        </View>
        
        <View className="flex-1 rounded-2xl overflow-hidden bg-[#111827]">
          <WebView
            originWhitelist={['*']}
            source={{ html: htmlContent }}
            style={{ backgroundColor: '#111827' }}
            containerStyle={{ borderRadius: 16, overflow: 'hidden' }}
            javaScriptEnabled={true}
            domStorageEnabled={true}
          />
        </View>
      </View>
    </View>
  );
}
