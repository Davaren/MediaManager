import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ContentStackParamList } from '../../app/nav/types';
import { useAppSession } from '../../context/AppSessionContext';
import NavScreenHeader from '../NavScreenHeader';

type LibraryProps = NativeStackScreenProps<ContentStackParamList, 'Library'>;
type PeopleProps = NativeStackScreenProps<ContentStackParamList, 'People'>;
type ToolProps = NativeStackScreenProps<ContentStackParamList, 'Tool'>;
type SettingsProps = NativeStackScreenProps<ContentStackParamList, 'Settings'>;
type TasksProps = NativeStackScreenProps<ContentStackParamList, 'Tasks'>;
type PhoneProps = NativeStackScreenProps<ContentStackParamList, 'PhoneBrowser'>;

export function LibraryScreen({ route }: LibraryProps) {
  const { renderLibrary, setLocationFilter, setContentNavLeafId } = useAppSession();
  const locationId = route.params?.locationId ?? 'all';

  useEffect(() => {
    setLocationFilter(locationId);
    setContentNavLeafId(locationId === 'all' ? 'all' : `loc:${locationId}`);
    return () => setContentNavLeafId(null);
  }, [locationId, setLocationFilter, setContentNavLeafId]);

  return (
    <View style={styles.screen}>
      <div className="nav-screen-body" id="main-content">
        {renderLibrary({ locationId, title: route.params?.title })}
      </div>
    </View>
  );
}

export function PeopleScreen({ route }: PeopleProps) {
  const { renderPeople, setContentNavLeafId } = useAppSession();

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

export function ToolScreen({ route }: ToolProps) {
  const { renderTool, setContentNavLeafId } = useAppSession();
  const tool = route.params.tool;

  useEffect(() => {
    setContentNavLeafId(`tool:${tool}`);
    return () => setContentNavLeafId(null);
  }, [tool, setContentNavLeafId]);

  return (
    <View style={styles.screen}>
      <div className="nav-screen-body">{renderTool(tool)}</div>
    </View>
  );
}

export function SettingsScreen({ route }: SettingsProps) {
  const { renderSettings, setContentNavLeafId } = useAppSession();
  const section = route.params.section;

  useEffect(() => {
    setContentNavLeafId(`settings:${section}`);
    return () => setContentNavLeafId(null);
  }, [section, setContentNavLeafId]);

  return (
    <View style={styles.screen}>
      <div className="nav-screen-body">{renderSettings(section)}</div>
    </View>
  );
}

export function TasksScreen(_props: TasksProps) {
  const { renderTasks } = useAppSession();
  return (
    <View style={styles.screen}>
      <NavScreenHeader title="Tasks" />
      <div className="nav-screen-body">{renderTasks()}</div>
    </View>
  );
}

export function PhoneBrowserScreen({ route }: PhoneProps) {
  const { renderPhoneBrowser } = useAppSession();
  return (
    <View style={styles.screen}>
      <div className="nav-screen-body">{renderPhoneBrowser(route.params)}</div>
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
