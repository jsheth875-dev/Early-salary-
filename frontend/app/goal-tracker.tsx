/**
 * Goals, Claude design. Same APIs: GET /api/wallet/goal/{eid}, POST /api/wallet/goal (set),
 * POST /api/wallet/goal/contribute (add savings). One active goal, as before.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import ClaudeSlider from '../components/claude/ClaudeSlider';
import { Banner, Card, ClaudeScreen, Field, GhostButton, KeyValue, PrimaryButton, SectionTitle, Skeleton, StateBlock } from '../components/claude/ui';
import { Float, Reveal } from '../components/claude/motion';
import { Glyph, TileIcon, Tone } from '../components/claude/icons';
import { BACKEND_URL } from '../constants';
import { FONT } from '../lib/fonts';
import { EM, P, money, shortDate } from '../lib/emerald';

const CATS: { cat: string; glyph: Glyph; tone: Tone }[] = [
  { cat: 'New phone', glyph: 'mobile', tone: 'sapphire' }, { cat: 'Vacation', glyph: 'plane', tone: 'cyan' }, { cat: 'Emergency fund', glyph: 'shield', tone: 'emerald' },
  { cat: 'Gadget', glyph: 'sparkle', tone: 'violet' }, { cat: 'Wedding', glyph: 'gift', tone: 'pink' }, { cat: 'Custom goal', glyph: 'target', tone: 'gold' },
];
const CHIPS = [10000, 25000, 50000, 100000];
const isoIn = (m: number) => { const d = new Date(); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10); };
const labelIn = (m: number) => { const d = new Date(); d.setMonth(d.getMonth() + m); return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); };

function Ring({ pct, size = 150 }: { pct: number; size?: number }) {
  const r = size / 2 - 12; const c = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size}>
      <Defs><SvgGradient id="g" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={EM[400]} /><Stop offset="1" stopColor={EM[800]} /></SvgGradient></Defs>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={P.line} strokeWidth={12} fill="none" />
      <Circle cx={size / 2} cy={size / 2} r={r} stroke="url(#g)" strokeWidth={12} fill="none" strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </Svg>
  );
}

export default function GoalTracker() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [goal, setGoal] = useState<any>(null);
  const [mode, setMode] = useState<'saved' | 'new'>('new');
  const [cat, setCat] = useState<(typeof CATS)[number] | null>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState(20000);
  const [months, setMonths] = useState(6);
  const [add, setAdd] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null');
        if (!u) return;
        setUser(u);
        const g = (await axios.get(`${BACKEND_URL}/api/wallet/goal/${u.employee_id}`, { noCache: true } as any).catch(() => null))?.data?.goal;
        if (g) { setGoal(g); setMode('saved'); }
      } finally { setLoading(false); }
    })();
  }, []);

  const perMonthNew = useMemo(() => amount / Math.max(1, months), [amount, months]);

  const create = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await axios.post(`${BACKEND_URL}/api/wallet/goal`, { employee_id: user.employee_id, title: name.trim() || cat?.cat || 'My goal', target_amount: amount, target_date: isoIn(months) });
      if (r.data?.goal) setGoal(r.data.goal);
      setMode('saved'); setMsg({ tone: 'good', text: 'Goal set. Add savings any time.' });
    } catch (e: any) { setMsg({ tone: 'danger', text: e.response?.data?.detail || 'Failed to save the goal.' }); }
    finally { setBusy(false); }
  };
  const contribute = async () => {
    const n = Math.round(Number(add.replace(/[^0-9.]/g, '')));
    if (!(n > 0)) return;
    setBusy(true); setMsg(null);
    try { const r = await axios.post(`${BACKEND_URL}/api/wallet/goal/contribute`, { employee_id: user.employee_id, amount: n }); if (r.data?.goal) setGoal(r.data.goal); setAdd(''); setMsg({ tone: 'good', text: `${money(n)} added.` }); }
    catch (e: any) { setMsg({ tone: 'danger', text: e.response?.data?.detail || 'Could not add to your goal.' }); }
    finally { setBusy(false); }
  };

  if (loading) return <ClaudeScreen title="Goals"><Skeleton rows={3} /></ClaudeScreen>;

  if (mode === 'saved' && goal) {
    const target = Number(goal.target_amount || 0);
    const saved = Number(goal.saved_amount || 0);
    const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const end = goal.target_date ? new Date(goal.target_date) : null;
    const left = end ? Math.max(0, (end.getFullYear() - new Date().getFullYear()) * 12 + end.getMonth() - new Date().getMonth()) : 0;
    const perMonth = left > 0 ? Math.max(0, target - saved) / left : Math.max(0, target - saved);
    const done = goal.status === 'completed' || (target > 0 && saved >= target);
    return (
      <ClaudeScreen title="Goals" subtitle={goal.title}>
        <Reveal>
          <View style={s.ringWrap}>
            <Ring pct={pct} />
            <View style={s.ringIn}><Text style={s.pct}>{pct}%</Text><Text style={s.ringL}>saved</Text></View>
          </View>
        </Reveal>
        <Text style={s.title}>{goal.title}</Text>
        <Text style={s.sub}>{money(saved)} of {money(target)}{end ? ` · by ${shortDate(goal.target_date)}` : ''}</Text>
        {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
        {done ? <Banner tone="good">Goal reached. Well done.</Banner> : (
          <Card>
            <KeyValue label="Still to save" value={money(Math.max(0, target - saved))} />
            <KeyValue label={left > 0 ? `Per month (${left} left)` : 'Due now'} value={money(perMonth)} strong />
            <View style={{ height: 10 }} />
            <Field label="Add savings" value={add} onChangeText={(t) => setAdd(t.replace(/[^\d]/g, ''))} prefix="₹" keyboardType="number-pad" placeholder="5000" />
            <PrimaryButton title="Add to goal" loading={busy} disabled={!(Number(add) > 0)} onPress={contribute} />
          </Card>
        )}
        <GhostButton title="Set a new goal" onPress={() => { setMode('new'); setCat(null); setName(''); setMsg(null); }} />
      </ClaudeScreen>
    );
  }

  return (
    <ClaudeScreen title="Set a goal" subtitle="Save towards something that matters" onBack={goal ? () => setMode('saved') : undefined}>
      {!cat ? (
        <>
          <View style={{ alignItems: 'center', marginVertical: 8 }}><Float amplitude={4}><TileIcon glyph="target" tone="gold" size={84} /></Float></View>
          <SectionTitle>What are you saving for?</SectionTitle>
          <View style={s.grid}>
            {CATS.map((c) => (
              <TouchableOpacity key={c.cat} onPress={() => { setCat(c); setName(c.cat === 'Custom goal' ? '' : c.cat); }} style={s.tile} accessibilityRole="button" accessibilityLabel={c.cat}>
                <TileIcon glyph={c.glyph} tone={c.tone} size={40} />
                <Text style={s.tileT}>{c.cat}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      ) : (
        <>
          <Card>
            <View style={s.catRow}><TileIcon glyph={cat.glyph} tone={cat.tone} size={40} /><TouchableOpacity onPress={() => setCat(null)}><Text style={s.change}>Change</Text></TouchableOpacity></View>
            <Field label="Goal name" value={name} onChangeText={setName} placeholder="Name your goal" maxLength={40} />
            <View style={s.head}><Text style={s.headL}>Target</Text><Text style={s.headV}>{money(amount)}</Text></View>
            <ClaudeSlider value={amount} min={5000} max={500000} step={5000} onChange={setAmount} accessibilityLabel="Target amount" />
            <View style={s.chips}>{CHIPS.map((c) => <TouchableOpacity key={c} onPress={() => setAmount(c)} style={[s.chip, amount === c && s.chipOn]}><Text style={[s.chipT, amount === c && { color: '#fff' }]}>{money(c)}</Text></TouchableOpacity>)}</View>
            <View style={s.head}><Text style={s.headL}>In</Text><Text style={s.headV}>{months} months · {labelIn(months)}</Text></View>
            <ClaudeSlider value={months} min={1} max={36} step={1} onChange={setMonths} accessibilityLabel="Months" />
          </Card>
          <Card style={{ backgroundColor: EM[50], borderColor: EM[100] }}>
            <Text style={s.planL}>Save every month</Text>
            <Text style={s.planV}>{money(perMonthNew)}</Text>
          </Card>
          {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
          <PrimaryButton title="Start this goal" loading={busy} disabled={!(name.trim() || cat.cat !== 'Custom goal')} onPress={create} />
        </>
      )}
      {!user ? <StateBlock glyph="target" tone="titanium" title="Sign in to set goals" /> : null}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  ringWrap: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  ringIn: { position: 'absolute', alignItems: 'center' },
  pct: { fontFamily: FONT.headBold, fontSize: 30, color: P.ink },
  ringL: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim },
  title: { fontFamily: FONT.headBold, fontSize: 20, color: P.ink, textAlign: 'center', marginTop: 12 },
  sub: { fontFamily: FONT.regular, fontSize: 13, color: P.inkDim, textAlign: 'center', marginTop: 4, marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '31%', flexGrow: 1, backgroundColor: P.card, borderRadius: 18, borderWidth: 1, borderColor: P.line, padding: 12, alignItems: 'center', gap: 8 },
  tileT: { fontFamily: FONT.semibold, fontSize: 12, color: P.ink, textAlign: 'center' },
  catRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  change: { fontFamily: FONT.semibold, fontSize: 12.5, color: EM[700] },
  head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8, marginTop: 6 },
  headL: { fontFamily: FONT.medium, fontSize: 13, color: P.inkDim },
  headV: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10, marginBottom: 12 },
  chip: { paddingHorizontal: 10, height: 28, borderRadius: 99, borderWidth: 1, borderColor: P.line, justifyContent: 'center' },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipT: { fontFamily: FONT.medium, fontSize: 11.5, color: P.inkDim },
  planL: { fontFamily: FONT.medium, fontSize: 12.5, color: EM[800] },
  planV: { fontFamily: FONT.headBold, fontSize: 26, color: EM[900], marginTop: 2 },
});
