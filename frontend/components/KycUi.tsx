import React from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appConfirm } from '../lib/appDialog';
import { LinearGradient } from 'expo-linear-gradient';
import { FONT } from '../lib/fonts';
import { EmojiTile, LineIcon } from './claude/icons';
import { Reveal } from './claude/motion';

/** Shared look for the KYC, eligibility and bank-details screens. */
export const C = {
  bg: '#F7F9F8',
  card: '#FFFFFF',
  teal900: '#003D2B',
  teal700: '#046A4D',
  green: '#046A4D',
  mint: '#00B97B',
  mintLight: '#E4F4EE',
  chip: '#FCF1C0',
  chipText: '#5B4A00',
  gold: '#B38B45',
  ink: '#101C17',
  inkDim: '#566A5F',
  inkFaint: '#8FA39A',
  line: '#E5ECE8',
  danger: '#C62B3A',
  dangerLight: '#FBE9EB',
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
    <Reveal><View style={s.card}>
      <View style={{ alignItems: 'center' }}>{EmojiTile({ emoji: icon, size: 56 }) || <Text style={s.cardEmoji}>{icon}</Text>}</View>
      <Text style={s.cardTitle}>{title}</Text>
      <Text style={s.cardText}>{text}</Text>
      <View style={{ marginTop: 8 }}>{children}</View>
    </View></Reveal>
  );
}

export function Done({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={s.doneRow}>
      <View style={s.doneDot}><LineIcon glyph="check" size={14} color="#fff" strokeWidth={2.6} /></View>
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
      {!light ? <LinearGradient colors={['#0A8F63', '#046A4D', '#03553F']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} /> : null}
      {busy ? <ActivityIndicator color={light ? C.teal700 : '#fff'} /> : <Text style={[s.actionText, light && { color: C.teal700 }]}>{label.replace(/\s*→$/, '')}</Text>}
    </Pressable>
  );
}

export function Check({ checked, onPress, text }: { checked: boolean; onPress: () => void; text: string }) {
  return (
    <Pressable style={s.checkRow} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View style={[s.box, checked && s.boxOn]}>{checked ? <LineIcon glyph="check" size={14} color="#fff" strokeWidth={2.6} /> : null}</View>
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
  back: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontFamily: FONT.extrabold, fontSize: 16, fontWeight: 'normal', color: C.ink },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: C.line, marginHorizontal: 16, overflow: 'hidden' },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: C.mint },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 140, width: '100%', maxWidth: 720, alignSelf: 'center' },
  stepRow: { gap: 8, paddingBottom: 12 },
  stepChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  stepChipActive: { backgroundColor: C.teal700, borderColor: C.teal700 },
  stepChipDone: { borderColor: C.mint },
  stepChipText: { fontFamily: FONT.bold, fontSize: 12.5, fontWeight: 'normal', color: C.ink },
  heroCard: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.line, padding: 22, alignItems: 'center', marginTop: 8, shadowColor: '#142C22', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  heroEmoji: { fontFamily: FONT.regular, fontSize: 64 },
  heroTitle: { fontFamily: FONT.headBold, fontSize: 24, fontWeight: 'normal', color: C.teal900, textAlign: 'center', marginTop: 6 },
  heroText: { fontFamily: FONT.regular, fontSize: 14, color: C.inkDim, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  chip: { backgroundColor: '#FAF1DF', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontFamily: FONT.semibold, color: '#7F5F22', fontWeight: 'normal', fontSize: 12.5 },
  primary: { marginTop: 18, height: 52, borderRadius: 15, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: FONT.extrabold, color: '#fff', fontSize: 15, fontWeight: 'normal' },
  card: { backgroundColor: C.card, borderRadius: 22, borderWidth: 1, borderColor: C.line, padding: 18 },
  cardEmoji: { fontFamily: FONT.regular, fontSize: 40, textAlign: 'center' },
  cardTitle: { fontFamily: FONT.headBold, fontSize: 19, fontWeight: 'normal', color: C.ink, textAlign: 'center', marginTop: 12 },
  cardText: { fontFamily: FONT.regular, fontSize: 13.5, color: C.inkDim, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  field: { marginTop: 12 },
  fieldLabel: { fontFamily: FONT.bold, fontSize: 12, color: C.inkDim, fontWeight: 'normal', marginBottom: 4 },
  input: { fontFamily: FONT.semibold, borderWidth: 1.5, borderColor: C.line, borderRadius: 13, paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 12 : 9, fontSize: 16, color: C.ink, backgroundColor: C.bg, fontWeight: 'normal' },
  note: { fontFamily: FONT.regular, fontSize: 12, color: C.inkFaint, marginTop: 6, lineHeight: 17 },
  action: { marginTop: 14, height: 50, borderRadius: 15, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  actionLight: { backgroundColor: C.card, borderWidth: 1.5, borderColor: '#BFE6D5', marginTop: 8 },
  actionText: { fontFamily: FONT.extrabold, color: '#fff', fontSize: 15, fontWeight: 'normal' },
  doneDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  doneTitle: { fontFamily: FONT.bold, fontSize: 15, fontWeight: 'normal', color: C.ink },
  infoBox: { backgroundColor: C.bg, borderRadius: 12, padding: 12, marginTop: 6 },
  infoText: { fontFamily: FONT.regular, fontSize: 13, color: C.inkDim, marginTop: 2 },
  infoStrong: { color: C.ink, fontWeight: '700' },
  checkRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: C.bg, borderRadius: 12, padding: 12, marginTop: 10 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.6, borderColor: '#7FD6B2', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: C.teal700 },
  checkText: { fontFamily: FONT.regular, flex: 1, fontSize: 13, color: C.ink, lineHeight: 19 },
  result: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 14, marginTop: 12, alignItems: 'flex-start' },
  resultTitle: { fontFamily: FONT.extrabold, fontSize: 15, fontWeight: 'normal' },
  offerBox: { alignItems: 'center', backgroundColor: C.mintLight, borderRadius: 16, padding: 16, marginTop: 6 },
  offerLabel: { fontFamily: FONT.semibold, fontSize: 13, color: C.inkDim, fontWeight: 'normal' },
  offerAmount: { fontFamily: FONT.headBold, fontSize: 32, fontWeight: 'normal', color: C.teal900, marginTop: 2 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, backgroundColor: C.bg, borderRadius: 12, padding: 12 },
  docTitle: { fontFamily: FONT.bold, fontSize: 14, fontWeight: 'normal', color: C.ink },
  docBtn: { backgroundColor: C.teal700, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  docBtnText: { fontFamily: FONT.bold, color: '#fff', fontWeight: 'normal', fontSize: 13 },
});