import '../global.css';
import { Stack } from 'expo-router';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: 'black' },
        }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="weather" />
        <Stack.Screen name="river" />
      </Stack>
    </GestureHandlerRootView>
  );
}
