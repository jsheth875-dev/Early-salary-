import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { Action, C, Check, Field, StepCard, askGo, errorText, notify, rupees, s, shortDate } from '../components/KycUi';
import LendingPartner from '../components/LendingPartner';

/**
 * Eligibility check. Only after KYC is complete, and only for the person whose KYC is saved:
 * the name comes from the verified PAN and the mobile is the one the account logs in with.
 * It can be checked any time. A check is valid for the admin's credit days (default 30); after that
 * the dashboard asks every month to check again.
 */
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
  const [again, setAgain] = useState(false);  // eligibility can be checked again any time
  const warned = useRef(false);

  const loadOffer = useCallback(async () => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${employeeId}`, { noCache: true } as any);
      setOffer(res.data);
    } catch {
      setOffer(null);
    }
  }, [employeeId]);

  const load = useCallback(async () => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/kyc/${employeeId}`, { noCache: true } as any);
      const d = res.data || {};
      setData(d);
      const k = d.kyc || {};
      setCompany((prev) => prev || k.company_name || d.prefill?.company_name || '');
      setSalary((prev) => prev || (d.declared_salary ? String(Math.round(d.declared_salary)) : ''));
      if (!k.complete && !warned.current) {
        warned.current = true;
        askGo(
          'Complete your KYC first',
          'Please verify your PAN, Aadhaar and selfie. Then you can check your eligibility.',
          'Complete KYC',
          () => router.replace('/kyc'),
        );
      }
      if (d.eligibility?.passed) loadOffer();
    } catch (error) {
      notify('Could not load', errorText(error, 'Please check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, loadOffer]);

  useEffect(() => {
    load();
  }, [load]);

  const kyc = data?.kyc || {};
  const kycDone = Boolean(kyc.complete);
  const isMapped = Boolean(data?.is_mapped);
  const elig = data?.eligibility || {};
  const last = elig.last_check || {};
  const passedNow = Boolean(elig.passed);
  const shown = result || (elig.done && !elig.expired ? { passed: elig.passed, reasons: elig.reasons || [], credit_score: elig.credit_score } : null);
  const validDays = data?.rules?.credit_check_valid_days || 30;

  const check = async () => {
    if (!kycDone) {
      askGo('Complete your KYC first', 'Please verify your PAN, Aadhaar and selfie first.', 'Complete KYC', () => router.replace('/kyc'));
      return;
    }
    const value = Number(salary.replace(/[^\d.]/g, '') || 0);
    if (!isMapped && value <= 0) return notify('Monthly salary', 'Please enter your monthly take-home salary.');
    if (!consentReport || !consentTerms) return notify('Consent needed', 'Please tick both boxes to continue.');
    setBusy(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/eligibility/${employeeId}/check`, {
        monthly_salary: value,
        company_name: company,
        consent_credit_report: consentReport,
        consent_terms: consentTerms,
      });
      setResult(res.data);
      setAgain(false);
      await load();
      if (res.data?.passed) await loadOffer();
    } catch (error) {
      notify('Could not check', errorText(error, 'Please try again in a moment.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MobileSafeScreen style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back} hitSlop={10} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </Pressable>
        <Text style={s.headerTitle}>📊 Check eligibility</Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.teal700} /></View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            {!kycDone ? (
              <StepCard icon="🪪" title="KYC needed first" text="Your eligibility is checked for the person verified in your KYC. Please finish PAN, Aadhaar and selfie.">
                {(kyc.missing || []).map((m: string) => <Text key={m} style={s.infoText}>• {m}</Text>)}
                <Action label="Complete KYC →" busy={false} disabled={false} onPress={() => router.replace('/kyc')} />
              </StepCard>
            ) : (
              <StepCard icon="📊" title="Check your eligibility" text="We check the credit report of the verified person below. It's a soft check and does not lower your score.">
                <View style={s.infoBox}>
                  <Text style={s.infoText}>Name: <Text style={s.infoStrong}>{kyc.pan_name || '-'}</Text></Text>
                  <Text style={s.infoText}>PAN: <Text style={s.infoStrong}>{kyc.pan_number || '-'}</Text></Text>
                  <Text style={s.infoText}>Mobile: <Text style={s.infoStrong}>{data?.mobile_masked || '-'}</Text></Text>
                </View>
                {!passedNow || again ? (
                  <>
                    <Field
                      label={isMapped ? 'Monthly salary (optional)' : 'Monthly take-home salary'}
                      value={salary}
                      onChangeText={setSalary}
                      placeholder="e.g. 35000"
                      keyboardType="number-pad"
                      maxLength={9}
                    />
                    {!isMapped ? <Field label="Company or business name" value={company} onChangeText={setCompany} placeholder="Where you work" /> : null}
                    <Text style={s.note}>
                      {isMapped
                        ? Number(data?.salary_on_record || 0) > 0
                          ? `Your employer has your salary as ${rupees(data.salary_on_record)}; that is what we use.`
                          : 'Your employer can confirm or change the salary you enter.'
                        : 'Needed because you are not linked to an employer.'}
                      {Number(data?.rules?.min_monthly_salary || 0) > 0 ? ` Minimum salary: ${rupees(data.rules.min_monthly_salary)}.` : ''}
                    </Text>
                    <Check checked={consentReport} onPress={() => setConsentReport((v) => !v)} text={data?.consent_text || 'I authorise Advance Pay to check my credit report with a credit information company, to assess my eligibility for an early salary advance.'} />
                    <Check checked={consentTerms} onPress={() => setConsentTerms((v) => !v)} text="I confirm these details are mine and correct, and I agree to the Terms and Privacy Policy." />
                  </>
                ) : null}

                {shown ? (
                  <View style={[s.result, { backgroundColor: shown.passed ? C.mintLight : C.dangerLight }]}>
                    <Ionicons name={shown.passed ? 'checkmark-circle' : 'close-circle'} size={24} color={shown.passed ? C.mint : C.danger} />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.resultTitle, { color: shown.passed ? C.teal900 : C.danger }]}>{shown.passed ? "You're eligible 🎉" : 'Not eligible right now'}</Text>
                      {shown.credit_score != null ? <Text style={s.infoText}>Credit score: {shown.credit_score}</Text> : null}
                      {(shown.reasons || []).map((r: string) => <Text key={r} style={s.infoText}>• {r}</Text>)}
                    </View>
                  </View>
                ) : null}

                {passedNow && !again ? (
                  <>
                    <View style={s.offerBox}>
                      <Text style={s.offerLabel}>You can get up to</Text>
                      <Text style={s.offerAmount}>{offer?.eligible ? rupees(offer.max_advance_amount) : '—'}</Text>
                      {!offer?.eligible && offer?.reason ? <Text style={s.infoText}>{offer.reason}</Text> : null}
                    </View>
                    {last.valid_until ? <Text style={s.note}>Eligible till {shortDate(last.valid_until)}. After that, check again (every {validDays} days).</Text> : null}
                    <Action
                      label="Apply for early salary →"
                      busy={false}
                      disabled={!offer?.eligible}
                      onPress={() => router.replace('/early-salary-request')}
                    />
                    <Action label="Check again" busy={false} disabled={false} light onPress={() => { setAgain(true); setResult(null); }} />
                  </>
                ) : (
                  <>
                    <Action
                      label={shown ? 'Check again' : 'Check my eligibility'}
                      busy={busy}
                      disabled={busy || !consentReport || !consentTerms}
                      onPress={check}
                    />
                    <Text style={s.note}>Your eligibility check is valid for {validDays} days.</Text>
                  </>
                )}
              </StepCard>
            )}
            <LendingPartner />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </MobileSafeScreen>
  );
}
