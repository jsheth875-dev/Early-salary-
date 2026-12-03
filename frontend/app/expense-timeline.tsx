/**
 * Claim tracker (V2, new screen) for the employee: visual timeline of their claim from
 * submission to wallet credit, plus replying when the manager asks for clarification.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { dateTime, money, P, titleCase } from '../lib/emerald';
import { Banner, Card, Field, GhostButton, HeroCard, ClaudeScreen, PrimaryButton, SectionTitle, Skeleton } from '../components/claude/ui';
import Timeline from '../components/claude/Timeline';
import { FONT } from '../lib/fonts';

export default function ExpenseTimeline() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const r = await axios.get(`${BACKEND_URL}/api/v2/expenses/${id}/timeline`); setD(r.data); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not load this claim.'); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const send = async () => {
    setBusy(true); setError('');
    try { await axios.post(`${BACKEND_URL}/api/v2/expenses/${id}/respond`, { message: reply }); setReply(''); await load(); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not send your reply.'); } finally { setBusy(false); }
  };

  const e = d?.expense;
  const open = d?.timeline?.open_request;
  return (
    <ClaudeScreen title="Claim tracker" subtitle={e?.claim_number}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!d ? <Skeleton rows={3} /> : (
        <>
          <HeroCard eyebrow={titleCase(e.category)} title={money(e.amount, 2)} subtitle={e.description || undefined} icon="git-branch-outline" />
          {open && d.is_claimant ? (
            <Card>
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, fontWeight: 'normal', color: P.warn }}>{open.action === 'return' ? 'Your manager returned this claim for correction' : 'Your manager needs more information'}</Text>
              <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: P.ink, marginTop: 6, marginBottom: 12 }}>“{open.remarks}”</Text>
              <Field label="Your reply" value={reply} onChangeText={setReply} multiline maxLength={1000} hint={open.action === 'return' ? 'If an amount or receipt is wrong, submit a corrected claim and mention its number here.' : undefined} />
              <PrimaryButton title="Send reply" icon="send" onPress={send} loading={busy} disabled={!reply.trim()} />
              {open.action === 'return' ? <View style={{ marginTop: 10 }}><GhostButton title="Submit a corrected claim" icon="create-outline" onPress={() => router.push('/submit-expense' as any)} /></View> : null}
            </Card>
          ) : null}
          <SectionTitle>Progress</SectionTitle>
          <Card><Timeline steps={d.timeline?.steps || []} /></Card>
          {d.timeline?.events?.length ? (
            <>
              <SectionTitle>Messages</SectionTitle>
              <Card>{d.timeline.events.map((ev: any) => (
                <View key={ev.id} style={{ paddingVertical: 6 }}>
                  <Text style={{ fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint }}>{dateTime(ev.at)} · {ev.action === 'respond' ? 'You' : 'Manager'}</Text>
                  {ev.remarks ? <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: P.ink, marginTop: 2 }}>{ev.remarks}</Text> : null}
                </View>
              ))}</Card>
            </>
          ) : null}
          <GhostButton title="View receipt" icon="receipt-outline" onPress={() => router.push({ pathname: '/receipt', params: { kind: 'expense', id } } as any)} />
        </>
      )}
    </ClaudeScreen>
  );
}
