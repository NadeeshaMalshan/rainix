import React from 'react';
import { View, LogBox } from 'react-native';

LogBox.ignoreLogs([
  "InteractionManager has been deprecated"
]);

import LandingScreen from '../components/LandingScreen';

export default function App() {
  return (
    <View style={{ flex: 1, backgroundColor: 'black' }}>
      <LandingScreen />
    </View>
  );
}
