import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ContentStackParamList } from '../../app/nav/types';
import { useAppSession } from '../../context/AppSessionContext';
import NavScreenHeader from '../NavScreenHeader';

type TasksProps = NativeStackScreenProps<ContentStackParamList, 'Tasks'>;

export function TasksScreen(_props: TasksProps) {
  const { renderTasks } = useAppSession();
  return (
    <View style={styles.screen}>
      <NavScreenHeader title="Tasks" />
      <div className="nav-screen-body">{renderTasks()}</div>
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
