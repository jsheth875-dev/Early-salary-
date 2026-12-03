/**
 * Net worth, Claude design. Same APIs: GET /api/wallet/networth/{eid} (last snapshot) and
 * POST /api/wallet/networth (save). Live total as you type; saved only when you tap Save.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { Banner, Card, ClaudeScreen, Field, HeroCard, PrimaryButton, SectionTitle, Skeleton } from '../components/claude/ui';
import { CountUp } from '../components/claude/motion';
import { TileIcon, Glyph, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

type AKey = 'cashBank' | 'investments' | 'property' | 'vehicles';
type LKey = 'homeLoan' | 'carLoan' | 'creditCard' | 'personalLoan';
const ASSETS: { k: AKey; label: string; glyph: Glyph; tone: Tone }[] = [
  { k: 'cashBank', label: 'Cash and bank', glyph: 'bank', tone: 'emerald' }, { k: 'investments', label: 'Investments', glyph: 'trend', tone: 'sapphire' },
  { k: 'property', label: 'Property', glyph: 'home', tone: 'gold' }, { k: 'vehicles', label: 'Vehicles and other', glyph: 'car', tone: 'cyan' },
];
const LIABS: { k: LKey; label: string; glyph: Glyph; tone: Tone }[] = [
  { k: 'homeLoan', label: 'Home loan', glyph: 'home', tone: 'copper' }, { k: 'carLoan', label: 'Car loan', glyph: 'car', tone: 'orange' },
  { k: 'creditCard', label: 'Credit card dues', glyph: 'card', tone: 'pink' }, { k: 'personalLoan', label: 'Personal loan', glyph: 'loan', tone: 'violet' },
];
const num = (v: string) => Number(v.replace(/[^\d]/g, '') || 0);

export default function NetworthCalculator() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [a, setA] = useState<Record<AKey, number>>({ cashBank: 0, investments: 0, property: 0, vehicles: 0 });
  const [l, setL] = useState<Record<LKey, number>>({ homeLoan: 0, carLoan: 0, creditCard: 0, personalLoan: 0 });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null');
        if (!u) return;
        setUser(u);
        const snap = (await axios.get(`${BACKEND_URL}/api/wallet/networth/${u.employee_id}`).catch(() => null))?.data?.snapshot;
        if (snap) {
          setA({ cashBank: Number(snap.bank_balance || 0) + Number(snap.cash || 0), investments: Number(snap.investments || 0), property: Number(snap.property_value || 0), vehicles: Number(snap.other_assets || 0) });
          setL({ homeLoan: Number(snap.loans || 0), carLoan: 0, creditCard: Number(snap.credit_card_debt || 0), personalLoan: 0 });
        }
      } finally { setLoading(false); }
    })();
  }, []);

  const ta = useMemo(() => Object.values(a).reduce((n, v) => n + v, 0), [a]);
  const tl = useMemo(() => Object.values(l).reduce((n, v) => n + v, 0), [l]);
  const net = ta - tl;
  const ratio = ta + tl > 0 ? ta / (ta + tl) : 0.5;

  const save = async () => {
    if (!user?.employee_id) return;
    setBusy(true); setMsg(null);
    try {
      await axios.post(`${BACKEND_URL}/api/wallet/networth`, {
        employee_id: user.employee_id, cash: 0, bank_balance: a.cashBank, investments: a.investments, property_value: a.property, other_assets: a.vehicles,
        credit_card_debt: l.creditCard, loans: l.homeLoan + l.carLoan + l.personalLoan, other_liabilities: 0,
      });
      setMsg({ tone: 'good', text: 'Saved. Track how it changes over time.' });
    } catch (e: any) { setMsg({ tone: 'danger', text: e.response?.data?.detail || 'Failed to save your net worth.' }); }
    finally { setBusy(false); }
  };

  const Row = ({ glyph, tone, label, value, onChange }: { glyph: Glyph; tone: Tone; label: string; value: number; onChange: (n: number) => void }) => (
    <View style={s.row}>
      <TileIcon glyph={glyph} tone={tone} size={36} />
      <View style={{ flex: 1 }}><Field label={label} value={value ? String(value) : ''} onChangeText={(t) => onChange(num(t))} prefix="₹" keyboardType="number-pad" placeholder="0" maxLength={12} /></View>
    </View>
  );

  return (
    <ClaudeScreen title="Net worth" subtitle="What you own minus what you owe">
      {loading ? <Skeleton rows={3} /> : (
        <>
          <HeroCard eyebrow="Your net worth" title="">
            <CountUp value={net} format={(n) => (n < 0 ? `−${money(-n)}` : money(n))} style={s.heroAmt} />
            <View style={s.split}><View style={[s.splitA, { flex: Math.max(0.02, ratio) }]} /><View style={[s.splitL, { flex: Math.max(0.02, 1 - ratio) }]} /></View>
            <View style={s.legend}>
              <Text style={s.legendT}>Assets {money(ta)}</Text>
              <Text style={s.legendT}>Liabilities {money(tl)}</Text>
            </View>
          </HeroCard>
          <SectionTitle>What you own</SectionTitle>
          <Card>{ASSETS.map((x) => <Row key={x.k} glyph={x.glyph} tone={x.tone} label={x.label} value={a[x.k]} onChange={(n) => setA({ ...a, [x.k]: n })} />)}</Card>
          <SectionTitle>What you owe</SectionTitle>
          <Card>{LIABS.map((x) => <Row key={x.k} glyph={x.glyph} tone={x.tone} label={x.label} value={l[x.k]} onChange={(n) => setL({ ...l, [x.k]: n })} />)}</Card>
          {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
          <PrimaryButton title="Save snapshot" loading={busy} onPress={save} />
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  heroAmt: { fontFamily: FONT.headBold, fontSize: 32, color: '#fff' },
  split: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 14, gap: 3 },
  splitA: { backgroundColor: EM.radiant, borderRadius: 4 },
  splitL: { backgroundColor: '#F3A3AB', borderRadius: 4 },
  legend: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  legendT: { fontFamily: FONT.medium, fontSize: 11.5, color: EM[100] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});

