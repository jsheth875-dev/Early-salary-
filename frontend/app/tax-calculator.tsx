/**
 * Tax: old vs new regime, Claude design (single live screen: income → deductions → verdict).
 * Same slab logic as the previous screen (computed on the device; nothing is sent anywhere).
 * Estimates only; standard deduction ₹50,000, rebates and 4% cess included.
 */
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ClaudeSlider from '../components/claude/ClaudeSlider';
import { Banner, Card, ClaudeScreen, HeroCard, KeyValue, SectionTitle } from '../components/claude/ui';
import { CountUp } from '../components/claude/motion';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

const NEW_SLABS: [number, number][] = [[300000, 0], [600000, 0.05], [900000, 0.1], [1200000, 0.15], [1500000, 0.2], [Infinity, 0.3]];
const OLD_SLABS: [number, number][] = [[250000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]];
function progressive(t: number, slabs: [number, number][]) {
  let tax = 0; let prev = 0;
  for (const [upper, rate] of slabs) { if (t <= prev) break; tax += (Math.min(t, upper) - prev) * rate; prev = upper; }
  return tax;
}
function computeTax(income: number, deductions: number) {
  const tn = Math.max(0, income - 50000);
  let taxNew = tn <= 700000 ? 0 : progressive(tn, NEW_SLABS);
  if (taxNew > 0) taxNew *= 1.04;
  const to = Math.max(0, income - 50000 - deductions);
  let taxOld = to <= 500000 ? 0 : progressive(to, OLD_SLABS);
  if (taxOld > 0) taxOld *= 1.04;
  return { taxNew: Math.round(taxNew), taxOld: Math.round(taxOld) };
}

function Slide({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <View style={s.slideHead}><Text style={s.slideL}>{label}</Text><Text style={s.slideV}>{money(value)}</Text></View>
      <ClaudeSlider value={value} min={min} max={max} step={step} onChange={onChange} accessibilityLabel={label} />
    </View>
  );
}

export default function TaxCalculator() {
  const [income, setIncome] = useState(800000);
  const [c80, setC80] = useState(0);
  const [hra, setHra] = useState(0);
  const [other, setOther] = useState(0);
  const ded = c80 + hra + other;
  const { taxNew, taxOld } = useMemo(() => computeTax(income, ded), [income, ded]);
  const newWins = taxNew <= taxOld;
  const save = Math.abs(taxOld - taxNew);
  const max = Math.max(taxNew, taxOld, 1);

  return (
    <ClaudeScreen title="Tax regime" subtitle="Old vs new · FY estimate">
      <HeroCard eyebrow={save === 0 ? 'Both regimes cost the same' : `${newWins ? 'New' : 'Old'} regime saves you`} title="">
        <CountUp value={save} format={(n) => money(n)} style={s.heroAmt} />
        <Text style={s.heroSub}>a year, on an income of {money(income)}</Text>
      </HeroCard>

      <SectionTitle>Compare</SectionTitle>
      <Card>
        {[['New regime', taxNew, newWins], ['Old regime', taxOld, !newWins]].map(([label, tax, win]) => (
          <View key={String(label)} style={{ marginBottom: 12 }}>
            <View style={s.slideHead}>
              <Text style={[s.slideL, win ? { color: EM[700], fontFamily: FONT.head } : null]}>{label as string}{win && save > 0 ? '  · better' : ''}</Text>
              <Text style={s.slideV}>{money(tax as number)}</Text>
            </View>
            <View style={s.track}><View style={[s.fill, { width: `${Math.max(2, ((tax as number) / max) * 100)}%`, backgroundColor: win ? EM[500] : P.inkFaint }]} /></View>
          </View>
        ))}
        <KeyValue label="Monthly tax (best)" value={money(Math.min(taxNew, taxOld) / 12)} />
      </Card>

      <SectionTitle>Income</SectionTitle>
      <Card>
        <Slide label="Annual income" value={income} min={300000} max={5000000} step={25000} onChange={setIncome} />
      </Card>

      <SectionTitle>Deductions (old regime)</SectionTitle>
      <Card>
        <Slide label="80C (PF, ELSS, LIC…)" value={c80} min={0} max={150000} step={5000} onChange={setC80} />
        <Slide label="HRA exemption" value={hra} min={0} max={500000} step={10000} onChange={setHra} />
        <Slide label="Other (80D, home loan…)" value={other} min={0} max={400000} step={5000} onChange={setOther} />
        <KeyValue label="Total deductions" value={money(ded)} strong />
      </Card>
      <Banner tone="info">An estimate for planning, not tax advice. Standard deduction, rebate and 4% cess are included.</Banner>
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  heroAmt: { fontFamily: FONT.headBold, fontSize: 32, color: '#fff' },
  heroSub: { fontFamily: FONT.regular, fontSize: 12.5, color: EM[100], marginTop: 2 },
  slideHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  slideL: { fontFamily: FONT.medium, fontSize: 13, color: P.inkDim },
  slideV: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
  track: { height: 10, borderRadius: 5, backgroundColor: P.line, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5 },
});
