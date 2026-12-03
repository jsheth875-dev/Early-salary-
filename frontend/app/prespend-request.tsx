/** Pre-spend request (V2, new screen): ask your manager before spending. No money moves. */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { P, EM } from '../lib/emerald';
import { Banner, Card, Field, HeroCard, ClaudeScreen, PrimaryButton } from '../components/claude/ui';
import { FONT } from '../lib/fonts';

const CATS = ['travel', 'food', 'client_meeting', 'office_supplies', 'training', 'software', 'other'];
const label = (c: string) => c.replace(/_/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase());
const isoIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

export default function PrespendRequest() {
  const [category, setCategory] = useState('travel');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [date, setDate] = useState(isoIn(7));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const n = Number(amount.replace(/[^0-9.]/g, ''));
    if (!n || n <= 0) return setError('Enter the amount you expect to spend.');
    if (purpose.trim().length < 5) return setError('Tell your manager what it is for.');
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('Use the date format YYYY-MM-DD.');
    setBusy(true); setError('');
    try { await axios.post(`${BACKEND_URL}/api/v2/prespend`, { category, amount: n, purpose, expected_date: date }); router.replace('/my-requests' as any); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not send the request.'); } finally { setBusy(false); }
  };

  return (
    <ClaudeScreen title="Pre-spend request">
      <HeroCard eyebrow="Ask before you spend" title="Get a yes first" subtitle="Your manager approves the plan. After you spend, submit the claim with the receipt as usual." icon="paper-plane-outline" />
      <Card>
        <Text style={s.lbl}>Category</Text>
        <View style={s.chips}>
          {CATS.map((c) => (
            <TouchableOpacity key={c} onPress={() => setCategory(c)} style={[s.chip, category === c && s.on]} accessibilityState={{ selected: category === c }}>
              <Text style={[s.chipText, category === c && { color: '#fff' }]}>{label(c)}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Field label="Expected amount" prefix="₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        <Field label="Purpose" value={purpose} onChangeText={setPurpose} multiline maxLength={500} placeholder="e.g. Client visit to Pune, cab and lunch" />
        <Field label="When (YYYY-MM-DD)" value={date} onChangeText={setDate} maxLength={10} hint="When you expect to spend it" />
      </Card>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <PrimaryButton title="Send to my manager" icon="send" onPress={submit} loading={busy} />
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  lbl: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.inkDim, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: P.line, backgroundColor: P.cardSoft },
  on: { backgroundColor: EM[700], borderColor: EM[700] },
  chipText: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.inkDim },
});
