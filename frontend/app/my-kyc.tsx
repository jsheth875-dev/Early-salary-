import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import axios from 'axios';
import MobileSafeScreen from '../components/MobileSafeScreen';
import BankDetailsCard from '../components/BankDetailsCard';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { Action, C, StepCard, errorText, notify, s, shortDate } from '../components/KycUi';
import { appConfirm } from '../lib/appDialog';
import LendingPartner from '../components/LendingPartner';

/**
 * Menu > My KYC: the employee's saved KYC.
 * They can delete their selfie / passbook photo and take them again, verify Aadhaar again,
 * and remove or change the bank account (it must be in their own name).
 * The identity can't be changed: the PAN stays locked (only Advance Pay support can change it).
 */

const confirm = (title: string, message: string, onYes: () => void) => {
  if (Platform.OS === 'web') {
    appConfirm(title, message, 'Delete', 'Cancel', true).then((ok) => { if (ok) onYes(); });
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onYes },
  ]);
};

export default function MyKycScreen() {
  const { user } = useAuth();
  const employeeId = (user as any)?.employee_id;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [passbook, setPassbook] = useState<{ mime: string; b64: string } | null>(null);
  const [editBank, setEditBank] = useState(false);

  const loadPhotos = useCallback(async (k: any) => {
    if (!employeeId) return;
    setSelfie(null);
    setPassbook(null);
    if (k?.has_selfie_doc) {
      axios.get(`${BACKEND_URL}/api/kyc/${employeeId}/document/selfie`, { noCache: true } as any)
        .then((res) => setSelfie(res.data?.file_base64 || null)).catch(() => setSelfie(null));
    }
    if (k?.has_bank_doc) {
      axios.get(`${BACKEND_URL}/api/kyc/${employeeId}/document/bank`, { noCache: true } as any)
        .then((res) => setPassbook(res.data?.file_base64 ? { mime: res.data.mime_type || 'image/jpeg', b64: res.data.file_base64 } : null))
        .catch(() => setPassbook(null));
    }
  }, [employeeId]);

  const load = useCallback(async () => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/kyc/${employeeId}`, { noCache: true } as any);
      setData(res.data || {});
      loadPhotos(res.data?.kyc);
    } catch (error) {
      notify('Could not load', errorText(error, 'Please check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, loadPhotos]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const kyc = data?.kyc || {};
  const elig = data?.eligibility || {};
  const last = elig.last_check || {};

  const deleteAll = () => {
    confirm(
      'Delete my KYC?',
      'Your Aadhaar, selfie, bank details and eligibility result will be deleted. You can do KYC again any time. Your PAN stays linked to this account.',
      async () => {
        setBusy('all');
        try {
          const res = await axios.delete(`${BACKEND_URL}/api/kyc/${employeeId}`);
          setData((prev: any) => ({ ...(prev || {}), kyc: res.data?.kyc || {}, eligibility: {} }));
          loadPhotos(res.data?.kyc);
          notify('KYC deleted', 'You can complete your KYC again from the dashboard.');
          load();
        } catch (error) {
          notify('Could not delete', errorText(error, 'Please try again.'));
        } finally {
          setBusy(null);
        }
      },
    );
  };

  const remove = (what: 'selfie' | 'bank-photo' | 'bank') => {
    const titles = {
      selfie: ['Delete selfie?', 'Your KYC will be incomplete until you take a new selfie.'],
      'bank-photo': ['Delete passbook photo?', 'You will need to add it again before your next early salary.'],
      bank: ['Remove bank account?', 'The account and passbook photo will be removed. You can add an account (in your own name) when you apply next.'],
    } as const;
    confirm(titles[what][0], titles[what][1], async () => {
      setBusy(what);
      try {
        const url = what === 'selfie'
          ? `${BACKEND_URL}/api/kyc/${employeeId}/photo/selfie`
          : what === 'bank-photo'
            ? `${BACKEND_URL}/api/kyc/${employeeId}/photo/bank`
            : `${BACKEND_URL}/api/kyc/${employeeId}/bank`;
        const res = await axios.delete(url);
        setData((prev: any) => ({ ...(prev || {}), kyc: res.data?.kyc || {} }));
        loadPhotos(res.data?.kyc);
      } catch (error) {
        notify('Could not delete', errorText(error, 'Please try again.'));
      } finally {
        setBusy(null);
      }
    });
  };

  if (editBank && employeeId) {
    return (
      <MobileSafeScreen style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={s.header}>
          <Pressable onPress={() => setEditBank(false)} style={s.back} hitSlop={10} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={C.teal900} />
          </Pressable>
          <Text style={s.headerTitle}>🏦 Bank details</Text>
          <View style={{ width: 40 }} />
        </View>
        <BankDetailsCard employeeId={employeeId} onDone={() => { setEditBank(false); load(); }} />
      </MobileSafeScreen>
    );
  }

  const Row = ({ label, value, ok }: { label: string; value?: string; ok?: boolean }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <Text style={[s.infoText, { flex: 1 }]}>{label}</Text>
      <Text style={[s.infoStrong, { flexShrink: 1, textAlign: 'right' }]}>{value || '—'}</Text>
      {ok !== undefined ? <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle'} size={16} color={ok ? C.mint : C.gold} style={{ marginLeft: 6 }} /> : null}
    </View>
  );

  return (
    <MobileSafeScreen style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back} hitSlop={10} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </Pressable>
        <Text style={s.headerTitle}>🪪 My KYC</Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.teal700} /></View>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <View style={[s.result, { backgroundColor: kyc.complete ? C.mintLight : '#FBEBCC', marginTop: 0, marginBottom: 14 }]}>
            <Ionicons name={kyc.complete ? 'shield-checkmark' : 'alert-circle'} size={24} color={kyc.complete ? C.mint : C.gold} />
            <View style={{ flex: 1 }}>
              <Text style={[s.resultTitle, { color: kyc.complete ? C.teal900 : C.gold }]}>{kyc.complete ? 'KYC saved and verified' : 'KYC not complete'}</Text>
              {kyc.complete && kyc.valid_until ? <Text style={s.infoText}>Valid till {shortDate(kyc.valid_until)}</Text> : null}
              {!kyc.complete ? (kyc.missing || []).map((m: string) => <Text key={m} style={s.infoText}>• {m}</Text>) : null}
            </View>
          </View>
          {!kyc.complete ? <Action label="Complete KYC →" busy={false} disabled={false} onPress={() => router.push('/kyc')} /> : null}

          <StepCard icon="🪪" title="Identity" text="Your identity is locked to this account. To change your PAN, contact Advance Pay support.">
            <Row label="Name (as on PAN)" value={kyc.pan_name} />
            <Row label="PAN" value={kyc.pan_number ? `${kyc.pan_number.slice(0, 2)}XXXXX${kyc.pan_number.slice(-3)}` : ''} ok={Boolean(kyc.pan_verified)} />
            <Row label="Aadhaar" value={kyc.aadhaar_masked} ok={Boolean(kyc.aadhaar_verified)} />
            <Row label="Name (as on Aadhaar)" value={kyc.aadhaar_name} />
            <Action label="Verify PAN again" busy={false} disabled={false} light onPress={() => router.push('/kyc?step=pan' as any)} />
            {kyc.pan_verified ? (
              <Action label={kyc.aadhaar_verified ? 'Verify Aadhaar again' : 'Verify Aadhaar'} busy={false} disabled={false} light onPress={() => router.push('/kyc?step=aadhaar' as any)} />
            ) : null}
          </StepCard>

          <StepCard icon="🤳" title="Selfie" text="Matched with your Aadhaar photo. You can delete it and take a new one.">
            {selfie ? (
              <Image source={{ uri: `data:image/jpeg;base64,${selfie}` }} style={{ width: 140, height: 175, borderRadius: 14, alignSelf: 'center', marginTop: 8 }} resizeMode="cover" />
            ) : null}
            <Row label="Status" value={kyc.selfie_verified ? `Verified ${shortDate(kyc.selfie_verified_at)}` : 'Not taken'} ok={Boolean(kyc.selfie_verified)} />
            {kyc.has_selfie_doc || kyc.selfie_verified ? (
              <Action label="🗑 Delete selfie" busy={busy === 'selfie'} disabled={Boolean(busy)} light onPress={() => remove('selfie')} />
            ) : kyc.aadhaar_verified ? (
              <Action label="Take selfie" busy={false} disabled={false} onPress={() => router.push('/kyc?step=selfie' as any)} />
            ) : null}
          </StepCard>

          <StepCard icon="🏦" title="Bank account" text="Where your early salary is sent. It must be in your own name.">
            <Row label="Account" value={kyc.bank_account_masked} ok={kyc.bank_account_number ? Boolean(kyc.bank_verified) : undefined} />
            <Row label="IFSC" value={kyc.bank_ifsc} />
            <Row label="Bank" value={kyc.bank_name} />
            <Row label="Account holder" value={kyc.bank_holder_name} />
            {passbook && !passbook.mime.includes('pdf') ? (
              <Image source={{ uri: `data:${passbook.mime};base64,${passbook.b64}` }} style={{ width: '100%', height: 180, borderRadius: 12, marginTop: 10, backgroundColor: C.bg }} resizeMode="contain" />
            ) : null}
            <Row label="Passbook photo" value={kyc.has_bank_doc ? kyc.bank_doc_name || 'Uploaded' : 'Not added'} ok={kyc.has_bank_doc ? true : undefined} />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flexGrow: 1, flexBasis: 140 }}>
                <Action label={kyc.bank_account_number ? 'Change bank / photo' : 'Add bank account'} busy={false} disabled={Boolean(busy)} onPress={() => setEditBank(true)} />
              </View>
              {kyc.has_bank_doc ? (
                <View style={{ flexGrow: 1, flexBasis: 140 }}>
                  <Action label="🗑 Delete photo" busy={busy === 'bank-photo'} disabled={Boolean(busy)} light onPress={() => remove('bank-photo')} />
                </View>
              ) : null}
              {kyc.bank_account_number ? (
                <View style={{ flexGrow: 1, flexBasis: 140 }}>
                  <Action label="🗑 Remove account" busy={busy === 'bank'} disabled={Boolean(busy)} light onPress={() => remove('bank')} />
                </View>
              ) : null}
            </View>
          </StepCard>

          <StepCard icon="📊" title="Eligibility" text="Separate from KYC. Check it any time; it has to be done again every month.">
            <Row label="Status" value={elig.passed ? 'Eligible' : elig.expired ? 'Expired, check again' : elig.done ? 'Not eligible' : 'Not checked'} ok={elig.passed ? true : undefined} />
            {last.valid_until ? <Row label="Valid till" value={shortDate(last.valid_until)} /> : null}
            <Action label="Check eligibility" busy={false} disabled={false} onPress={() => router.push('/eligibility' as any)} />
          </StepCard>

          <StepCard icon="🗑" title="Delete my KYC" text="Removes your Aadhaar, selfie, bank details and eligibility result. Your PAN stays linked to this account.">
            <Action label="Delete my KYC" busy={busy === 'all'} disabled={Boolean(busy)} light onPress={deleteAll} />
          </StepCard>
          <LendingPartner />
        </ScrollView>
      )}
    </MobileSafeScreen>
  );
}
