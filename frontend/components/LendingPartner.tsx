import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONT } from '../lib/fonts';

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

/**
 * Brief section 5: the lender is shown as a restrained, readable disclosure line (Claude style),
 * not a big brand block. Pass `full` to show the old block where a page needs it.
 */
export default function LendingPartner({ compact = false, full = false }: { compact?: boolean; full?: boolean }) {
  if (!full) {
    return (
      <Text style={s.note} accessibilityRole="text">
        Credit is provided by our RBI-regulated lending partner, {LENDING_PARTNER.name} {LENDING_PARTNER.suffix}. Charges, APR and the Key Facts Statement are shown before you confirm. Terms apply.
      </Text>
    );
  }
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
          <Ionicons name="shield-checkmark-outline" size={14} color="#566A5F" />
          <Text style={s.trustText}>100% Safe & Secure</Text>
        </View>
        <View style={s.trustDot} />
        <View style={s.trustItem}>
          <Ionicons name="checkmark-circle-outline" size={14} color="#566A5F" />
          <Text style={s.trustText}>Compliant to RBI regulations</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  note: { fontFamily: FONT.regular, fontSize: 10, lineHeight: 14.5, color: '#8FA39A', textAlign: 'center', marginTop: 18, marginBottom: 6, paddingHorizontal: 12 },
  wrap: { marginTop: 28, paddingTop: 28, paddingBottom: 8, paddingHorizontal: 12, overflow: 'hidden', position: 'relative' },
  stripes: { position: 'absolute', top: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 9, opacity: 0.55 },
  stripe: { width: 1.5, backgroundColor: '#F2B8C6' },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { flexDirection: 'row', alignItems: 'flex-end' },
  markText: { fontFamily: FONT.headBold, fontSize: 22, fontWeight: 'normal', color: '#2E3A3F', letterSpacing: -0.5 },
  markDot: { width: 7, height: 7, borderRadius: 2, backgroundColor: '#00B97B', marginLeft: 2, marginBottom: 6 },
  divider: { width: 1.5, height: 26, backgroundColor: '#2E3A3F', opacity: 0.8 },
  suffix: { fontFamily: FONT.headBold, fontSize: 17, fontWeight: 'normal', color: '#2E3A3F' },
  caption: { fontFamily: FONT.regular, marginTop: 4, fontSize: 13, color: '#8FA39A' },
  madeIn: { fontFamily: FONT.bold, marginTop: 18, fontSize: 15, fontWeight: 'normal', color: '#7A8785' },
  trustRow: {
    marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E5ECE8',
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10,
  },
  trustItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trustText: { fontFamily: FONT.regular, fontSize: 12, color: '#566A5F' },
  trustDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#C9D3D0' },
});
