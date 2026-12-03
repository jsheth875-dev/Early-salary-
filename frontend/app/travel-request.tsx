/**
 * Outstation travel claim, Claude design (trip → purpose → expenses → review → done).
 * Same API and payload as before: POST /api/expenses/submit with category "travel" and the same
 * description format (Route:, Dates:, EXPENSE BREAKDOWN) the history and approvers read.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { Banner, Card, ClaudeScreen, Field, GhostButton, KeyValue, PrimaryButton, StateBlock } from '../components/claude/ui';
import { PressScale } from '../components/claude/motion';
import { Glyph, LineIcon, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

type ItemType = 'flight' | 'hotel' | 'meals' | 'local' | 'other';
type TripItem = { id: string; type: ItemType; amount: string; note: string };
const ITEMS: { id: ItemType; label: string; glyph: Glyph; tone: Tone }[] = [
  { id: 'flight', label: 'Flight / train', glyph: 'plane', tone: 'sapphire' }, { id: 'hotel', label: 'Hotel', glyph: 'home', tone: 'violet' },
  { id: 'meals', label: 'Meals', glyph: 'cup', tone: 'orange' }, { id: 'local', label: 'Local transport', glyph: 'car', tone: 'cyan' },
  { id: 'other', label: 'Other', glyph: 'grid', tone: 'titanium' },
];
const MODES = [{ key: 'flight', label: 'Flight' }, { key: 'train', label: 'Train' }, { key: 'bus', label: 'Bus' }, { key: 'car', label: 'Own car' }];
const fmt = (n: number) => 'Rs. ' + Math.round(n || 0).toLocaleString('en-IN');
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const STEPS = ['Trip', 'Purpose', 'Expenses', 'Review'];

export default function TravelRequest() {
  const [step, setStep] = useState(0);
  const [eid, setEid] = useState('');
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [mode, setMode] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [items, setItems] = useState<TripItem[]>([]);
  const [type, setType] = useState<ItemType>('hotel');
  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [claimId, setClaimId] = useState('');

  useEffect(() => {
    (async () => { await configureAuthHeader(); const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null'); if (u) setEid(u.employee_id || ''); })();
  }, []);

  const total = useMemo(() => items.reduce((n, i) => n + (parseFloat(i.amount) || 0), 0), [items]);
  const addItem = () => {
    const a = parseFloat(amt);
    if (!(a > 0)) { setError('Enter a valid amount for this expense.'); return; }
    setError('');
    setItems((cur) => [...cur, { id: String(Date.now()), type, amount: amt, note: note.trim() }]);
    setAmt(''); setNote('');
  };
  const pickReceipt = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!r.canceled) { const f = r.assets[0]; setReceipt({ name: f.name, size: f.size || 0, mimeType: f.mimeType || '', uri: f.uri }); }
  };
  const description = () => {
    const lines = [`OUTSTATION TRAVEL: ${title || 'Business trip'}`, `Route: ${from} -> ${to}`, `Dates: ${start} to ${end}`, `Intercity mode: ${mode || '—'}`, `Purpose: ${purpose}`, '', 'EXPENSE BREAKDOWN:'];
    items.forEach((it, i) => lines.push(`${i + 1}. ${ITEMS.find((t) => t.id === it.type)?.label} - ${fmt(parseFloat(it.amount) || 0)}${it.note ? ` (${it.note})` : ''}`));
    lines.push('', `TOTAL: ${fmt(total)}`);
    return lines.join('\n');
  };
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
        employee_id: eid, category: 'travel', amount: total, description: description(),
        details: { trip: { title, fromCity: from, toCity: to, startDate: start, endDate: end, purpose, intercityMode: mode }, items },
        receipt: receipt || {}, expense_date: start,
      });
      const id = String(r.data?.expense?.id || r.data?.id || '').replace(/\D/g, '').slice(-6);
      setClaimId(id ? `TRV-${id}` : ''); setStep(4);
    } catch (e: any) { setError(e.response?.data?.detail || 'Submission failed. Please try again.'); }
    finally { setBusy(false); }
  };

  const ok = [from.trim() && to.trim() && isDate(start) && isDate(end) && end >= start && mode, purpose.trim().length > 3, items.length > 0];
  const back = () => (step === 0 || step === 4 ? (router.canGoBack() ? router.back() : router.replace('/dashboard')) : setStep(step - 1));

  return (
    <ClaudeScreen title={step === 4 ? 'Claim submitted' : 'Travel claim'} subtitle={step < 4 ? `Step ${step + 1} of 4 · ${STEPS[step]}` : undefined} onBack={back}>
      {step < 4 ? <View style={s.steps}>{STEPS.map((x, i) => <View key={x} style={[s.bar, i <= step && s.barOn]} />)}</View> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}

      {step === 0 ? (
        <Card>
          <Field label="Trip name" value={title} onChangeText={setTitle} placeholder="e.g. Client visit, Pune" />
          <View style={s.two}>
            <View style={{ flex: 1 }}><Field label="From city" value={from} onChangeText={setFrom} /></View>
            <View style={{ flex: 1 }}><Field label="To city" value={to} onChangeText={setTo} /></View>
          </View>
          <View style={s.two}>
            <View style={{ flex: 1 }}><Field label="Start date" value={start} onChangeText={setStart} placeholder="YYYY-MM-DD" maxLength={10} /></View>
            <View style={{ flex: 1 }}><Field label="End date" value={end} onChangeText={setEnd} placeholder="YYYY-MM-DD" maxLength={10} error={isDate(start) && isDate(end) && end < start ? 'Ends before it starts' : undefined} /></View>
          </View>
          <Text style={s.label}>Travelling by</Text>
          <View style={s.chips}>
            {MODES.map((m) => (
              <TouchableOpacity key={m.key} onPress={() => setMode(m.key)} style={[s.chip, mode === m.key && s.chipOn]} accessibilityState={{ selected: mode === m.key }}>
                <Text style={[s.chipT, mode === m.key && { color: '#fff' }]}>{m.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <PrimaryButton title="Continue" disabled={!ok[0]} onPress={() => setStep(1)} />
        </Card>
      ) : null}

      {step === 1 ? (
        <Card>
          <Field label="Business purpose" value={purpose} onChangeText={setPurpose} placeholder="Who you met and why" multiline />
          <PrimaryButton title="Continue" disabled={!ok[1]} onPress={() => setStep(2)} />
        </Card>
      ) : null}

      {step === 2 ? (
        <>
          <Card>
            <View style={s.typeRow}>
              {ITEMS.map((t) => (
                <PressScale key={t.id} onPress={() => setType(t.id)} style={[s.type, type === t.id && s.typeOn]} accessibilityLabel={t.label}>
                  <TileIcon glyph={t.glyph} tone={t.tone} size={34} />
                  <Text style={s.typeT} numberOfLines={1}>{t.label}</Text>
                </PressScale>
              ))}
            </View>
            <View style={s.two}>
              <View style={{ flex: 1 }}><Field label="Amount" value={amt} onChangeText={(v) => setAmt(v.replace(/[^\d.]/g, ''))} prefix="₹" keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1.3 }}><Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" /></View>
            </View>
            <GhostButton title="Add expense" icon="add" onPress={addItem} />
          </Card>
          {items.length ? (
            <Card>
              {items.map((it, i) => {
                const meta = ITEMS.find((t) => t.id === it.type)!;
                return (
                  <View key={it.id} style={[s.item, i > 0 && s.div]}>
                    <TileIcon glyph={meta.glyph} tone={meta.tone} size={34} />
                    <View style={{ flex: 1 }}><Text style={s.itemT}>{meta.label}</Text>{it.note ? <Text style={s.itemS}>{it.note}</Text> : null}</View>
                    <Text style={s.itemA}>{money(parseFloat(it.amount) || 0)}</Text>
                    <TouchableOpacity onPress={() => setItems((cur) => cur.filter((x) => x.id !== it.id))} style={s.del} accessibilityLabel={`Remove ${meta.label}`}>
                      <View style={{ transform: [{ rotate: '45deg' }] }}><LineIcon glyph="plus" size={14} color={P.danger} /></View>
                    </TouchableOpacity>
                  </View>
                );
              })}
              <View style={[s.item, s.div]}><Text style={[s.itemT, { flex: 1 }]}>Total</Text><Text style={s.total}>{money(total)}</Text></View>
            </Card>
          ) : null}
          <TouchableOpacity onPress={pickReceipt} style={[s.drop, receipt && s.dropOn]} accessibilityRole="button">
            <TileIcon glyph={receipt ? 'check' : 'upload'} tone={receipt ? 'emerald' : 'titanium'} size={38} />
            <Text style={s.dropT} numberOfLines={1}>{receipt ? receipt.name : 'Attach receipts (optional)'}</Text>
          </TouchableOpacity>
          <PrimaryButton title="Review" disabled={!ok[2]} onPress={() => setStep(3)} />
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Card>
            <View style={{ alignItems: 'center', paddingVertical: 6 }}><Text style={s.big}>{money(total)}</Text><Text style={s.sub}>{from} → {to}</Text></View>
            <KeyValue label="Trip" value={title || 'Business trip'} />
            <KeyValue label="Dates" value={`${start} to ${end}`} />
            <KeyValue label="Mode" value={MODES.find((m) => m.key === mode)?.label || '—'} />
            <KeyValue label="Purpose" value={purpose} />
            <KeyValue label="Expenses" value={`${items.length} item${items.length === 1 ? '' : 's'}`} />
            <KeyValue label="Receipt" value={receipt ? receipt.name : 'None'} />
          </Card>
          <PrimaryButton title="Submit claim" loading={busy} onPress={submit} />
          <View style={{ height: 10 }} />
          <GhostButton title="Edit" onPress={() => setStep(0)} />
        </>
      ) : null}

      {step === 4 ? (
        <StateBlock glyph="plane" tone="sapphire" title="Sent for approval" body={`${claimId ? `${claimId} · ` : ''}${money(total)} for ${from} → ${to}.`}>
          <PrimaryButton title="Track my claims" onPress={() => router.replace('/expense-history')} />
          <GhostButton title="Back to Home" onPress={() => router.replace('/dashboard')} />
        </StateBlock>
      ) : null}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  steps: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: P.line },
  barOn: { backgroundColor: EM[500] },
  two: { flexDirection: 'row', gap: 10 },
  label: { fontFamily: FONT.bold, fontSize: 12, color: P.inkDim, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: 99, borderWidth: 1, borderColor: P.line, backgroundColor: P.card, justifyContent: 'center' },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipT: { fontFamily: FONT.medium, fontSize: 12.5, color: P.inkDim },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  type: { width: '30%', flexGrow: 1, alignItems: 'center', gap: 6, padding: 10, borderRadius: 14, borderWidth: 1.5, borderColor: P.line },
  typeOn: { borderColor: EM[500], backgroundColor: EM[50] },
  typeT: { fontFamily: FONT.semibold, fontSize: 11, color: P.ink },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  div: { borderTopWidth: 1, borderTopColor: P.line },
  itemT: { fontFamily: FONT.semibold, fontSize: 13, color: P.ink },
  itemS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 1 },
  itemA: { fontFamily: FONT.head, fontSize: 13.5, color: P.ink },
  total: { fontFamily: FONT.headBold, fontSize: 16, color: EM[700] },
  del: { width: 28, height: 28, borderRadius: 9, backgroundColor: P.dangerBg, alignItems: 'center', justifyContent: 'center' },
  drop: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: EM[200], borderRadius: 16, padding: 10, marginBottom: 14 },
  dropOn: { borderStyle: 'solid', borderColor: EM[500], backgroundColor: EM[50] },
  dropT: { flex: 1, fontFamily: FONT.semibold, fontSize: 13, color: P.ink },
  big: { fontFamily: FONT.headBold, fontSize: 30, color: P.ink },
  sub: { fontFamily: FONT.regular, fontSize: 12.5, color: P.inkDim, marginTop: 2 },
});
