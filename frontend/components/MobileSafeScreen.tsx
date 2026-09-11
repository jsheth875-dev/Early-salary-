import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type MobileSafeScreenProps = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export default function MobileSafeScreen({ children, style }: MobileSafeScreenProps) {
  return (
    <SafeAreaView edges={['top']} style={style}>
      {children}
    </SafeAreaView>
  );
}
