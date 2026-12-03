import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import axios from 'axios';
import * as ImagePicker from 'expo-image-picker';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { readFileBase64 } from '../lib/readFileBase64';
import { shrinkPhoto } from '../lib/shrinkImage';
import { allowSystemScreen } from '../components/SecurityGate';
import { Action, C, Check, Done, Field, StepCard, errorText, notify, s, shortDate } from '../components/KycUi';
import { TileIcon } from '../components/claude/icons';
import { Float } from '../components/claude/motion';

/**
 * KYC only (opened from the dashboard card):
 *   1. PAN     - the name must match the account
 *   2. Aadhaar - the name must match the PAN
 *   3. Selfie  - two live selfies (straight + head turned) matched with the Aadhaar photo
 * The saved KYC is shown in Menu > My KYC (/my-kyc), where photos can be deleted and taken again.
 * Eligibility is a separate check (/eligibility) that needs a complete KYC.
 * KYC has to be redone after the admin's KYC days (default 45).
 */

const STEPS = [
  { key: 'pan', label: 'PAN', icon: 'card-outline' },
  { key: 'aadhaar', label: 'Aadhaar', icon: 'finger-print-outline' },
  { key: 'selfie', label: 'Selfie', icon: 'happy-outline' },
] as const;
type StepKey = (typeof STEPS)[number]['key'];

const KYC_CONSENT =
  'I agree that Advance Money may verify my PAN, my Aadhaar (I will share it myself on the government Aadhaar page) and my selfie, only to confirm my identity for an early salary advance.';

async function shoot(): Promise<string | null> {
  if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      notify('Camera needed', 'Please allow the camera to take your selfie. You can turn it on in your phone Settings > Apps > Advance Money > Permissions.');
      return null;
    }
    allowSystemScreen(3 * 60 * 1000);
  }
  const shot = await ImagePicker.launchCameraAsync({
    cameraType: ImagePicker.CameraType.front,
    quality: 0.7,
    base64: false,
    allowsEditing: false,
  });
  if (shot.canceled || !shot.assets?.length) return null;
  const asset: any = shot.assets[0];
  // Make it small first: two full-size phone photos are too big to send.
  const small = await shrinkPhoto(asset);
  if (small) return small;
  const full = asset.base64 || (await readFileBase64(asset.uri));
  if (full && full.length > 1_500_000) {
    notify('Photo too large', 'Please update the app and try again.');
    return null;
  }
  return full;
}

export default function KycFlowScreen() {
  const { user } = useAuth();
  const employeeId = (user as any)?.employee_id;
  const params = useLocalSearchParams<{ step?: string; onboarding?: string }>();
  const onboarding = String(params.onboarding || '') === '1';  // opened right after login
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);
  const [step, setStep] = useState<'intro' | StepKey>('intro');
  const [pan, setPan] = useState('');
  const [consent, setConsent] = useState(false);
  const [panRedo, setPanRedo] = useState(false);       // 'Verify PAN again' (same PAN only)
  const [aadhaarRedo, setAadhaarRedo] = useState(false); // 'Verify Aadhaar again'
  const [digilockerOpen, setDigilockerOpen] = useState(false);
  const [selfie1, setSelfie1] = useState<string | null>(null);
  const [selfie2, setSelfie2] = useState<string | null>(null);

  const kyc = data?.kyc || {};
  const missing: string[] = Array.isArray(kyc.missing) ? kyc.missing : [];
  const done = useMemo(() => {
    const has = (word: string) => missing.some((m) => m.startsWith(word));
    return {
      pan: Boolean(kyc.pan_verified) && !has('PAN'),
      // Aadhaar verified with an older app has no photo saved: it must be verified again for the selfie.
      aadhaar: Boolean(kyc.aadhaar_verified) && !has('Aadhaar') && !kyc.needs_aadhaar_photo,
      selfie: Boolean(kyc.selfie_verified) && !has('Selfie'),
    } as Record<StepKey, boolean>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const allDone = done.pan && done.aadhaar && done.selfie;
  const firstOpen: StepKey = (STEPS.find((st) => !done[st.key])?.key || 'selfie') as StepKey;
  const canOpen = (key: StepKey) => {
    const idx = STEPS.findIndex((st) => st.key === key);
    return STEPS.slice(0, idx).every((st) => done[st.key]);
  };

  const load = useCallback(async (jump = false) => {
    if (!employeeId) return;
    try {
      const res = await axios.get(`${BACKEND_URL}/api/kyc/${employeeId}`, { noCache: true } as any);
      const d = res.data || {};
      setData(d);
      const k = d.kyc || {};
      setPan((prev) => prev || k.pan_number || '');
      if (k.kyc_consent_at) setConsent(true);
      if (jump) {
        const wanted = String(params.step || '');
        if (wanted === 'cibil' || wanted === 'offer') {
          router.replace('/eligibility');  // old links
          return;
        }
        if (wanted && STEPS.some((st) => st.key === wanted)) setStep(wanted as StepKey);
      }
    } catch (error) {
      notify('Could not load', errorText(error, 'Please check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, params.step]);

  useEffect(() => {
    load(true);
  }, [load]);

  const after = (k: any) => setData((prev: any) => ({ ...(prev || {}), kyc: k }));

  /* ---------- 1. PAN ---------- */
  const verifyPan = async () => {
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return notify('Please check', 'PAN must look like ABCDE1234F');
    if (!consent) return notify('Consent needed', 'Please tick the box to continue.');
    setBusy('pan');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/verify-pan`, { pan_number: pan, consent: true });
      after(res.data?.kyc);
      setPanRedo(false);
      setStep('aadhaar');
    } catch (error) {
      notify('PAN not verified', errorText(error, 'Could not verify your PAN. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  /* ---------- 2. Aadhaar ---------- */
  const finishAadhaar = useCallback(async (silent = false) => {
    setBusy('aadhaar');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/digilocker/complete`);
      after(res.data?.kyc);
      setDigilockerOpen(false);
      setAadhaarRedo(false);
      setStep('selfie');
    } catch (error) {
      if (!silent) notify('Aadhaar not verified yet', errorText(error, 'Please finish the Aadhaar page and try again.'));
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
      notify('Could not open Aadhaar verification', errorText(error, 'Please try again.'));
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

  /* ---------- 3. Selfie (two photos) ---------- */
  const takeFirst = async () => {
    try {
      const b64 = await shoot();
      if (b64) {
        setSelfie1(b64);
        setSelfie2(null);
      }
    } catch (error) {
      notify('Camera problem', errorText(error, 'Please try again.'));
    }
  };
  const takeSecond = async () => {
    try {
      const b64 = await shoot();
      if (b64) setSelfie2(b64);
    } catch (error) {
      notify('Camera problem', errorText(error, 'Please try again.'));
    }
  };
  const sendSelfies = async () => {
    if (!selfie1 || !selfie2) return notify('Two selfies needed', 'Please take both selfies first.');
    setBusy('selfie');
    try {
      const res = await axios.post(`${BACKEND_URL}/api/kyc/${employeeId}/selfie`, {
        file_base64: selfie1,
        file2_base64: selfie2,
        mime_type: 'image/jpeg',
      });
      after(res.data?.kyc);
      setSelfie1(null);
      setSelfie2(null);
      notify('KYC complete 🎉', 'Your KYC is saved (see it any time in Menu > My KYC). Now check your eligibility.');
      router.replace('/eligibility' as any);
    } catch (error) {
      setSelfie1(null);
      setSelfie2(null);
      if ((error as any)?.response?.status === 409) {
        // Aadhaar photo missing: verify Aadhaar again, then the selfies.
        notify('Verify Aadhaar again', errorText(error, 'We need your Aadhaar photo. Please verify Aadhaar again.'));
        setAadhaarRedo(true);
        setStep('aadhaar');
      } else {
        notify('Selfie not matched', errorText(error, 'Please try again in good light, facing the camera.'));
      }
    } finally {
      setBusy(null);
    }
  };

  /* ---------- UI ---------- */
  const completed = STEPS.filter((st) => done[st.key]).length;
  const progress = step === 'intro' ? 0 : (completed / STEPS.length) * 100;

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
        <Pressable
          onPress={() => (step !== 'intro' ? setStep('intro') : router.canGoBack() ? router.back() : router.replace('/dashboard'))}
          style={s.back}
          hitSlop={10}
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </Pressable>
        <Text style={s.headerTitle}>KYC</Text>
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
                  <Float amplitude={4}><TileIcon glyph="shield" tone="royal" size={84} /></Float>
                  <Text style={s.heroTitle}>Complete your KYC</Text>
                  <Text style={s.heroText}>
                    Three quick steps, about 3 minutes. Once your KYC is saved you can check your eligibility and get your salary early.
                  </Text>
                  <View style={s.chipWrap}>
                    {[['🪪', 'PAN'], ['🆔', 'Aadhaar'], ['🤳', 'Selfie']].map(([, t], i) => (
                      <View key={t} style={[s.chip, done[STEPS[i].key] && { backgroundColor: C.mintLight }]}>
                        <Text style={[s.chipText, done[STEPS[i].key] && { color: C.teal700 }]}>{done[STEPS[i].key] ? '✓ ' : ''}{t}</Text>
                      </View>
                    ))}
                  </View>
                  {allDone && kyc.valid_until ? (
                    <Text style={s.note}>Your KYC is valid till {shortDate(kyc.valid_until)}.</Text>
                  ) : (kyc.expired_items || []).length ? (
                    <Text style={[s.note, { color: C.gold }]}>It's been over {kyc.recheck_days || 45} days. Please verify again.</Text>
                  ) : null}
                </View>
                {allDone ? (
                  <Pressable style={s.primary} onPress={() => router.replace('/eligibility' as any)}>
                    <Text style={s.primaryText}>Next: check eligibility</Text>
                  </Pressable>
                ) : (
                  <>
                    <Pressable style={s.primary} onPress={() => setStep(firstOpen)}>
                      <Text style={s.primaryText}>{completed ? 'Continue' : 'Start KYC'}</Text>
                    </Pressable>
                    {onboarding ? (
                      <Pressable onPress={() => router.replace('/dashboard')} style={{ alignSelf: 'center', paddingVertical: 14 }} hitSlop={8}>
                        <Text style={{ color: C.inkDim, fontWeight: '700' }}>Skip, I'll do it later</Text>
                      </Pressable>
                    ) : null}
                  </>
                )}
              </>
            ) : null}

            {step === 'pan' ? (
              <StepCard icon="🪪" title="Verify your PAN" text="We check your PAN with the Income Tax records. The name must match your account name.">
                {done.pan && !panRedo ? (
                  <>
                    <Done title={`PAN ${kyc.pan_number} verified`} sub={kyc.pan_name ? `Name: ${kyc.pan_name}` : undefined} />
                    <Action label="Verify PAN again" busy={false} disabled={Boolean(busy)} light onPress={() => { setPan(kyc.pan_number || ''); setPanRedo(true); }} />
                  </>
                ) : (
                  <>
                    <Field label="PAN number" value={pan} onChangeText={(v) => setPan(v.toUpperCase())} placeholder="ABCDE1234F" autoCapitalize="characters" maxLength={10} />
                    <Check checked={consent} onPress={() => setConsent((v) => !v)} text={KYC_CONSENT} />
                  </>
                )}
                {panRedo ? <Text style={s.note}>Your KYC stays linked to the same PAN. To change the PAN, contact Advance Money support.</Text> : null}
                <Action
                  label={done.pan && !panRedo ? 'Next: Aadhaar →' : 'Verify PAN'}
                  busy={busy === 'pan'}
                  disabled={Boolean(busy) || ((!done.pan || panRedo) && !consent)}
                  onPress={done.pan && !panRedo ? () => setStep('aadhaar') : verifyPan}
                />
              </StepCard>
            ) : null}

            {step === 'aadhaar' ? (
              <StepCard icon="🆔" title="Verify your Aadhaar" text="We'll open the government Aadhaar page. Enter your Aadhaar number and the OTP, allow access, then come back. The name must match your PAN.">
                {done.aadhaar && !aadhaarRedo ? (
                  <>
                    <Done title={`Aadhaar ${kyc.aadhaar_masked || ''} verified`} sub={kyc.aadhaar_name ? `Name: ${kyc.aadhaar_name}` : undefined} />
                    <Action label="Next: Selfie →" busy={false} disabled={false} onPress={() => setStep('selfie')} />
                    <Action label="Verify Aadhaar again" busy={false} disabled={Boolean(busy)} light onPress={() => setAadhaarRedo(true)} />
                  </>
                ) : (
                  <>
                    {kyc.needs_aadhaar_photo ? (
                      <Text style={[s.note, { color: C.gold }]}>We need your Aadhaar photo for the face match. Please verify Aadhaar once more.</Text>
                    ) : null}
                    <Action label="Verify Aadhaar" busy={busy === 'aadhaar' && !digilockerOpen} disabled={Boolean(busy)} onPress={startAadhaar} />
                    {digilockerOpen ? (
                      <Action label="I've finished" busy={busy === 'aadhaar'} disabled={Boolean(busy)} onPress={() => finishAadhaar(false)} light />
                    ) : null}
                  </>
                )}
                <Text style={s.note}>For your privacy we keep only your name and the last 4 digits of Aadhaar.</Text>
              </StepCard>
            ) : null}

            {step === 'selfie' ? (
              <StepCard icon="🤳" title="Take two selfies" text="We match your face with your Aadhaar photo, so we know it's really you. Good light, no cap or sunglasses.">
                {done.selfie ? (
                  <>
                    <Done title="Face matched with Aadhaar" />
                    <Action label="Next: Check eligibility →" busy={false} disabled={false} onPress={() => router.replace('/eligibility' as any)} />
                  </>
                ) : (
                  <>
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                      <SelfieSlot n={1} label="Look straight" image={selfie1} onPress={takeFirst} disabled={Boolean(busy)} />
                      <SelfieSlot n={2} label="Turn head a little" image={selfie2} onPress={takeSecond} disabled={Boolean(busy) || !selfie1} />
                    </View>
                    <Text style={s.note}>
                      {!selfie1 ? 'Step 1: look straight at the camera.' : !selfie2 ? 'Step 2: turn your head a little to the left or right.' : 'Looks good. Tap "Check my face".'}
                    </Text>
                    <Action label="Check my face" busy={busy === 'selfie'} disabled={Boolean(busy) || !selfie1 || !selfie2} onPress={sendSelfies} />
                  </>
                )}
              </StepCard>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </MobileSafeScreen>
  );
}

function SelfieSlot({ n, label, image, onPress, disabled }: { n: number; label: string; image: string | null; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={{
        flex: 1, aspectRatio: 0.8, borderRadius: 16, borderWidth: 2, borderStyle: image ? 'solid' : 'dashed',
        borderColor: image ? C.mint : C.line, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center',
        overflow: 'hidden', opacity: disabled && !image ? 0.5 : 1,
      }}
    >
      {image ? (
        <Image source={{ uri: `data:image/jpeg;base64,${image}` }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      ) : (
        <>
          <TileIcon glyph="user" tone="violet" size={40} />
          <Text style={{ fontWeight: '800', color: C.teal900, marginTop: 6 }}>{n}. {label}</Text>
        </>
      )}
    </Pressable>
  );
}