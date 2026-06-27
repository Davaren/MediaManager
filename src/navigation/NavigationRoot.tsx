import 'react-native-gesture-handler';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { isBrowser } from '../platform';
import { mobileNavigationRef } from './navigationRef';
import RootNavigator from './RootNavigator';
import WebUrlSync from './WebUrlSync';
import { useEffect } from 'react';
import { bootMarkOnce } from '../shared/bootLog';
import { noteAppLoadSecondary } from '@shell/appLoadLog';

export default function NavigationRoot() {
  useEffect(() => {
    bootMarkOnce('renderer:navigation-ready');
    noteAppLoadSecondary('navigation');
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider style={styles.root}>
        <View style={styles.root}>
          <NavigationContainer ref={mobileNavigationRef} documentTitle={{ enabled: false }}>
            <RootNavigator />
            {isBrowser() ? <WebUrlSync /> : null}
          </NavigationContainer>
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
    height: '100%',
    width: '100%',
  },
});
