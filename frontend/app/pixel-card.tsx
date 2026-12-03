/** HDFC Bank PIXEL: one card's details and benefits (Claude prototype "details" + "benefits"). */
import React from 'react';
import { Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { P } from '../lib/emerald';
import { PIXEL, pixelProduct } from '../lib/pixel';
import { Banner, Card, ClaudeScreen, KeyValue, PrimaryButton, SectionTitle, cStyles } from '../components/claude/ui';
import { Reveal } from '../components/claude/motion';
import { LineIcon } from '../components/claude/icons';
import PixelCardArt from '../components/claude/PixelCardArt';
import { FONT } from '../lib/fonts';

export default function PixelCard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = pixelProduct(id);
  return (
    <ClaudeScreen title={p.name} subtitle={p.tag}>
      <Reveal><View style={{ alignItems: 'center', paddingVertical: 18 }}><PixelCardArt name={p.name} colors={p.colors} network={p.networks.join(' / ')} width={290} /></View></Reveal>
      <SectionTitle>Rewards</SectionTitle>
      <Card index={1}>
        {p.rewards.map((r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 10, paddingVertical: 6 }}>
            <LineIcon glyph="check" size={18} color={P.em} strokeWidth={2.2} />
            <Text style={{ fontFamily: FONT.regular, flex: 1, fontSize: 13.5, color: P.ink, lineHeight: 19 }}>{r}</Text>
          </View>
        ))}
        <Text style={[cStyles.faint, { marginTop: 8, lineHeight: 16 }]}>{p.limits}</Text>
      </Card>
      <SectionTitle>Fees</SectionTitle>
      <Card index={2}>
        <KeyValue label="Joining fee" value={p.joining} />
        <KeyValue label="Annual fee" value={p.annual} />
        <KeyValue label="Waiver" value={p.waiver} />
      </Card>
      <SectionTitle>More</SectionTitle>
      <Card index={3}>
        <KeyValue label="UPI" value={p.upi} />
        <KeyValue label="Redeem" value={p.redeem} />
        <KeyValue label="Fuel" value={PIXEL.common.fuel} />
        <KeyValue label="Pay in Parts" value={PIXEL.common.pip} />
        <KeyValue label="Not rewarded" value={PIXEL.common.exclusions} />
      </Card>
      <SectionTitle>Who can apply</SectionTitle>
      <Card index={4}>
        <KeyValue label="Age" value={`${p.elig.minAge} to ${p.elig.maxAge} years`} />
        <Text style={[cStyles.muted, { marginTop: 8, lineHeight: 18 }]}>{p.elig.note} {PIXEL.common.indian}</Text>
      </Card>
      <Banner tone="warn">{PIXEL.common.charges}</Banner>
      <PrimaryButton title={`Check eligibility for ${p.name}`} icon="arrow-forward" onPress={() => router.push({ pathname: '/pixel-apply', params: { id: p.id } } as any)} />
      <Text style={[cStyles.faint, { marginTop: 14, lineHeight: 16 }]}>Checked {PIXEL.verifiedOn}. Where sources disagreed, the official HDFC Bank page was used: {PIXEL.conflicts.length} points are listed in the release notes.</Text>
    </ClaudeScreen>
  );
}
