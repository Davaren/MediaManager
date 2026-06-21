import { Suspense, type ComponentType } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StyleSheet } from 'react-native';
import type { ContentStackParamList } from '../app/nav/types';
import {
  LibraryScreen,
  PeopleScreen,
  PhoneBrowserScreen,
  SettingsScreen,
  TasksScreen,
  ToolScreen,
} from './screens/LazyContentScreens';
import RouteScreenFallback from './RouteScreenFallback';

const Stack = createNativeStackNavigator<ContentStackParamList>();

function withRouteSuspense<P extends object>(Screen: ComponentType<P>): ComponentType<P> {
  return function RouteSuspenseScreen(props: P) {
    return (
      <Suspense fallback={<RouteScreenFallback />}>
        <Screen {...props} />
      </Suspense>
    );
  };
}

export default function ContentStackNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        contentStyle: styles.screen,
      }}
      initialRouteName="Library"
    >
      <Stack.Screen name="Library" component={withRouteSuspense(LibraryScreen)} />
      <Stack.Screen name="People" component={withRouteSuspense(PeopleScreen)} />
      <Stack.Screen name="Tool" component={withRouteSuspense(ToolScreen)} />
      <Stack.Screen name="Settings" component={withRouteSuspense(SettingsScreen)} />
      <Stack.Screen name="Tasks" component={withRouteSuspense(TasksScreen)} />
      <Stack.Screen name="PhoneBrowser" component={withRouteSuspense(PhoneBrowserScreen)} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    minHeight: 0,
  },
});
