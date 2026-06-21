import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ContentStackParamList } from '../../app/nav/types';
import { useAppSession } from '../../context/AppSessionContext';
import { loadPeopleRouteStyles } from '../../styles/loadStyles';

type PeopleProps = NativeStackScreenProps<ContentStackParamList, 'People'>;

export function PeopleScreen({ route }: PeopleProps) {
  const { renderPeople, setContentNavLeafId } = useAppSession();

  useEffect(() => {
    void loadPeopleRouteStyles();
  }, []);

  useEffect(() => {
    setContentNavLeafId('people');
    return () => setContentNavLeafId(null);
  }, [setContentNavLeafId]);

  return (
    <View style={styles.screen}>
      <div className="nav-screen-body">{renderPeople(route.params ?? {})}</div>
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
