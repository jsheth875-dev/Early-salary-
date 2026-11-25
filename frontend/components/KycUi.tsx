import React from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appConfirm } from '../lib/appDialog';

/** Shared look for the KYC, eligibility and bank-details screens. */
export const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  green: '#178E6E',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  chip: '#FCF1C0',
  chipText: '#5B4A00',
  gold: '#C08A2A',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  danger: '#D2463D',
  dangerLight: '#FBE3E1',
};

export const notify = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};
export const errorText = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  const status = error?.response?.status;
  if (status === 413) return 'The photo is too large to send. Please update the app and try again.';
  if (status === 504 || status === 502) return 'The check took too long. Please try again in a minute.';
  if (status) return `${fallback} (error ${status})`;
  if (error?.request || error?.message === 'Network Error') return 'Could not reach the server. Check your internet and try again.';
  return fallback;
};
export const rupees = (n: any) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
export const shortDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const MAX_BYTES = 2 * 1024 * 1024;

/** A popup with one action button (e.g. "Complete KYC" -> opens KYC). */
export const askGo = (title: string, message: string, goLabel: string, onGo: () => void) => {
  if (Platform.OS === 'web') {
    appConfirm(title, message, goLabel, 'Later').then((ok) => { if (ok) onGo(); });
    return;
  }
  Alert.alert(title, message, [
    { text: 'Later', style: 'cancel' },
    { text: goLabel, onPress: onGo },
  ]);
};

export function StepCard({ icon, title, text, children }: { icon: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <View style={s.card}>
      <Text style={s.cardEmoji}>{icon}</Text>
      <Text style={s.cardTitle}>{title}</Text>
      <Text style={s.cardText}>{text}</Text>
      <View style={{ marginTop: 8 }}>{children}</View>
    </View>
  );
}

export function Done({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={s.doneRow}>
      <Ionicons name="checkmark-circle" size={22} color={C.mint} />
      <View style={{ flex: 1 }}>
        <Text style={s.doneTitle}>{title}</Text>
        {sub ? <Text style={s.note}>{sub}</Text> : null}
      </View>
    </View>
  );
}

export function Action({ label, busy, disabled, onPress, light }: { label: string; busy: boolean; disabled: boolean; onPress: () => void; light?: boolean }) {
  return (
    <Pressable style={[s.action, light && s.actionLight, disabled && !busy && { opacity: 0.5 }]} onPress={onPress} disabled={disabled}>
      {busy ? <ActivityIndicator color={light ? C.teal700 : '#fff'} /> : <Text style={[s.actionText, light && { color: C.teal700 }]}>{label}</Text>}
    </Pressable>
  );
}

export function Check({ checked, onPress, text }: { checked: boolean; onPress: () => void; text: string }) {
  return (
    <Pressable style={s.checkRow} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View style={[s.box, checked && s.boxOn]}>{checked ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}</View>
      <Text style={s.checkText}>{text}</Text>
    </Pressable>
  );
}

export function Field(props: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: any;
  autoCapitalize?: any;
  maxLength?: number;
}) {
  const { label, ...input } = props;
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput {...input} style={s.input} placeholderTextColor={C.inkFaint} autoCorrect={false} />
    </View>
  );
}

export const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: C.teal900 },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: '#D6E4E0', marginHorizontal: 16 },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: C.green },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 140 },
  stepRow: { gap: 8, paddingBottom: 12 },
  stepChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  stepChipActive: { backgroundColor: C.green, borderColor: C.green },
  stepChipDone: { borderColor: C.mint },
  stepChipText: { fontSize: 12.5, fontWeight: '700', color: C.ink },
  heroCard: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.line, padding: 22, alignItems: 'center', marginTop: 8 },
  heroEmoji: { fontSize: 64 },
  heroTitle: { fontSize: 24, fontWeight: '800', color: C.teal900, textAlign: 'center', marginTop: 6 },
  heroText: { fontSize: 14, color: C.inkDim, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  chip: { backgroundColor: C.chip, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { color: C.chipText, fontWeight: '800', fontSize: 13 },
  primary: { marginTop: 18, height: 54, borderRadius: 16, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  card: { backgroundColor: C.card, borderRadius: 22, borderWidth: 1, borderColor: C.line, padding: 18 },
  cardEmoji: { fontSize: 40, textAlign: 'center' },
  cardTitle: { fontSize: 20, fontWeight: '800', color: C.teal900, textAlign: 'center', marginTop: 4 },
  cardText: { fontSize: 13.5, color: C.inkDim, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  field: { marginTop: 12 },
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '700', marginBottom: 4 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 12 : 9, fontSize: 16, color: C.ink, backgroundColor: C.bg, fontWeight: '600' },
  note: { fontSize: 12, color: C.inkFaint, marginTop: 6, lineHeight: 17 },
  action: { marginTop: 14, height: 48, borderRadius: 14, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
  actionLight: { backgroundColor: C.mintLight, marginTop: 8 },
  actionText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  doneTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  infoBox: { backgroundColor: C.bg, borderRadius: 12, padding: 12, marginTop: 6 },
  infoText: { fontSize: 13, color: C.inkDim, marginTop: 2 },
  infoStrong: { color: C.ink, fontWeight: '700' },
  checkRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: C.bg, borderRadius: 12, padding: 12, marginTop: 10 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.teal700, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: C.teal700 },
  checkText: { flex: 1, fontSize: 13, color: C.ink, lineHeight: 19 },
  result: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 14, marginTop: 12, alignItems: 'flex-start' },
  resultTitle: { fontSize: 15, fontWeight: '800' },
  offerBox: { alignItems: 'center', backgroundColor: C.mintLight, borderRadius: 16, padding: 16, marginTop: 6 },
  offerLabel: { fontSize: 13, color: C.inkDim, fontWeight: '600' },
  offerAmount: { fontSize: 32, fontWeight: '900', color: C.teal900, marginTop: 2 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, backgroundColor: C.bg, borderRadius: 12, padding: 12 },
  docTitle: { fontSize: 14, fontWeight: '700', color: C.ink },
  docBtn: { backgroundColor: C.teal700, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  docBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});