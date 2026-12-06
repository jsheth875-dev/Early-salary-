import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { FONT } from '../lib/fonts';

/**
 * Admin -> Prepaid cards (My Card).
 * Every employee's Advance Money prepaid card: balance, spends this month, recharges, status.
 * Open a card to see its full activity, freeze / block / reactivate it.
 * Card rules for everyone: minimum recharge, maximum card balance, KYC needed, on / off.
 * Server: GET /api/v2/admin/cards, GET /api/v2/admin/cards/{employee_id}, POST .../status, PUT .../limits, POST .../requests/{id}, GET/PUT /api/v2/admin/card-config.
 * Limits (category, monthly card limit, single payment, employer budget) are set only here, never by the employee.
 */

const C = {
  ink: '#101C17', dim: '#566A5F', faint: '#8FA39A', line: '#E5ECE8', card: '#FFFFFF', bg: '#F7F9F8',
  teal: '#046A4D', mint: '#00B97B', mintLight: '#E4F4EE', red: '#B4232F', redLight: '#FBE9EB', gold: '#9A6A12', goldLight: '#FAF1DF',
  blue: '#2250C4', blueLight: '#E8F0FF',
};
const notify = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};
const confirmAsk = (title: string, message: string): Promise<boolean> => {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n${message}`));
  return new Promise((res) => Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel', onPress: () => res(false) }, { text: 'OK', onPress: () => res(true) }]));
};
const errorText = (e: any, fallback: string) => (typeof e?.response?.data?.detail === 'string' ? e.response.data.detail : fallback);
const rupees = (n: any) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const when = (v: any) => {
  if (!v) return '—';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};
const STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  active: { label: 'Active', fg: C.teal, bg: C.mintLight },
  frozen: { label: 'Frozen', fg: C.blue, bg: C.blueLight },
  blocked: { label: 'Blocked', fg: C.red, bg: C.redLight },
  lost: { label: 'Reported lost', fg: C.red, bg: C.redLight },
  inactive: { label: 'Not activated', fg: C.gold, bg: C.goldLight },
};
const REQ: Record<string, string> = { requested: 'Requested', approved: 'Approved', dispatched: 'Dispatched', declined: 'Declined' };
const num = (v: string) => v.replace(/[^0-9.]/g, '');
const TXN: Record<string, string> = { recharge: 'Recharge', unload: 'Moved to balance', spend: 'Payment', refund: 'Refund', reversal: 'Reversal' };

function Pill({ status }: { status: string }) {
  const s = STATUS[status] || STATUS.active;
  return <Text style={[st.pill, { color: s.fg, backgroundColor: s.bg }]}>{s.label}</Text>;
}

export default function AdminPrepaidCards() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'frozen' | 'blocked'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [cfg, setCfg] = useState({ min_recharge: '500', max_balance: '50000', require_kyc: true, enabled: true, monthly_limit: '50000', per_txn_limit: '15000', budget: '45000' });
  const [defLim, setDefLim] = useState<Record<string, string>>({});
  const [cats, setCats] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [lim, setLim] = useState<Record<string, string>>({});
  const [limSaving, setLimSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = (await axios.get(`${BACKEND_URL}/api/v2/admin/cards`, { noCache: true } as any)).data;
      setData(r);
      const c = r.config || {};
      setCfg({ min_recharge: String(c.min_recharge ?? 500), max_balance: String(c.max_balance ?? 50000), require_kyc: c.require_kyc !== false, enabled: c.enabled !== false,
        monthly_limit: String(c.monthly_limit ?? 50000), per_txn_limit: String(c.per_txn_limit ?? 15000), budget: String(c.budget ?? 45000) });
      try {
        const k = (await axios.get(`${BACKEND_URL}/api/v2/admin/card-config`, { noCache: true } as any)).data;
        setCats(k.categories || []);
        setDefLim(Object.fromEntries((k.categories || []).map((x: any) => [x.key, String(x.limit ?? 0)])));
      } catch { /* the list still works */ }
    } catch (e) {
      notify('Prepaid cards', errorText(e, 'Could not load the cards. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openCard = useCallback(async (eid: string) => {
    if (open === eid) { setOpen(null); setDetail(null); return; }
    setOpen(eid); setDetail(null); setDetailBusy(true);
    try {
      const d = (await axios.get(`${BACKEND_URL}/api/v2/admin/cards/${encodeURIComponent(eid)}`, { noCache: true } as any)).data;
      setDetail(d);
      setLim(limitsOf(d));
    } catch (e) {
      notify('Card', errorText(e, 'Could not open this card.'));
      setOpen(null);
    } finally {
      setDetailBusy(false);
    }
  }, [open]);

  const limitsOf = (d: any): Record<string, string> => ({
    monthly_limit: String(d?.card?.monthly_limit ?? ''), per_txn_limit: String(d?.card?.per_txn_limit ?? ''), budget: String(d?.card?.budget ?? ''),
    ...Object.fromEntries((d?.categories || []).map((k: any) => [`c_${k.key}`, String(k.limit ?? 0)])),
  });

  const reopen = async (eid: string) => {
    const d = (await axios.get(`${BACKEND_URL}/api/v2/admin/cards/${encodeURIComponent(eid)}`, { noCache: true } as any)).data;
    setDetail(d); setLim(limitsOf(d));
  };

  const saveLimits = async (eid: string) => {
    setLimSaving(true);
    try {
      const limits: Record<string, number> = {};
      Object.keys(lim).filter((k) => k.startsWith('c_')).forEach((k) => { limits[k.slice(2)] = Number(lim[k] || 0); });
      await axios.put(`${BACKEND_URL}/api/v2/admin/cards/${encodeURIComponent(eid)}/limits`, {
        limits, monthly_limit: Number(lim.monthly_limit || 0), per_txn_limit: Number(lim.per_txn_limit || 0), budget: Number(lim.budget || 0),
      });
      notify('Saved', 'The card limits were updated and the employee was notified.');
      await reopen(eid);
    } catch (e) {
      notify('Card limits', errorText(e, 'Could not save the limits. Please check the values.'));
    } finally {
      setLimSaving(false);
    }
  };

  const setRequest = async (eid: string, rid: string, status: string) => {
    if (!(await confirmAsk('Card request', `Mark this request as ${REQ[status].toLowerCase()}? The employee is notified.`))) return;
    try {
      await axios.post(`${BACKEND_URL}/api/v2/admin/cards/${encodeURIComponent(eid)}/requests/${encodeURIComponent(rid)}`, { status });
      await load(); await reopen(eid);
    } catch (e) {
      notify('Card request', errorText(e, 'Could not update the request.'));
    }
  };

  const setStatus = async (eid: string, status: string) => {
    const words: Record<string, string> = { active: 'Reactivate this card?', frozen: 'Freeze this card? No payment can be made until it is reactivated.', blocked: 'Block this card? The employee cannot recharge or pay with it.' };
    if (!(await confirmAsk('Prepaid card', words[status]))) return;
    try {
      await axios.post(`${BACKEND_URL}/api/v2/admin/cards/${encodeURIComponent(eid)}/status`, { status, reason: status === 'active' ? '' : 'Set by Advance Money admin' });
      await load();
      await reopen(eid);
    } catch (e) {
      notify('Card', errorText(e, 'Could not change the card.'));
    }
  };

  const saveCfg = async () => {
    setSaving(true);
    try {
      const r = (await axios.put(`${BACKEND_URL}/api/v2/admin/card-config`, {
        min_recharge: Number(cfg.min_recharge || 0), max_balance: Number(cfg.max_balance || 0), require_kyc: cfg.require_kyc, enabled: cfg.enabled,
        monthly_limit: Number(cfg.monthly_limit || 0), per_txn_limit: Number(cfg.per_txn_limit || 0), budget: Number(cfg.budget || 0),
        limits: Object.fromEntries(Object.entries(defLim).map(([k, v]) => [k, Number(v || 0)])),
      })).data;
      notify('Saved', `Minimum recharge ${rupees(r.config.min_recharge)}, maximum card balance ${rupees(r.config.max_balance)}.`);
      load();
    } catch (e) {
      notify('Card rules', errorText(e, 'Could not save. Please check the values.'));
    } finally {
      setSaving(false);
    }
  };

  const cards: any[] = useMemo(() => {
    const all: any[] = data?.cards || [];
    const t = q.trim().toLowerCase();
    return all.filter((c) => (filter === 'all' || c.status === filter || (filter === 'blocked' && c.status === 'lost')) && (!t || [c.holder, c.employee_id, c.employer_name, c.card_ref].some((x) => String(x || '').toLowerCase().includes(t))));
  }, [data, q, filter]);

  if (loading && !data) return <View style={st.center}><ActivityIndicator color={C.teal} /></View>;
  const tot = data?.totals || {};
  const net = data?.network || {};

  return (
    <View style={{ gap: 16 }}>
      <View>
        <Text style={st.h1}>Prepaid cards</Text>
        <Text style={st.sub}>Every employee gets an Advance Money prepaid card (My Card). They recharge it from their Advance Money balance and use it for daily spends.</Text>
      </View>

      <View style={st.kpis}>
        {[
          ['Cards', String(tot.cards || 0)], ['Active', String(tot.active || 0)], ['Frozen / blocked', `${tot.frozen || 0} / ${tot.blocked || 0}`], ['Not activated', String(tot.inactive || 0)], ['Open requests', String(tot.requests || 0)],
          ['Money on cards', rupees(tot.balance)], ['Spent this month', rupees(tot.month_spent)],
        ].map(([k, v]) => (
          <View key={k} style={st.kpi}><Text style={st.kpiK}>{k}</Text><Text style={st.kpiV}>{v}</Text></View>
        ))}
      </View>

      <View style={[st.box, { backgroundColor: net.connected ? C.mintLight : C.goldLight, borderColor: 'transparent' }]}>
        <Text style={[st.b, { color: net.connected ? C.teal : C.gold }]}>{net.connected ? `Card network: connected (${net.partner})` : 'Card network: not connected yet'}</Text>
        <Text style={st.small}>
          {net.connected
            ? 'Shop payments are approved by this server: card active, enough balance and within the limits you set here (category, monthly card limit, single payment).'
            : 'Employees can activate, recharge, freeze and move money back. You set every limit here. Shop payments start when the card network partner is connected (set CARD_NETWORK_SECRET and CARD_NETWORK_PARTNER on the server; the partner calls /api/v2/card/network/authorize).'}
        </Text>
      </View>

      <View style={st.box}>
        <Text style={st.h2}>Card rules (all employees)</Text>
        <View style={st.row}>
          <View style={st.field}><Text style={st.lab}>Minimum recharge (Rs.)</Text>
            <TextInput style={st.input} keyboardType="numeric" value={cfg.min_recharge} onChangeText={(v) => setCfg({ ...cfg, min_recharge: v.replace(/[^0-9.]/g, '') })} /></View>
          <View style={st.field}><Text style={st.lab}>Maximum card balance (Rs.)</Text>
            <TextInput style={st.input} keyboardType="numeric" value={cfg.max_balance} onChangeText={(v) => setCfg({ ...cfg, max_balance: v.replace(/[^0-9.]/g, '') })} /></View>
        </View>
        <View style={[st.row, { marginTop: 10 }]}>
          <Pressable style={[st.toggle, cfg.require_kyc && st.toggleOn]} onPress={() => setCfg({ ...cfg, require_kyc: !cfg.require_kyc })}>
            <Text style={[st.toggleT, cfg.require_kyc && { color: '#fff' }]}>{cfg.require_kyc ? '✓ ' : ''}KYC needed before first recharge</Text>
          </Pressable>
          <Pressable style={[st.toggle, cfg.enabled && st.toggleOn]} onPress={() => setCfg({ ...cfg, enabled: !cfg.enabled })}>
            <Text style={[st.toggleT, cfg.enabled && { color: '#fff' }]}>{cfg.enabled ? '✓ Recharges switched on' : 'Recharges switched off'}</Text>
          </Pressable>
        </View>
        <Text style={[st.h2, { marginTop: 16 }]}>Default limits for new cards</Text>
        <View style={st.row}>
          <View style={st.field}><Text style={st.lab}>Monthly card limit (Rs.)</Text>
            <TextInput style={st.input} keyboardType="numeric" value={cfg.monthly_limit} onChangeText={(v) => setCfg({ ...cfg, monthly_limit: num(v) })} /></View>
          <View style={st.field}><Text style={st.lab}>Largest single payment (Rs.)</Text>
            <TextInput style={st.input} keyboardType="numeric" value={cfg.per_txn_limit} onChangeText={(v) => setCfg({ ...cfg, per_txn_limit: num(v) })} /></View>
          <View style={st.field}><Text style={st.lab}>Monthly employer budget (Rs.)</Text>
            <TextInput style={st.input} keyboardType="numeric" value={cfg.budget} onChangeText={(v) => setCfg({ ...cfg, budget: num(v) })} /></View>
        </View>
        <View style={[st.row, { marginTop: 8 }]}>
          {cats.map((k: any) => (
            <View key={k.key} style={st.field}><Text style={st.lab}>{k.emoji} {k.label} a month (Rs., 0 = no limit)</Text>
              <TextInput style={st.input} keyboardType="numeric" value={defLim[k.key] ?? ''} onChangeText={(v) => setDefLim({ ...defLim, [k.key]: num(v) })} /></View>
          ))}
        </View>
        <Text style={st.tiny}>Defaults apply to cards opened from now on. Change an existing card's limits by opening it below.</Text>
        <Pressable style={[st.btn, saving && { opacity: 0.5 }]} disabled={saving} onPress={saveCfg}><Text style={st.btnT}>{saving ? 'Saving…' : 'Save card rules'}</Text></Pressable>
      </View>

      <View style={st.box}>
        <View style={[st.row, { alignItems: 'center' }]}>
          <TextInput style={[st.input, { flex: 1, minWidth: 200 }]} placeholder="Search name, employee ID, employer or card ID" placeholderTextColor={C.faint} value={q} onChangeText={setQ} />
          {(['all', 'active', 'frozen', 'blocked'] as const).map((f) => (
            <Pressable key={f} style={[st.chip, filter === f && st.chipOn]} onPress={() => setFilter(f)}>
              <Text style={[st.chipT, filter === f && { color: '#fff' }]}>{f === 'all' ? 'All' : STATUS[f].label}</Text>
            </Pressable>
          ))}
          <Pressable style={st.chip} onPress={load}><Text style={st.chipT}>{loading ? 'Loading…' : 'Refresh'}</Text></Pressable>
        </View>

        {cards.length === 0 ? (
          <Text style={[st.small, { marginTop: 14 }]}>{(data?.cards || []).length ? 'No card matches.' : 'No employee has opened My Card yet. A card is created the first time an employee opens My Card in the app.'}</Text>
        ) : cards.map((c) => (
          <View key={c.employee_id} style={st.cardRow}>
            <Pressable onPress={() => openCard(c.employee_id)} style={st.cardHead}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Text style={st.b}>{c.holder || c.employee_id}</Text>
                <Text style={st.small}>{c.employee_id}{c.employer_name ? ` · ${c.employer_name}` : ''} · {c.card_ref}</Text>
              </View>
              <View style={st.cell}><Text style={st.kpiK}>Balance</Text><Text style={st.b}>{rupees(c.balance)}</Text></View>
              <View style={st.cell}><Text style={st.kpiK}>This month</Text><Text style={st.b}>{rupees(c.month_spent)}</Text></View>
              <View style={st.cell}><Text style={st.kpiK}>Recharged</Text><Text style={st.b}>{rupees(c.total_recharged)}</Text></View>
              {c.open_requests ? <View style={st.cell}><Text style={st.kpiK}>Requests</Text><Text style={[st.b, { color: C.gold }]}>{c.open_requests}</Text></View> : null}
              <View style={st.cell}><Text style={st.kpiK}>Last activity</Text><Text style={st.small}>{when(c.last_txn_at || c.created_at)}</Text></View>
              <Pill status={c.status} />
            </Pressable>

            {open === c.employee_id && (
              <View style={st.detail}>
                {detailBusy || !detail ? <ActivityIndicator color={C.teal} /> : (
                  <>
                    <Text style={st.small}>
                      {detail.employee?.email || ''}{detail.employee?.mobile ? ` · ${detail.employee.mobile}` : ''} · KYC {detail.kyc_complete ? 'complete' : 'not complete'} · Opened {when(detail.card?.created_at)}
                      {detail.card?.status_reason ? ` · ${detail.card.status_reason}` : ''}
                    </Text>
                    <View style={[st.row, { marginTop: 10 }]}>
                      {(detail.categories || []).filter((k: any) => k.limit > 0 || k.spent > 0).map((k: any) => (
                        <View key={k.key} style={st.catBox}>
                          <Text style={st.small}>{k.emoji} {k.label}</Text>
                          <Text style={st.b}>{rupees(k.spent)}</Text>
                          <Text style={st.tiny}>{k.limit > 0 ? `of ${rupees(k.limit)} a month` : 'no limit'}</Text>
                        </View>
                      ))}
                    </View>
                    <View style={[st.row, { marginTop: 12 }]}>
                      {detail.card?.status !== 'active' && <Pressable style={st.act} onPress={() => setStatus(c.employee_id, 'active')}><Text style={[st.actT, { color: C.teal }]}>Reactivate</Text></Pressable>}
                      {detail.card?.status !== 'frozen' && <Pressable style={st.act} onPress={() => setStatus(c.employee_id, 'frozen')}><Text style={[st.actT, { color: C.blue }]}>Freeze</Text></Pressable>}
                      {detail.card?.status !== 'blocked' && <Pressable style={st.act} onPress={() => setStatus(c.employee_id, 'blocked')}><Text style={[st.actT, { color: C.red }]}>Block</Text></Pressable>}
                    </View>
                    <Text style={[st.h2, { marginTop: 14 }]}>Limits for this card</Text>
                    <View style={st.row}>
                      {([['monthly_limit', 'Monthly card limit'], ['per_txn_limit', 'Largest single payment'], ['budget', 'Monthly employer budget']] as const).map(([k, label]) => (
                        <View key={k} style={st.field}><Text style={st.lab}>{label} (Rs.)</Text>
                          <TextInput style={st.input} keyboardType="numeric" value={lim[k] ?? ''} onChangeText={(v) => setLim({ ...lim, [k]: num(v) })} /></View>
                      ))}
                    </View>
                    <View style={[st.row, { marginTop: 8 }]}>
                      {(detail.categories || []).map((k: any) => (
                        <View key={k.key} style={st.field}><Text style={st.lab}>{k.emoji} {k.label} (spent {rupees(k.spent)})</Text>
                          <TextInput style={st.input} keyboardType="numeric" value={lim[`c_${k.key}`] ?? ''} onChangeText={(v) => setLim({ ...lim, [`c_${k.key}`]: num(v) })} /></View>
                      ))}
                    </View>
                    <Pressable style={[st.btn, limSaving && { opacity: 0.5 }]} disabled={limSaving} onPress={() => saveLimits(c.employee_id)}><Text style={st.btnT}>{limSaving ? 'Saving…' : 'Save limits for this card'}</Text></Pressable>
                    {(detail.card?.requests || []).length > 0 && <Text style={[st.h2, { marginTop: 14 }]}>Card requests</Text>}
                    {(detail.card?.requests || []).slice().reverse().map((r: any) => (
                      <View key={r.id} style={st.txn}>
                        <View style={{ flex: 1 }}>
                          <Text style={st.b}>{r.label || r.kind} · {REQ[r.status] || r.status}</Text>
                          <Text style={st.tiny}>{when(r.at)}{r.note ? ` · ${r.note}` : ''}{r.admin_note ? ` · ${r.admin_note}` : ''}</Text>
                        </View>
                        {r.status === 'requested' && <Pressable style={st.act} onPress={() => setRequest(c.employee_id, r.id, 'approved')}><Text style={[st.actT, { color: C.teal }]}>Approve</Text></Pressable>}
                        {(r.status === 'requested' || r.status === 'approved') && <Pressable style={st.act} onPress={() => setRequest(c.employee_id, r.id, 'dispatched')}><Text style={[st.actT, { color: C.blue }]}>Dispatched</Text></Pressable>}
                        {r.status === 'requested' && <Pressable style={st.act} onPress={() => setRequest(c.employee_id, r.id, 'declined')}><Text style={[st.actT, { color: C.red }]}>Decline</Text></Pressable>}
                      </View>
                    ))}
                    <Text style={[st.h2, { marginTop: 14 }]}>Activity</Text>
                    {(detail.txns || []).length === 0 ? <Text style={st.small}>No activity yet.</Text> : (detail.txns || []).map((t: any) => {
                      const credit = ['recharge', 'refund', 'reversal'].includes(t.type);
                      const bad = t.status !== 'done';
                      return (
                        <View key={t.id} style={st.txn}>
                          <View style={{ flex: 1 }}>
                            <Text style={st.b}>{TXN[t.type] || t.type}{t.merchant && t.type !== 'recharge' && t.type !== 'unload' ? ` · ${t.merchant}` : ''}{t.category && t.type === 'spend' ? ` (${t.category})` : ''}</Text>
                            <Text style={st.tiny}>{when(t.created_at)}{bad ? ` · ${t.status === 'declined' ? 'Declined' : 'Not completed'}${t.decline_reason ? `: ${t.decline_reason}` : ''}` : ''}</Text>
                          </View>
                          <Text style={[st.b, { color: bad ? C.faint : credit ? C.teal : C.ink }, bad && { textDecorationLine: 'line-through' }]}>{credit ? '+' : '−'}{rupees(t.amount)}</Text>
                        </View>
                      );
                    })}
                  </>
                )}
              </View>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  center: { padding: 40, alignItems: 'center' },
  h1: { fontFamily: FONT.bold, fontSize: 22, color: C.ink },
  h2: { fontFamily: FONT.semibold, fontSize: 15, color: C.ink, marginBottom: 8 },
  sub: { fontFamily: FONT.regular, fontSize: 13.5, color: C.dim, marginTop: 4, lineHeight: 20 },
  small: { fontFamily: FONT.regular, fontSize: 12.5, color: C.dim, lineHeight: 18 },
  tiny: { fontFamily: FONT.regular, fontSize: 11.5, color: C.faint, marginTop: 2 },
  b: { fontFamily: FONT.semibold, fontSize: 14, color: C.ink },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: { flexGrow: 1, minWidth: 140, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14 },
  kpiK: { fontFamily: FONT.regular, fontSize: 11.5, color: C.faint },
  kpiV: { fontFamily: FONT.bold, fontSize: 18, color: C.ink, marginTop: 4 },
  box: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  field: { flexGrow: 1, minWidth: 180 },
  lab: { fontFamily: FONT.medium, fontSize: 12, color: C.dim, marginBottom: 6 },
  input: { height: 44, borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, fontFamily: FONT.regular, fontSize: 14, color: C.ink, backgroundColor: C.bg },
  toggle: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 99, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg },
  toggleOn: { backgroundColor: C.teal, borderColor: C.teal },
  toggleT: { fontFamily: FONT.medium, fontSize: 13, color: C.ink },
  btn: { marginTop: 14, alignSelf: 'flex-start', backgroundColor: C.teal, borderRadius: 99, paddingHorizontal: 20, paddingVertical: 12 },
  btnT: { fontFamily: FONT.semibold, color: '#fff', fontSize: 14 },
  chip: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 99, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.teal, borderColor: C.teal },
  chipT: { fontFamily: FONT.medium, fontSize: 12.5, color: C.ink },
  cardRow: { borderTopWidth: 1, borderTopColor: C.line, marginTop: 12, paddingTop: 12 },
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14 },
  cell: { minWidth: 96 },
  pill: { fontFamily: FONT.semibold, fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, overflow: 'hidden' },
  detail: { marginTop: 12, padding: 14, borderRadius: 12, backgroundColor: C.bg },
  catBox: { backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line, padding: 10, minWidth: 120 },
  act: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 99, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  actT: { fontFamily: FONT.semibold, fontSize: 13 },
  txn: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.line },
});
