import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ContentStackParamList } from '../../app/nav/types';
import { useAppSessionActions } from '../../context/AppSessionContext';
import { loadGeoRouteStyles } from '../../styles/loadStyles';
import { LibraryRouteContent } from './LibraryRouteContent';

type LibraryProps = NativeStackScreenProps<ContentStackParamList, 'Library'>;

export function LibraryScreen({ route }: LibraryProps) {
  const { setLocationFilter, setContentNavLeafId } = useAppSessionActions();
  const locationId = route.params?.locationId ?? 'all';

  useEffect(() => {
    void loadGeoRouteStyles();
  }, []);

  useEffect(() => {
    setLocationFilter(locationId);
    setContentNavLeafId(locationId === 'all' ? 'all' : `loc:${locationId}`);
    return () => setContentNavLeafId(null);
  }, [locationId, setLocationFilter, setContentNavLeafId]);

  return (
    <View style={styles.screen}>
      <div className="nav-screen-body" id="main-content">
        <LibraryRouteContent title={route.params?.title} />
      </div>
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
