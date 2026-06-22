import { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { buildNavTree } from '../../app/nav/buildNavTree';
import type { MobileStackParamList } from '../../app/nav/types';
import { useAppSession } from '../../context/AppSessionContext';
import { useBackgroundTaskState } from '../../context/BackgroundTasks';
import { navigateFromAction } from '../navigateFromAction';
import NavMenuList from '../NavMenuList';
import BrowseLocationsSection from '../BrowseLocationsSection';

type Props = NativeStackScreenProps<MobileStackParamList, 'NavMenu'>;

export default function NavMenuScreen({ navigation, route }: Props) {
  const { locations, reviewBadgeCount, activeNavLeafId } = useAppSession();
  const { visibleTasks, runningTasks } = useBackgroundTaskState();
  const path = route.params?.path ?? [];

  const nodes = useMemo(
    () =>
      buildNavTree(locations, path, {
        review: reviewBadgeCount,
        tasks: visibleTasks.length,
        tasksRunning: runningTasks.length,
      }),
    [locations, path, reviewBadgeCount, visibleTasks.length, runningTasks.length],
  );

  const handleBranch = useCallback(
    (nextPath: typeof path) => {
      navigation.push('NavMenu', { path: nextPath });
    },
    [navigation],
  );

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const handleLeaf = useCallback(
    (node: Extract<(typeof nodes)[number], { kind: 'leaf' }>) => {
      navigateFromAction(navigation, node.action);
    },
    [navigation],
  );

  const showLocationsPanel = path[0] === 'browse' && path.length === 1;

  useEffect(() => {
    if (path.length === 0) {
      navigation.replace('People', { tab: 'people' });
    }
  }, [path.length, navigation]);

  if (path.length === 0) {
    return <View style={styles.screen} />;
  }

  return (
    <View style={styles.screen}>
      <NavMenuList
        nodes={nodes}
        path={path}
        locations={locations}
        onBranch={handleBranch}
        onLeaf={handleLeaf}
        onBack={path.length > 1 ? handleBack : undefined}
        activeLeafId={activeNavLeafId}
        locationsPanel={showLocationsPanel ? <BrowseLocationsSection /> : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    minHeight: 0,
    height: '100%',
    width: '100%',
  },
});
