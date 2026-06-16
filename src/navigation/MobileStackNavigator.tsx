import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StyleSheet } from 'react-native';
import type { MobileStackParamList } from '../app/nav/types';
import NavMenuScreen from './screens/NavMenuScreen';
import {
  LibraryScreen,
  PeopleScreen,
  PhoneBrowserScreen,
  SettingsScreen,
  TasksScreen,
  ToolScreen,
} from './screens/ContentScreens';

const Stack = createNativeStackNavigator<MobileStackParamList>();

export default function MobileStackNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: styles.screen,
      }}
      initialRouteName="NavMenu"
    >
      <Stack.Screen name="NavMenu" component={NavMenuScreen} initialParams={{ path: [] }} />
      <Stack.Screen name="Library" component={LibraryScreen} />
      <Stack.Screen name="People" component={PeopleScreen} />
      <Stack.Screen name="Tool" component={ToolScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="Tasks" component={TasksScreen} />
      <Stack.Screen name="PhoneBrowser" component={PhoneBrowserScreen} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    minHeight: 0,
  },
});
