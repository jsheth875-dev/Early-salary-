/** Claude card face for a user's credit card: bank gradient, chip, masked number, shine sweep. */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { getBankTheme, getDisplayBankName } from '../../lib/bankThemes';
import { ShineSweep } from './motion';
import { FONT } from '../../lib/fonts';

export type UserCard = {
  id: string; employee_id: string; cardholder_name: string; bank_name?: string; brand: string; last4: string; expiry: string;
  due_date: string; nickname: string; reminder_enabled: boolean; reminder_days_before: number; amount_due: number; created_at: string;
};

export const daysLeft = (d: string) => { const t = new Date(d).getTime(); return Number.isNaN(t) ? null : Math.ceil((t - Date.now()) / 86400000); };

export default function CardFace({ card, compact }: { card: UserCard; compact?: boolean }) {
  const t = getBankTheme(card.bank_name);
  return (
    <View style={[s.card, compact && { minHeight: 150 }]}>
      <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[s.orb, { backgroundColor: `${t.accent}33` }]} />
      <ShineSweep delay={900} every={6000} />
      <View style={s.top}>
        <Text style={[s.bank, { color: t.text }]} numberOfLines={1}>{getDisplayBankName(card.bank_name) || 'Credit card'}</Text>
        <Text style={[s.brand, { color: t.text }]}>{card.brand}</Text>
      </View>
      <View style={s.chip} />
      <Text style={[s.num, { color: t.text }]}>•••• •••• •••• {card.last4}</Text>
      <View style={s.bottom}>
        <Text style={[s.small, { color: t.muted }]} numberOfLines={1}>{card.cardholder_name}</Text>
        <Text style={[s.small, { color: t.muted }]}>{card.expiry}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 22, padding: 18, minHeight: 186, overflow: 'hidden', justifyContent: 'space-between', shadowColor: '#142C22', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 5 },
  orb: { position: 'absolute', right: -50, top: -60, width: 200, height: 200, borderRadius: 200 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  bank: { flex: 1, fontFamily: FONT.headBold, fontSize: 15 },
  brand: { fontFamily: FONT.semibold, fontSize: 12, opacity: 0.9 },
  chip: { width: 38, height: 28, borderRadius: 6, backgroundColor: '#E8C77E', marginTop: 14, opacity: 0.9 },
  num: { fontFamily: FONT.head, fontSize: 18, letterSpacing: 2, marginTop: 12 },
  bottom: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, gap: 10 },
  small: { fontFamily: FONT.medium, fontSize: 12, flexShrink: 1 },
});
