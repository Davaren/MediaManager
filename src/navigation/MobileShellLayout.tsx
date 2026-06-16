import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import MobileBottomNav from './MobileBottomNav';

interface Props {
  children: ReactNode;
}

export default function MobileShellLayout({ children }: Props) {
  return (
    <View style={styles.layout} className="mobile-shell-layout">
      <View style={styles.content} className="mobile-shell-content">
        {children}
      </View>
      <MobileBottomNav />
    </View>
  );
}

const styles = StyleSheet.create({
  layout: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  content: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
});
