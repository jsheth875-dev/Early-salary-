/**
 * Claims history, Claude design. Same APIs: GET /api/expenses/{eid}; advice documents via
 * lib/documents. Each claim opens its tracker (/expense-timeline) when that module is on.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { downloadGeneratedDocument, firstGeneratedDocument, openGeneratedDocument } from '../lib/documents';
import { featureOn, useAppMode } from '../lib/appMode';
import { Banner, ClaudeScreen, EmptyState, HeroCard, PrimaryButton, Skeleton, StatusPill } from '../components/claude/ui';
import { CountUp, Reveal } from '../components/claude/motion';
import { Glyph, LineIcon, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money, shortDate, titleCase } from '../lib/emerald';

const CAT: Record<string, [Glyph, Tone]> = {
  travel: ['plane', 'sapphire'], food: ['cup', 'orange'], conveyance: ['car', 'cyan'], office: ['doc', 'titanium'], client: ['people', 'royal'],
};
const pending = (st: string) => ['pending', 'pending_supervisor', 'pending_employer'].includes(st);
const LABEL: Record<string, string> = { pending_supervisor: 'With manager', pending_employer: 'With HR', pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

export default function ExpenseHistory() {
  const { user } = useAuth();
  const eid = (user as any)?.employee_id;
  const mode = useAppMode();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!eid) { setLoading(false); return; }
    try { setRows((await axios.get(`${BACKEND_URL}/api/expenses/${eid}`)).data.expenses || []); setError(''); }
    catch { setError('Could not load your claims.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [eid]);
  useEffect(() => { load(); }, [load]);

  const totals = useMemo(() => ({
    approved: rows.filter((e) => e.status === 'approved').reduce((n, e) => n + (e.amount || 0), 0),
    pending: rows.filter((e) => pending(e.status)).reduce((n, e) => n + (e.amount || 0), 0),
    all: rows.reduce((n, e) => n + (e.amount || 0), 0),
  }), [rows]);
  const list = filter === 'all' ? rows : filter === 'pending' ? rows.filter((e) => pending(e.status)) : rows.filter((e) => e.status === filter);
  const counts = { all: rows.length, pending: rows.filter((e) => pending(e.status)).length, approved: rows.filter((e) => e.status === 'approved').length, rejected: rows.filter((e) => e.status === 'rejected').length };

  const doc = async (e: any, view: boolean) => {
    const d = firstGeneratedDocument(e);
    if (!d?.id) { setError('The advice document is not generated yet.'); return; }
    try { if (view) await openGeneratedDocument(d.id, d.document_name); else await downloadGeneratedDocument(d.id, d.document_name); }
    catch (err: any) { setError(err.response?.data?.detail || 'Unable to open the advice document.'); }
  };

  return (
    <ClaudeScreen title="My claims" subtitle={(user as any)?.company_name} refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }}
      right={<TouchableOpacity onPress={() => router.push('/submit-expense')} style={s.add} accessibilityLabel="New claim"><LineIcon glyph="plus" size={18} color="#fff" /></TouchableOpacity>}>
      {loading ? <Skeleton rows={4} /> : (
        <>
          <HeroCard eyebrow="Approved so far" title="">
            <CountUp value={totals.approved} format={(n) => money(n)} style={s.heroAmt} />
            <View style={s.heroRow}>
              <View><Text style={s.heroV}>{money(totals.pending)}</Text><Text style={s.heroL}>Pending</Text></View>
              <View><Text style={s.heroV}>{money(totals.all)}</Text><Text style={s.heroL}>Submitted</Text></View>
              <View><Text style={s.heroV}>{rows.length}</Text><Text style={s.heroL}>Claims</Text></View>
            </View>
          </HeroCard>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
            {(['all', 'pending', 'approved', 'rejected'] as const).map((k) => (
              <TouchableOpacity key={k} onPress={() => setFilter(k)} style={[s.chip, filter === k && s.chipOn]} accessibilityState={{ selected: filter === k }}>
                <Text style={[s.chipT, filter === k && { color: '#fff' }]}>{titleCase(k)} · {counts[k]}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          {list.length === 0 ? (
            <EmptyState icon="receipt-outline" title={filter === 'all' ? 'No claims yet' : `No ${filter} claims`} body={filter === 'all' ? 'Submit your first claim to see it here.' : undefined}
              action={filter === 'all' ? <PrimaryButton title="Submit a claim" onPress={() => router.push('/submit-expense')} /> : undefined} />
          ) : list.map((e, i) => {
            const [glyph, tone] = CAT[e.category] || ['receipt', 'violet'];
            const lines = String(e.description || '').split('\n').map((x: string) => x.trim()).filter(Boolean);
            const route = lines.find((l: string) => l.startsWith('Route:'))?.replace('Route:', '').trim();
            const details = Object.entries(e.details || {}).filter(([, v]) => v).map(([k, v]) => `${titleCase(k.replace(/_/g, ' '))}: ${v}`);
            const extra = [...details, ...lines.slice(1).filter((l: string) => !details.some((d) => l.toLowerCase().startsWith(d.split(':')[0].toLowerCase())))];
            const isOpen = open === String(e.id);
            return (
              <Reveal key={e.id || i} index={Math.min(i, 8)}>
                <View style={s.card}>
                  <TouchableOpacity onPress={() => setOpen(isOpen ? null : String(e.id))} style={s.row} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
                    <TileIcon glyph={glyph} tone={tone} size={42} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.title} numberOfLines={1}>{titleCase(e.category || 'Expense')}</Text>
                      <Text style={s.sub} numberOfLines={1}>{route || lines[0] || '—'}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Text style={s.amt}>{money(e.amount)}</Text>
                      <StatusPill status={pending(e.status) ? 'pending' : e.status} label={LABEL[e.status] || titleCase(e.status)} />
                    </View>
                  </TouchableOpacity>
                  {isOpen ? (
                    <View style={s.more}>
                      {extra.map((x) => <Text key={x} style={s.line}>{x}</Text>)}
                      <Text style={s.line}>Receipt: {e.receipt?.name || e.receipt?.url || e.receipt?.uri ? e.receipt.name || 'Attached' : 'Not attached'}</Text>
                      {e.approver_remarks ? <Text style={s.line}>Remarks: {e.approver_remarks}</Text> : null}
                      <Text style={s.date}>Submitted {shortDate(e.submitted_at)}{e.reviewed_at ? ` · Reviewed ${shortDate(e.reviewed_at)}` : ''}</Text>
                      <View style={s.actions}>
                        {featureOn(mode, 'approvals_plus') ? <TouchableOpacity onPress={() => router.push({ pathname: '/expense-timeline', params: { id: String(e.id) } } as any)} style={s.act}><Text style={s.actT}>Track</Text></TouchableOpacity> : null}
                        {e.status === 'approved' && firstGeneratedDocument(e) ? (
                          <>
                            <TouchableOpacity onPress={() => doc(e, true)} style={s.act}><Text style={s.actT}>View advice</Text></TouchableOpacity>
                            <TouchableOpacity onPress={() => doc(e, false)} style={s.act}><Text style={s.actT}>Download</Text></TouchableOpacity>
                          </>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                </View>
              </Reveal>
            );
          })}
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  add: { width: 38, height: 38, borderRadius: 12, backgroundColor: EM[700], alignItems: 'center', justifyContent: 'center' },
  heroAmt: { fontFamily: FONT.headBold, fontSize: 30, color: '#fff' },
  heroRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, gap: 8 },
  heroV: { fontFamily: FONT.head, fontSize: 14, color: '#fff' },
  heroL: { fontFamily: FONT.regular, fontSize: 11, color: EM[200], marginTop: 2 },
  chip: { paddingHorizontal: 14, height: 32, borderRadius: 99, backgroundColor: P.card, borderWidth: 1, borderColor: P.line, justifyContent: 'center' },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipT: { fontFamily: FONT.medium, fontSize: 12, color: P.inkDim },
  card: { backgroundColor: P.card, borderRadius: 18, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: P.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
  sub: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginTop: 2 },
  amt: { fontFamily: FONT.headBold, fontSize: 14.5, color: P.ink },
  more: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: P.line, gap: 4 },
  line: { fontFamily: FONT.regular, fontSize: 12.5, color: P.inkDim, lineHeight: 18 },
  date: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkFaint, marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  act: { paddingHorizontal: 12, height: 30, borderRadius: 99, backgroundColor: EM[100], justifyContent: 'center' },
  actT: { fontFamily: FONT.semibold, fontSize: 12, color: EM[700] },
});
