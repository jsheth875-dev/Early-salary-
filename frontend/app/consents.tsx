/** Privacy and consent (V2, new screen): consent history and optional consents you can change. */
import React, { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { dateTime, P, EM } from '../lib/emerald';
import { Banner, Card, GhostButton, HeroCard, ClaudeScreen, SectionTitle, Skeleton, cStyles } from '../components/claude/ui';

type Consent = { key: string; title: string; text: string; given_at: string; active: boolean; can_withdraw: boolean; note: string };

export default function Consents() {
  const [items, setItems] = useState<Consent[] | null>(null);
  const [history, setHistory] = useState<{ key: string; value: boolean; at: string }[]>([]);
  const [error, setError] = useState('');
  const apply = (d: any) => { setItems(d?.consents || []); setHistory(d?.history || []); };
  useEffect(() => { axios.get(`${BACKEND_URL}/api/v2/consents`).then((r) => apply(r.data)).catch((e) => setError(e?.response?.data?.detail || 'Could not load consents.')); }, []);
  const change = async (key: string, value: boolean) => {
    try { const r = await axios.put(`${BACKEND_URL}/api/v2/consents`, { key, value }); apply(r.data); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not save.'); }
  };
  const required = (items || []).filter((c) => !c.can_withdraw);
  const optional = (items || []).filter((c) => c.can_withdraw);

  return (
    <ClaudeScreen title="Privacy and consent">
      <HeroCard eyebrow="Your data, your choice" title="What you agreed to" subtitle="Every consent is recorded with its date. Optional ones can be switched off at any time." icon="shield-half-outline" />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!items ? <Skeleton /> : (
        <>
          <SectionTitle>Given for a service</SectionTitle>
          {required.length === 0 ? <Card><Text style={cStyles.muted}>No service consents recorded yet.</Text></Card> : required.map((c) => (
            <Card key={c.key}>
              <Text style={cStyles.strong}>{c.title}</Text>
              <Text style={[cStyles.faint, { marginTop: 3 }]}>Given {dateTime(c.given_at)}</Text>
              {c.text ? <Text style={[cStyles.muted, { marginTop: 8, lineHeight: 18 }]}>{c.text}</Text> : null}
              {c.note ? <Text style={[cStyles.faint, { marginTop: 8 }]}>{c.note}</Text> : null}
            </Card>
          ))}
          <SectionTitle>Optional</SectionTitle>
          <Card>
            {optional.map((c, i) => (
              <View key={c.key} style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }, i < optional.length - 1 && { borderBottomWidth: 1, borderBottomColor: P.line }]}>
                <View style={{ flex: 1 }}>
                  <Text style={cStyles.strong}>{c.title}</Text>
                  <Text style={cStyles.faint}>{c.given_at ? `${c.active ? 'On' : 'Off'} since ${dateTime(c.given_at)}` : 'Not given'}</Text>
                </View>
                <Switch value={c.active} onValueChange={(v) => change(c.key, v)} trackColor={{ true: EM[500], false: P.line }} thumbColor="#fff" accessibilityLabel={c.title} />
              </View>
            ))}
          </Card>
          {history.length ? (
            <>
              <SectionTitle>History</SectionTitle>
              <Card>{history.slice().reverse().map((h, i) => <Text key={i} style={[cStyles.muted, { paddingVertical: 4 }]}>{dateTime(h.at)} · {optional.find((c) => c.key === h.key)?.title || h.key}: {h.value ? 'turned on' : 'turned off'}</Text>)}</Card>
            </>
          ) : null}
          <GhostButton title="Read the privacy policy" icon="document-text-outline" onPress={() => router.push('/privacy-policy' as any)} />
          <View style={{ height: 10 }} />
          <GhostButton title="Ask a data question" icon="chatbubbles-outline" onPress={() => router.push({ pathname: '/support-ticket-new', params: { category: 'account' } } as any)} />
        </>
      )}
    </ClaudeScreen>
  );
}
