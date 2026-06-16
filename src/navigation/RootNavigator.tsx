import { StyleSheet, View } from 'react-native';
import { useViewport } from '../hooks/useViewport';
import { usesStackNavigation } from '../platform';
import ShellScreen from './ShellScreen';
import MobileShellLayout from './MobileShellLayout';
import MobileStackNavigator from './MobileStackNavigator';

export default function RootNavigator() {
  const { layout } = useViewport();
  const stackNav = usesStackNavigation(layout);

  if (!stackNav) {
    return <ShellScreen />;
  }

  return (
    <View style={styles.root}>
      <MobileShellLayout>
        <MobileStackNavigator />
      </MobileShellLayout>
    </View>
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
