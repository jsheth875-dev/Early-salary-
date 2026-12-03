/**
 * Voucher detail, Claude design. Same APIs: GET /api/voucher/{id}, GET /api/transactions/{eid}
 * (filtered to the voucher's category). "Submit expense" opens the claim form.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { Card, ClaudeScreen, EmptyState, GhostButton, KeyValue, SectionTitle, Skeleton, StateBlock } from '../components/claude/ui';
import { CountUp, Reveal, ShineSweep } from '../components/claude/motion';
import { Glyph, TileIcon, Tone } from '../components/claude/icons';
import { LinearGradient } from 'expo-linear-gradient';
import { FONT } from '../lib/fonts';
import { EM, P, money, shortDate, titleCase } from '../lib/emerald';

const ICON: Record<string, [Glyph, Tone]> = {
  coffee: ['cup', 'orange'], car: ['car', 'cyan'], zap: ['bolt', 'gold'], home: ['home', 'emerald'], 'shopping-bag': ['bag', 'purple'], gift: ['gift', 'pink'],
};

export default function VoucherDetail() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user } = useAuth();
  const eid = (user as any)?.employee_id;
  const [loading, setLoading] = useState(true);
  const [v, setV] = useState<any>(null);
  const [txns, setTxns] = useState<any[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!id || !eid) { setLoading(false); return; }
    try {
      const [vr, tr] = await Promise.all([axios.get(`${BACKEND_URL}/api/voucher/${id}`), axios.get(`${BACKEND_URL}/api/transactions/${eid}`)]);
      setV(vr.data);
      const list = Array.isArray(tr.data) ? tr.data : tr.data?.transactions || [];
      setTxns(list.filter((t: any) => t.type === vr.data?.category));
    } catch { setError('Could not load this voucher.'); }
    finally { setLoading(false); }
  }, [eid, id]);
  useEffect(() => { load(); }, [load]);

  const [glyph, tone] = ICON[v?.icon] || ['gift', 'royal'];
  const used = v?.total > 0 ? Math.min(100, ((v.total - v.balance) / v.total) * 100) : 0;

  return (
    <ClaudeScreen title={v?.name || 'Voucher'} subtitle={v ? titleCase(v.category) : undefined}>
      {loading ? <Skeleton rows={3} /> : !v ? (
        <StateBlock glyph="gift" tone="titanium" title="Voucher not found" body={error || 'It may have expired or been withdrawn.'} />
      ) : (
        <>
          <Reveal>
            <View style={s.hero}>
              <LinearGradient colors={[EM[700], EM[800], EM[900]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <View style={s.glow} />
              <ShineSweep delay={700} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TileIcon glyph={glyph} tone={tone} size={46} />
                <View style={{ flex: 1 }}><Text style={s.eyebrow}>AVAILABLE</Text><CountUp value={Number(v.balance || 0)} format={(n) => money(n)} style={s.amt} /></View>
              </View>
              <View style={s.track}><View style={[s.fill, { width: `${used}%` }]} /></View>
              <Text style={s.of}>{money(v.total - v.balance)} used of {money(v.total)}</Text>
            </View>
          </Reveal>
          <GhostButton title="Submit an expense" icon="paper-plane-outline" onPress={() => router.push('/submit-expense' as any)} />
          <SectionTitle>Details</SectionTitle>
          <Card>
            <KeyValue label="Category" value={titleCase(v.category)} />
            <KeyValue label="Valid until" value={shortDate(v.expiry)} />
            <KeyValue label="Transactions" value={String(v.transactions ?? txns.length)} />
            <KeyValue label="Voucher ID" value={String(v.id)} />
          </Card>
          <SectionTitle>History</SectionTitle>
          {txns.length === 0 ? <EmptyState icon="receipt-outline" title="No transactions yet" /> : (
            <Card>
              {txns.map((t, i) => (
                <View key={t.id} style={[s.row, i > 0 && s.div]}>
                  <View style={{ flex: 1 }}><Text style={s.rowT} numberOfLines={1}>{t.merchant || 'Payment'}</Text><Text style={s.rowS}>{shortDate(t.date)}</Text></View>
                  <Text style={s.rowA}>−{money(Math.abs(Number(t.amount || 0)))}</Text>
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 22, padding: 18, overflow: 'hidden', marginBottom: 12 },
  glow: { position: 'absolute', right: -40, top: -50, width: 170, height: 170, borderRadius: 170, backgroundColor: 'rgba(0,214,143,0.28)' },
  eyebrow: { fontFamily: FONT.semibold, fontSize: 10.5, letterSpacing: 0.8, color: EM[200] },
  amt: { fontFamily: FONT.headBold, fontSize: 28, color: '#fff' },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 16, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: EM.radiant },
  of: { fontFamily: FONT.regular, fontSize: 12, color: EM[100], marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  div: { borderTopWidth: 1, borderTopColor: P.line },
  rowT: { fontFamily: FONT.semibold, fontSize: 13.5, color: P.ink },
  rowS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  rowA: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
});
