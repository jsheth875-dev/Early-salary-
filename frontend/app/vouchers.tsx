/** My vouchers, Claude design. Same API: GET /api/vouchers/{eid}. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { ClaudeScreen, EmptyState, HeroCard, SectionTitle, Skeleton, Banner } from '../components/claude/ui';
import { CountUp, PressScale, Reveal } from '../components/claude/motion';
import { Glyph, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

type Voucher = { id: string; name: string; icon: string; balance: number; total: number; expiry: string; category: string; color: string; transactions: number };
const VOUCHER_ICON: Record<string, [Glyph, Tone]> = {
  coffee: ['cup', 'orange'], car: ['car', 'cyan'], zap: ['bolt', 'gold'], home: ['home', 'emerald'], 'shopping-bag': ['bag', 'purple'], gift: ['gift', 'pink'],
};

export default function Vouchers() {
  const { user } = useAuth();
  const eid = (user as any)?.employee_id;
  const [rows, setRows] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!eid) { setLoading(false); return; }
    setError('');
    try { setRows((await axios.get(`${BACKEND_URL}/api/vouchers/${eid}`)).data.vouchers || []); }
    catch { setError('Could not load your vouchers.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [eid]);
  useEffect(() => { load(); }, [load]);

  const sum = useMemo(() => {
    let total = 0; let bal = 0; let soon = 0;
    const list = rows.map((v) => {
      const d = Math.ceil((new Date(v.expiry).getTime() - Date.now()) / 86400000);
      const days = Number.isFinite(d) ? d : 0;
      if (days <= 7) soon += 1;
      total += v.total || 0; bal += v.balance || 0;
      return { ...v, days, used: v.total > 0 ? Math.min(100, ((v.total - v.balance) / v.total) * 100) : 0 };
    });
    return { list, total, bal, soon };
  }, [rows]);

  return (
    <ClaudeScreen title="Vouchers" subtitle="Issued by your employer" refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }}>
      {loading ? <Skeleton rows={3} /> : (
        <>
          <HeroCard eyebrow="Available balance" title="">
            <CountUp value={sum.bal} format={(n) => money(n)} style={s.heroAmt} />
            <View style={s.heroStats}>
              <View><Text style={s.heroV}>{rows.length}</Text><Text style={s.heroL}>Active</Text></View>
              <View><Text style={s.heroV}>{money(sum.total - sum.bal)}</Text><Text style={s.heroL}>Used</Text></View>
              <View><Text style={s.heroV}>{sum.soon}</Text><Text style={s.heroL}>Expiring soon</Text></View>
            </View>
          </HeroCard>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <SectionTitle>Your vouchers</SectionTitle>
          {sum.list.length === 0 ? (
            <EmptyState icon="gift-outline" title="No active vouchers" body="Vouchers your employer issues for approved expenses appear here." />
          ) : sum.list.map((v, i) => {
            const [glyph, tone] = VOUCHER_ICON[v.icon] || ['gift', 'royal'];
            return (
              <Reveal key={v.id} index={Math.min(i + 1, 8)}>
                <PressScale onPress={() => router.push({ pathname: '/voucher-detail', params: { id: v.id } } as any)} style={s.card} accessibilityLabel={v.name}>
                  <View style={s.row}>
                    <TileIcon glyph={glyph} tone={tone} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.name} numberOfLines={1}>{v.name}</Text>
                      <Text style={s.sub}>{v.transactions} transactions</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={s.bal}>{money(v.balance)}</Text>
                      <Text style={s.sub}>of {money(v.total)}</Text>
                    </View>
                  </View>
                  <View style={s.track}><View style={[s.fill, { width: `${v.used}%` }]} /></View>
                  <Text style={[s.exp, v.days <= 7 && { color: P.warn }]}>{v.days < 0 ? 'Expired' : `Expires in ${v.days} days`}</Text>
                </PressScale>
              </Reveal>
            );
          })}
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  heroAmt: { fontFamily: FONT.headBold, fontSize: 32, color: '#fff', marginTop: 2 },
  heroStats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, gap: 10 },
  heroV: { fontFamily: FONT.head, fontSize: 15, color: '#fff' },
  heroL: { fontFamily: FONT.regular, fontSize: 11, color: EM[200], marginTop: 2 },
  card: { backgroundColor: P.card, borderRadius: 18, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: P.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontFamily: FONT.head, fontSize: 14.5, color: P.ink },
  sub: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  bal: { fontFamily: FONT.headBold, fontSize: 15, color: P.ink },
  track: { height: 6, borderRadius: 3, backgroundColor: EM[100], marginTop: 12, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: EM[500] },
  exp: { fontFamily: FONT.medium, fontSize: 11.5, color: P.inkDim, marginTop: 8 },
});
