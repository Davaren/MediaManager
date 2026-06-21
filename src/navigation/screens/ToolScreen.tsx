import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ContentStackParamList } from '../../app/nav/types';
import { useAppSession } from '../../context/AppSessionContext';
import { loadWizardFeatureStyles } from '../../styles/loadStyles';

type ToolProps = NativeStackScreenProps<ContentStackParamList, 'Tool'>;

export function ToolScreen({ route }: ToolProps) {
  const { renderTool, setContentNavLeafId } = useAppSession();
  const tool = route.params.tool;

  useEffect(() => {
    void loadWizardFeatureStyles();
  }, []);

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

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    minHeight: 0,
    height: '100%',
    width: '100%',
  },
});
