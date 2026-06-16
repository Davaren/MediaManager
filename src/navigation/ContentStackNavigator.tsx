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
} from './screens/ContentScreens';

const Stack = createNativeStackNavigator<ContentStackParamList>();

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
