/**
 * Pay tab, Claude design: a hub (bills, cards, activity) plus the bill-payment flow.
 * Bill payments use the same APIs: GET /api/bbps/billers, POST /api/bbps/bill-fetch,
 * POST /api/bbps/payments (mPIN / biometric confirm first). The server only allows them where a
 * live BBPS provider is connected, or for the designated demo number (labelled Demo); everyone
 * else sees an honest "Coming soon" on the bill tiles.
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { confirmSensitive } from '../components/SecurityGate';
import { featureOn, useAppMode } from '../lib/appMode';
import { DemoBadge } from '../components/claude/ComingSoon';
import { Banner, Card, ClaudeScreen, Field, GhostButton, KeyValue, MenuRow, PrimaryButton, SectionTitle, Segmented, StateBlock } from '../components/claude/ui';
import { Float, PressScale, Reveal } from '../components/claude/motion';
import { MetalIcon, MetalName, TileIcon, Glyph, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

type Cat = { key: string; label: string; apiCat: string; metal?: MetalName; glyph: Glyph; tone: Tone };
const CATS: Cat[] = [
  { key: 'electricity', label: 'Electricity', apiCat: 'electricity', metal: 'electricity', glyph: 'electricity', tone: 'gold' },
  { key: 'mobile', label: 'Mobile', apiCat: 'mobile_recharge', metal: 'mobile', glyph: 'mobile', tone: 'emerald' },
  { key: 'broadband', label: 'Broadband', apiCat: 'broadband', metal: 'broadband', glyph: 'broadband', tone: 'sapphire' },
  { key: 'gas', label: 'Gas', apiCat: 'gas', metal: 'gas', glyph: 'gas', tone: 'copper' },
  { key: 'water', label: 'Water', apiCat: 'water', glyph: 'water', tone: 'cyan' },
  { key: 'dth', label: 'DTH', apiCat: 'dth', glyph: 'dth', tone: 'violet' },
];
const OPERATORS = ['Jio', 'Airtel', 'Vi', 'BSNL'];
const PLANS = [
  { price: 199, desc: '1.5GB/day · 28 days · Unlimited calls' }, { price: 299, desc: '2GB/day · 28 days · Unlimited calls + SMS' },
  { price: 479, desc: '1.5GB/day · 56 days · Unlimited calls' }, { price: 719, desc: '2GB/day · 84 days · Unlimited calls + SMS' },
];

export default function Pay() {
  const mode = useAppMode();
  const { cat } = useLocalSearchParams<{ cat?: string }>();
  const [active, setActive] = useState<Cat | null>(null);
  const [soon, setSoon] = useState('');
  const live = Boolean(mode?.features.bill_payments);

  useEffect(() => {
    const c = CATS.find((x) => x.key === cat);
    if (c && mode) { if (live) setActive(c); else setSoon(c.label); }
  }, [cat, mode, live]);

  if (active) return <BillFlow cat={active} demo={Boolean(mode?.demo)} onExit={() => setActive(null)} />;

  return (
    <ClaudeScreen title="Pay" subtitle="Bills, cards and payments" onBack={() => router.replace('/dashboard')}>
      <SectionTitle right={mode?.demo ? <DemoBadge /> : !live ? <Text style={s.soonTag}>Coming soon</Text> : undefined}>Pay bills</SectionTitle>
      <View style={s.grid}>
        {CATS.map((c, i) => (
          <Reveal key={c.key} index={i} style={s.cell}>
            <PressScale onPress={() => (live ? setActive(c) : setSoon(c.label))} style={s.tile} accessibilityLabel={c.label}>
              <Float amplitude={2} period={3000 + i * 240}>{c.metal ? <MetalIcon name={c.metal} size={44} /> : <TileIcon glyph={c.glyph} tone={c.tone} size={44} />}</Float>
              <Text style={s.tileT}>{c.label}</Text>
            </PressScale>
          </Reveal>
        ))}
      </View>
      {soon ? <Banner tone="info">{`${soon} bill payments through Bharat Connect (BBPS) are coming soon. We'll let you know when they're live.`}</Banner> : null}

      <SectionTitle>Cards</SectionTitle>
      <Card>
        <MenuRow icon="card-outline" title="Credit card dues" subtitle="Due dates and reminders" onPress={() => router.push('/credit-card' as any)} />
        <MenuRow icon="wallet-outline" title="My Card" subtitle={featureOn(mode, 'pixel') ? 'Benefits card and HDFC Bank PIXEL' : 'Benefits card'} onPress={() => router.push('/my-card' as any)} last={!featureOn(mode, 'pixel')} />
        {featureOn(mode, 'pixel') ? <MenuRow icon="sparkles-outline" title="HDFC Bank PIXEL" subtitle="Design your credit card" onPress={() => router.push('/pixel' as any)} last /> : null}
      </Card>
      <SectionTitle>More</SectionTitle>
      <Card>
        <MenuRow icon="qr-code-outline" title="Scan and pay" subtitle="Coming soon" onPress={() => router.push('/scan' as any)} />
        <MenuRow icon="gift-outline" title="Vouchers" onPress={() => router.push('/vouchers' as any)} />
        {featureOn(mode, 'activity_receipts') ? <MenuRow icon="pulse-outline" title="Activity and receipts" onPress={() => router.push('/activity' as any)} last /> : <MenuRow icon="receipt-outline" title="Claims" onPress={() => router.push('/expense-history' as any)} last />}
      </Card>
    </ClaudeScreen>
  );
}

function BillFlow({ cat, demo, onExit }: { cat: Cat; demo: boolean; onExit: () => void }) {
  const isMobile = cat.key === 'mobile';
  const [step, setStep] = useState<'details' | 'fetching' | 'bill' | 'paying' | 'done'>('details');
  const [biller, setBiller] = useState('');
  const [consumer, setConsumer] = useState('');
  const [mtype, setMtype] = useState<'prepaid' | 'postpaid'>('prepaid');
  const [operator, setOperator] = useState('Jio');
  const [plan, setPlan] = useState<number | null>(null);
  const [amount, setAmount] = useState(0);
  const [txn, setTxn] = useState('');
  const [error, setError] = useState('');
  const ref = useRef<{ fetchId: string; billerId: string; billerName: string } | null>(null);
  const prepaid = isMobile && mtype === 'prepaid';
  const apiCat = isMobile && mtype === 'postpaid' ? 'mobile_postpaid' : cat.apiCat;

  const eid = async () => JSON.parse((await AsyncStorage.getItem('user')) || '{}').employee_id || null;
  const fetchRef = async () => {
    await configureAuthHeader();
    const id = await eid();
    if (!id) return null;
    const billers: { id: string; name: string }[] = (await axios.get(`${BACKEND_URL}/api/bbps/billers`, { params: { category: apiCat } })).data?.billers || [];
    if (!billers.length) return null;
    const want = (isMobile ? operator : biller).trim().toLowerCase();
    const chosen = billers.find((b) => want && b.name.toLowerCase().includes(want)) || billers.find((b) => want && want.includes(b.name.toLowerCase().split(' ')[0])) || billers[0];
    const r = await axios.post(`${BACKEND_URL}/api/bbps/bill-fetch`, { employee_id: id, category: apiCat, biller_id: chosen.id, biller_name: chosen.name, customer_params: { customer_number: consumer } });
    const rec = r.data?.bill_fetch;
    if (!rec?.id) return null;
    ref.current = { fetchId: rec.id, billerId: chosen.id, billerName: chosen.name };
    return { amount: Number(rec.amount || 0), name: chosen.name };
  };

  const fetchBill = async () => {
    setError('');
    if (prepaid) { setAmount(plan || 0); setBiller(`${operator} Prepaid`); setStep('bill'); return; }
    setStep('fetching');
    try {
      const b = await fetchRef();
      if (!b || !(b.amount > 0)) throw new Error('none');
      setBiller(b.name); setAmount(b.amount); setStep('bill');
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      setError(typeof d === 'string' ? d : 'We could not fetch your bill. Check the details and try again.'); setStep('details');
    }
  };
  const pay = async () => {
    if (!(await confirmSensitive(`Pay ${money(amount)} to ${biller || 'the biller'}`))) return;
    setStep('paying'); setError('');
    try {
      const id = await eid();
      if (!ref.current && !(await fetchRef())) throw new Error('This biller is not available right now.');
      const r = ref.current!;
      const res = await axios.post(`${BACKEND_URL}/api/bbps/payments`, {
        employee_id: id, bill_fetch_id: r.fetchId, biller_id: r.billerId, biller_name: r.billerName, category: cat.apiCat,
        customer_params: { customer_number: consumer }, amount: prepaid ? plan : amount, idempotency_key: `${r.fetchId}-pay`,
      });
      const p = res.data?.payment;
      if (!res.data?.success || !p) throw new Error('The payment could not be completed. You have not been charged.');
      setTxn(p.receipt_number || p.provider_ref_id || p.id); setStep('done');
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      setError(typeof d === 'string' ? d : e?.message || 'The payment could not be completed.'); setStep('bill');
    }
  };

  const back = () => (step === 'details' ? onExit() : step === 'bill' ? (ref.current = null, setStep('details')) : undefined);
  const ok = consumer.trim() && (!prepaid || plan);

  return (
    <ClaudeScreen title={cat.label} subtitle="Bharat Connect · BBPS" onBack={step === 'done' ? onExit : back} right={demo ? <DemoBadge /> : undefined}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {step === 'details' ? (
        <Card>
          <View style={{ alignItems: 'center', marginBottom: 12 }}>{cat.metal ? <MetalIcon name={cat.metal} size={64} /> : <TileIcon glyph={cat.glyph} tone={cat.tone} size={64} />}</View>
          {isMobile ? (
            <>
              <Segmented options={[{ key: 'prepaid', label: 'Prepaid' }, { key: 'postpaid', label: 'Postpaid' }]} value={mtype} onChange={(k) => setMtype(k as 'prepaid' | 'postpaid')} />
              <View style={s.chips}>{OPERATORS.map((o) => <TouchableOpacity key={o} onPress={() => setOperator(o)} style={[s.chip, operator === o && s.chipOn]}><Text style={[s.chipT, operator === o && { color: '#fff' }]}>{o}</Text></TouchableOpacity>)}</View>
              <Field label="Mobile number" value={consumer} onChangeText={(t) => setConsumer(t.replace(/\D/g, '').slice(0, 10))} keyboardType="phone-pad" prefix="+91" />
              {prepaid ? PLANS.map((p) => (
                <TouchableOpacity key={p.price} onPress={() => setPlan(p.price)} style={[s.plan, plan === p.price && s.planOn]} accessibilityRole="radio" accessibilityState={{ selected: plan === p.price }}>
                  <Text style={s.planP}>{money(p.price)}</Text><Text style={s.planD}>{p.desc}</Text>
                </TouchableOpacity>
              )) : null}
            </>
          ) : (
            <>
              <Field label="Biller" value={biller} onChangeText={setBiller} placeholder={`Your ${cat.label.toLowerCase()} provider`} />
              <Field label="Consumer / account number" value={consumer} onChangeText={setConsumer} />
            </>
          )}
          <PrimaryButton title={prepaid ? 'Continue' : 'Fetch bill'} disabled={!ok} onPress={fetchBill} />
        </Card>
      ) : null}
      {step === 'fetching' ? <StateBlock glyph={cat.glyph} tone={cat.tone} title="Fetching your bill…" body="Asking the biller through Bharat Connect." /> : null}
      {step === 'bill' ? (
        <>
          <Card>
            <View style={{ alignItems: 'center', paddingVertical: 8 }}><Text style={s.big}>{money(amount)}</Text><Text style={s.sub}>{biller}</Text></View>
            <KeyValue label={isMobile ? 'Mobile' : 'Consumer no.'} value={consumer} />
            <KeyValue label="Category" value={cat.label} />
          </Card>
          <PrimaryButton title={`Pay ${money(amount)}`} onPress={pay} />
          <View style={{ height: 10 }} />
          <GhostButton title="Change details" onPress={() => { ref.current = null; setStep('details'); }} />
        </>
      ) : null}
      {step === 'paying' ? <StateBlock glyph={cat.glyph} tone={cat.tone} title="Paying…" body="Don't close the app." /> : null}
      {step === 'done' ? (
        <StateBlock glyph="check" tone="emerald" title="Payment successful" body={`${money(amount)} paid to ${biller}.${txn ? ` Ref ${txn}.` : ''}`}>
          <PrimaryButton title="Done" onPress={onExit} />
        </StateBlock>
      ) : null}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  soonTag: { fontFamily: FONT.semibold, fontSize: 10.5, color: '#7F5F22', backgroundColor: 'rgba(212,175,119,0.2)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginBottom: 6 },
  cell: { width: '33.33%', padding: 5 },
  tile: { backgroundColor: P.card, borderRadius: 18, paddingVertical: 14, alignItems: 'center', gap: 8, borderWidth: 1, borderColor: P.line },
  tileT: { fontFamily: FONT.semibold, fontSize: 12, color: P.ink },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 14, height: 32, borderRadius: 99, borderWidth: 1, borderColor: P.line, justifyContent: 'center' },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipT: { fontFamily: FONT.medium, fontSize: 12.5, color: P.inkDim },
  plan: { borderWidth: 1.5, borderColor: P.line, borderRadius: 14, padding: 12, marginBottom: 8 },
  planOn: { borderColor: EM[500], backgroundColor: EM[50] },
  planP: { fontFamily: FONT.headBold, fontSize: 16, color: P.ink },
  planD: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginTop: 2 },
  big: { fontFamily: FONT.headBold, fontSize: 30, color: P.ink },
  sub: { fontFamily: FONT.regular, fontSize: 12.5, color: P.inkDim, marginTop: 2 },
});
