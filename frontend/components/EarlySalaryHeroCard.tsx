import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

/**
 * Dashboard "Advance salary within 5 min" card. One button walks the employee through:
 *   1. START KYC (PAN, Aadhaar, selfie) -> 2. CHECK ELIGIBILITY -> 3. ADD BANK ACCOUNT -> 4. GET EARLY SALARY
 * The fee range and the amounts come from the admin's settings (through the server).
 */

export type HeroStep = 'kyc' | 'eligibility' | 'bank' | 'apply' | 'blocked' | 'retry';

const C = {
  white: '#FFFFFF',
  dim: 'rgba(255,255,255,0.72)',
  pill: 'rgba(255,255,255,0.12)',
  ink: '#0E2321',
  inkFaint: '#7A8B88',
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
  const art = Math.max(130, Math.min(200, cardWidth * 0.44));
  const headline = cardWidth < 360 ? 26 : cardWidth < 400 ? 29 : 32;
  const button = BUTTON[step];

  return (
    <View style={s.wrap}>
      {/* Illustration (behind the text and the white bar) */}
      <View pointerEvents="none" style={[s.art, { width: art, height: art * 1.05, bottom: 52 }]}>
        <HeroPerson />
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
        <Text style={[s.status, { maxWidth: cardWidth * 0.55 }]} numberOfLines={2}>{statusText}</Text>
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

/** Original flat illustration: a smiling professional with a laptop, coins and sparkles. */
function HeroPerson() {
  const star = (x: number, y: number, r: number) =>
    `M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r} Z`;
  return (
    <Svg width="100%" height="100%" viewBox="0 0 200 210">
      {/* coins + sparkles */}
      <Circle cx={182} cy={22} r={7} fill={C.gold} opacity={0.85} />
      <Circle cx={164} cy={52} r={12} fill={C.gold} />
      <Circle cx={168} cy={52} r={7} fill={C.goldLight} opacity={0.5} />
      <Circle cx={142} cy={42} r={5} fill={C.goldLight} />
      <Circle cx={170} cy={104} r={9} fill={C.gold} opacity={0.75} />
      <Circle cx={160} cy={84} r={3} fill={C.goldLight} opacity={0.7} />
      <Circle cx={140} cy={98} r={3.5} fill={C.goldLight} />
      <Path d={star(150, 66, 7)} fill={C.goldLight} />
      <Path d={star(186, 80, 8)} fill={C.goldLight} />
      {/* body */}
      <Path d="M28 210 C30 156 56 134 100 128 C144 134 170 156 172 210 Z" fill="#3F4D59" />
      <Path d="M82 131 Q100 176 118 131 L112 128 Q100 150 88 128 Z" fill="#F4F5F7" />
      <Path d="M80 131 L94 175 L86 210 L64 210 L70 150 Z" fill="#33414C" />
      <Path d="M120 131 L106 175 L114 210 L136 210 L130 150 Z" fill="#33414C" />
      {/* neck + head */}
      <Rect x={91} y={104} width={18} height={26} rx={6} fill="#E3A47E" />
      <Ellipse cx={100} cy={78} rx={30} ry={34} fill="#F1B590" />
      <Ellipse cx={70} cy={84} rx={6} ry={8} fill="#E3A47E" />
      <Ellipse cx={130} cy={84} rx={6} ry={8} fill="#E3A47E" />
      {/* hair */}
      <Path d="M68 78 C62 46 82 32 102 36 C112 28 132 34 134 50 C140 60 136 72 132 80 C130 66 124 58 112 58 C100 54 84 58 74 70 Z" fill="#1E2A30" />
      {/* face */}
      <Path d="M84 72 Q90 69 95 72" stroke="#1E2A30" strokeWidth={2.4} fill="none" strokeLinecap="round" />
      <Path d="M105 72 Q110 69 116 72" stroke="#1E2A30" strokeWidth={2.4} fill="none" strokeLinecap="round" />
      <Circle cx={90} cy={80} r={2.6} fill="#1E2A30" />
      <Circle cx={110} cy={80} r={2.6} fill="#1E2A30" />
      <Path d="M101 80 L96 91 L102 91" stroke="#B9775A" strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M88 97 Q100 109 113 97 Z" fill="#FFFFFF" stroke="#9C4A36" strokeWidth={1.6} strokeLinejoin="round" />
      {/* laptop + hands */}
      <G>
        <Path d="M14 146 L72 136 L90 204 L30 212 Z" fill="#D5DADF" />
        <Path d="M20 149 L69 141 L85 199 L34 206 Z" fill="#E6E9EC" />
        <Circle cx={53} cy={172} r={4.5} fill="#FFFFFF" />
        <Ellipse cx={86} cy={200} rx={9} ry={6} fill="#F1B590" />
        <Path d="M128 194 C136 186 150 184 156 190 C150 196 138 200 128 200 Z" fill="#F1B590" />
      </G>
    </Svg>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'relative', minHeight: 300 },
  art: { position: 'absolute', right: -6 },
  labelRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', alignSelf: 'flex-start' },
  label: { fontSize: 13, color: C.dim, fontWeight: '500' },
  amount: { fontSize: 13, color: C.white, fontWeight: '800' },
  headline: { color: C.white, fontWeight: '800', marginTop: 18, letterSpacing: -0.5 },
  pill: { alignSelf: 'flex-start', marginTop: 14, backgroundColor: C.pill, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { color: 'rgba(255,255,255,0.88)', fontSize: 12.5, fontWeight: '500' },
  status: { marginTop: 10, color: C.dim, fontSize: 12, lineHeight: 16 },
  bar: {
    marginTop: 18, backgroundColor: C.white, borderRadius: 18, paddingVertical: 12, paddingLeft: 14, paddingRight: 10,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4,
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