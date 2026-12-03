/**
 * HDFC Bank PIXEL apply journey (referral model, as in the Claude prototype):
 *   1 choose card + network  ->  2 indicative eligibility  ->  3 consent  ->  4 continue to HDFC Bank
 * The application itself is made on HDFC Bank's official site. Nothing is approved here.
 */
import React, { useMemo, useState } from 'react';
import { Linking, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { useAppMode } from '../lib/appMode';
import { ACCENT, EM, P } from '../lib/emerald';
import { indicativeEligibility, PIXEL, pixelProduct } from '../lib/pixel';
import { Banner, Card, ClaudeScreen, Field, GhostButton, KeyValue, PrimaryButton, Segmented, cStyles } from '../components/claude/ui';
import { Reveal } from '../components/claude/motion';
import { LineIcon, TileIcon } from '../components/claude/icons';
import PixelCardArt from '../components/claude/PixelCardArt';
import { FONT } from '../lib/fonts';

const CONSENTS: [string, string][] = [
  ['share_details', 'Share my name, mobile number, email, employment type and income range with HDFC Bank for this card'],
  ['contact', 'HDFC Bank may contact me about this application'],
  ['terms', 'I have read the card’s fees, charges and Most Important Terms and Conditions on the HDFC Bank site'],
];

export default function PixelApply() {
  const params = useLocalSearchParams<{ id?: string }>();
  const { user } = useAuth() as any;
  const [step, setStep] = useState(1);
  const [pid, setPid] = useState<'play' | 'go'>(params.id === 'go' ? 'go' : 'play');
  const [network, setNetwork] = useState<'RuPay' | 'Visa'>('RuPay');
  const [age, setAge] = useState('');
  const [employment, setEmployment] = useState<'salaried' | 'self'>('salaried');
  const [income, setIncome] = useState(user?.monthly_salary ? String(Math.round(Number(user.monthly_salary))) : '');
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any>(null);
  const p = pixelProduct(pid);
  const mode = useAppMode();
  const referralLive = Boolean(mode?.features.pixel_referral);
  const result = useMemo(() => indicativeEligibility(p, Number(age), employment, Number(income.replace(/[^0-9]/g, ''))), [age, employment, income, p]);

  const go = async (force = false) => {
    setBusy(true); setError('');
    try {
      const r = await axios.post(`${BACKEND_URL}/api/v2/pixel/referral`, {
        product: pid, network, consents, force,
        eligibility: { age: Number(age), employment, income: employment === 'salaried' ? 'monthly' : 'itr', result: result.ok ? 'meets_published_criteria' : 'below_published_criteria' },
      });
      setDone(r.data?.application);
      setStep(4);
    } catch (e: any) {
      if (e?.response?.status === 409) setError(`${e.response.data.detail} Open "Track my application", or continue anyway.`);
      else setError(e?.response?.data?.detail || 'Could not continue. Please try again.');
    } finally { setBusy(false); }
  };

  return (
    <ClaudeScreen title="Apply for PIXEL" subtitle={`Step ${step} of 4`}>
      <View style={s.steps}>
        {['Card', 'Eligibility', 'Consent', 'HDFC Bank'].map((t, i) => (
          <View key={t} style={{ flex: 1, alignItems: 'center' }}>
            <View style={[s.dot, i + 1 <= step && s.dotOn]}>{i + 1 < step ? <LineIcon glyph="check" size={13} color="#fff" strokeWidth={2.4} /> : <Text style={[s.dotText, i + 1 <= step && { color: '#fff' }]}>{i + 1}</Text>}</View>
            <Text style={[s.stepText, i + 1 === step && { color: P.ink, fontWeight: '800' }]}>{t}</Text>
          </View>
        ))}
      </View>

      {step === 1 ? (
        <>
          <Reveal><View style={{ alignItems: 'center', paddingVertical: 16 }}><PixelCardArt name={p.name} colors={p.colors} network={network} width={280} /></View></Reveal>
          <Segmented options={[{ key: 'play', label: 'PIXEL Play' }, { key: 'go', label: 'PIXEL Go' }]} value={pid} onChange={(k) => setPid(k as 'play' | 'go')} />
          <Segmented options={[{ key: 'RuPay', label: 'RuPay (UPI rewards)' }, { key: 'Visa', label: 'Visa' }]} value={network} onChange={(k) => setNetwork(k as 'RuPay' | 'Visa')} />
          <Card><KeyValue label="Joining fee" value={p.joining} /><KeyValue label="Annual fee" value={p.annual} /><KeyValue label="Main reward" value={p.rewards[0]} /></Card>
          <PrimaryButton title="Continue" icon="arrow-forward" onPress={() => setStep(2)} />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Card>
            <Text style={s.h}>Quick eligibility check</Text>
            <Text style={[cStyles.muted, { marginBottom: 12 }]}>Checked only against HDFC Bank’s published criteria. It does not affect your credit score and is not an approval.</Text>
            <Field label="Your age" value={age} onChangeText={setAge} keyboardType="number-pad" maxLength={2} />
            <Text style={s.lbl}>Employment</Text>
            <Segmented options={[{ key: 'salaried', label: 'Salaried' }, { key: 'self', label: 'Self-employed' }]} value={employment} onChange={(k) => setEmployment(k as 'salaried' | 'self')} />
            <Field label={employment === 'salaried' ? 'Net monthly income' : 'Yearly income as per ITR'} prefix="₹" value={income} onChangeText={setIncome} keyboardType="number-pad" hint={user?.monthly_salary && employment === 'salaried' ? 'Pre-filled from your salary on record. You can change it.' : undefined} />
          </Card>
          {age && income ? (
            <Reveal>
              <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <TileIcon glyph={result.ok ? 'check' : 'help'} tone={result.ok ? 'emerald' : 'gold'} size={48} />
                <View style={{ flex: 1 }}>
                  <Text style={cStyles.strong}>{result.ok ? 'You meet the published criteria' : 'You may not meet the published criteria'}</Text>
                  {result.reasons.map((r) => <Text key={r} style={[cStyles.muted, { marginTop: 3 }]}>{r}</Text>)}
                  {result.ok ? <Text style={[cStyles.faint, { marginTop: 3 }]}>HDFC Bank makes the final decision after its own checks.</Text> : null}
                </View>
              </Card>
            </Reveal>
          ) : null}
          <PrimaryButton title={result.ok ? 'Continue' : 'Continue anyway'} icon="arrow-forward" disabled={!age || !income} onPress={() => setStep(3)} />
          <View style={{ height: 10 }} />
          <GhostButton title="Back" onPress={() => setStep(1)} />
        </>
      ) : null}

      {step === 3 && !referralLive ? (
        <>
          <Reveal>
            <View style={s.leave}>
              <TileIcon glyph="globe" tone="purple" size={60} />
              <Text style={s.leaveTitle}>Apply on HDFC Bank’s website</Text>
              <Text style={s.leaveSub}>In-app referral is coming soon. Until then, apply for {p.name} directly with HDFC Bank. We do not share any of your details.</Text>
            </View>
          </Reveal>
          <PrimaryButton title="Open HDFC Bank PIXEL page" icon="open-outline" onPress={() => Linking.openURL(PIXEL.official)} />
          <View style={{ height: 10 }} />
          <GhostButton title="Back" onPress={() => setStep(2)} />
          <Text style={[cStyles.faint, { marginTop: 14, textAlign: 'center' }]}>Opens v.hdfc.bank.in in your browser. HDFC Bank decides every application.</Text>
        </>
      ) : null}

      {step === 3 && referralLive ? (
        <>
          <Card>
            <Text style={s.h}>Your consent</Text>
            <Text style={[cStyles.muted, { marginBottom: 6 }]}>We share only what is listed below, only with HDFC Bank, only for {p.name}. Your consent is recorded with the date and can be seen in Privacy and consent.</Text>
            {CONSENTS.map(([k, label]) => (
              <View key={k} style={s.consentRow}>
                <Text style={s.consentText}>{label}</Text>
                <Switch value={!!consents[k]} onValueChange={(v) => setConsents({ ...consents, [k]: v })} trackColor={{ true: EM[500], false: P.line }} thumbColor="#fff" accessibilityLabel={label} />
              </View>
            ))}
          </Card>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <PrimaryButton title="Agree and continue" icon="checkmark" loading={busy} disabled={!CONSENTS.every(([k]) => consents[k])} onPress={() => go(false)} />
          {error.includes('continue anyway') ? <><View style={{ height: 10 }} /><GhostButton title="Continue anyway" onPress={() => go(true)} /></> : null}
          <View style={{ height: 10 }} />
          <GhostButton title="Back" onPress={() => setStep(2)} />
        </>
      ) : null}

      {step === 4 && done ? (
        <>
          <Reveal>
            <View style={s.leave}>
              <TileIcon glyph="globe" tone="purple" size={60} />
              <Text style={s.leaveTitle}>You are leaving Advance Money</Text>
              <Text style={s.leaveSub}>Finish your {done.product_name} application on HDFC Bank’s official website. Keep this reference for tracking.</Text>
              <View style={s.refBox}><Text style={s.ref} selectable>{done.reference}</Text></View>
            </View>
          </Reveal>
          <PrimaryButton title="Continue to HDFC Bank" icon="open-outline" onPress={() => Linking.openURL(PIXEL.official)} />
          <View style={{ height: 10 }} />
          <GhostButton title="Track my application" icon="time-outline" onPress={() => router.replace('/pixel-track' as any)} />
          <Text style={[cStyles.faint, { marginTop: 14, textAlign: 'center' }]}>The address opens in your browser: v.hdfc.bank.in</Text>
        </>
      ) : null}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  steps: { flexDirection: 'row', marginBottom: 14, marginTop: 4 },
  dot: { width: 28, height: 28, borderRadius: 14, backgroundColor: P.line, alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: ACCENT.purple },
  dotText: { fontFamily: FONT.extrabold, fontSize: 12, fontWeight: 'normal', color: P.inkDim },
  stepText: { fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint, marginTop: 4 },
  h: { fontFamily: FONT.extrabold, fontSize: 16, fontWeight: 'normal', color: P.ink, marginBottom: 4 },
  lbl: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.inkDim, marginBottom: 6 },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: P.line },
  consentText: { fontFamily: FONT.regular, flex: 1, fontSize: 13, color: P.ink, lineHeight: 18 },
  leave: { alignItems: 'center', backgroundColor: P.card, borderRadius: 22, padding: 22, marginBottom: 14, borderWidth: 1, borderColor: P.line },
  leaveTitle: { fontFamily: FONT.headBold, fontSize: 18, fontWeight: 'normal', color: P.ink, marginTop: 10 },
  leaveSub: { fontFamily: FONT.regular, fontSize: 13, color: P.inkDim, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  refBox: { marginTop: 14, backgroundColor: ACCENT.softPurple, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  ref: { fontFamily: FONT.headBold, fontSize: 17, fontWeight: 'normal', letterSpacing: 1.5, color: ACCENT.purple },
});
