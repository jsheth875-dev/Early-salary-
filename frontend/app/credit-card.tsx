/**
 * My credit cards (dues and reminders), Claude design. Same APIs:
 *   GET /api/credit-cards/{eid}, GET /api/credit-card-payments/{eid}, POST /api/credit-cards
 * Only the last 4 digits of a card are ever sent or stored. A 403 means the admin switched the
 * facility off for the employer. Nothing is saved "offline" pretending to be synced.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import CardFace, { UserCard, daysLeft } from '../components/claude/CardFace';
import { Banner, Card, ClaudeScreen, EmptyState, Field, GhostButton, PrimaryButton, SectionTitle, Skeleton, StateBlock } from '../components/claude/ui';
import { PressScale, Reveal } from '../components/claude/motion';
import { FONT } from '../lib/fonts';
import { EM, P, money, shortDate } from '../lib/emerald';

const CARD_KEY = 'credit_cards';
const PAY_KEY = 'credit_card_payments';
const brandOf = (n: string) => (n.startsWith('4') ? 'Visa' : n.startsWith('5') ? 'Mastercard' : n.startsWith('3') ? 'Amex' : 'Card');
const fmtExpiry = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 6); return d.length <= 2 ? d : `${d.slice(0, 2)}/${d.slice(2)}`; };
const validExpiry = (v: string) => { if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(v)) return false; const [m, y] = v.split('/'); return new Date(+y, +m, 0, 23, 59, 59) >= new Date(); };

export default function CreditCardPage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [cards, setCards] = useState<UserCard[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [off, setOff] = useState(false);
  const [offline, setOffline] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({ holder: '', bank: '', number: '', expiry: '', due: '', nickname: '', amount: '', reminder: true, days: '3' });

  const load = useCallback(async () => {
    setLoading(true);
    let eid = '';
    try {
      await configureAuthHeader();
      const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null');
      if (!u) { router.replace('/'); return; }
      setUser(u); eid = u.employee_id || '';
      setF((x) => ({ ...x, holder: x.holder || u.name || '' }));
      const [c, p] = await Promise.all([axios.get(`${BACKEND_URL}/api/credit-cards/${eid}`), axios.get(`${BACKEND_URL}/api/credit-card-payments/${eid}`)]);
      setCards(c.data.cards || []); setPayments(p.data.payments || []); setOffline(false);
      await AsyncStorage.setItem(CARD_KEY, JSON.stringify(c.data.cards || []));
      await AsyncStorage.setItem(PAY_KEY, JSON.stringify(p.data.payments || []));
    } catch (e: any) {
      if (e?.response?.status === 403) { setOff(true); await AsyncStorage.multiRemove([CARD_KEY, PAY_KEY]); return; }
      setOffline(true);
      setCards(JSON.parse((await AsyncStorage.getItem(CARD_KEY)) || '[]').filter((x: UserCard) => x.employee_id === eid));
      setPayments(JSON.parse((await AsyncStorage.getItem(PAY_KEY)) || '[]').filter((x: any) => x.employee_id === eid));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    setError('');
    const num = f.number.replace(/\s+/g, '');
    if (!f.holder.trim() || !f.bank.trim() || !num || !f.expiry || !f.due) return setError('Fill in the cardholder, bank, card number, expiry and due date.');
    if (num.length < 12) return setError('Enter at least 12 digits of the card number.');
    if (!validExpiry(f.expiry)) return setError('Enter the expiry as MM/YYYY.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.due)) return setError('Enter the due date as YYYY-MM-DD.');
    setSaving(true);
    try {
      const card: UserCard = {
        id: String(Date.now()), employee_id: user.employee_id, cardholder_name: f.holder.trim(), bank_name: f.bank.trim(), brand: brandOf(num),
        last4: num.slice(-4), expiry: f.expiry, due_date: f.due, nickname: f.nickname.trim() || 'My credit card',
        reminder_enabled: f.reminder, reminder_days_before: parseInt(f.days, 10) || 3, amount_due: parseFloat(f.amount) || 0, created_at: new Date().toISOString(),
      };
      const r = await axios.post(`${BACKEND_URL}/api/credit-cards`, card);
      const next = [...cards, r.data.card || card];
      setCards(next); await AsyncStorage.setItem(CARD_KEY, JSON.stringify(next));
      setAdding(false);
      setF({ holder: user.name || '', bank: '', number: '', expiry: '', due: '', nickname: '', amount: '', reminder: true, days: '3' });
    } catch (e: any) {
      if (e?.response?.status === 403) setOff(true);
      setError(e?.response?.data?.detail || 'Could not save the card. Please try again.');
    } finally { setSaving(false); }
  };

  const totalDue = cards.reduce((sum, c) => sum + Number(c.amount_due || 0), 0);

  return (
    <ClaudeScreen title="Credit cards" subtitle="Dues and reminders" onRefresh={load} refreshing={false}>
      {loading ? <Skeleton rows={3} /> : off ? (
        <StateBlock glyph="card" tone="titanium" title="Not available" body="The credit card facility is switched off for your employer." />
      ) : (
        <>
          {offline ? <Banner tone="warn">You’re offline. Showing the last saved copy.</Banner> : null}
          {cards.length ? (
            <Reveal>
              <View style={s.summary}>
                <View><Text style={s.sumLabel}>Total due</Text><Text style={s.sumValue}>{money(totalDue)}</Text></View>
                <View style={{ alignItems: 'flex-end' }}><Text style={s.sumLabel}>Cards</Text><Text style={s.sumValue}>{cards.length}</Text></View>
              </View>
            </Reveal>
          ) : null}

          {cards.length === 0 && !adding ? (
            <EmptyState icon="card-outline" title="No cards yet" body="Add your credit card to track its due date and get a reminder before it's due." action={<PrimaryButton title="Add a card" onPress={() => setAdding(true)} />} />
          ) : null}

          {cards.map((c, i) => {
            const left = daysLeft(c.due_date);
            return (
              <Reveal key={c.id} index={i + 1}>
                <PressScale onPress={() => router.push({ pathname: '/credit-card-detail', params: { id: c.id } } as any)} accessibilityLabel={`${c.nickname} card`} style={{ marginBottom: 14 }}>
                  <CardFace card={c} compact />
                  <View style={s.dueRow}>
                    <Text style={s.dueText}>{c.nickname}</Text>
                    <Text style={[s.dueChip, left !== null && left <= 3 ? { backgroundColor: P.dangerBg, color: P.danger } : null]}>
                      {money(c.amount_due)} · {left === null ? 'no date' : left < 0 ? 'overdue' : left === 0 ? 'due today' : `due in ${left}d`}
                    </Text>
                  </View>
                </PressScale>
              </Reveal>
            );
          })}

          {adding ? (
            <Card>
              <Text style={s.formTitle}>Add a card</Text>
              <Field label="Cardholder name" value={f.holder} onChangeText={(v) => setF({ ...f, holder: v })} />
              <Field label="Bank" value={f.bank} onChangeText={(v) => setF({ ...f, bank: v })} placeholder="e.g. HDFC Bank" />
              <Field label="Card number" value={f.number} onChangeText={(v) => setF({ ...f, number: v.replace(/[^\d ]/g, '') })} keyboardType="number-pad" maxLength={23} hint="Only the last 4 digits are saved." />
              <View style={s.two}>
                <View style={{ flex: 1 }}><Field label="Expiry" value={f.expiry} onChangeText={(v) => setF({ ...f, expiry: fmtExpiry(v) })} placeholder="MM/YYYY" keyboardType="number-pad" maxLength={7} /></View>
                <View style={{ flex: 1 }}><Field label="Due date" value={f.due} onChangeText={(v) => setF({ ...f, due: v })} placeholder="YYYY-MM-DD" maxLength={10} /></View>
              </View>
              <View style={s.two}>
                <View style={{ flex: 1 }}><Field label="Amount due" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v.replace(/[^\d.]/g, '') })} prefix="₹" keyboardType="decimal-pad" /></View>
                <View style={{ flex: 1 }}><Field label="Nickname" value={f.nickname} onChangeText={(v) => setF({ ...f, nickname: v })} placeholder="Optional" /></View>
              </View>
              <View style={s.switchRow}>
                <Text style={s.switchText}>Remind me {f.days || '3'} days before</Text>
                <Switch value={f.reminder} onValueChange={(v) => setF({ ...f, reminder: v })} trackColor={{ true: EM[500], false: P.line }} thumbColor="#fff" accessibilityLabel="Due date reminder" />
              </View>
              {f.reminder ? <Field label="Days before" value={f.days} onChangeText={(v) => setF({ ...f, days: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" /> : null}
              {error ? <Banner tone="danger">{error}</Banner> : null}
              <View style={{ gap: 10 }}>
                <PrimaryButton title="Save card" loading={saving} onPress={add} />
                <GhostButton title="Cancel" onPress={() => { setAdding(false); setError(''); }} />
              </View>
            </Card>
          ) : cards.length ? <GhostButton title="Add another card" icon="add" onPress={() => setAdding(true)} /> : null}

          {payments.length ? (
            <>
              <SectionTitle>Recent payments</SectionTitle>
              <Card>
                {payments.slice(0, 6).map((p, i) => (
                  <View key={p.id} style={[s.payRow, i > 0 && s.div]}>
                    <View style={{ flex: 1 }}><Text style={s.payTitle}>{p.note || 'Card payment'}</Text><Text style={s.payDate}>{shortDate(p.paid_at)}</Text></View>
                    <Text style={s.payAmt}>{money(p.amount)}</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  summary: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: P.card, borderRadius: 18, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: P.line },
  sumLabel: { fontFamily: FONT.medium, fontSize: 11.5, color: P.inkDim },
  sumValue: { fontFamily: FONT.headBold, fontSize: 22, color: P.ink, marginTop: 2 },
  dueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, paddingHorizontal: 4 },
  dueText: { fontFamily: FONT.semibold, fontSize: 13, color: P.ink },
  dueChip: { fontFamily: FONT.semibold, fontSize: 11.5, color: EM[700], backgroundColor: EM[100], paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, overflow: 'hidden' },
  formTitle: { fontFamily: FONT.head, fontSize: 16, color: P.ink, marginBottom: 12 },
  two: { flexDirection: 'row', gap: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  switchText: { fontFamily: FONT.medium, fontSize: 13, color: P.ink },
  payRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  div: { borderTopWidth: 1, borderTopColor: P.line },
  payTitle: { fontFamily: FONT.semibold, fontSize: 13, color: P.ink },
  payDate: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  payAmt: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
});
