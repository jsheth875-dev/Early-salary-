/**
 * Submit a claim, Claude design (category → details → amount and receipt → review → done).
 * Same API and payload as before: POST /api/expenses/submit. Travel and conveyance open their
 * own forms. The mascot and "journey" animation of the old screen are gone.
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
import { PressScale, Reveal } from '../components/claude/motion';
import { Glyph, LineIcon, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

type CategoryId = 'travel' | 'conveyance' | 'office' | 'food' | 'client' | 'other';
type FieldDef = { key: string; label: string; placeholder: string; required?: boolean; multiline?: boolean; date?: boolean };
const CATEGORIES: { id: CategoryId; name: string; sub: string; glyph: Glyph; tone: Tone; redirect?: string }[] = [
  { id: 'travel', name: 'Travel', sub: 'Trips, tickets, stays', glyph: 'plane', tone: 'sapphire', redirect: '/travel-request' },
  { id: 'conveyance', name: 'Conveyance', sub: 'Local rides and fuel', glyph: 'car', tone: 'cyan', redirect: '/conveyance-request' },
  { id: 'office', name: 'Office supplies', sub: 'Stationery, hardware', glyph: 'doc', tone: 'titanium' },
  { id: 'food', name: 'Food and meals', sub: 'Business meals', glyph: 'cup', tone: 'orange' },
  { id: 'client', name: 'Client meeting', sub: 'Meetings and venues', glyph: 'people', tone: 'royal' },
  { id: 'other', name: 'Other', sub: 'Anything else', glyph: 'grid', tone: 'violet' },
];
const FIELDS: Record<string, FieldDef[]> = {
  office: [
    { key: 'vendor', label: 'Vendor', placeholder: 'Vendor or shop name', required: true },
    { key: 'invoice_number', label: 'Invoice number', placeholder: 'Bill or invoice number', required: true },
    { key: 'expense_date', label: 'Expense date', placeholder: 'YYYY-MM-DD', required: true, date: true },
    { key: 'item_type', label: 'Item type', placeholder: 'Stationery, hardware, software', required: true },
    { key: 'department_use', label: 'Department / use', placeholder: 'Team or business use', required: true },
    { key: 'gst_amount', label: 'GST amount', placeholder: 'Optional' },
  ],
  food: [
    { key: 'meal_type', label: 'Meal type', placeholder: 'Breakfast, lunch, dinner', required: true },
    { key: 'vendor', label: 'Restaurant / vendor', placeholder: 'Restaurant or vendor name', required: true },
    { key: 'expense_date', label: 'Meal date', placeholder: 'YYYY-MM-DD', required: true, date: true },
    { key: 'attendees', label: 'Attendees', placeholder: 'Self, team, client names' },
    { key: 'business_purpose', label: 'Business purpose', placeholder: 'Reason for the meal', required: true, multiline: true },
  ],
  client: [
    { key: 'client_name', label: 'Client name', placeholder: 'Client or company', required: true },
    { key: 'expense_date', label: 'Meeting date', placeholder: 'YYYY-MM-DD', required: true, date: true },
    { key: 'venue_vendor', label: 'Venue / vendor', placeholder: 'Venue, restaurant or vendor', required: true },
    { key: 'attendees', label: 'Attendees', placeholder: 'People present', required: true },
    { key: 'meeting_purpose', label: 'Meeting purpose', placeholder: 'Purpose and outcome', required: true, multiline: true },
    { key: 'project', label: 'Opportunity / project', placeholder: 'Optional' },
  ],
  other: [
    { key: 'merchant', label: 'Merchant', placeholder: 'Merchant or vendor', required: true },
    { key: 'expense_date', label: 'Expense date', placeholder: 'YYYY-MM-DD', required: true, date: true },
    { key: 'invoice_number', label: 'Invoice number', placeholder: 'Optional' },
    { key: 'purpose', label: 'Purpose', placeholder: 'Why this was needed', required: true, multiline: true },
    { key: 'notes', label: 'Notes', placeholder: 'Additional details', multiline: true },
  ],
};
const RECEIPT_LIMIT = 1000;
const STEPS = ['Category', 'Details', 'Amount', 'Review'];

export default function SubmitExpense() {
  const [step, setStep] = useState(0); // 0..3, 4 = done
  const [cat, setCat] = useState<(typeof CATEGORIES)[number] | null>(null);
  const [details, setDetails] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState<any>(null);
  const [eid, setEid] = useState('');
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [claimId, setClaimId] = useState('');

  useEffect(() => {
    (async () => {
      await configureAuthHeader();
      const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null');
      if (!u) return;
      setEid(u.employee_id || '');
      try { setOff((await axios.get(`${BACKEND_URL}/api/employee/${u.employee_id}`)).data?.product_access?.reimbursement === false); }
      catch { setOff(u.product_access?.reimbursement === false); }
    })();
  }, []);

  const fields = useMemo(() => (cat ? FIELDS[cat.id] || [] : []), [cat]);
  const amt = parseFloat(amount) || 0;
  const needReceipt = amt > RECEIPT_LIMIT;
  const detailsOk = fields.every((f) => !f.required || (details[f.key]?.trim() && (!f.date || /^\d{4}-\d{2}-\d{2}$/.test(details[f.key].trim()))));
  const amountOk = amt > 0 && (!needReceipt || receipt);

  const pick = (c: (typeof CATEGORIES)[number]) => {
    if (c.redirect) { router.push(c.redirect as any); return; }
    setCat(c); setDetails({}); setStep(1);
  };
  const pickReceipt = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!r.canceled) { const f = r.assets[0]; setReceipt({ name: f.name, size: f.size || 0, mimeType: f.mimeType || '', uri: f.uri }); }
  };
  const description = () => [cat?.name || 'Expense', ...fields.map((f) => (details[f.key]?.trim() ? `${f.label}: ${details[f.key].trim()}` : '')).filter(Boolean)].join('\n');

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
        employee_id: eid, category: cat?.id, amount: amt, description: description(), details, receipt: receipt || {}, expense_date: details.expense_date || '',
      });
      const id = String(r.data?.expense?.id || r.data?.id || '').replace(/\D/g, '').slice(-6);
      setClaimId(id ? `CLM-${id}` : '');
      setStep(4);
    } catch (e: any) { setError(e.response?.data?.detail || 'Failed to submit the claim.'); }
    finally { setBusy(false); }
  };

  const back = () => (step === 0 || step === 4 ? (router.canGoBack() ? router.back() : router.replace('/dashboard')) : setStep(step - 1));

  if (off) {
    return (
      <ClaudeScreen title="Submit a claim">
        <StateBlock glyph="receipt" tone="titanium" title="Claims are switched off" body="Reimbursement isn't enabled for your employer." />
      </ClaudeScreen>
    );
  }

  return (
    <ClaudeScreen title={step === 4 ? 'Claim submitted' : 'Submit a claim'} subtitle={step < 4 ? `Step ${step + 1} of 4 · ${STEPS[step]}` : undefined} onBack={back}>
      {step < 4 ? (
        <View style={s.steps}>{STEPS.map((x, i) => <View key={x} style={[s.stepBar, i <= step && s.stepOn]} />)}</View>
      ) : null}

      {step === 0 ? (
        <View style={s.grid}>
          {CATEGORIES.map((c, i) => (
            <Reveal key={c.id} index={i} style={s.cell}>
              <PressScale onPress={() => pick(c)} style={s.tile} accessibilityLabel={c.name}>
                <TileIcon glyph={c.glyph} tone={c.tone} size={46} />
                <Text style={s.tileT}>{c.name}</Text>
                <Text style={s.tileS}>{c.sub}</Text>
                {c.redirect ? <View style={s.ext}><LineIcon glyph="chev" size={12} color={P.inkFaint} /></View> : null}
              </PressScale>
            </Reveal>
          ))}
        </View>
      ) : null}

      {step === 1 && cat ? (
        <Card>
          <View style={s.catHead}><TileIcon glyph={cat.glyph} tone={cat.tone} size={38} /><Text style={s.catName}>{cat.name}</Text></View>
          {fields.map((f) => (
            <Field key={f.key} label={`${f.label}${f.required ? '' : ' (optional)'}`} value={details[f.key] || ''} onChangeText={(v) => setDetails({ ...details, [f.key]: v })}
              placeholder={f.placeholder} multiline={f.multiline} maxLength={f.date ? 10 : undefined} keyboardType={f.key === 'gst_amount' ? 'decimal-pad' : undefined} />
          ))}
          <PrimaryButton title="Continue" disabled={!detailsOk} onPress={() => setStep(2)} />
        </Card>
      ) : null}

      {step === 2 ? (
        <Card>
          <Field label="Amount" value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))} prefix="₹" keyboardType="decimal-pad" placeholder="0" hint={`A receipt is required above ${money(RECEIPT_LIMIT)}.`} />
          <TouchableOpacity onPress={pickReceipt} style={[s.drop, receipt && s.dropOn]} accessibilityRole="button" accessibilityLabel="Attach receipt">
            <TileIcon glyph={receipt ? 'check' : 'upload'} tone={receipt ? 'emerald' : 'titanium'} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={s.dropT}>{receipt ? receipt.name : needReceipt ? 'Attach receipt (required)' : 'Attach receipt'}</Text>
              <Text style={s.dropS}>{receipt ? `${Math.max(1, Math.round((receipt.size || 0) / 1024))} KB · tap to change` : 'Image or PDF'}</Text>
            </View>
          </TouchableOpacity>
          <PrimaryButton title="Review" disabled={!amountOk} onPress={() => setStep(3)} />
        </Card>
      ) : null}

      {step === 3 && cat ? (
        <>
          <Card>
            <View style={s.reviewHead}><Text style={s.reviewAmt}>{money(amt)}</Text><Text style={s.reviewCat}>{cat.name}</Text></View>
            {fields.filter((f) => details[f.key]?.trim()).map((f) => <KeyValue key={f.key} label={f.label} value={details[f.key].trim()} />)}
            <KeyValue label="Receipt" value={receipt ? receipt.name : 'None'} />
          </Card>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <PrimaryButton title="Submit claim" loading={busy} onPress={submit} />
          <View style={{ height: 10 }} />
          <GhostButton title="Edit" onPress={() => setStep(1)} />
        </>
      ) : null}

      {step === 4 ? (
        <StateBlock glyph="check" tone="emerald" title="Sent for approval" body={`${claimId ? `${claimId} · ` : ''}${money(amt)} for ${cat?.name}. Your manager will review it; you'll get a notification.`}>
          <PrimaryButton title="Track my claims" onPress={() => router.replace('/expense-history')} />
          <GhostButton title="Submit another" onPress={() => { setStep(0); setCat(null); setAmount(''); setReceipt(null); setDetails({}); }} />
        </StateBlock>
      ) : null}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  steps: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  stepBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: P.line },
  stepOn: { backgroundColor: EM[500] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  cell: { width: '50%', padding: 5 },
  tile: { backgroundColor: P.card, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: P.line, minHeight: 132 },
  tileT: { fontFamily: FONT.head, fontSize: 14, color: P.ink, marginTop: 10 },
  tileS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  ext: { position: 'absolute', top: 12, right: 12 },
  catHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  catName: { fontFamily: FONT.head, fontSize: 16, color: P.ink },
  drop: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: EM[200], borderRadius: 16, padding: 12, marginBottom: 14 },
  dropOn: { borderStyle: 'solid', borderColor: EM[500], backgroundColor: EM[50] },
  dropT: { fontFamily: FONT.semibold, fontSize: 13.5, color: P.ink },
  dropS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  reviewHead: { alignItems: 'center', paddingVertical: 8, marginBottom: 6 },
  reviewAmt: { fontFamily: FONT.headBold, fontSize: 30, color: P.ink },
  reviewCat: { fontFamily: FONT.medium, fontSize: 12.5, color: P.inkDim, marginTop: 2 },
});
