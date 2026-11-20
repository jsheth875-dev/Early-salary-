import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';

/**
 * Check eligibility: name, mobile, PAN (and monthly salary) + consent -> the server pulls the
 * credit score from CRIF (through Surepass) and compares it with the admin's rules.
 * Order for the employee: 1. Eligibility  ->  2. KYC  ->  3. Apply for early salary.
 */

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  gold: '#C08A2A',
  goldLight: '#FBEBCC',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  danger: '#D2463D',
  dangerLight: '#FBE3E1',
};

const notify = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const errorText = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail;
  return typeof detail === 'string' ? detail : fallback;
};

const rupees = (n: any) => `Rs. ${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;

export default function EligibilityScreen() {
  const { user } = useAuth();
  const employeeId = (user as any)?.employee_id;
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [info, setInfo] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [consentReport, setConsentReport] = useState(false);
  const [consentTerms, setConsentTerms] = useState(false);
  const [form, setForm] = useState({ first_name: '', last_name: '', mobile: '', pan: '', monthly_salary: '' });
  const set = (key: keyof typeof form) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const load = useCallback(async () => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/eligibility/${employeeId}`, { noCache: true } as any);
      const data = res.data || {};
      setInfo(data);
      const p = data.prefill || {};
      setForm({
        first_name: p.first_name || '',
        last_name: p.last_name || '',
        mobile: String(p.mobile || ''),
        pan: p.pan || '',
        monthly_salary: p.monthly_salary ? String(p.monthly_salary) : '',
      });
      if (data.state?.done && !data.state?.expired) {
        setResult({ passed: data.state.passed, reasons: data.state.reasons || [], credit_score: data.state.credit_score });
      }
    } catch (error) {
      notify('Could not load', errorText(error, 'Please check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    load();
  }, [load]);

  const isMapped = Boolean(info?.is_mapped);
  const salaryOnRecord = Number(info?.salary_on_record || 0);

  const check = async () => {
    if (!employeeId) return;
    const pan = form.pan.trim().toUpperCase();
    if (!form.first_name.trim()) return notify('Please check', 'Enter your first name as on your PAN card.');
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return notify('Please check', 'PAN must look like ABCDE1234F');
    if (form.mobile.replace(/\D/g, '').length < 10) return notify('Please check', 'Enter your 10-digit mobile number.');
    const salary = Number(form.monthly_salary.replace(/[^\d.]/g, '') || 0);
    if (!isMapped && salary <= 0) return notify('Please check', 'Enter your monthly salary (take-home per month).');
    if (!consentReport || !consentTerms) return notify('Consent needed', 'Please tick both boxes to continue.');
    setChecking(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/eligibility/${employeeId}/check`, {
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        mobile: form.mobile,
        pan,
        monthly_salary: salary,
        consent_credit_report: consentReport,
        consent_terms: consentTerms,
      });
      setResult(res.data);
      if (res.data?.last_check) setInfo((prev: any) => ({ ...(prev || {}), last_check: res.data.last_check }));
    } catch (error) {
      notify('Could not check', errorText(error, 'Please try again in a moment.'));
    } finally {
      setChecking(false);
    }
  };

  return (
    <MobileSafeScreen style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back} hitSlop={10} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </Pressable>
        <Text style={s.headerTitle}>Check eligibility</Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.teal700} /></View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <View style={s.steps}>
              {['Eligibility', 'KYC', 'Apply'].map((label, i) => (
                <View key={label} style={s.stepItem}>
                  <View style={[s.stepDot, i === 0 && { backgroundColor: C.teal700 }]}>
                    <Text style={[s.stepNum, i === 0 && { color: '#fff' }]}>{i + 1}</Text>
                  </View>
                  <Text style={[s.stepLabel, i === 0 && { color: C.teal900 }]}>{label}</Text>
                </View>
              ))}
            </View>

            {result ? (
              <View style={[s.result, { backgroundColor: result.passed ? C.mintLight : C.dangerLight }]}>
                <Ionicons name={result.passed ? 'checkmark-circle' : 'close-circle'} size={28} color={result.passed ? C.mint : C.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={[s.resultTitle, { color: result.passed ? C.teal900 : C.danger }]}>
                    {result.passed ? "You're eligible" : 'Not eligible right now'}
                  </Text>
                  {result.credit_score != null ? <Text style={s.resultText}>Credit score: {result.credit_score}</Text> : null}
                  {(result.reasons || []).map((r: string) => <Text key={r} style={s.resultText}>• {r}</Text>)}
                </View>
              </View>
            ) : null}

            {result?.passed ? (
              <Pressable style={s.primary} onPress={() => router.replace(info?.kyc_complete ? '/early-salary-request' : '/kyc')}>
                <Text style={s.primaryText}>{info?.kyc_complete ? 'Apply for early salary' : 'Continue to KYC'}</Text>
              </Pressable>
            ) : null}

            <Text style={s.section}>Your details (exactly as on PAN)</Text>
            <View style={s.card}>
              <Field label="First name" value={form.first_name} onChangeText={set('first_name')} placeholder="Rahul" />
              <Field label="Last name" value={form.last_name} onChangeText={set('last_name')} placeholder="Sharma" />
              <Field label="Mobile number" value={form.mobile} onChangeText={set('mobile')} placeholder="10-digit mobile" keyboardType="phone-pad" maxLength={13} />
              <Field label="PAN" value={form.pan} onChangeText={(v) => set('pan')(v.toUpperCase())} placeholder="ABCDE1234F" autoCapitalize="characters" maxLength={10} />
              <Field
                label={isMapped ? 'Monthly salary (optional)' : 'Monthly salary'}
                value={form.monthly_salary}
                onChangeText={set('monthly_salary')}
                placeholder="Take-home per month, e.g. 35000"
                keyboardType="number-pad"
                maxLength={9}
                last
              />
            </View>
            <Text style={s.note}>
              {isMapped
                ? salaryOnRecord > 0
                  ? `Your employer has your salary as ${rupees(salaryOnRecord)}; that is what we use.`
                  : 'Your employer has not added your salary yet. What you enter here is used, and your employer can confirm or change it.'
                : 'Needed because you are not linked to an employer.'}
              {info?.rules?.min_monthly_salary > 0 ? ` Minimum salary: ${rupees(info.rules.min_monthly_salary)}.` : ''}
            </Text>

            <Text style={s.note}>Your PAN, Aadhaar and bank account must all be in this same name; KYC checks this.</Text>

            <Text style={s.section}>Consent</Text>
            <Check
              checked={consentReport}
              onPress={() => setConsentReport((v) => !v)}
              text={info?.consent_text || 'I authorise Advance Pay to check my credit report with a credit information company, to assess my eligibility for an early salary advance.'}
            />
            <Check
              checked={consentTerms}
              onPress={() => setConsentTerms((v) => !v)}
              text="I confirm these details are mine and correct, and I agree to the Terms and Privacy Policy."
            />

            <Pressable style={[s.primary, (checking || !consentReport || !consentTerms) && { opacity: 0.55 }]} onPress={check} disabled={checking}>
              {checking ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{result ? 'Check again' : 'Check my eligibility'}</Text>}
            </Pressable>
            <Text style={s.note}>
              This is a soft check and does not lower your credit score. You can check any time; a passed result is valid for {info?.rules?.credit_check_valid_days || 45} days, then you need to check again and renew your KYC.
              {info?.last_check?.valid_until && !info?.last_check?.expired ? ` Current result valid till ${new Date(info.last_check.valid_until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}.` : ''}
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </MobileSafeScreen>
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
  last?: boolean;
}) {
  const { label, last, ...input } = props;
  return (
    <View style={[s.field, !last && s.fieldLine]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput {...input} style={s.input} placeholderTextColor={C.inkFaint} autoCorrect={false} />
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line,
  },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '800', color: C.teal900 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 140 },
  steps: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 12, marginBottom: 14 },
  stepItem: { alignItems: 'center', flex: 1, gap: 4 },
  stepDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  stepNum: { fontSize: 13, fontWeight: '800', color: C.teal700 },
  stepLabel: { fontSize: 12, fontWeight: '700', color: C.inkFaint },
  result: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 16, alignItems: 'flex-start' },
  resultTitle: { fontSize: 16, fontWeight: '800' },
  resultText: { fontSize: 13, color: C.inkDim, marginTop: 3, lineHeight: 18 },
  section: { fontSize: 12, fontWeight: '800', color: C.inkDim, letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 22, marginBottom: 8, marginLeft: 4 },
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14 },
  field: { paddingVertical: 10 },
  fieldLine: { borderBottomWidth: 1, borderBottomColor: C.line },
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600' },
  input: { fontSize: 16, color: C.ink, paddingVertical: Platform.OS === 'ios' ? 6 : 2, fontWeight: '600' },
  note: { fontSize: 12, color: C.inkFaint, marginTop: 8, marginLeft: 4, lineHeight: 17 },
  checkRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12, marginBottom: 8 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.teal700, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: C.teal700 },
  checkText: { flex: 1, fontSize: 13, color: C.ink, lineHeight: 19 },
  primary: { marginTop: 18, height: 50, borderRadius: 14, backgroundColor: C.teal700, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});