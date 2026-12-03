/** Honest "Coming soon" page and the small Demo badge (brief section 10), Claude style. */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { FONT } from '../../lib/fonts';
import { P } from '../../lib/emerald';
import { ClaudeScreen, GhostButton } from './ui';
import { Float, Reveal } from './motion';
import { Glyph, Tone, TileIcon } from './icons';

export function ComingSoonScreen({ title, glyph = 'sparkle', tone = 'royal', body, alternatives = [] }: {
  title: string; glyph?: Glyph; tone?: Tone; body: string; alternatives?: { label: string; route: string }[];
}) {
  return (
    <ClaudeScreen title={title}>
      <Reveal>
        <View style={s.card}>
          <Float amplitude={4}><TileIcon glyph={glyph} tone={tone} size={96} /></Float>
          <View style={s.chip}><Text style={s.chipText}>Coming soon</Text></View>
          <Text style={s.h}>{title} is on its way</Text>
          <Text style={s.p}>{body}</Text>
        </View>
      </Reveal>
      {alternatives.map((a) => <View key={a.route} style={{ marginBottom: 10 }}><GhostButton title={a.label} onPress={() => router.push(a.route as any)} /></View>)}
      <GhostButton title="Back to Home" onPress={() => router.replace('/dashboard' as any)} />
    </ClaudeScreen>
  );
}

export function DemoBadge() {
  return <View style={s.demo} accessibilityLabel="Demo account"><Text style={s.demoText}>DEMO</Text></View>;
}

const s = StyleSheet.create({
  card: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 24, padding: 24, marginBottom: 14, shadowColor: '#142C22', shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  chip: { marginTop: 14, backgroundColor: 'rgba(212,175,119,0.18)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  chipText: { fontFamily: FONT.semibold, fontSize: 11, color: '#7F5F22' },
  h: { fontFamily: FONT.headBold, fontSize: 19, color: P.ink, marginTop: 10, textAlign: 'center' },
  p: { fontFamily: FONT.regular, fontSize: 13, color: P.inkDim, marginTop: 6, textAlign: 'center', lineHeight: 19 },
  demo: { backgroundColor: '#B45F06', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' },
  demoText: { fontFamily: FONT.bold, fontSize: 9.5, color: '#FFFFFF', letterSpacing: 0.8 },
});
