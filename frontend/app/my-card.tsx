/**
 * My Card, Claude design. Two parts:
 *  1. The employer benefits card. There is no card-issuing or wallet-spend API yet, so the card
 *     is shown as "not issued yet" (no fake balances, no fake spends).
 *  2. HDFC Bank PIXEL (the HDFC workflow): opens /pixel, /pixel-apply and /pixel-track, behind the
 *     admin "pixel" switch.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../lib/session';
import { featureOn, useAppMode } from '../lib/appMode';
import PixelCardArt from '../components/claude/PixelCardArt';
import { Banner, Card, ClaudeScreen, MenuRow, SectionTitle } from '../components/claude/ui';
import { Float, Reveal, ShineSweep } from '../components/claude/motion';
import { Glyph, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P } from '../lib/emerald';

const PERKS: { label: string; glyph: Glyph; tone: Tone }[] = [
  { label: 'Meals', glyph: 'cup', tone: 'orange' }, { label: 'Fuel', glyph: 'gas', tone: 'copper' }, { label: 'Wellness', glyph: 'sparkle', tone: 'pink' },
  { label: 'Shopping', glyph: 'bag', tone: 'purple' }, { label: 'Mobile', glyph: 'mobile', tone: 'emerald' },
];

/* My Card is the Advance Money prepaid card inside the app (public/claude/m/my-card.html, server /api/v2/card).
   Old links and notifications to /my-card open it there. */
export default function MyCard() {
  return <Redirect href={{ pathname: '/', params: { r: 'mycard' } } as any} />;
}

export function MyCardBenefitsPreview() {
  const { user } = useAuth();
  const mode = useAppMode();
  const name = String((user as any)?.name || 'Your name').toUpperCase();
  const pixel = featureOn(mode, 'pixel');

  return (
    <ClaudeScreen title="My Card" subtitle="Benefits card and credit cards">
      <Reveal>
        <View style={s.card}>
          <LinearGradient colors={[EM[600], EM[800], EM[900]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <View style={s.orb} />
          <ShineSweep delay={800} every={5600} />
          <View style={s.top}><Text style={s.brand}>Advance Money</Text><Text style={s.kind}>BENEFITS</Text></View>
          <View style={s.chip} />
          <Text style={s.num}>•••• •••• •••• ••••</Text>
          <View style={s.bottom}><Text style={s.holder} numberOfLines={1}>{name}</Text><Text style={s.status}>Not issued yet</Text></View>
        </View>
      </Reveal>
      <Banner tone="info">Your benefits card appears here once your employer issues it. Spends will show by category below.</Banner>
      <SectionTitle>Categories</SectionTitle>
      <View style={s.perks}>
        {PERKS.map((p) => (
          <View key={p.label} style={s.perk}>
            <TileIcon glyph={p.glyph} tone={p.tone} size={38} />
            <Text style={s.perkT}>{p.label}</Text>
          </View>
        ))}
      </View>

      {pixel ? (
        <>
          <SectionTitle>HDFC Bank PIXEL</SectionTitle>
          <TouchableOpacity onPress={() => router.push('/pixel' as any)} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel="HDFC Bank PIXEL credit cards">
            <Reveal index={1}>
              <View style={s.pixelWrap}>
                <Float amplitude={4}><PixelCardArt name={name} colors={['#FF5FA2', '#B0127A', '#5C0A44']} network="VISA" width={260} /></Float>
                <Text style={s.pixelT}>A credit card you design in the app</Text>
                <Text style={s.pixelS}>Choose your billing cycle, card colour and network. Issued by HDFC Bank.</Text>
              </View>
            </Reveal>
          </TouchableOpacity>
          <Card>
            <MenuRow icon="card-outline" title="Explore PIXEL" onPress={() => router.push('/pixel' as any)} />
            <MenuRow icon="checkmark-circle-outline" title="Check eligibility and apply" onPress={() => router.push('/pixel-apply' as any)} />
            <MenuRow icon="time-outline" title="Track my application" onPress={() => router.push('/pixel-track' as any)} last />
          </Card>
        </>
      ) : null}

      <SectionTitle>Your other cards</SectionTitle>
      <Card><MenuRow icon="card-outline" title="Credit card dues" subtitle="Track due dates and get reminders" onPress={() => router.push('/credit-card' as any)} last /></Card>
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 22, padding: 18, minHeight: 190, overflow: 'hidden', justifyContent: 'space-between', marginBottom: 12, shadowColor: '#142C22', shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 5 },
  orb: { position: 'absolute', right: -50, top: -60, width: 210, height: 210, borderRadius: 210, backgroundColor: 'rgba(0,214,143,0.25)' },
  top: { flexDirection: 'row', justifyContent: 'space-between' },
  brand: { fontFamily: FONT.headBold, fontSize: 15, color: '#fff' },
  kind: { fontFamily: FONT.semibold, fontSize: 10.5, letterSpacing: 1, color: EM[200] },
  chip: { width: 38, height: 28, borderRadius: 6, backgroundColor: '#E8C77E', marginTop: 14 },
  num: { fontFamily: FONT.head, fontSize: 18, letterSpacing: 2, color: '#fff', marginTop: 12 },
  bottom: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, gap: 10 },
  holder: { flex: 1, fontFamily: FONT.medium, fontSize: 12, color: EM[100] },
  status: { fontFamily: FONT.semibold, fontSize: 11, color: '#fff', backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
  perks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  perk: { width: '18%', flexGrow: 1, alignItems: 'center', gap: 6, backgroundColor: P.card, borderRadius: 16, paddingVertical: 12, borderWidth: 1, borderColor: P.line },
  perkT: { fontFamily: FONT.medium, fontSize: 11, color: P.ink },
  pixelWrap: { alignItems: 'center', backgroundColor: '#FFF4FA', borderRadius: 24, padding: 18, marginBottom: 12, borderWidth: 1, borderColor: '#F7D3E6' },
  pixelT: { fontFamily: FONT.headBold, fontSize: 16, color: P.ink, marginTop: 14, textAlign: 'center' },
  pixelS: { fontFamily: FONT.regular, fontSize: 12.5, color: P.inkDim, marginTop: 4, textAlign: 'center', lineHeight: 18 },
});
