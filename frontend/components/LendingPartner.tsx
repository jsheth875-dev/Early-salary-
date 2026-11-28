import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

/**
 * "Our lending partner" block shown at the bottom of the app's pages.
 * DEMO NAME: change it here (one place) when the real lending partner is signed.
 */
export const LENDING_PARTNER = {
  name: 'demolend',   // wordmark (shown in lower case, like a logo)
  suffix: 'Finance',  // after the divider
};

// Bar heights for the soft striped decoration on the right (a gentle wave)
const BARS = [40, 52, 62, 70, 76, 80, 82, 80, 76, 72, 68, 66, 66, 68, 72, 78, 84, 90];

export default function LendingPartner({ compact = false }: { compact?: boolean }) {
  return (
    <View style={[s.wrap, compact && { paddingTop: 18 }]}>
      <View pointerEvents="none" style={s.stripes}>
        {BARS.map((h, i) => (
          <View key={i} style={[s.stripe, { height: h }]} />
        ))}
      </View>

      <View style={s.logoRow}>
        <View style={s.mark}>
          <Text style={s.markText}>{LENDING_PARTNER.name}</Text>
          <View style={s.markDot} />
        </View>
        <View style={s.divider} />
        <Text style={s.suffix}>{LENDING_PARTNER.suffix}</Text>
      </View>
      <Text style={s.caption}>Our lending partner</Text>

      <Text style={s.madeIn}>Proudly made in India 🇮🇳</Text>

      <View style={s.trustRow}>
        <View style={s.trustItem}>
          <Ionicons name="shield-checkmark-outline" size={14} color="#5E7370" />
          <Text style={s.trustText}>100% Safe & Secure</Text>
        </View>
        <View style={s.trustDot} />
        <View style={s.trustItem}>
          <Ionicons name="checkmark-circle-outline" size={14} color="#5E7370" />
          <Text style={s.trustText}>Compliant to RBI regulations</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 28, paddingTop: 28, paddingBottom: 8, paddingHorizontal: 12, overflow: 'hidden', position: 'relative' },
  stripes: { position: 'absolute', top: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 9, opacity: 0.55 },
  stripe: { width: 1.5, backgroundColor: '#F2B8C6' },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { flexDirection: 'row', alignItems: 'flex-end' },
  markText: { fontSize: 22, fontWeight: '800', color: '#2E3A3F', letterSpacing: -0.5 },
  markDot: { width: 7, height: 7, borderRadius: 2, backgroundColor: '#22B57E', marginLeft: 2, marginBottom: 6 },
  divider: { width: 1.5, height: 26, backgroundColor: '#2E3A3F', opacity: 0.8 },
  suffix: { fontSize: 17, fontWeight: '700', color: '#2E3A3F' },
  caption: { marginTop: 4, fontSize: 13, color: '#94A6A2' },
  madeIn: { marginTop: 18, fontSize: 15, fontWeight: '700', color: '#7A8785' },
  trustRow: {
    marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E7EEEB',
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10,
  },
  trustItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trustText: { fontSize: 12, color: '#5E7370' },
  trustDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#C9D3D0' },
});
