import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

// The person with the laptop and the sparkles, taken from the hero poster (transparent edges so it
// blends into the card's green). 600 x 480 px.
const HERO_PERSON = require('../assets/images/hero-person.png');
const HERO_PERSON_RATIO = 600 / 480;

/**
 * Dashboard "Advance salary within 5 min" card. One button walks the employee through:
 *   1. START KYC (PAN, Aadhaar, selfie) -> 2. CHECK ELIGIBILITY -> 3. ADD BANK ACCOUNT -> 4. GET EARLY SALARY
 * The fee range and the amounts come from the admin's settings (through the server).
 */

export type HeroStep = 'kyc' | 'eligibility' | 'bank' | 'apply' | 'blocked' | 'retry';

// The card sits on a white-to-light-pista background, so its text is dark.
const C = {
  white: '#FFFFFF',
  text: '#1C211E',
  dim: '#5C6460',
  pill: 'rgba(110,160,60,0.14)',
  ink: '#1C211E',
  inkFaint: '#5C6460',
  orange: '#F07214',
  orangeDark: '#D9600A',
  goldTile: '#FBEBCC',
  gold: '#C9963A',
  goldLight: '#E2B04F',
};

const BUTTON: Record<HeroStep, { label: string; icon: string }> = {
  kyc: { label: 'START KYC', icon: 'shield-check' },
  eligibility: { label: 'CHECK ELIGIBILITY', icon: 'clipboard-check' },
  bank: { label: 'ADD BANK ACCOUNT', icon: 'bank' },
  apply: { label: 'GET EARLY SALARY', icon: 'cash-fast' },
  blocked: { label: 'VIEW DETAILS', icon: 'information' },
  retry: { label: 'RETRY', icon: 'refresh' },
};

export default function EarlySalaryHeroCard({
  step,
  availableText,
  statusText,
  feeText,
  onPress,
  onInfo,
}: {
  step: HeroStep;
  availableText?: string;
  statusText?: string;
  feeText: string;
  onPress: () => void;
  onInfo?: () => void;
}) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width, 560);
  const headline = cardWidth < 360 ? 26 : cardWidth < 400 ? 29 : 32;
  // The man is sized like on the poster: from near the top of the card down to the white bar, his face
  // just to the right of the headline. The card itself keeps its size; his far right (sparkles) may run
  // past the card edge, where it fades out.
  const [box, setBox] = useState({ w: cardWidth - 40, h: 300 });
  const headlineEnd = Math.min(cardWidth * 0.62, headline * 7.7);
  const SHIFT = 0.12; // part of the picture past the right edge
  const art = Math.round(Math.max(170, Math.min(
    330,
    (box.w - headlineEnd - 6) / 0.44,     // face (44% into the picture) stays right of the headline
    (box.h - 52 + 8) * HERO_PERSON_RATIO, // top of the picture near the top of the card
  )));
  const button = BUTTON[step];

  return (
    <View
      style={s.wrap}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (Math.abs(w - box.w) > 1 || Math.abs(h - box.h) > 1) setBox({ w, h });
      }}
    >
      {/* Illustration (behind the text and the white bar) */}
      <View pointerEvents="none" style={[s.art, { width: art, height: art / HERO_PERSON_RATIO, bottom: 52, right: -Math.round(art * SHIFT) }]}>
        <Image source={HERO_PERSON} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
      </View>

      <Pressable onPress={onInfo} disabled={!onInfo} style={s.labelRow} hitSlop={8}>
        <Text style={s.label}>Available early salary</Text>
        <Ionicons name="information-circle-outline" size={15} color={C.dim} style={{ marginLeft: 6 }} />
        {availableText ? <Text style={s.amount}>{`  ·  ${availableText}`}</Text> : null}
      </Pressable>

      <Text style={[s.headline, { fontSize: headline, lineHeight: headline * 1.12, maxWidth: cardWidth * 0.62 }]}>
        Advance salary{'\n'}within 5 min
      </Text>

      <View style={s.pill}>
        <Text style={s.pillText}>For Corporate Employees</Text>
      </View>

      {statusText ? (
        <Text style={[s.status, { maxWidth: Math.max(150, box.w - art * 0.8) }]} numberOfLines={3}>{statusText}</Text>
      ) : null}

      <View style={s.bar}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.barTitle} numberOfLines={1}>Get money now</Text>
          <Text style={s.barSub} numberOfLines={2}>Reaches your account in 5 minutes · {feeText}</Text>
        </View>
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [s.button, pressed && { backgroundColor: C.orangeDark }]}
          accessibilityRole="button"
          accessibilityLabel={button.label}
        >
          <MaterialCommunityIcons name={button.icon as any} size={16} color={C.white} />
          <Text style={s.buttonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{button.label}</Text>
        </Pressable>
        <View style={s.bolt}>
          <MaterialCommunityIcons name="lightning-bolt" size={16} color={C.gold} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'relative', minHeight: 300 },
  art: { position: 'absolute' },
  labelRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', alignSelf: 'flex-start' },
  label: { fontSize: 13, color: C.dim, fontWeight: '500' },
  amount: { fontSize: 13, color: C.text, fontWeight: '800' },
  headline: { color: C.text, fontWeight: '800', marginTop: 18, letterSpacing: -0.5 },
  pill: { alignSelf: 'flex-start', marginTop: 14, backgroundColor: C.pill, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { color: '#1C211E', fontSize: 12.5, fontWeight: '600' },
  status: { marginTop: 10, color: C.dim, fontSize: 12, lineHeight: 16 },
  bar: {
    marginTop: 18, backgroundColor: C.white, borderRadius: 18, paddingVertical: 12, paddingLeft: 14, paddingRight: 10,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderColor: '#E6F0DC',
    shadowColor: '#4F7F30', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  barTitle: { fontSize: 15, fontWeight: '800', color: C.ink },
  barSub: { fontSize: 11, color: C.inkFaint, marginTop: 2, lineHeight: 14 },
  button: {
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.orange, borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 10, maxWidth: 190,
  },
  buttonText: { color: C.white, fontWeight: '900', fontSize: 12.5, letterSpacing: 0.3, flexShrink: 1 },
  bolt: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.goldTile, alignItems: 'center', justifyContent: 'center' },
});
