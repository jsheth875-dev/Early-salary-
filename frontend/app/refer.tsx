/** Refer and earn (V2, new screen). Shares an invite message; no reward is promised until the programme is configured. */
import React from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../lib/session';
import { shareText } from '../lib/shareFile';
import { P } from '../lib/emerald';
import { Banner, Card, HeroCard, KeyValue, ClaudeScreen, PrimaryButton, SectionTitle, cStyles } from '../components/claude/ui';
import { Float } from '../components/claude/motion';
import { Ionicons } from '@expo/vector-icons';
import { FONT } from '../lib/fonts';

export default function Refer() {
  const { user } = useAuth() as any;
  const code = `AP${String(user?.employee_id || user?.id || 'FRIEND').replace(/[^A-Za-z0-9]/g, '').slice(-6).toUpperCase()}`;
  const message = `I use Advance Money for early salary, bills and expenses. Ask your HR to add your company, and use my code ${code} when you join.`;
  return (
    <ClaudeScreen title="Refer and earn">
      <HeroCard eyebrow="Share with friends" title="Bring your colleagues" subtitle="Invite people at your company or friends whose employer could use Advance Money." icon="gift-outline">
        <Float style={{ marginTop: 14, alignSelf: 'flex-start' }}>
          <View style={{ backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="ticket-outline" size={18} color="#fff" />
            <Text style={{ fontFamily: FONT.headBold, color: '#fff', fontSize: 20, fontWeight: 'normal', letterSpacing: 2 }} selectable>{code}</Text>
          </View>
        </Float>
      </HeroCard>
      <PrimaryButton title="Share invite" icon="share-social-outline" onPress={() => shareText('Join me on Advance Money', message)} />
      <SectionTitle>How it works</SectionTitle>
      <Card>
        <KeyValue label="1" value="Share your code" />
        <KeyValue label="2" value="They sign up through their employer" />
        <KeyValue label="3" value="Rewards, when your employer runs a programme" />
      </Card>
      <Banner tone="info">Referral rewards are set by your employer or Advance Money and shown here once a programme is running. Nothing is credited yet.</Banner>
      <Text style={[cStyles.faint, { color: P.inkFaint }]}>Referral history appears here when the referral programme is switched on.</Text>
    </ClaudeScreen>
  );
}
