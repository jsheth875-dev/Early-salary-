import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { router } from 'expo-router';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { readFileBase64 } from '../lib/readFileBase64';
import { allowSystemScreen } from '../components/SecurityGate';

/**
 * Menu -> KYC. Opens only after the employee has passed "Check eligibility".
 * PAN is checked through the PAN API, Aadhaar through DigiLocker (only the name and the
 * last 4 digits are kept). Bank details are typed in and a passbook / cancelled cheque
 * photo is uploaded. KYC becomes "verified" by itself once all of this is done.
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

const MAX_BYTES = 2 * 1024 * 1024;

const notify = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const errorText = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail;
  return typeof detail === 'string' ? detail : fallback;
};

export default function KycScreen() {
  const { user } = useAuth();
  const employeeId = (user as any)?.employee_id;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<'pan' | 'aadhaar' | 'bank' | 'bankverify' | null>(null);
  const [kyc, setKyc] = useState<any>(null);
  const [isMapped, setIsMapped] = useState(false);
  const [eligible, setEligible] = useState(true);
  const [digilockerOpen, setDigilockerOpen] = useState(false);
  const askedRef = useRef(false);
  const [pan, setPan] = useState('');
  const [form, setForm] = useState({
    phone: '',
    company_name: '',
    bank_holder_name: '',
    bank_account_number: '',
    bank_ifsc: '',
    bank_name: '',
  });
  const set = (key: keyof typeof form) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const askForEligibility = useCallback((reason?: string) => {
    const message = reason || 'Please check your eligibility first. KYC opens after you pass it.';
    if (Platform.OS === 'web') {
      if (window.confirm(`Check your eligibility\n${message}`)) router.replace('/eligibility');
      return;
    }
    Alert.alert('Check your eligibility', message, [
      { text: 'Later', style: 'cancel' },
      { text: 'Check now', onPress: () => router.replace('/eligibility') },
    ]);
  }, []);

  const load = useCallback(async () => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/kyc/${employeeId}`, { noCache: true } as any);
      const k = res.data?.kyc || {};
      const p = res.data?.prefill || {};
      setKyc(k);
      setIsMapped(Boolean(p.is_mapped));
      setPan(k.pan_number || '');
      const passed = res.data?.eligibility_passed !== false;
      setEligible(passed);
      if (!passed && !k.verified && !askedRef.current) {
        askedRef.current = true;
        askForEligibility(res.data?.eligibility_reason);
      }
      setForm((prev) => ({
        ...prev,
        phone: k.phone || p.phone || '',
        company_name: k.company_name || p.company_name || '',
        bank_holder_name: k.bank_holder_name || p.bank_holder_name || '',
        bank_account_number: k.bank_account_number || p.bank_account_number || '',
        bank_ifsc: k.bank_ifsc || p.bank_ifsc || '',
        bank_name: k.bank_name || p.bank_name || '',
      }));
    } catch (error) {
      notify('Could not load KYC', errorText(error, 'Please check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, askForEligibility]);

  useEffect(() => {
    load();
  }, [load]);

  const guard = () => {
    if (!eligible) {
      askForEligibility();
      return false;
    }
    return true;
  };

  const verifyPan = async () => {
    if (!employeeId || !guard()) return;
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      notify('Please check', 'PAN must look like ABCDE1234F');
      return;
    }
    setBusy('pan');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/verify-pan`, { pan_number: pan });
      setKyc(res.data?.kyc);
    } catch (error) {
      notify('PAN not verified', errorText(error, 'Could not verify your PAN. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const finishAadhaar = useCallback(async (silent = false) => {
    if (!employeeId) return;
    setBusy('aadhaar');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/digilocker/complete`);
      setKyc(res.data?.kyc);
      setDigilockerOpen(false);
    } catch (error) {
      if (!silent) notify('Aadhaar not verified yet', errorText(error, 'Please finish DigiLocker and try again.'));
    } finally {
      setBusy(null);
    }
  }, [employeeId]);

  const startAadhaar = async () => {
    if (!employeeId || !guard()) return;
    // On the web the tab must be opened straight away, or the browser blocks it as a pop-up.
    const webTab = Platform.OS === 'web' ? window.open('', '_blank') : null;
    setBusy('aadhaar');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/digilocker/start`);
      const url = String(res.data?.url || '');
      if (!url) throw new Error('No link');
      setDigilockerOpen(true);
      if (webTab) webTab.location.href = url;
      else {
        allowSystemScreen(10 * 60 * 1000); // don't lock the app while DigiLocker is open
        await Linking.openURL(url);
      }
    } catch (error) {
      webTab?.close();
      notify('Could not open DigiLocker', errorText(error, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  // Coming back to the app from DigiLocker: check quietly whether it is done.
  useEffect(() => {
    if (!digilockerOpen) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') finishAadhaar(true);
    });
    return () => sub.remove();
  }, [digilockerOpen, finishAadhaar]);

  // The bank tells us whose account this is; it must be the same person as on the PAN.
  const verifyBank = async () => {
    if (!employeeId || !guard()) return;
    if (!kyc?.pan_verified) {
      notify('Verify PAN first', 'Please verify your PAN, then your bank account.');
      return;
    }
    setBusy('bankverify');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/verify-bank`, {
        bank_account_number: form.bank_account_number,
        bank_ifsc: form.bank_ifsc,
      });
      const k = res.data?.kyc || {};
      setKyc(k);
      setForm((prev) => ({ ...prev, bank_holder_name: k.bank_holder_name || prev.bank_holder_name, bank_name: k.bank_name || prev.bank_name }));
    } catch (error) {
      notify('Bank account not verified', errorText(error, 'Could not verify the bank account. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!employeeId) return;
    setSaving(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}`, form);
      setKyc(res.data?.kyc);
      const k = res.data?.kyc || {};
      notify(
        k.complete ? 'KYC complete' : 'Details saved',
        k.complete ? 'Your KYC is verified. You can now apply for early salary.' : `Still needed: ${(k.missing || []).join(', ')}`,
      );
    } catch (error) {
      notify('Please check', errorText(error, 'Could not save your details.'));
    } finally {
      setSaving(false);
    }
  };

  const uploadBank = async () => {
    if (!employeeId) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.length) return;
      const asset: any = picked.assets[0];
      if (Number(asset.size || 0) > MAX_BYTES) {
        notify('File too large', 'Please choose a photo or PDF up to 2 MB.');
        return;
      }
      setBusy('bank');
      const base64 = await readFileBase64(asset.uri);
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/document`, {
        doc_type: 'bank',
        file_base64: base64,
        file_name: asset.name || 'bank.jpg',
        mime_type: asset.mimeType || 'image/jpeg',
      });
      setKyc(res.data?.kyc);
    } catch (error) {
      notify('Upload failed', errorText(error, 'Could not upload the file. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  // Each item has to be redone every N days (admin setting, default 45).
  const missingList: string[] = Array.isArray(kyc?.missing) ? kyc.missing : [];
  const expired = (word: string) => missingList.some((m) => m.startsWith(word) && m.includes('expired'));
  const panDone = Boolean(kyc?.pan_verified) && !expired('PAN');
  const aadhaarDone = Boolean(kyc?.aadhaar_verified) && !expired('Aadhaar');
  const bankDone = Boolean(kyc?.has_bank_doc) && !expired('Bank passbook');
  const bankVerified = Boolean(kyc?.bank_verified) && !expired('Bank account');
  const recheckDays = Number(kyc?.recheck_days || 45);
  const verified = kyc?.status === 'verified';
  const banner = verified
    ? { icon: 'shield-checkmark', color: C.mint, bg: C.mintLight, title: 'KYC verified', text: `Your PAN, Aadhaar and bank details are verified${kyc?.valid_until ? ` till ${new Date(kyc.valid_until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}.` }
    : !eligible
      ? { icon: 'speedometer-outline', color: C.gold, bg: C.goldLight, title: 'Check your eligibility first', text: 'KYC opens after you pass the eligibility check.' }
      : (kyc?.expired_items || []).length
        ? { icon: 'refresh-circle-outline', color: C.gold, bg: C.goldLight, title: 'Time to renew your KYC', text: `KYC has to be redone every ${Number(kyc?.recheck_days || 45)} days. Please verify the items below again.` }
        : { icon: 'document-text-outline', color: C.teal700, bg: C.mintLight, title: 'Complete your KYC', text: `Needed before you can apply for early salary.${kyc?.missing?.length ? ` ${kyc.missing.length} item(s) left.` : ''}` };


  return (
    <MobileSafeScreen style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back} hitSlop={10} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </Pressable>
        <Text style={s.headerTitle}>KYC</Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.teal700} /></View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <Pressable onPress={!eligible ? () => router.replace('/eligibility') : undefined} style={[s.banner, { backgroundColor: banner.bg }]}>
              <Ionicons name={banner.icon as any} size={22} color={banner.color} />
              <View style={{ flex: 1 }}>
                <Text style={[s.bannerTitle, { color: banner.color }]}>{banner.title}</Text>
                <Text style={s.bannerText}>{banner.text}</Text>
              </View>
            </Pressable>

            <Text style={s.section}>1. PAN</Text>
            <View style={s.card}>
              {panDone ? (
                <DoneRow title={`PAN ${kyc.pan_number} verified`} sub={kyc.pan_name ? `Name: ${kyc.pan_name}` : undefined} />
              ) : (
                <>
                  <Field label="PAN number" value={pan} onChangeText={(v) => setPan(v.toUpperCase())} placeholder="ABCDE1234F" autoCapitalize="characters" maxLength={10} editable={!kyc?.pan_number} last />
                  {kyc?.pan_number ? <Text style={s.cardText}>Same PAN as your eligibility check. To use a different PAN, check eligibility again with it.</Text> : null}
                  <ActionButton label="Verify PAN" busy={busy === 'pan'} disabled={Boolean(busy)} onPress={verifyPan} />
                </>
              )}
            </View>

            <Text style={s.section}>2. Aadhaar</Text>
            <View style={s.card}>
              {aadhaarDone ? (
                <DoneRow title={`Aadhaar ${kyc.aadhaar_masked || ''} verified`} sub={kyc.aadhaar_name ? `Name: ${kyc.aadhaar_name}` : undefined} />
              ) : (
                <>
                  <Text style={s.cardText}>
                    {panDone
                      ? "We'll open DigiLocker. Sign in with your Aadhaar number and the OTP, allow access, then come back here. The name must match your PAN."
                      : 'Verify your PAN first.'}
                  </Text>
                  <ActionButton label="Verify with DigiLocker" busy={busy === 'aadhaar' && !digilockerOpen} disabled={Boolean(busy) || !panDone} onPress={startAadhaar} />
                  {digilockerOpen ? (
                    <ActionButton label="I've finished in DigiLocker" busy={busy === 'aadhaar'} disabled={Boolean(busy)} onPress={() => finishAadhaar(false)} light />
                  ) : null}
                </>
              )}
            </View>
            <Text style={s.note}>For your privacy only your name and the last 4 digits of Aadhaar are stored.</Text>

            <Text style={s.section}>3. Contact and work</Text>
            <View style={s.card}>
              <Field label="Mobile number (same as eligibility check)" value={form.phone} onChangeText={set('phone')} placeholder="10-digit mobile" keyboardType="phone-pad" maxLength={13} editable={!kyc?.phone} />
              <Field
                label={isMapped ? 'Company (from your employer)' : 'Company or business name'}
                value={form.company_name}
                onChangeText={set('company_name')}
                placeholder="Where you work"
                editable={!isMapped || !form.company_name}
                last
              />
            </View>

            <Text style={s.section}>4. Bank account</Text>
            <View style={s.card}>
              {bankVerified ? (
                <DoneRow
                  title={`A/c ${kyc?.bank_account_masked || ''} verified`}
                  sub={`In the name of ${kyc?.bank_holder_name || ''}${kyc?.bank_name ? ` · ${kyc.bank_name}` : ''} · ${kyc?.bank_ifsc || ''}`}
                />
              ) : (
                <>
                  <Field label="Account number" value={form.bank_account_number} onChangeText={set('bank_account_number')} placeholder="9 to 18 digits" keyboardType="number-pad" maxLength={18} />
                  <Field label="IFSC" value={form.bank_ifsc} onChangeText={(v) => set('bank_ifsc')(v.toUpperCase())} placeholder="SBIN0001234" autoCapitalize="characters" maxLength={11} last />
                  <Text style={s.cardText}>We check with your bank whose account this is. It must be in your name, as on your PAN.</Text>
                  <ActionButton label="Verify bank account" busy={busy === 'bankverify'} disabled={Boolean(busy) || !panDone} onPress={verifyBank} />
                </>
              )}
            </View>

            <Pressable style={[s.primary, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>Save contact details</Text>}
            </Pressable>

            <View style={[s.docRow, { marginTop: 14 }]}>
              <View style={[s.docIcon, bankDone && { backgroundColor: C.mintLight }]}>
                <Ionicons name={bankDone ? 'checkmark-circle' : 'business-outline'} size={22} color={bankDone ? C.mint : C.teal700} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.docTitle}>Bank proof</Text>
                <Text style={s.docHint} numberOfLines={2}>{bankDone ? (kyc?.bank_doc_name || 'Uploaded') : 'Passbook first page or a cancelled cheque'}</Text>
              </View>
              <Pressable style={[s.docBtn, bankDone && s.docBtnDone]} onPress={uploadBank} disabled={Boolean(busy)}>
                {busy === 'bank' ? <ActivityIndicator color={bankDone ? C.teal700 : '#fff'} size="small" /> : <Text style={[s.docBtnText, bankDone && { color: C.teal700 }]}>{bankDone ? 'Replace' : 'Upload'}</Text>}
              </Pressable>
            </View>
            <Text style={s.note}>Photo or PDF, up to 2 MB. If you change the account number, please upload a new proof.</Text>
            <Text style={s.note}>For your safety, eligibility and KYC are renewed every {recheckDays} days.</Text>
            {verified ? (
              <Pressable style={s.primary} onPress={() => router.replace('/early-salary-request')}>
                <Text style={s.primaryText}>Apply for early salary</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </MobileSafeScreen>
  );
}

function DoneRow({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={s.doneRow}>
      <Ionicons name="checkmark-circle" size={22} color={C.mint} />
      <View style={{ flex: 1 }}>
        <Text style={s.doneTitle}>{title}</Text>
        {sub ? <Text style={s.docHint}>{sub}</Text> : null}
      </View>
    </View>
  );
}

function ActionButton({ label, busy, disabled, onPress, light }: { label: string; busy: boolean; disabled: boolean; onPress: () => void; light?: boolean }) {
  return (
    <Pressable style={[s.action, light && s.actionLight, disabled && !busy && { opacity: 0.6 }]} onPress={onPress} disabled={disabled}>
      {busy ? <ActivityIndicator color={light ? C.teal700 : '#fff'} /> : <Text style={[s.actionText, light && { color: C.teal700 }]}>{label}</Text>}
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
  editable?: boolean;
  last?: boolean;
}) {
  const { label, last, editable = true, ...input } = props;
  return (
    <View style={[s.field, !last && s.fieldLine]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        {...input}
        editable={editable}
        style={[s.input, !editable && { color: C.inkDim }]}
        placeholderTextColor={C.inkFaint}
        autoCorrect={false}
      />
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
  banner: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 16, alignItems: 'flex-start' },
  bannerTitle: { fontSize: 15, fontWeight: '800' },
  bannerText: { fontSize: 13, color: C.inkDim, marginTop: 3, lineHeight: 18 },
  section: { fontSize: 12, fontWeight: '800', color: C.inkDim, letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 22, marginBottom: 8, marginLeft: 4 },
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14 },
  field: { paddingVertical: 10 },
  fieldLine: { borderBottomWidth: 1, borderBottomColor: C.line },
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600' },
  input: { fontSize: 16, color: C.ink, paddingVertical: Platform.OS === 'ios' ? 6 : 2, fontWeight: '600' },
  note: { fontSize: 12, color: C.inkFaint, marginTop: 8, marginLeft: 4, lineHeight: 17 },
  primary: { marginTop: 18, height: 50, borderRadius: 14, backgroundColor: C.teal700, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  docRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16,
    borderWidth: 1, borderColor: C.line, padding: 12, marginBottom: 10,
  },
  docIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  docTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  docHint: { fontSize: 12, color: C.inkDim, marginTop: 2 },
  docBtn: { minWidth: 82, height: 36, paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.teal700, alignItems: 'center', justifyContent: 'center' },
  docBtnDone: { backgroundColor: C.mintLight },
  docBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  cardText: { fontSize: 13, color: C.inkDim, lineHeight: 19, paddingTop: 12 },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14 },
  doneTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  action: { marginVertical: 12, height: 44, borderRadius: 12, backgroundColor: C.teal700, alignItems: 'center', justifyContent: 'center' },
  actionLight: { marginTop: 0, backgroundColor: C.mintLight },
  actionText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});