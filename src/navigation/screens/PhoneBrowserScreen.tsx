import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ContentStackParamList } from '../../app/nav/types';
import { useAppSession } from '../../context/AppSessionContext';
import { loadPhoneFeatureStyles } from '../../styles/loadStyles';

type PhoneProps = NativeStackScreenProps<ContentStackParamList, 'PhoneBrowser'>;

export function PhoneBrowserScreen({ route }: PhoneProps) {
  const { renderPhoneBrowser } = useAppSession();

  useEffect(() => {
    void loadPhoneFeatureStyles();
  }, []);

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
