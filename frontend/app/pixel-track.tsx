/**
 * HDFC Bank PIXEL application tracking (Claude prototype "track").
 * No bank status feed is connected, so updates are self-reported and labelled that way.
 */
import React, { useCallback, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { dateTime, P } from '../lib/emerald';
import { PIXEL } from '../lib/pixel';
import { Banner, Card, ClaudeScreen, EmptyState, GhostButton, PrimaryButton, SectionTitle, Skeleton, StatusPill, cStyles } from '../components/claude/ui';
import Timeline, { Step } from '../components/claude/Timeline';
import { FONT } from '../lib/fonts';

const LABEL = Object.fromEntries(PIXEL.statuses);

function toSteps(app: any): Step[] {
  const happy = ['initiated', 'submitted', 'review', 'approved', 'dispatched', 'delivered'];
  const seen = new Map<string, any>((app.events || []).map((e: any) => [e.s, e]));
  const current = app.status;
  const order = current === 'declined' ? ['initiated', 'submitted', 'review', 'declined'] : current === 'info' ? ['initiated', 'submitted', 'review', 'info', 'approved'] : current === 'verification' ? ['initiated', 'submitted', 'verification', 'review', 'approved'] : happy;
  const idx = order.indexOf(current);
  return order.map((k, i) => {
    const ev = seen.get(k);
    const status = k === 'declined' ? 'failed' : i < idx ? 'done' : i === idx ? (k === 'delivered' || k === 'approved' ? 'done' : 'current') : 'pending';
    return { key: k, title: LABEL[k] || k, status: status as Step['status'], at: ev?.at, by: ev?.src };
  });
}

export default function PixelTrack() {
  const [apps, setApps] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<string>('');
  const load = useCallback(async () => {
    try { const r = await axios.get(`${BACKEND_URL}/api/v2/pixel/applications`); setApps(r.data?.applications || []); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not load your applications.'); setApps([]); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const update = async (id: string, status: string) => {
    try { await axios.post(`${BACKEND_URL}/api/v2/pixel/applications/${id}/status`, { status }); setEditing(''); await load(); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not update.'); }
  };

  return (
    <ClaudeScreen title="PIXEL application">
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Banner tone="info">HDFC Bank does not share application status with Advance Money yet. Update it here from the SMS or email HDFC Bank sends you, or check on their site.</Banner>
      {apps === null ? <Skeleton rows={2} /> : apps.length === 0 ? (
        <EmptyState icon="card-outline" title="No PIXEL application yet" body="Check your eligibility and continue to HDFC Bank to apply." action={<PrimaryButton title="Explore PIXEL cards" onPress={() => router.replace('/pixel' as any)} />} />
      ) : apps.map((a) => (
        <View key={a.id}>
          <Card>
            <View style={[cStyles.row, { justifyContent: 'space-between' }]}>
              <View><Text style={cStyles.strong}>{a.product_name} · {a.network}</Text><Text style={cStyles.faint}>Ref {a.reference} · {dateTime(a.created_at)}</Text></View>
              <StatusPill status={a.status} label={LABEL[a.status]} />
            </View>
          </Card>
          <Card><Timeline steps={toSteps(a)} /></Card>
          {editing === a.id ? (
            <Card>
              <SectionTitle>What did HDFC Bank tell you?</SectionTitle>
              <View style={s.chips}>
                {PIXEL.statuses.filter(([k]) => k !== 'initiated').map(([k, label]) => (
                  <TouchableOpacity key={k} onPress={() => update(a.id, k)} style={[s.chip, a.status === k && s.chipOn]}><Text style={[s.chipText, a.status === k && { color: '#fff' }]}>{label}</Text></TouchableOpacity>
                ))}
              </View>
            </Card>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
              <View style={{ flex: 1 }}><GhostButton title="Update status" icon="create-outline" onPress={() => setEditing(a.id)} /></View>
              <View style={{ flex: 1 }}><GhostButton title="HDFC Bank site" icon="open-outline" onPress={() => Linking.openURL(PIXEL.official)} /></View>
            </View>
          )}
        </View>
      ))}
      <GhostButton title="Need help? Raise a ticket" icon="chatbubbles-outline" onPress={() => router.push({ pathname: '/support-ticket-new', params: { category: 'general', ref: apps?.[0]?.reference || '' } } as any)} />
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: P.line, backgroundColor: P.cardSoft },
  chipOn: { backgroundColor: '#9333EA', borderColor: '#9333EA' },
  chipText: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.inkDim },
});
