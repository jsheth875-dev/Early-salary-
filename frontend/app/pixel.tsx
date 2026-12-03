/**
 * HDFC Bank PIXEL (Claude prototype journey, referral model), opened from My Card and the home card.
 * Landing: the two cards, where they earn, compare, then eligibility -> consent -> HDFC Bank's site.
 */
import React, { useCallback, useState } from 'react';
import { Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { ACCENT, P } from '../lib/emerald';
import { PIXEL } from '../lib/pixel';
import { Banner, Card, ClaudeScreen, GhostButton, KeyValue, PrimaryButton, SectionTitle, Segmented, StatusPill, cStyles } from '../components/claude/ui';
import { Reveal } from '../components/claude/motion';
import { TileIcon } from '../components/claude/icons';
import { Float } from '../components/claude/motion';
const PINK = require('../assets/images/claude/pixel-pink.webp');
const YELLOW = require('../assets/images/claude/pixel-yellow.webp');
import { FONT } from '../lib/fonts';

type Tab = 'cards' | 'earn' | 'compare';

export default function PixelLanding() {
  const [tab, setTab] = useState<Tab>('cards');
  const [apps, setApps] = useState<any[]>([]);
  useFocusEffect(useCallback(() => {
    axios.get(`${BACKEND_URL}/api/v2/pixel/applications`).then((r) => setApps(r.data?.applications || [])).catch(() => setApps([]));
  }, []));
  const latest = apps[0];

  return (
    <ClaudeScreen title="HDFC Bank PIXEL" subtitle="Credit cards by HDFC Bank">
      <Reveal>
        <View style={s.hero}>
          <Text style={s.eyebrow}>YOUR LIFESTYLE.</Text>
          <Text style={s.heroTitle}>A card that fits how you spend</Text>
          <View style={s.fan}>
            <Float amplitude={4} period={4200} style={s.fanY}><Image source={YELLOW} style={s.fanImg} resizeMode="contain" /></Float>
            <Float amplitude={5} period={3600} style={s.fanP}><Image source={PINK} style={s.fanImg} resizeMode="contain" /></Float>
          </View>
          <Text style={s.heroSub}>Lifetime-free PIXEL Play or simple 1% cashback with PIXEL Go. Issued by HDFC Bank.</Text>
        </View>
      </Reveal>

      {latest ? (
        <TouchableOpacity activeOpacity={0.85} onPress={() => router.push('/pixel-track' as any)}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TileIcon glyph="clock" tone="purple" size={44} />
            <View style={{ flex: 1 }}>
              <Text style={cStyles.strong}>{latest.product_name} application</Text>
              <Text style={cStyles.muted}>Ref {latest.reference}</Text>
            </View>
            <StatusPill status={latest.status} />
          </Card>
        </TouchableOpacity>
      ) : null}

      <Banner tone="info">Issued by {PIXEL.issuer}. Advance Money is not the issuer and does not decide applications. {PIXEL.partnership}</Banner>

      <Segmented<Tab> options={[{ key: 'cards', label: 'Cards' }, { key: 'earn', label: 'Where you earn' }, { key: 'compare', label: 'Compare' }]} value={tab} onChange={setTab} />

      {tab === 'cards' ? PIXEL.products.map((p, i) => (
        <Card key={p.id} index={i}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={[s.swatch, { backgroundColor: p.colors[0] }]}><View style={[s.swatchInner, { backgroundColor: p.colors[1] }]} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.pName}>{p.name}</Text>
              <Text style={cStyles.muted}>{p.tag}</Text>
            </View>
          </View>
          <KeyValue label="Joining fee" value={p.joining} />
          <KeyValue label="Annual fee" value={p.annual} />
          <KeyValue label="Best for" value={p.spendFit} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <View style={{ flex: 1 }}><GhostButton title="Details" icon="information-circle-outline" onPress={() => router.push({ pathname: '/pixel-card', params: { id: p.id } } as any)} /></View>
            <View style={{ flex: 1 }}><PrimaryButton title="Check eligibility" onPress={() => router.push({ pathname: '/pixel-apply', params: { id: p.id } } as any)} /></View>
          </View>
        </Card>
      )) : null}

      {tab === 'earn' ? PIXEL.categories.map((c, i) => (
        <Card key={c.id} index={i} style={{ flexDirection: 'row', gap: 12 }}>
          <TileIcon glyph={c.glyph} tone={c.tone} size={46} />
          <View style={{ flex: 1 }}>
            <Text style={cStyles.strong}>{c.name}</Text>
            <Text style={[cStyles.muted, { marginTop: 3, color: P.ink }]}>{c.pts}</Text>
            <Text style={[cStyles.faint, { marginTop: 3 }]}>{c.lim}</Text>
          </View>
        </Card>
      )) : null}

      {tab === 'compare' ? (
        <Card>
          <View style={s.cmpHead}><Text style={[s.cmpCell, s.cmpLabel]} /><Text style={[s.cmpCell, s.cmpTitle]}>PIXEL Play</Text><Text style={[s.cmpCell, s.cmpTitle]}>PIXEL Go</Text></View>
          {([
            ['Joining fee', 'joining'], ['Annual fee', 'annual'], ['Fee waiver', 'waiver'], ['UPI', 'upi'], ['Redeem', 'redeem'],
          ] as [string, 'joining' | 'annual' | 'waiver' | 'upi' | 'redeem'][]).map(([label, key]) => (
            <View key={key} style={s.cmpRow}>
              <Text style={[s.cmpCell, s.cmpLabel]}>{label}</Text>
              <Text style={s.cmpCell}>{PIXEL.products[0][key]}</Text>
              <Text style={s.cmpCell}>{PIXEL.products[1][key]}</Text>
            </View>
          ))}
          <View style={s.cmpRow}>
            <Text style={[s.cmpCell, s.cmpLabel]}>Rewards</Text>
            <Text style={s.cmpCell}>{PIXEL.products[0].rewards.join('\n')}</Text>
            <Text style={s.cmpCell}>{PIXEL.products[1].rewards.join('\n')}</Text>
          </View>
          <View style={s.cmpRow}>
            <Text style={[s.cmpCell, s.cmpLabel]}>Eligibility</Text>
            <Text style={s.cmpCell}>{PIXEL.products[0].elig.note}</Text>
            <Text style={s.cmpCell}>{PIXEL.products[1].elig.note}</Text>
          </View>
        </Card>
      ) : null}

      <SectionTitle>Good to know</SectionTitle>
      <Card>
        <KeyValue label="Fuel" value={PIXEL.common.fuel} />
        <KeyValue label="Not rewarded" value={PIXEL.common.exclusions} />
        <KeyValue label="Charges" value={PIXEL.common.charges} />
        <KeyValue label="Who can apply" value={PIXEL.common.indian} />
      </Card>
      <PrimaryButton title="Check eligibility and apply" icon="arrow-forward" onPress={() => router.push('/pixel-apply' as any)} />
      <View style={{ height: 10 }} />
      <GhostButton title="Track my application" icon="time-outline" onPress={() => router.push('/pixel-track' as any)} />
      <Text style={s.src}>Facts from the official HDFC Bank page, checked {PIXEL.verifiedOn}. Offers change; the issuer’s terms apply.</Text>
      {PIXEL.sources.map(([label, url]) => (
        <TouchableOpacity key={url} onPress={() => Linking.openURL(url)}><Text style={s.link}>{label}</Text></TouchableOpacity>
      ))}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 24, padding: 20, paddingBottom: 22, marginBottom: 14, backgroundColor: '#0D0A14', overflow: 'hidden' },
  fan: { height: 200, marginTop: 14, alignSelf: 'center', width: 300 },
  fanY: { position: 'absolute', left: 118, top: 6, transform: [{ rotate: '9deg' }] },
  fanP: { position: 'absolute', left: 36, top: 16, transform: [{ rotate: '-5deg' }] },
  fanImg: { width: 150, height: 164 },
  heroSub: { fontFamily: FONT.regular, fontSize: 12, color: '#C9C2D6', textAlign: 'center', marginTop: 8, lineHeight: 17 },
  eyebrow: { fontFamily: FONT.extrabold, fontSize: 11, fontWeight: 'normal', letterSpacing: 1.4, color: '#E3C4FF' },
  heroTitle: { fontFamily: FONT.headBold, fontSize: 22, fontWeight: 'normal', color: '#fff', marginTop: 6 },
  swatch: { width: 44, height: 30, borderRadius: 7, overflow: 'hidden', justifyContent: 'flex-end' },
  swatchInner: { height: 12 },
  pName: { fontFamily: FONT.extrabold, fontSize: 16, fontWeight: 'normal', color: P.ink },
  cmpHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: P.line, paddingBottom: 8 },
  cmpRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: P.line, paddingVertical: 9 },
  cmpCell: { fontFamily: FONT.regular, flex: 1, fontSize: 11.5, color: P.ink, paddingRight: 6, lineHeight: 16 },
  cmpLabel: { flex: 0.75, color: P.inkDim, fontWeight: '700' },
  cmpTitle: { fontFamily: FONT.extrabold, fontWeight: 'normal', fontSize: 13, color: ACCENT.purple },
  src: { fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint, marginTop: 16, lineHeight: 16 },
  link: { fontFamily: FONT.bold, fontSize: 12, color: P.em, fontWeight: 'normal', marginTop: 6, textDecorationLine: 'underline' },
});
