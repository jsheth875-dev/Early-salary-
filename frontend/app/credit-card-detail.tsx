/**
 * Credit card detail, Claude design. Same APIs: GET /api/credit-cards/{eid},
 * GET /api/credit-card-payments/{eid}. Paying a card bill is not live yet, so the pay
 * button shows an honest "Coming soon" (no payment is recorded).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import CardFace, { UserCard, daysLeft } from '../components/claude/CardFace';
import { Banner, Card, ClaudeScreen, EmptyState, Field, KeyValue, PrimaryButton, SectionTitle, Skeleton, StateBlock } from '../components/claude/ui';
import { FONT } from '../lib/fonts';
import { P, money, shortDate } from '../lib/emerald';

export default function CreditCardDetail() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [loading, setLoading] = useState(true);
  const [card, setCard] = useState<UserCard | null>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [off, setOff] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    let eid = '';
    try {
      await configureAuthHeader();
      eid = JSON.parse((await AsyncStorage.getItem('user')) || '{}')?.employee_id || '';
      const [c, p] = await Promise.all([axios.get(`${BACKEND_URL}/api/credit-cards/${eid}`), axios.get(`${BACKEND_URL}/api/credit-card-payments/${eid}`)]);
      setCard((c.data.cards || []).find((x: UserCard) => x.id === id) || null);
      setPayments((p.data.payments || []).filter((x: any) => x.card_id === id));
    } catch (e: any) {
      if (e?.response?.status === 403) { setOff(true); return; }
      const cached: UserCard[] = JSON.parse((await AsyncStorage.getItem('credit_cards')) || '[]');
      setCard(cached.find((x) => x.id === id && x.employee_id === eid) || null);
    } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const due = Number(card?.amount_due || 0);
  const minDue = due > 0 ? Math.min(due, Math.max(100, Math.round(due * 0.05))) : 0;
  const left = card ? daysLeft(card.due_date) : null;

  return (
    <ClaudeScreen title={card?.nickname || 'Card'} subtitle="Card dues">
      {loading ? <Skeleton rows={3} /> : off || !card ? (
        <StateBlock glyph="card" tone="titanium" title={off ? 'Not available' : 'Card not found'} body={off ? 'The credit card facility is switched off for your employer.' : 'This card may have been removed.'} />
      ) : (
        <>
          <CardFace card={card} />
          <View style={{ height: 14 }} />
          <Card>
            <View style={s.dueHead}>
              <View><Text style={s.label}>Amount due</Text><Text style={s.big}>{money(due)}</Text></View>
              <Text style={[s.chip, left !== null && left <= 3 ? { backgroundColor: P.dangerBg, color: P.danger } : null]}>
                {left === null ? 'No due date' : left < 0 ? `${-left}d overdue` : left === 0 ? 'Due today' : `Due in ${left} days`}
              </Text>
            </View>
            <KeyValue label="Due date" value={card.due_date ? shortDate(card.due_date) : '—'} />
            <KeyValue label="Minimum due" value={money(minDue)} />
            <KeyValue label="Reminder" value={card.reminder_enabled ? `${card.reminder_days_before} days before` : 'Off'} />
          </Card>
          <SectionTitle>Pay bill</SectionTitle>
          <Card>
            <Field label="Amount" value={amount} onChangeText={(v) => { setAmount(v.replace(/[^\d.]/g, '')); setNote(''); }} prefix="₹" keyboardType="decimal-pad" placeholder={String(due || '')} />
            {note ? <Banner tone="info">{note}</Banner> : null}
            <PrimaryButton title="Pay now" disabled={!(parseFloat(amount) > 0)} onPress={() => setNote('Card bill payment is coming soon. No money has been debited.')} />
          </Card>
          <SectionTitle>Payment history</SectionTitle>
          {payments.length ? (
            <Card>
              {payments.map((p, i) => (
                <View key={p.id} style={[s.row, i > 0 && s.div]}>
                  <View style={{ flex: 1 }}><Text style={s.rowTitle}>{p.note || 'Payment'}</Text><Text style={s.rowSub}>{shortDate(p.paid_at)} · {p.status}</Text></View>
                  <Text style={s.rowAmt}>{money(p.amount)}</Text>
                </View>
              ))}
            </Card>
          ) : <EmptyState icon="receipt-outline" title="No payments yet" />}
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  dueHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  label: { fontFamily: FONT.medium, fontSize: 12, color: P.inkDim },
  big: { fontFamily: FONT.headBold, fontSize: 26, color: P.ink, marginTop: 2 },
  chip: { fontFamily: FONT.semibold, fontSize: 11.5, color: P.good, backgroundColor: P.goodBg, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  div: { borderTopWidth: 1, borderTopColor: P.line },
  rowTitle: { fontFamily: FONT.semibold, fontSize: 13, color: P.ink },
  rowSub: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  rowAmt: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
});
