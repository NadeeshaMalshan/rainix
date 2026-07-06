import '../global.css';
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { registerBackgroundTasksAsync } from '../utils/backgroundTasks';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  useEffect(() => {
    registerBackgroundTasksAsync();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: 'black' }
        }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="weather" />
        <Stack.Screen name="river" />
        <Stack.Screen name="pick-city" />
      </Stack>
    </GestureHandlerRootView>
  );
}

