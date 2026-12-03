/** Claude legal document layout (Privacy policy, Terms): hero, numbered sections, reading progress. */
import React, { useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import MobileSafeScreen from '../MobileSafeScreen';
import { router } from 'expo-router';
import { TouchableOpacity } from 'react-native';
import LendingPartner from '../LendingPartner';
import { HeroCard } from './ui';
import { LineIcon } from './icons';
import { Reveal } from './motion';
import { FONT } from '../../lib/fonts';
import { EM, P } from '../../lib/emerald';

export type LegalSection = { n: string; title: string; text: string; bullets: string[]; footer?: string; contact?: string };

export default function LegalDoc({ title, heroTitle, updated, sections }: { title: string; heroTitle: string; updated: string; sections: LegalSection[] }) {
  const y = useRef(new Animated.Value(0)).current;
  const [h, setH] = useState({ c: 1, v: 1 });
  const width = y.interpolate({ inputRange: [0, Math.max(1, h.c - h.v)], outputRange: ['0%', '100%'], extrapolate: 'clamp' });
  return (
    <MobileSafeScreen style={{ flex: 1, backgroundColor: P.bg }}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile-hub' as any))} style={s.iconBtn} accessibilityLabel="Back">
          <LineIcon glyph="back" size={20} color={P.ink} />
        </TouchableOpacity>
        <Text style={s.title}>{title}</Text>
        <View style={{ width: 38 }} />
      </View>
      <View style={s.track}><Animated.View style={[s.fill, { width }]} /></View>
      <ScrollView
        contentContainerStyle={s.content}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: false })}
        onLayout={(e) => { const v = e.nativeEvent.layout.height; setH((p) => ({ ...p, v })); }}
        onContentSizeChange={(_w, c) => setH((p) => ({ ...p, c }))}
      >
        <HeroCard eyebrow={`Last updated ${updated}`} title={heroTitle} icon="shield-checkmark-outline" />
        {sections.map((sec, i) => (
          <Reveal key={sec.n} index={Math.min(i, 6)}>
            <View style={s.card}>
              <View style={s.head}><View style={s.badge}><Text style={s.badgeText}>{sec.n}</Text></View><Text style={s.secTitle}>{sec.title}</Text></View>
              <Text style={s.text}>{sec.text}</Text>
              {sec.bullets.map((b) => <View key={b} style={s.bullet}><View style={s.dot} /><Text style={[s.text, { flex: 1 }]}>{b}</Text></View>)}
              {sec.footer ? <Text style={[s.text, { marginTop: 8 }]}>{sec.footer}</Text> : null}
              {sec.contact ? <Text style={s.contact} selectable>{sec.contact}</Text> : null}
            </View>
          </Reveal>
        ))}
        <LendingPartner />
        <View style={{ height: 110 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: P.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: P.line },
  title: { flex: 1, textAlign: 'center', fontFamily: FONT.extrabold, fontSize: 16, color: P.ink },
  track: { height: 3, backgroundColor: P.line },
  fill: { height: 3, backgroundColor: EM[500] },
  content: { padding: 16, width: '100%', maxWidth: 720, alignSelf: 'center' },
  card: { backgroundColor: P.card, borderRadius: 18, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: P.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  badge: { width: 26, height: 26, borderRadius: 9, backgroundColor: EM[100], alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: FONT.headBold, fontSize: 12, color: EM[700] },
  secTitle: { flex: 1, fontFamily: FONT.head, fontSize: 15, color: P.ink },
  text: { fontFamily: FONT.regular, fontSize: 13, lineHeight: 20, color: P.inkDim },
  bullet: { flexDirection: 'row', gap: 8, marginTop: 6, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: EM[500], marginTop: 7 },
  contact: { fontFamily: FONT.semibold, fontSize: 13.5, color: EM[700], marginTop: 8 },
});
