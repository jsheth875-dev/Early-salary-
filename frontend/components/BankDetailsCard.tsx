import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { BACKEND_URL } from '../constants';
import { readFileBase64 } from '../lib/readFileBase64';
import { shrinkPhoto } from '../lib/shrinkImage';
import { allowSystemScreen } from './SecurityGate';
import { Action, C, Check, Done, Field, MAX_BYTES, StepCard, errorText, notify, s } from './KycUi';

/**
 * Bank details, asked when the employee applies for early salary:
 * account number + IFSC (verified with the bank; the name must match the PAN),
 * and a photo of the first page of the passbook (or a cancelled cheque).
 */
const BANK_CONSENT =
  'I agree that Advance Money may verify this bank account and send my early salary to it. The account is in my own name.';

export default function BankDetailsCard({ employeeId, onDone }: { employeeId: string; onDone: () => void }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [kyc, setKyc] = useState<any>({});
  const [acct, setAcct] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [consent, setConsent] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${BACKEND_URL}/api/kyc/${employeeId}`, { noCache: true } as any);
      const k = res.data?.kyc || {};
      setKyc(k);
      setAcct((prev) => prev || k.bank_account_number || res.data?.prefill?.bank_account_number || '');
      setIfsc((prev) => prev || k.bank_ifsc || res.data?.prefill?.bank_ifsc || '');
      if (k.bank_consent_at) setConsent(true);
    } catch (error) {
      notify('Could not load', errorText(error, 'Please check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    load();
  }, [load]);

  const bankMissing: string[] = Array.isArray(kyc.bank_missing) ? kyc.bank_missing : [];
  const verified = Boolean(kyc.bank_verified) && !bankMissing.some((m) => m.startsWith('Bank account'));
  const passbookDone = Boolean(kyc.has_bank_doc) && !bankMissing.some((m) => m.startsWith('Bank passbook'));

  const verify = async () => {
    if (!/^\d{9,18}$/.test(acct)) return notify('Please check', 'Bank account number must be 9 to 18 digits.');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return notify('Please check', 'IFSC must look like SBIN0001234.');
    if (!consent) return notify('Consent needed', 'Please tick the box to continue.');
    setBusy('bank');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/verify-bank`, {
        bank_account_number: acct,
        bank_ifsc: ifsc,
        consent: true,
      });
      setKyc(res.data?.kyc || {});
    } catch (error) {
      notify('Bank account not verified', errorText(error, 'Could not verify the bank account. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const upload = async (base64: string, name: string, mime: string) => {
    setBusy('passbook');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/document`, {
        doc_type: 'bank',
        file_base64: base64,
        file_name: name,
        mime_type: mime,
      });
      setKyc(res.data?.kyc || {});
    } catch (error) {
      notify('Upload failed', errorText(error, 'Could not upload the photo. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const photoPassbook = async () => {
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return notify('Camera needed', 'Please allow the camera, or choose a file instead.');
        allowSystemScreen(3 * 60 * 1000);
      }
      const shot = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: false, allowsEditing: false });
      if (shot.canceled || !shot.assets?.length) return;
      const asset: any = shot.assets[0];
      const base64 = (await shrinkPhoto(asset)) || (await readFileBase64(asset.uri));
      await upload(base64, 'passbook.jpg', 'image/jpeg');
    } catch (error) {
      notify('Camera problem', errorText(error, 'Please try again or choose a file.'));
    }
  };

  const filePassbook = async () => {
    try {
      if (Platform.OS !== 'web') allowSystemScreen(3 * 60 * 1000);
      const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.length) return;
      const asset: any = picked.assets[0];
      if (Number(asset.size || 0) > MAX_BYTES) return notify('File too large', 'Please choose a photo or PDF up to 2 MB.');
      const base64 = await readFileBase64(asset.uri);
      await upload(base64, asset.name || 'passbook.jpg', asset.mimeType || 'image/jpeg');
    } catch (error) {
      notify('Upload failed', errorText(error, 'Could not read the file. Please try again.'));
    }
  };

  if (loading) {
    return <View style={s.center}><ActivityIndicator color={C.teal700} /></View>;
  }

  return (
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <StepCard icon="🏦" title="Where should we send the money?" text="Add your bank account. It must be in your own name (the same name as your PAN).">
        {verified ? (
          <Done title={`A/c ${kyc.bank_account_masked || ''} verified`} sub={`In the name of ${kyc.bank_holder_name || ''}${kyc.bank_name ? ` · ${kyc.bank_name}` : ''}`} />
        ) : (
          <>
            <Field label="Bank account number" value={acct} onChangeText={(v) => setAcct(v.replace(/\D/g, ''))} placeholder="9 to 18 digits" keyboardType="number-pad" maxLength={18} />
            <Field label="IFSC" value={ifsc} onChangeText={(v) => setIfsc(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="SBIN0001234" autoCapitalize="characters" maxLength={11} />
            <Check checked={consent} onPress={() => setConsent((v) => !v)} text={BANK_CONSENT} />
            <Action label="Verify bank account" busy={busy === 'bank'} disabled={Boolean(busy) || !consent} onPress={verify} />
          </>
        )}

        <View style={s.docRow}>
          <Ionicons name={passbookDone ? 'checkmark-circle' : 'document-attach-outline'} size={22} color={passbookDone ? C.mint : C.teal700} />
          <View style={{ flex: 1 }}>
            <Text style={s.docTitle}>First page of passbook (or cancelled cheque)</Text>
            <Text style={s.note}>{passbookDone ? kyc.bank_doc_name || 'Uploaded' : 'Name, account number and IFSC must be clear. Up to 2 MB.'}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
          <Pressable style={[s.docBtn, { flex: 1, alignItems: 'center', paddingVertical: 11 }]} onPress={photoPassbook} disabled={Boolean(busy)}>
            {busy === 'passbook' ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.docBtnText}>📷 Take photo</Text>}
          </Pressable>
          <Pressable style={[s.docBtn, { flex: 1, alignItems: 'center', paddingVertical: 11, backgroundColor: C.mintLight }]} onPress={filePassbook} disabled={Boolean(busy)}>
            <Text style={[s.docBtnText, { color: C.teal700 }]}>{passbookDone ? 'Replace file' : 'Choose file'}</Text>
          </Pressable>
        </View>

        <Action label="Continue →" busy={false} disabled={!(verified && passbookDone)} onPress={onDone} />
      </StepCard>
    </ScrollView>
  );
}