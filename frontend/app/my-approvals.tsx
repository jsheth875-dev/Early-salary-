/**
 * My approvals (V2, new screen): the approver inbox inside the employee app.
 * Shows claims waiting for manager review (yours and any delegated to you), with duplicate
 * warnings, plus pre-spend requests. Self-approval is blocked on the server.
 */
import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { money, P, EM, shortDate, titleCase } from '../lib/emerald';
import { Banner, Card, EmptyState, Field, GhostButton, HeroCard, ClaudeScreen, PrimaryButton, Segmented, Skeleton, cStyles } from '../components/claude/ui';
import { CountUp, Reveal } from '../components/claude/motion';
import { FONT } from '../lib/fonts';

type Tab = 'claims' | 'prespend';

export default function MyApprovals() {
  const [data, setData] = useState<{ expenses: any[]; prespend: any[] } | null>(null);
  const [tab, setTab] = useState<Tab>('claims');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { setError(''); const r = await axios.get(`${BACKEND_URL}/api/v2/approvals/inbox`); setData({ expenses: r.data?.expenses || [], prespend: r.data?.prespend || [] }); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not load approvals.'); setData((d) => d || { expenses: [], prespend: [] }); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const total = (data?.expenses || []).reduce((a, e) => a + Number(e.amount || 0), 0);

  return (
    <ClaudeScreen title="My approvals" refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}
      right={<TouchableOpacity onPress={() => router.push('/approval-delegation' as any)} style={s.iconBtn} accessibilityLabel="Delegate approvals"><Ionicons name="people-outline" size={19} color={P.ink} /></TouchableOpacity>}>
      <HeroCard eyebrow="Waiting for you" title="" icon="checkmark-done-outline">
        <View style={{ flexDirection: 'row', gap: 22, marginTop: 4 }}>
          <View><Text style={s.hl}>Claims</Text><CountUp value={data?.expenses.length || 0} format={(n) => String(Math.round(n))} style={s.hv} /></View>
          <View><Text style={s.hl}>Pre-spend</Text><CountUp value={data?.prespend.length || 0} format={(n) => String(Math.round(n))} style={s.hv} /></View>
          <View><Text style={s.hl}>Claim value</Text><CountUp value={total} format={(n) => money(n)} style={s.hv} /></View>
        </View>
      </HeroCard>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Segmented<Tab> options={[{ key: 'claims', label: `Claims${data ? ` (${data.expenses.length})` : ''}` }, { key: 'prespend', label: `Pre-spend${data ? ` (${data.prespend.length})` : ''}` }]} value={tab} onChange={setTab} />

      {!data ? <Skeleton rows={4} /> : tab === 'claims' ? (
        data.expenses.length === 0 ? <EmptyState icon="checkmark-circle-outline" title="All caught up" body="No claims are waiting for your review." /> :
          data.expenses.map((e, i) => (
            <Reveal key={e.id} index={i}>
              <TouchableOpacity activeOpacity={0.8} onPress={() => router.push({ pathname: '/approval-detail', params: { id: e.id } } as any)}>
                <Card>
                  <View style={[cStyles.row, { justifyContent: 'space-between' }]}>
                    <Text style={cStyles.strong} numberOfLines={1}>{e.employee_name || 'Employee'}</Text>
                    <Text style={cStyles.amount}>{money(e.amount)}</Text>
                  </View>
                  <Text style={[cStyles.muted, { marginTop: 4 }]} numberOfLines={1}>{titleCase(e.category)} · {e.claim_number || 'Claim'} · {shortDate(e.expense_date || e.submitted_at)}</Text>
                  {e.description ? <Text style={[cStyles.muted, { marginTop: 4 }]} numberOfLines={2}>{e.description}</Text> : null}
                  <View style={s.tags}>
                    {e.possible_duplicates?.length ? <Tag tone="danger" icon="copy-outline" text={`Possible duplicate of ${e.possible_duplicates[0].claim_number || 'another claim'}`} /> : null}
                    {e.waiting_on_claimant ? <Tag tone="warn" icon="time-outline" text="Waiting for employee reply" /> : null}
                    {String(e.approval_via || '').startsWith('delegated') ? <Tag tone="info" icon="people-outline" text={`On behalf of ${e.delegated_from_name || 'a manager'}`} /> : null}
                    {e.receipt?.name || e.receipt?.url ? <Tag tone="good" icon="attach-outline" text="Receipt attached" /> : null}
                  </View>
                </Card>
              </TouchableOpacity>
            </Reveal>
          ))
      ) : (
        data.prespend.length === 0 ? <EmptyState icon="paper-plane-outline" title="No pre-spend requests" body="Requests to spend before buying will appear here." /> :
          data.prespend.map((p, i) => <PrespendCard key={p.id} req={p} index={i} onDone={load} />)
      )}
    </ClaudeScreen>
  );
}

function PrespendCard({ req, index, onDone }: { req: any; index: number; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<'' | 'reject'>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const act = async (action: 'approved' | 'rejected') => {
    setBusy(true); setErr('');
    try { await axios.post(`${BACKEND_URL}/api/v2/prespend/${req.id}/decide`, { action, remarks: note }); onDone(); }
    catch (e: any) { setErr(e?.response?.data?.detail || 'Could not update'); } finally { setBusy(false); }
  };
  return (
    <Card index={index}>
      <View style={[cStyles.row, { justifyContent: 'space-between' }]}>
        <Text style={cStyles.strong}>{req.employee_name || 'Employee'}</Text>
        <Text style={cStyles.amount}>{money(req.amount)}</Text>
      </View>
      <Text style={[cStyles.muted, { marginTop: 4 }]}>{titleCase(req.category)} · {req.number}{req.expected_date ? ` · by ${shortDate(req.expected_date)}` : ''}</Text>
      <Text style={[cStyles.muted, { marginTop: 6, color: P.ink }]}>{req.purpose}</Text>
      {err ? <Text style={{ fontFamily: FONT.regular, color: P.danger, fontSize: 12, marginTop: 8 }}>{err}</Text> : null}
      {mode === 'reject' ? (
        <View style={{ marginTop: 12 }}>
          <Field label="Reason for the employee" value={note} onChangeText={setNote} multiline maxLength={500} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><GhostButton title="Cancel" onPress={() => setMode('')} /></View>
            <View style={{ flex: 1 }}><GhostButton title="Reject" danger onPress={() => act('rejected')} disabled={!note.trim() || busy} /></View>
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1 }}><GhostButton title="Reject" danger icon="close" onPress={() => setMode('reject')} /></View>
          <View style={{ flex: 1 }}><PrimaryButton title="Approve" icon="checkmark" onPress={() => act('approved')} loading={busy} /></View>
        </View>
      )}
    </Card>
  );
}

function Tag({ tone, icon, text }: { tone: 'danger' | 'warn' | 'info' | 'good'; icon: any; text: string }) {
  const map = { danger: [P.dangerBg, P.danger], warn: [P.warnBg, P.warn], info: [P.infoBg, P.info], good: [EM[100], EM[800]] } as const;
  const [bg, fg] = map[tone];
  return <View style={[s.tag, { backgroundColor: bg }]}><Ionicons name={icon} size={12} color={fg} /><Text style={[s.tagText, { color: fg }]} numberOfLines={1}>{text}</Text></View>;
}

const s = StyleSheet.create({
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: P.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: P.line },
  hl: { fontFamily: FONT.bold, fontSize: 11, fontWeight: 'normal', color: EM[200] },
  hv: { fontFamily: FONT.headBold, fontSize: 20, fontWeight: 'normal', color: '#fff', marginTop: 2 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, maxWidth: '100%' },
  tagText: { fontFamily: FONT.bold, fontSize: 11, fontWeight: 'normal' },
});
