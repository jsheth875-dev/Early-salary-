import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppDialog, closeAppDialog, installWebAlert, subscribeAppDialog } from '../lib/appDialog';
import { FONT } from '../lib/fonts';

/** Our own popup (replaces the browser's "site says" box). Mounted once in app/_layout.tsx. */
export default function AppDialogHost() {
  const [dialog, setDialog] = useState<AppDialog | null>(null);

  useEffect(() => {
    installWebAlert();
    return subscribeAppDialog(setDialog);
  }, []);

  if (!dialog) return null;
  const press = (onPress?: () => void) => {
    closeAppDialog(dialog.id);
    onPress?.();
  };
  const cancelBtn = dialog.buttons.find((b) => b.style === 'cancel');

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => press(cancelBtn?.onPress)}>
      <View style={st.back}>
        <View style={st.card}>
          {dialog.title ? <Text style={st.title}>{dialog.title}</Text> : null}
          {dialog.message ? <Text style={st.message}>{dialog.message}</Text> : null}
          <View style={[st.row, dialog.buttons.length > 2 && { flexDirection: 'column' }]}>
            {dialog.buttons.map((b, i) => {
              const primary = b.style !== 'cancel' && i === dialog.buttons.length - 1;
              return (
                <Pressable
                  key={`${b.text}-${i}`}
                  onPress={() => press(b.onPress)}
                  style={({ pressed }) => [
                    st.btn,
                    primary ? (b.style === 'destructive' ? st.btnDanger : st.btnPrimary) : st.btnLight,
                    pressed && { opacity: 0.85 },
                  ]}
                  accessibilityRole="button"
                >
                  <Text style={[st.btnText, primary ? { color: '#fff' } : { color: b.style === 'destructive' ? '#B3261E' : '#03553F' }]}>
                    {b.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  back: { flex: 1, backgroundColor: 'rgba(8, 30, 26, 0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%', maxWidth: 380, backgroundColor: '#fff', borderRadius: 22, padding: 22,
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 10,
  },
  title: { fontFamily: FONT.headBold, fontSize: 18, fontWeight: 'normal', color: '#101C17', marginBottom: 8 },
  message: { fontFamily: FONT.regular, fontSize: 14.5, lineHeight: 21, color: '#4A5E5B' },
  row: { flexDirection: 'row', gap: 10, marginTop: 20 },
  btn: { flex: 1, minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  btnPrimary: { backgroundColor: '#03553F' },
  btnDanger: { backgroundColor: '#B3261E' },
  btnLight: { backgroundColor: '#E8F3EF' },
  btnText: { fontFamily: FONT.extrabold, fontSize: 15, fontWeight: 'normal' },
});