/** Approval delegation (V2, new screen): let a colleague approve for you while you are away (max 90 days). */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { P, EM, shortDate } from '../lib/emerald';
import { Banner, Card, EmptyState, Field, GhostButton, HeroCard, ClaudeScreen, PrimaryButton, SectionTitle, StatusPill, cStyles } from '../components/claude/ui';
import { FONT } from '../lib/fonts';

const isoIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

export default function ApprovalDelegation() {
  const [given, setGiven] = useState<any[]>([]);
  const [received, setReceived] = useState<any[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [to, setTo] = useState<any>(null);
  const [starts, setStarts] = useState(isoIn(0));
  const [ends, setEnds] = useState(isoIn(7));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const r = await axios.get(`${BACKEND_URL}/api/v2/approvals/delegations`); setGiven(r.data?.given || []); setReceived(r.data?.received || []); } catch { /* shown as empty */ }
  }, []);
  useEffect(() => {
    load();
    axios.get(`${BACKEND_URL}/api/v2/approvals/colleagues`).then((r) => setPeople(r.data?.colleagues || [])).catch(() => setPeople([]));
  }, [load]);

  const matches = useMemo(() => (q.trim() ? people.filter((p) => `${p.name} ${p.designation} ${p.department}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6) : []), [people, q]);

  const create = async () => {
    if (!to) return setError('Choose a colleague.');
    setBusy(true); setError(''); setOk('');
    try {
      await axios.post(`${BACKEND_URL}/api/v2/approvals/delegations`, { to_employee_id: to.employee_id, starts_on: starts, ends_on: ends, note });
      setOk(`${to.name} can approve for you from ${shortDate(starts)} to ${shortDate(ends)}.`);
      setTo(null); setQ(''); setNote('');
      await load();
    } catch (e: any) { setError(e?.response?.data?.detail || 'Could not save.'); } finally { setBusy(false); }
  };
  const revoke = async (id: string) => {
    try { await axios.delete(`${BACKEND_URL}/api/v2/approvals/delegations/${id}`); await load(); } catch (e: any) { setError(e?.response?.data?.detail || 'Could not revoke.'); }
  };

  return (
    <ClaudeScreen title="Delegate approvals">
      <HeroCard eyebrow="Going on leave?" title="Hand over your approvals" subtitle="A colleague can approve or reject your team's claims for the dates you pick. They can never approve their own." icon="people-outline" />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {ok ? <Banner tone="good">{ok}</Banner> : null}
      <Card>
        <Text style={s.lbl}>Colleague</Text>
        {to ? (
          <View style={[s.picked]}>
            <View style={{ flex: 1 }}><Text style={cStyles.strong}>{to.name}</Text><Text style={cStyles.muted}>{to.designation || to.department || to.employee_id}</Text></View>
            <TouchableOpacity onPress={() => setTo(null)}><Text style={{ color: P.danger, fontWeight: '700' }}>Change</Text></TouchableOpacity>
          </View>
        ) : (
          <>
            <TextInput value={q} onChangeText={setQ} placeholder="Search by name" placeholderTextColor={P.inkFaint} style={s.search} accessibilityLabel="Search colleagues" />
            {matches.map((p) => (
              <TouchableOpacity key={p.employee_id} onPress={() => setTo(p)} style={s.match}>
                <Text style={cStyles.strong}>{p.name}</Text><Text style={cStyles.muted}>{p.designation || p.department}</Text>
              </TouchableOpacity>
            ))}
            {q.trim() && !matches.length ? <Text style={[cStyles.faint, { marginBottom: 10 }]}>No colleague found.</Text> : null}
          </>
        )}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Field label="From (YYYY-MM-DD)" value={starts} onChangeText={setStarts} maxLength={10} /></View>
          <View style={{ flex: 1 }}><Field label="To (YYYY-MM-DD)" value={ends} onChangeText={setEnds} maxLength={10} /></View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          {[3, 7, 14, 30].map((d) => (
            <TouchableOpacity key={d} onPress={() => { setStarts(isoIn(0)); setEnds(isoIn(d)); }} style={s.quick}><Text style={s.quickText}>{d} days</Text></TouchableOpacity>
          ))}
        </View>
        <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} />
        <PrimaryButton title="Delegate" icon="checkmark" onPress={create} loading={busy} disabled={!to} />
      </Card>

      <SectionTitle>You delegated</SectionTitle>
      {given.length === 0 ? <EmptyState icon="person-outline" title="None" /> : given.map((d) => (
        <Card key={d.id}>
          <View style={[cStyles.row, { justifyContent: 'space-between' }]}>
            <Text style={cStyles.strong}>{d.to_name || d.to_employee_id}</Text>
            <StatusPill status={d.revoked_at ? 'cancelled' : d.active ? 'approved' : 'pending'} label={d.revoked_at ? 'Revoked' : d.active ? 'Active' : 'Scheduled / ended'} />
          </View>
          <Text style={[cStyles.muted, { marginTop: 4 }]}>{shortDate(d.starts_on)} to {shortDate(d.ends_on)}{d.note ? ` · ${d.note}` : ''}</Text>
          {!d.revoked_at ? <View style={{ marginTop: 10 }}><GhostButton title="Revoke now" danger icon="close-circle-outline" onPress={() => revoke(d.id)} /></View> : null}
        </Card>
      ))}
      <SectionTitle>Delegated to you</SectionTitle>
      {received.length === 0 ? <EmptyState icon="person-outline" title="None" /> : received.map((d) => (
        <Card key={d.id}>
          <Text style={cStyles.strong}>{d.from_name || 'A manager'}</Text>
          <Text style={[cStyles.muted, { marginTop: 4 }]}>{shortDate(d.starts_on)} to {shortDate(d.ends_on)} · {d.revoked_at ? 'Revoked' : d.active ? 'Active now' : 'Not active'}</Text>
        </Card>
      ))}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  lbl: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.inkDim, marginBottom: 6 },
  search: { fontFamily: FONT.regular, borderWidth: 1.5, borderColor: P.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: P.ink, marginBottom: 8 },
  match: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: P.line },
  picked: { flexDirection: 'row', alignItems: 'center', backgroundColor: EM[50], borderRadius: 12, padding: 12, marginBottom: 12 },
  quick: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: P.emSoft },
  quickText: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.emDark },
});
