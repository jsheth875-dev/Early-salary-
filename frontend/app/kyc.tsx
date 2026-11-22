import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { readFileBase64 } from '../lib/readFileBase64';
import { allowSystemScreen } from '../components/SecurityGate';

/**
 * One guided flow, opened from the dashboard card:
 *   1. PAN       - PAN API; the name must match the account
 *   2. Aadhaar   - DigiLocker; the name must match the PAN
 *   3. Selfie    - live selfie face-matched with the Aadhaar photo (same person, physically)
 *   4. CIBIL     - credit report pulled automatically for this verified person (+ salary)
 *   5. Offer     - limit shown; bank account verified (name must match) + passbook photo; apply
 * Everything has to be redone after the admin's re-check days (default 45).
 */

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  green: '#178E6E',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  chip: '#FCF1C0',
  chipText: '#5B4A00',
  gold: '#C08A2A',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  danger: '#D2463D',
  dangerLight: '#FBE3E1',
};

const STEPS = [
  { key: 'pan', label: 'PAN', icon: 'card-outline' },
  { key: 'aadhaar', label: 'Aadhaar', icon: 'finger-print-outline' },
  { key: 'selfie', label: 'Selfie', icon: 'happy-outline' },
  { key: 'cibil', label: 'CIBIL', icon: 'stats-chart-outline' },
  { key: 'offer', label: 'Offer', icon: 'gift-outline' },
] as const;
type StepKey = (typeof STEPS)[number]['key'];

const notify = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};
const errorText = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail;
  return typeof detail === 'string' ? detail : fallback;
};
const rupees = (n: any) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
const shortDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const MAX_BYTES = 2 * 1024 * 1024;

export default function KycFlowScreen() {
  const { user } = useAuth();
  const employeeId = (user as any)?.employee_id;
  const params = useLocalSearchParams<{ step?: string }>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);
  const [offer, setOffer] = useState<any>(null);
  const [step, setStep] = useState<'intro' | StepKey>('intro');
  const [pan, setPan] = useState('');
  const [digilockerOpen, setDigilockerOpen] = useState(false);
  const [salary, setSalary] = useState('');
  const [company, setCompany] = useState('');
  const [consentReport, setConsentReport] = useState(false);
  const [consentTerms, setConsentTerms] = useState(false);
  const [creditResult, setCreditResult] = useState<any>(null);
  const [bankAcct, setBankAcct] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');

  const kyc = data?.kyc || {};
  const missing: string[] = Array.isArray(kyc.missing) ? kyc.missing : [];
  const bankMissing: string[] = Array.isArray(kyc.bank_missing) ? kyc.bank_missing : [];
  const done = useMemo(() => {
    const has = (word: string) => missing.some((m) => m.startsWith(word));
    return {
      pan: Boolean(kyc.pan_verified) && !has('PAN'),
      aadhaar: Boolean(kyc.aadhaar_verified) && !has('Aadhaar'),
      selfie: Boolean(kyc.selfie_verified) && !has('Selfie'),
      cibil: Boolean(data?.eligibility?.passed),
      offer: bankMissing.length === 0,
    } as Record<StepKey, boolean>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const firstOpen: StepKey = (STEPS.find((st) => !done[st.key])?.key || 'offer') as StepKey;
  const canOpen = (key: StepKey) => {
    const idx = STEPS.findIndex((st) => st.key === key);
    return STEPS.slice(0, idx).every((st) => done[st.key]);
  };

  const loadOffer = useCallback(async () => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${employeeId}`, { noCache: true } as any);
      setOffer(res.data);
    } catch {
      setOffer(null);
    }
  }, [employeeId]);

  const load = useCallback(async (jump = false) => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/kyc/${employeeId}`, { noCache: true } as any);
      const d = res.data || {};
      setData(d);
      const k = d.kyc || {};
      setPan((prev) => prev || k.pan_number || '');
      setBankAcct((prev) => prev || k.bank_account_number || d.prefill?.bank_account_number || '');
      setBankIfsc((prev) => prev || k.bank_ifsc || d.prefill?.bank_ifsc || '');
      setCompany((prev) => prev || k.company_name || d.prefill?.company_name || '');
      setSalary((prev) => prev || (d.declared_salary ? String(Math.round(d.declared_salary)) : ''));
      if (d.eligibility?.passed) loadOffer();
      if (jump) {
        const wanted = String(params.step || '');
        if (wanted && STEPS.some((st) => st.key === wanted)) setStep(wanted as StepKey);
      }
    } catch (error) {
      notify('Could not load', errorText(error, 'Please check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, loadOffer, params.step]);

  useEffect(() => {
    load(true);
  }, [load]);

  const after = (k: any) => setData((prev: any) => ({ ...(prev || {}), kyc: k }));

  /* ---------- 1. PAN ---------- */
  const verifyPan = async () => {
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return notify('Please check', 'PAN must look like ABCDE1234F');
    setBusy('pan');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/verify-pan`, { pan_number: pan });
      after(res.data?.kyc);
      setStep('aadhaar');
    } catch (error) {
      notify('PAN not verified', errorText(error, 'Could not verify your PAN. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  /* ---------- 2. Aadhaar (DigiLocker) ---------- */
  const finishAadhaar = useCallback(async (silent = false) => {
    setBusy('aadhaar');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/digilocker/complete`);
      after(res.data?.kyc);
      setDigilockerOpen(false);
      setStep('selfie');
    } catch (error) {
      if (!silent) notify('Aadhaar not verified yet', errorText(error, 'Please finish DigiLocker and try again.'));
    } finally {
      setBusy(null);
    }
  }, [employeeId]);

  const startAadhaar = async () => {
    const webTab = Platform.OS === 'web' ? window.open('', '_blank') : null; // avoid pop-up blockers
    setBusy('aadhaar');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/digilocker/start`);
      const url = String(res.data?.url || '');
      if (!url) throw new Error('No link');
      setDigilockerOpen(true);
      if (webTab) webTab.location.href = url;
      else {
        allowSystemScreen(10 * 60 * 1000);
        await Linking.openURL(url);
      }
    } catch (error) {
      webTab?.close();
      notify('Could not open DigiLocker', errorText(error, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!digilockerOpen) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') finishAadhaar(true);
    });
    return () => sub.remove();
  }, [digilockerOpen, finishAadhaar]);

  /* ---------- 3. Selfie ---------- */
  const takeSelfie = async () => {
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return notify('Camera needed', 'Please allow the camera to take your selfie.');
        allowSystemScreen(3 * 60 * 1000);
      }
      const shot = await ImagePicker.launchCameraAsync({
        cameraType: ImagePicker.CameraType.front,
        quality: 0.6,
        base64: true,
        allowsEditing: false,
      });
      if (shot.canceled || !shot.assets?.length) return;
      const asset: any = shot.assets[0];
      const base64 = asset.base64 || (await readFileBase64(asset.uri));
      setBusy('selfie');
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/selfie`, { file_base64: base64, mime_type: 'image/jpeg' });
      after(res.data?.kyc);
      setStep('cibil');
    } catch (error) {
      notify('Selfie not matched', errorText(error, 'Please try again in good light, facing the camera.'));
    } finally {
      setBusy(null);
    }
  };

  /* ---------- 4. CIBIL ---------- */
  const isMapped = Boolean(data?.is_mapped);
  const checkCibil = async () => {
    const value = Number(salary.replace(/[^\d.]/g, '') || 0);
    if (!isMapped && value <= 0) return notify('Monthly salary', 'Please enter your monthly take-home salary.');
    if (!consentReport || !consentTerms) return notify('Consent needed', 'Please tick both boxes to continue.');
    setBusy('cibil');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/eligibility/${employeeId}/check`, {
        monthly_salary: value,
        company_name: company,
        consent_credit_report: consentReport,
        consent_terms: consentTerms,
      });
      setCreditResult(res.data);
      await load();
      if (res.data?.passed) {
        await loadOffer();
        setStep('offer');
      }
    } catch (error) {
      notify('Could not check', errorText(error, 'Please try again in a moment.'));
    } finally {
      setBusy(null);
    }
  };

  /* ---------- 5. Offer + bank ---------- */
  const verifyBank = async () => {
    setBusy('bank');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/verify-bank`, {
        bank_account_number: bankAcct,
        bank_ifsc: bankIfsc.toUpperCase(),
      });
      after(res.data?.kyc);
    } catch (error) {
      notify('Bank account not verified', errorText(error, 'Could not verify the bank account. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const uploadPassbook = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.length) return;
      const asset: any = picked.assets[0];
      if (Number(asset.size || 0) > MAX_BYTES) return notify('File too large', 'Please choose a photo or PDF up to 2 MB.');
      setBusy('passbook');
      const base64 = await readFileBase64(asset.uri);
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/document`, {
        doc_type: 'bank',
        file_base64: base64,
        file_name: asset.name || 'bank.jpg',
        mime_type: asset.mimeType || 'image/jpeg',
      });
      after(res.data?.kyc);
    } catch (error) {
      notify('Upload failed', errorText(error, 'Could not upload the file. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  /* ---------- UI ---------- */
  const completed = STEPS.filter((st) => done[st.key]).length;
  const progress = step === 'intro' ? 0 : (completed / STEPS.length) * 100;
  const bankVerified = Boolean(kyc.bank_verified) && !bankMissing.some((m) => m.startsWith('Bank account'));
  const passbookDone = Boolean(kyc.has_bank_doc) && !bankMissing.some((m) => m.startsWith('Bank passbook'));
  const last = data?.eligibility?.last_check || {};
  const result = creditResult || (data?.eligibility?.done && !data?.eligibility?.expired
    ? { passed: data.eligibility.passed, reasons: data.eligibility.reasons || [], credit_score: data.eligibility.credit_score }
    : null);

  const open = (key: StepKey) => {
    if (!canOpen(key)) {
      notify('One step at a time', `Please finish ${STEPS.find((st) => !done[st.key])?.label} first.`);
      return;
    }
    setStep(key);
  };

  return (
    <MobileSafeScreen style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={s.header}>
        <Pressable onPress={() => (step === 'intro' ? router.back() : setStep('intro'))} style={s.back} hitSlop={10} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </Pressable>
        <Text style={s.headerTitle}>🪪 Advance Pay KYC</Text>
        <View style={{ width: 40 }} />
      </View>
      <View style={s.progressTrack}><View style={[s.progressFill, { width: `${progress}%` }]} /></View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.teal700} /></View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            {step !== 'intro' ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.stepRow}>
                {STEPS.map((st, i) => {
                  const active = step === st.key;
                  const ok = done[st.key];
                  return (
                    <Pressable key={st.key} onPress={() => open(st.key)} style={[s.stepChip, active && s.stepChipActive, ok && !active && s.stepChipDone]}>
                      <Ionicons name={ok ? 'checkmark-circle' : (st.icon as any)} size={15} color={active ? '#fff' : ok ? C.mint : C.inkDim} />
                      <Text style={[s.stepChipText, active && { color: '#fff' }]}>{i + 1} · {st.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {step === 'intro' ? (
              <>
                <View style={s.heroCard}>
                  <Text style={s.heroEmoji}>💸</Text>
                  <Text style={s.heroTitle}>Need cash before payday?</Text>
                  <Text style={s.heroText}>
                    Check your advance salary eligibility in about 3 minutes. Verify once, then it's quick every time.
                  </Text>
                  <View style={s.chipWrap}>
                    {[['🪪', 'PAN'], ['🆔', 'Aadhaar'], ['🤳', 'Selfie'], ['📊', 'CIBIL'], ['🎉', 'Offer']].map(([e, t], i) => (
                      <View key={t} style={[s.chip, done[STEPS[i].key] && { backgroundColor: C.mintLight }]}>
                        <Text style={s.chipText}>{done[STEPS[i].key] ? '✓' : e} {t}</Text>
                      </View>
                    ))}
                  </View>
                  {kyc.valid_until && done.selfie ? (
                    <Text style={s.note}>Your verification is valid till {shortDate(kyc.valid_until)}.</Text>
                  ) : (kyc.expired_items || []).length ? (
                    <Text style={[s.note, { color: C.gold }]}>It's been over {data?.rules?.credit_check_valid_days || 45} days. Please verify again.</Text>
                  ) : null}
                </View>
                <Pressable style={s.primary} onPress={() => setStep(firstOpen)}>
                  <Text style={s.primaryText}>{completed ? 'Continue →' : "Let's go →"}</Text>
                </Pressable>
              </>
            ) : null}

            {step === 'pan' ? (
              <StepCard icon="🪪" title="Verify your PAN" text="We check your PAN with the Income Tax records. The name must match your account name.">
                {done.pan ? (
                  <Done title={`PAN ${kyc.pan_number} verified`} sub={kyc.pan_name ? `Name: ${kyc.pan_name}` : undefined} />
                ) : (
                  <Field label="PAN number" value={pan} onChangeText={(v) => setPan(v.toUpperCase())} placeholder="ABCDE1234F" autoCapitalize="characters" maxLength={10} />
                )}
                <Action label={done.pan ? 'Next: Aadhaar →' : 'Verify PAN'} busy={busy === 'pan'} disabled={Boolean(busy)} onPress={done.pan ? () => setStep('aadhaar') : verifyPan} />
              </StepCard>
            ) : null}

            {step === 'aadhaar' ? (
              <StepCard icon="🆔" title="Verify your Aadhaar" text="We'll open DigiLocker. Enter your Aadhaar number and the OTP, allow access, then come back. The name must match your PAN.">
                {done.aadhaar ? (
                  <>
                    <Done title={`Aadhaar ${kyc.aadhaar_masked || ''} verified`} sub={kyc.aadhaar_name ? `Name: ${kyc.aadhaar_name}` : undefined} />
                    <Action label="Next: Selfie →" busy={false} disabled={false} onPress={() => setStep('selfie')} />
                  </>
                ) : (
                  <>
                    <Action label="Verify with DigiLocker" busy={busy === 'aadhaar' && !digilockerOpen} disabled={Boolean(busy)} onPress={startAadhaar} />
                    {digilockerOpen ? (
                      <Action label="I've finished in DigiLocker" busy={busy === 'aadhaar'} disabled={Boolean(busy)} onPress={() => finishAadhaar(false)} light />
                    ) : null}
                  </>
                )}
                <Text style={s.note}>For your privacy we keep only your name and the last 4 digits of Aadhaar.</Text>
              </StepCard>
            ) : null}

            {step === 'selfie' ? (
              <StepCard icon="🤳" title="Take a selfie" text="We match your live selfie with your Aadhaar photo, so we know it's really you. Face the camera in good light, without a cap or sunglasses.">
                {done.selfie ? (
                  <>
                    <Done title="Face matched with Aadhaar" sub={kyc.face_match_confidence ? `Match: ${kyc.face_match_confidence}` : undefined} />
                    <Action label="Next: Check eligibility →" busy={false} disabled={false} onPress={() => setStep('cibil')} />
                  </>
                ) : (
                  <Action label="Open camera" busy={busy === 'selfie'} disabled={Boolean(busy)} onPress={takeSelfie} />
                )}
              </StepCard>
            ) : null}

            {step === 'cibil' ? (
              <StepCard icon="📊" title="Check your eligibility" text="We check the credit report of the verified person below. It's a soft check and does not lower your score.">
                <View style={s.infoBox}>
                  <Text style={s.infoText}>Name: <Text style={s.infoStrong}>{kyc.pan_name || '-'}</Text></Text>
                  <Text style={s.infoText}>PAN: <Text style={s.infoStrong}>{kyc.pan_number || '-'}</Text></Text>
                  <Text style={s.infoText}>Mobile: <Text style={s.infoStrong}>{data?.mobile_masked || '-'}</Text></Text>
                </View>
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
                {result ? (
                  <View style={[s.result, { backgroundColor: result.passed ? C.mintLight : C.dangerLight }]}>
                    <Ionicons name={result.passed ? 'checkmark-circle' : 'close-circle'} size={24} color={result.passed ? C.mint : C.danger} />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.resultTitle, { color: result.passed ? C.teal900 : C.danger }]}>{result.passed ? "You're eligible" : 'Not eligible right now'}</Text>
                      {result.credit_score != null ? <Text style={s.infoText}>Credit score: {result.credit_score}</Text> : null}
                      {(result.reasons || []).map((r: string) => <Text key={r} style={s.infoText}>• {r}</Text>)}
                    </View>
                  </View>
                ) : null}
                <Action
                  label={done.cibil ? 'Next: See my offer →' : result ? 'Check again' : 'Check my eligibility'}
                  busy={busy === 'cibil'}
                  disabled={Boolean(busy) || (!done.cibil && (!consentReport || !consentTerms))}
                  onPress={done.cibil ? () => { loadOffer(); setStep('offer'); } : checkCibil}
                />
                {last.valid_until && done.cibil ? <Text style={s.note}>Eligible till {shortDate(last.valid_until)}.</Text> : null}
              </StepCard>
            ) : null}

            {step === 'offer' ? (
              <StepCard icon="🎉" title="Your offer" text="Add the bank account where you want the money. It must be in your name.">
                <View style={s.offerBox}>
                  <Text style={s.offerLabel}>You can get up to</Text>
                  <Text style={s.offerAmount}>{offer?.eligible ? rupees(offer.max_advance_amount) : '—'}</Text>
                  {!offer?.eligible && offer?.reason ? <Text style={s.infoText}>{offer.reason}</Text> : null}
                </View>
                {bankVerified ? (
                  <Done title={`A/c ${kyc.bank_account_masked || ''} verified`} sub={`In the name of ${kyc.bank_holder_name || ''}${kyc.bank_name ? ` · ${kyc.bank_name}` : ''}`} />
                ) : (
                  <>
                    <Field label="Bank account number" value={bankAcct} onChangeText={(v) => setBankAcct(v.replace(/\D/g, ''))} placeholder="9 to 18 digits" keyboardType="number-pad" maxLength={18} />
                    <Field label="IFSC" value={bankIfsc} onChangeText={(v) => setBankIfsc(v.toUpperCase())} placeholder="SBIN0001234" autoCapitalize="characters" maxLength={11} />
                    <Action label="Verify bank account" busy={busy === 'bank'} disabled={Boolean(busy)} onPress={verifyBank} />
                  </>
                )}
                <View style={s.docRow}>
                  <Ionicons name={passbookDone ? 'checkmark-circle' : 'document-attach-outline'} size={22} color={passbookDone ? C.mint : C.teal700} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.docTitle}>Passbook or cancelled cheque</Text>
                    <Text style={s.note}>{passbookDone ? kyc.bank_doc_name || 'Uploaded' : 'Photo or PDF, up to 2 MB'}</Text>
                  </View>
                  <Pressable style={s.docBtn} onPress={uploadPassbook} disabled={Boolean(busy)}>
                    {busy === 'passbook' ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.docBtnText}>{passbookDone ? 'Replace' : 'Upload'}</Text>}
                  </Pressable>
                </View>
                <Action
                  label="Apply for early salary →"
                  busy={false}
                  disabled={!(bankVerified && passbookDone && offer?.eligible)}
                  onPress={() => router.replace('/early-salary-request')}
                />
              </StepCard>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </MobileSafeScreen>
  );
}

function StepCard({ icon, title, text, children }: { icon: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <View style={s.card}>
      <Text style={s.cardEmoji}>{icon}</Text>
      <Text style={s.cardTitle}>{title}</Text>
      <Text style={s.cardText}>{text}</Text>
      <View style={{ marginTop: 8 }}>{children}</View>
    </View>
  );
}

function Done({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={s.doneRow}>
      <Ionicons name="checkmark-circle" size={22} color={C.mint} />
      <View style={{ flex: 1 }}>
        <Text style={s.doneTitle}>{title}</Text>
        {sub ? <Text style={s.note}>{sub}</Text> : null}
      </View>
    </View>
  );
}

function Action({ label, busy, disabled, onPress, light }: { label: string; busy: boolean; disabled: boolean; onPress: () => void; light?: boolean }) {
  return (
    <Pressable style={[s.action, light && s.actionLight, disabled && !busy && { opacity: 0.5 }]} onPress={onPress} disabled={disabled}>
      {busy ? <ActivityIndicator color={light ? C.teal700 : '#fff'} /> : <Text style={[s.actionText, light && { color: C.teal700 }]}>{label}</Text>}
    </Pressable>
  );
}

function Check({ checked, onPress, text }: { checked: boolean; onPress: () => void; text: string }) {
  return (
    <Pressable style={s.checkRow} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View style={[s.box, checked && s.boxOn]}>{checked ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}</View>
      <Text style={s.checkText}>{text}</Text>
    </Pressable>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: any;
  autoCapitalize?: any;
  maxLength?: number;
}) {
  const { label, ...input } = props;
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput {...input} style={s.input} placeholderTextColor={C.inkFaint} autoCorrect={false} />
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: C.teal900 },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: '#D6E4E0', marginHorizontal: 16 },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: C.green },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 140 },
  stepRow: { gap: 8, paddingBottom: 12 },
  stepChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  stepChipActive: { backgroundColor: C.green, borderColor: C.green },
  stepChipDone: { borderColor: C.mint },
  stepChipText: { fontSize: 12.5, fontWeight: '700', color: C.ink },
  heroCard: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1, borderColor: C.line, padding: 22, alignItems: 'center', marginTop: 8 },
  heroEmoji: { fontSize: 64 },
  heroTitle: { fontSize: 24, fontWeight: '800', color: C.teal900, textAlign: 'center', marginTop: 6 },
  heroText: { fontSize: 14, color: C.inkDim, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  chip: { backgroundColor: C.chip, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { color: C.chipText, fontWeight: '800', fontSize: 13 },
  primary: { marginTop: 18, height: 54, borderRadius: 16, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  card: { backgroundColor: C.card, borderRadius: 22, borderWidth: 1, borderColor: C.line, padding: 18 },
  cardEmoji: { fontSize: 40, textAlign: 'center' },
  cardTitle: { fontSize: 20, fontWeight: '800', color: C.teal900, textAlign: 'center', marginTop: 4 },
  cardText: { fontSize: 13.5, color: C.inkDim, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  field: { marginTop: 12 },
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '700', marginBottom: 4 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 12 : 9, fontSize: 16, color: C.ink, backgroundColor: C.bg, fontWeight: '600' },
  note: { fontSize: 12, color: C.inkFaint, marginTop: 6, lineHeight: 17 },
  action: { marginTop: 14, height: 48, borderRadius: 14, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
  actionLight: { backgroundColor: C.mintLight, marginTop: 8 },
  actionText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  doneTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  infoBox: { backgroundColor: C.bg, borderRadius: 12, padding: 12, marginTop: 6 },
  infoText: { fontSize: 13, color: C.inkDim, marginTop: 2 },
  infoStrong: { color: C.ink, fontWeight: '700' },
  checkRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: C.bg, borderRadius: 12, padding: 12, marginTop: 10 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.teal700, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: C.teal700 },
  checkText: { flex: 1, fontSize: 13, color: C.ink, lineHeight: 19 },
  result: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 14, marginTop: 12, alignItems: 'flex-start' },
  resultTitle: { fontSize: 15, fontWeight: '800' },
  offerBox: { alignItems: 'center', backgroundColor: C.mintLight, borderRadius: 16, padding: 16, marginTop: 6 },
  offerLabel: { fontSize: 13, color: C.inkDim, fontWeight: '600' },
  offerAmount: { fontSize: 32, fontWeight: '900', color: C.teal900, marginTop: 2 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, backgroundColor: C.bg, borderRadius: 12, padding: 12 },
  docTitle: { fontSize: 14, fontWeight: '700', color: C.ink },
  docBtn: { backgroundColor: C.teal700, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  docBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});