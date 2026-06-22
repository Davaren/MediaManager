import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ContentStackParamList } from '../../app/nav/types';
import type { SettingsTab } from '../../components/SettingsView';
import { useAppSessionActions } from '../../context/AppSessionContext';
import { loadSettingsRouteStyles } from '../../styles/loadStyles';
import { SettingsRouteContent } from './SettingsRouteContent';

type SettingsProps = NativeStackScreenProps<ContentStackParamList, 'Settings'>;

export function SettingsScreen({ route }: SettingsProps) {
  const { setContentNavLeafId } = useAppSessionActions();
  const section = route.params.section as SettingsTab;

  useEffect(() => {
    void loadSettingsRouteStyles();
  }, []);

  useEffect(() => {
    setContentNavLeafId(`settings:${section}`);
    return () => setContentNavLeafId(null);
  }, [section, setContentNavLeafId]);

  return (
    <View style={styles.screen}>
      <div className="nav-screen-body">
        <SettingsRouteContent section={section} />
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
