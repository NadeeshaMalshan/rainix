import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Switch } from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';

export default function SettingsScreen() {
  const router = useRouter();
  const [showFahrenheit, setShowFahrenheit] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Feather name="chevron-left" size={28} color="#60A5FA" />
        </TouchableOpacity>
        <Text style={styles.title}>Weather settings</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.label}>Show Fahrenheit</Text>
          <Switch
            value={showFahrenheit}
            onValueChange={setShowFahrenheit}
            trackColor={{ false: '#3e3e3e', true: '#60A5FA' }}
            thumbColor={'#ffffff'}
          />
        </View>
        <View style={[styles.row, { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' }]}>
          <Text style={styles.label}>Auto refresh</Text>
          <Switch
            value={autoRefresh}
            onValueChange={setAutoRefresh}
            trackColor={{ false: '#3e3e3e', true: '#60A5FA' }}
            thumbColor={'#ffffff'}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'black',
    paddingTop: 50,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  backButton: {
    padding: 8,
    marginRight: 8,
    marginLeft: -8,
  },
  title: {
    color: '#93c5fd',
    fontSize: 24,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#1c1c1e',
    borderRadius: 24,
    marginHorizontal: 16,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
  },
  label: {
    color: 'white',
    fontSize: 16,
    fontWeight: '400',
  },
});
