/**
 * Eligibility check, Claude design. Same APIs as before:
 *   GET  /api/kyc/{eid}                       verified identity, rules, last check
 *   POST /api/eligibility/{eid}/check         soft bureau check with consent
 *   GET  /api/early-salary/eligibility/{eid}  offer (max advance)
 */
import React, { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { errorText, rupees, shortDate } from '../components/KycUi';
import LendingPartner from '../components/LendingPartner';
import { Banner, Card, CheckRow, ClaudeScreen, Field, GhostButton, HeroCard, KeyValue, PrimaryButton, Skeleton, StateBlock } from '../components/claude/ui';
import { CountUp } from '../components/claude/motion';
import { TileIcon } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P } from '../lib/emerald';

export default function EligibilityScreen() {
  const { user } = useAuth();
  const employeeId = (user as any)?.employee_id;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<any>(null);
  const [offer, setOffer] = useState<any>(null);
  const [salary, setSalary] = useState('');
  const [company, setCompany] = useState('');
  const [consentReport, setConsentReport] = useState(false);
  const [consentTerms, setConsentTerms] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [again, setAgain] = useState(false);
  const [error, setError] = useState('');

  const loadOffer = useCallback(async () => {
    if (!employeeId) return;
    try { setOffer((await axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${employeeId}`, { noCache: true } as any)).data); }
    catch { setOffer(null); }
  }, [employeeId]);

  const load = useCallback(async () => {
    if (!employeeId) return;
    setError('');
    try {
      const d = (await axios.get(`${BACKEND_URL}/api/kyc/${employeeId}`, { noCache: true } as any)).data || {};
      setData(d);
      const k = d.kyc || {};
      setCompany((prev) => prev || k.company_name || d.prefill?.company_name || '');
      setSalary((prev) => prev || (d.declared_salary ? String(Math.round(d.declared_salary)) : ''));
      if (d.eligibility?.passed) loadOffer();
    } catch (e) {
      setError(errorText(e, 'Please check your connection and try again.'));
    } finally { setLoading(false); }
  }, [employeeId, loadOffer]);
  useEffect(() => { load(); }, [load]);

  const kyc = data?.kyc || {};
  const kycDone = Boolean(kyc.complete);
  const isMapped = Boolean(data?.is_mapped);
  const elig = data?.eligibility || {};
  const last = elig.last_check || {};
  const passedNow = Boolean(elig.passed);
  const shown = result || (elig.done && !elig.expired ? { passed: elig.passed, reasons: elig.reasons || [], credit_score: elig.credit_score } : null);
  const validDays = data?.rules?.credit_check_valid_days || 30;
  const value = Number(salary.replace(/[^\d.]/g, '') || 0);

  const check = async () => {
    setError('');
    if (!isMapped && value <= 0) return setError('Please enter your monthly take-home salary.');
    setBusy(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/eligibility/${employeeId}/check`, {
        monthly_salary: value, company_name: company, consent_credit_report: consentReport, consent_terms: consentTerms,
      });
      setResult(res.data); setAgain(false);
      await load();
      if (res.data?.passed) await loadOffer();
    } catch (e) { setError(errorText(e, 'Please try again in a moment.')); }
    finally { setBusy(false); }
  };

  return (
    <ClaudeScreen title="Eligibility" subtitle="Soft check · no impact on your score">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? <Skeleton rows={3} /> : !kycDone ? (
          <StateBlock glyph="shield" tone="gold" title="Finish your KYC first" body="Eligibility is checked for the person verified in your KYC: PAN, Aadhaar and a selfie.">
            {(kyc.missing || []).map((m: string) => <Banner key={m} tone="warn">{m}</Banner>)}
            <PrimaryButton title="Complete KYC" onPress={() => router.replace('/kyc')} />
          </StateBlock>
        ) : (
          <>
            {passedNow && !again ? (
              <HeroCard eyebrow="You're eligible" title="" subtitle={last.valid_until ? `Valid till ${shortDate(last.valid_until)}` : undefined}>
                <Text style={s.heroLabel}>You can get up to</Text>
                {offer?.eligible ? <CountUp value={Number(offer.max_advance_amount || 0)} format={(n) => rupees(n)} style={s.heroAmount} /> : <Text style={s.heroAmount}>—</Text>}
                {!offer?.eligible && offer?.reason ? <Text style={s.heroNote}>{offer.reason}</Text> : null}
              </HeroCard>
            ) : (
              <HeroCard eyebrow="Early salary" title="Check your eligibility" subtitle="A soft credit check with your consent. It does not lower your credit score." />
            )}

            <Card index={1}>
              <View style={s.row}>
                <TileIcon glyph="user" tone="royal" size={44} />
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Verified person</Text>
                  <Text style={s.cardSub}>The check runs for these KYC details</Text>
                </View>
              </View>
              <KeyValue label="Name" value={kyc.pan_name || '—'} />
              <KeyValue label="PAN" value={kyc.pan_number || '—'} />
              <KeyValue label="Mobile" value={data?.mobile_masked || '—'} />
            </Card>

            {shown ? (
              <Card index={2} style={{ backgroundColor: shown.passed ? P.goodBg : P.dangerBg, borderColor: 'transparent' }}>
                <View style={s.row}>
                  <TileIcon glyph={shown.passed ? 'check' : 'help'} tone={shown.passed ? 'emerald' : 'copper'} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.cardTitle, { color: shown.passed ? P.good : P.danger }]}>{shown.passed ? 'Eligible' : 'Not eligible right now'}</Text>
                    {shown.credit_score != null ? <Text style={s.cardSub}>Credit score {shown.credit_score}</Text> : null}
                  </View>
                </View>
                {(shown.reasons || []).map((r: string) => <Text key={r} style={s.reason}>• {r}</Text>)}
              </Card>
            ) : null}

            {error ? <Banner tone="danger">{error}</Banner> : null}

            {passedNow && !again ? (
              <View style={{ gap: 10 }}>
                <PrimaryButton title="Apply for early salary" disabled={!offer?.eligible} onPress={() => router.replace('/early-salary-request')} />
                <GhostButton title="Check again" onPress={() => { setAgain(true); setResult(null); }} />
                <Text style={s.note}>Re-check every {validDays} days.</Text>
              </View>
            ) : (
              <Card index={3}>
                <Field
                  label={isMapped ? 'Monthly salary (optional)' : 'Monthly take-home salary'}
                  value={salary}
                  onChangeText={(t) => setSalary(t.replace(/[^\d]/g, ''))}
                  placeholder="35000"
                  prefix="₹"
                  keyboardType="number-pad"
                  maxLength={9}
                  hint={isMapped
                    ? Number(data?.salary_on_record || 0) > 0 ? `Your employer has ${rupees(data.salary_on_record)} on record; that is what we use.` : 'Your employer can confirm or change this.'
                    : `Needed because you are not linked to an employer.${Number(data?.rules?.min_monthly_salary || 0) > 0 ? ` Minimum ${rupees(data.rules.min_monthly_salary)}.` : ''}`}
                />
                {!isMapped ? <Field label="Company or business name" value={company} onChangeText={setCompany} placeholder="Where you work" /> : null}
                <CheckRow checked={consentReport} onToggle={() => setConsentReport((v) => !v)}>
                  {data?.consent_text || 'I authorise Advance Money to check my credit report with a credit information company, to assess my eligibility for an early salary advance.'}
                </CheckRow>
                <CheckRow checked={consentTerms} onToggle={() => setConsentTerms((v) => !v)}>
                  I confirm these details are mine and correct, and I agree to the Terms and Privacy Policy.
                </CheckRow>
                <View style={{ height: 10 }} />
                <PrimaryButton title={shown ? 'Check again' : 'Check my eligibility'} loading={busy} disabled={busy || !consentReport || !consentTerms} onPress={check} />
                <Text style={s.note}>Valid for {validDays} days.</Text>
              </Card>
            )}
            <LendingPartner />
          </>
        )}
      </KeyboardAvoidingView>
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  cardTitle: { fontFamily: FONT.head, fontSize: 15, color: P.ink },
  cardSub: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginTop: 2 },
  reason: { fontFamily: FONT.regular, fontSize: 12.5, color: P.inkDim, marginTop: 4, lineHeight: 18 },
  note: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkFaint, textAlign: 'center', marginTop: 8 },
  heroLabel: { fontFamily: FONT.medium, fontSize: 12, color: EM[100], marginTop: 6 },
  heroAmount: { fontFamily: FONT.headBold, fontSize: 34, color: '#fff', marginTop: 2 },
  heroNote: { fontFamily: FONT.regular, fontSize: 12, color: EM[100], marginTop: 4 },
});
