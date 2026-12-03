/** My requests (V2, new screen): pre-spend requests and claim tracking for the employee. */
import React, { useCallback, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { money, shortDate, titleCase } from '../lib/emerald';
import { Banner, Card, EmptyState, ClaudeScreen, PrimaryButton, Segmented, Skeleton, StatusPill, cStyles } from '../components/claude/ui';
import { Reveal } from '../components/claude/motion';

type Tab = 'claims' | 'prespend';

export default function MyRequests() {
  const { user } = useAuth() as any;
  const eid: string = user?.employee_id || '';
  const [tab, setTab] = useState<Tab>('claims');
  const [pre, setPre] = useState<any[] | null>(null);
  const [claims, setClaims] = useState<any[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    await Promise.all([
      axios.get(`${BACKEND_URL}/api/v2/prespend/mine`).then((r) => setPre(r.data?.requests || [])).catch(() => setPre([])),
      eid ? axios.get(`${BACKEND_URL}/api/expenses/${eid}`, { params: { limit: 50 } }).then((r) => setClaims(r.data?.expenses || [])).catch((e) => { setClaims([]); setError(e?.response?.data?.detail || 'Could not load claims.'); }) : Promise.resolve(setClaims([])),
    ]);
  }, [eid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <ClaudeScreen title="My requests">
      <Segmented<Tab> options={[{ key: 'claims', label: 'Claims' }, { key: 'prespend', label: 'Pre-spend' }]} value={tab} onChange={setTab} />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {tab === 'claims' ? (
        claims === null ? <Skeleton /> : claims.length === 0 ? <EmptyState icon="receipt-outline" title="No claims yet" action={<PrimaryButton title="Submit a claim" onPress={() => router.push('/submit-expense' as any)} />} /> :
          claims.map((c, i) => (
            <Reveal key={c.id} index={i}>
              <TouchableOpacity activeOpacity={0.8} onPress={() => router.push({ pathname: '/expense-timeline', params: { id: c.id } } as any)}>
                <Card>
                  <View style={[cStyles.row, { justifyContent: 'space-between' }]}>
                    <Text style={cStyles.strong}>{titleCase(c.category)}</Text>
                    <Text style={cStyles.amount}>{money(c.amount)}</Text>
                  </View>
                  <View style={[cStyles.row, { justifyContent: 'space-between', marginTop: 6 }]}>
                    <Text style={cStyles.muted}>{c.claim_number || 'Claim'} · {shortDate(c.submitted_at)}</Text>
                    <StatusPill status={c.status} />
                  </View>
                  <Text style={[cStyles.faint, { marginTop: 6 }]}>Tap to track</Text>
                </Card>
              </TouchableOpacity>
            </Reveal>
          ))
      ) : (
        <>
          <PrimaryButton title="New pre-spend request" icon="add" onPress={() => router.push('/prespend-request' as any)} />
          <View style={{ height: 12 }} />
          {pre === null ? <Skeleton /> : pre.length === 0 ? <EmptyState icon="paper-plane-outline" title="No pre-spend requests" body="Ask your manager before a big spend so your claim goes through smoothly." /> :
            pre.map((p, i) => (
              <Card key={p.id} index={i}>
                <View style={[cStyles.row, { justifyContent: 'space-between' }]}>
                  <Text style={cStyles.strong}>{titleCase(p.category)}</Text>
                  <Text style={cStyles.amount}>{money(p.amount)}</Text>
                </View>
                <Text style={[cStyles.muted, { marginTop: 4 }]}>{p.purpose}</Text>
                <View style={[cStyles.row, { justifyContent: 'space-between', marginTop: 8 }]}>
                  <Text style={cStyles.faint}>{p.number} · {shortDate(p.created_at)}</Text>
                  <StatusPill status={p.status} />
                </View>
                {p.decision_remarks ? <Text style={[cStyles.muted, { marginTop: 6, fontStyle: 'italic' }]}>“{p.decision_remarks}”</Text> : null}
              </Card>
            ))}
        </>
      )}
    </ClaudeScreen>
  );
}
