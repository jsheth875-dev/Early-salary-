import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { readFileBase64 } from '../lib/readFileBase64';
import { saveFile, shareFile, shareText } from '../lib/shareFile';

import { BACKEND_URL } from '../constants';
import { uiDelay } from '../lib/uiTiming';
import LendingPartner from '../components/LendingPartner';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintTint: '#E4F0EE',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
};

type LockerCategory = 'aadhaar' | 'pan' | 'passport' | 'licence' | 'education' | 'other';

const CATEGORIES: Array<{ key: LockerCategory; label: string; short: string; emoji: string; line: string }> = [
  { key: 'aadhaar', label: 'Aadhaar Card', short: 'Aadhaar', emoji: '🆔', line: "The OG Indian ID 👊" },
  { key: 'pan', label: 'PAN Card', short: 'PAN', emoji: '💳', line: "Tax season's best friend 💳" },
  { key: 'passport', label: 'Passport', short: 'Passport', emoji: '📘', line: 'Ready for takeoff ✈️' },
  { key: 'licence', label: 'Driving Licence', short: 'License', emoji: '🚗', line: 'Vroom vroom, license secured 🏁' },
  { key: 'education', label: 'Marksheet', short: 'Marksheet', emoji: '📄', line: 'Proof you survived school 📚' },
  { key: 'other', label: 'Other', short: 'Other', emoji: '📄', line: 'Mystery document, noted 🕵️' },
];

// The fields shown in the locker. kycKey: filled automatically from verified KYC.
const LOCKER_FIELDS: Array<{ key: string; label: string; emoji: string; kycKey?: string; addable: boolean }> = [
  { key: 'pan', label: 'PAN Card', emoji: '💳', kycKey: 'pan', addable: true },
  { key: 'aadhaar', label: 'Aadhaar Card', emoji: '🆔', kycKey: 'aadhaar', addable: true },
  { key: 'bank', label: 'Bank passbook / cheque', emoji: '🏦', kycKey: 'bank', addable: false },
  { key: 'passport', label: 'Passport', emoji: '📘', addable: true },
  { key: 'licence', label: 'Driving Licence', emoji: '🚗', addable: true },
  { key: 'education', label: 'Education', emoji: '🎓', addable: true },
  { key: 'other', label: 'Other documents', emoji: '📄', addable: true },
];

const RELATIONS = ['Spouse', 'Child', 'Parent', 'Other'] as const;
type Relation = (typeof RELATIONS)[number];

const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const NativeFileSystem = FileSystem as any;

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const confirmAction = (title: string, message: string, onConfirm: () => void) => {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onConfirm },
  ]);
};

const readFileAsBase64 = async (file: any) => {
  if (Platform.OS === 'web') {
    const response = await fetch(file.uri);
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
  return await readFileBase64(file.uri); // works on all phones (see lib/readFileBase64.ts)
};

const fileSize = (file: any) => Number(file?.size || 0);

/* ---------- SVG Mascot ---------- */
function Mascot({ size = 46, mouth = 'smile' }: { size?: number; mouth?: 'smile' | 'flat' | 'big' | 'wink' }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [bob]);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  return (
    <Animated.View style={{ transform: [{ translateY }] }}>
      <Svg width={size} height={size} viewBox="0 0 60 60">
        <G>
          <Path d="M8 54c0-10 5-16 22-16s22 6 22 16" fill={C.shirt} />
          <Path d="M22 40h16l-1 6-7 4-7-4z" fill={C.tie} opacity={0.9} />
          <Circle cx="30" cy="22" r="14" fill={C.skin} />
          <Path
            d="M16 22a14 14 0 0 1 14-14c5 0 8 2 10 5-4-1-9-1-13 1-4 2-7 5-8 9-1 2-2 2-3-1z"
            fill={C.hair}
          />
          <Circle cx="25" cy="23" r="1.6" fill="#20302c" />
          <Circle cx="35" cy="23" r="1.6" fill="#20302c" />
          {mouth === 'smile' && (
            <Path d="M24 29q6 5 12 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          )}
          {mouth === 'flat' && (
            <Path d="M25 30q5 -2 10 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          )}
          {mouth === 'big' && (
            <Path d="M23 28q7 6 14 0" stroke="#20302c" strokeWidth={1.8} fill="none" strokeLinecap="round" />
          )}
          {mouth === 'wink' && (
            <Path d="M23 22l4 1M37 22l-4 1" stroke="#20302c" strokeWidth={1.6} strokeLinecap="round" />
          )}
        </G>
      </Svg>
    </Animated.View>
  );
}

/* ---------- Confetti ---------- */
function Confetti({ count = 24 }: { count?: number }) {
  const pieces = useRef(
    Array.from({ length: count }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 400,
      dur: 1600 + Math.random() * 1200,
      color: [C.mint, C.gold, C.teal700, '#F4CC7C'][i % 4],
      anim: new Animated.Value(0),
    }))
  ).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    pieces.forEach((p) => {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(p.delay),
          Animated.timing(p.anim, { toValue: 1, duration: p.dur, easing: Easing.linear, useNativeDriver: true }),
          Animated.timing(p.anim, { toValue: 0, duration: 0, useNativeDriver: true }),
        ])
      );
    });
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [pieces]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => {
        const translateY = p.anim.interpolate({ inputRange: [0, 1], outputRange: [-10, 380] });
        const rotate = p.anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '540deg'] });
        const opacity = p.anim.interpolate({ inputRange: [0, 0.85, 1], outputRange: [0.9, 0.9, 0] });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              top: 0,
              left: `${p.left}%`,
              width: 7,
              height: 12,
              backgroundColor: p.color,
              opacity,
              transform: [{ translateY }, { rotate }],
            }}
          />
        );
      })}
    </View>
  );
}

/* ---------- Scan animation ---------- */
function ScanBeam({ scanning }: { scanning: boolean }) {
  const beam = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!scanning) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beam, { toValue: 1, duration: 500, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(beam, { toValue: 0, duration: 500, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [scanning, beam]);
  const top = beam.interpolate({ inputRange: [0, 1], outputRange: [20, 120] });
  if (!scanning) return null;
  return (
    <Animated.View style={[styles.scanBeam, { top }]}>
      <LinearGradient
        colors={['transparent', C.mint, 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

/* ---------- Vault Scene ---------- */
function VaultScene() {
  const docAnim = useRef(new Animated.Value(0)).current;
  const boxAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(docAnim, { toValue: 1, duration: 1600, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.delay(400),
      ])
    );
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(1000),
        Animated.timing(boxAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.timing(boxAnim, { toValue: -1, duration: 300, useNativeDriver: true }),
        Animated.timing(boxAnim, { toValue: 0, duration: 400, useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [docAnim, boxAnim]);
  const docTx = docAnim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [-40, 30, 46] });
  const docScale = docAnim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.5, 0] });
  const docOpacity = docAnim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] });
  const boxRot = boxAnim.interpolate({ inputRange: [-1, 0, 1], outputRange: ['4deg', '0deg', '-4deg'] });
  return (
    <View style={styles.vaultScene}>
      <Animated.Text
        style={{ fontSize: 40, transform: [{ translateX: docTx }, { scale: docScale }], opacity: docOpacity, position: 'absolute' }}
      >
        📄
      </Animated.Text>
      <Animated.Text style={{ fontSize: 56, transform: [{ rotate: boxRot }] }}>🗄️</Animated.Text>
    </View>
  );
}

export default function DocumentLocker() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [documents, setDocuments] = useState<any[]>([]);
  const [kycCards, setKycCards] = useState<Record<string, any>>({}); // PAN / Aadhaar / bank from KYC
  const [busyDoc, setBusyDoc] = useState<string | null>(null);

  const [showWizard, setShowWizard] = useState(false);
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);

  const [member, setMember] = useState('Myself');
  const [members, setMembers] = useState<string[]>(['Myself']);
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRel, setNewMemberRel] = useState<Relation | null>(null);

  const [category, setCategory] = useState<LockerCategory | null>(null);
  const [categoryLine, setCategoryLine] = useState('What are we filing today? 🗂️');
  const [documentFile, setDocumentFile] = useState<any>(null);
  const [scanning, setScanning] = useState(false);
  const [scanCaption, setScanCaption] = useState('');
  const [scanDone, setScanDone] = useState(false);
  const [docLabel, setDocLabel] = useState('');
  const [vaultCaption, setVaultCaption] = useState('Sliding into the vault…');

  useEffect(() => {
    (async () => {
      try {
        const userData = await AsyncStorage.getItem('user');
        if (!userData) return;
        const parsed = JSON.parse(userData);
        setUser(parsed);
        const [res, kycRes] = await Promise.all([
          axios.get(`${BACKEND_URL}/api/locker/documents/${parsed.employee_id}`),
          axios.get(`${BACKEND_URL}/api/locker/kyc/${parsed.employee_id}`).catch(() => null),
        ]);
        setDocuments(res.data.documents || []);
        setKycCards(kycRes?.data?.cards || {});
      } catch (error) {
        console.error('Locker load error:', error);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const openWizard = (preset?: LockerCategory) => {
    setShowWizard(true);
    setStep(1);
    setMember('Myself');
    setCategory(preset || null);
    setCategoryLine(preset ? (CATEGORIES.find((c) => c.key === preset)?.line || 'Nice pick') : 'What are we filing today? 🗂️');
    setDocumentFile(null);
    setScanning(false);
    setScanDone(false);
    setScanCaption('');
    setDocLabel('');
    setShowAddMember(false);
  };

  const closeWizard = () => {
    setShowWizard(false);
    setStep(1);
  };

  const goNext = () => {
    if (step === 6) {
      closeWizard();
      return;
    }
    setStep((s) => Math.min(6, s + 1));
  };

  const goBack = () => {
    if (step === 1) {
      closeWizard();
      return;
    }
    setStep((s) => Math.max(1, s - 1));
  };

  /* ---- category select ---- */
  const selectCategory = (c: (typeof CATEGORIES)[number]) => {
    setCategory(c.key);
    setCategoryLine(c.line);
    if (!docLabel) setDocLabel(c.label);
  };

  /* ---- member add ---- */
  const saveNewMember = () => {
    const name = newMemberName.trim();
    if (!name) return;
    const label = newMemberRel ? `${name} (${newMemberRel})` : name;
    setMembers((cur) => [...cur.filter((m) => m !== label), label]);
    setMember(label);
    setNewMemberName('');
    setNewMemberRel(null);
    setShowAddMember(false);
  };

  /* ---- scan / upload ---- */
  const startScan = async () => {
    if (scanning || scanDone) return;
    setScanning(true);
    setScanCaption('Scanning your document…');

    const captions = ['Scanning your document…', 'Checking for coffee stains ☕…', 'Making sure it\'s not blurry 📸…', 'Almost done…'];
    let i = 0;
    const captionTimer = setInterval(() => {
      i = (i + 1) % captions.length;
      setScanCaption(captions[i]);
    }, 450);

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
      });
      clearInterval(captionTimer);
      if (result.canceled || !result.assets?.length) {
        setScanning(false);
        setScanCaption('');
        return;
      }
      const asset = result.assets[0];
      if (fileSize(asset) > MAX_DOCUMENT_BYTES) {
        setScanning(false);
        setScanCaption('');
        showAlert('File Too Large', 'Please upload a file up to 2 MB.');
        return;
      }
      setDocumentFile(asset);
      setScanning(false);
      setScanDone(true);
      setScanCaption('Looking sharp! 🎉');
      if (!docLabel && asset.name) setDocLabel(asset.name.replace(/\.[^/.]+$/, ''));
      setTimeout(() => setStep(4), uiDelay(700));
    } catch (error) {
      clearInterval(captionTimer);
      setScanning(false);
      setScanCaption('');
    }
  };

  /* ---- save to backend when reaching step 5 ---- */
  const saveToBackend = async () => {
    if (!user?.employee_id || !category || !documentFile) return false;
    setSaving(true);
    try {
      const payload = {
        employee_id: user.employee_id,
        category,
        title: `${docLabel || category} — ${member}`,
        document_number: '',
        expiry_date: '',
        document_name: documentFile.name || 'locker-document.pdf',
        document_type: documentFile.mimeType || 'application/pdf',
        document_base64: await readFileAsBase64(documentFile),
      };
      const res = await axios.post(`${BACKEND_URL}/api/locker/documents`, payload);
      setDocuments((cur) => [res.data.document, ...cur]);
      return true;
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save document');
      return false;
    } finally {
      setSaving(false);
    }
  };

  /* ---- run vault animation captions ---- */
  useEffect(() => {
    if (step !== 5) return;
    const captions = [
      'Sliding into the vault…',
      'Locking it up tight 🔐…',
      'Setting a silent alarm 🚨 (kidding!)…',
    ];
    setVaultCaption(captions[0]);
    const t1 = setTimeout(() => setVaultCaption(captions[1]), uiDelay(700));
    const t2 = setTimeout(() => setVaultCaption(captions[2]), uiDelay(1300));
    const t3 = setTimeout(async () => {
      const ok = await saveToBackend();
      if (ok) setStep(6);
      else setStep(4);
    }, uiDelay(2100));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  /* ---- doc actions on home list ---- */
  // Files are fetched with the login token (a plain link has none), then saved or shared.
  const fetchDocFile = async (doc: any) => {
    const res = await axios.get(`${BACKEND_URL}/api/locker/documents/${doc.id}/download`, { params: { format: 'json' }, noCache: true } as any);
    return { base64: String(res.data?.file_base64 || ''), mime: res.data?.document_type || 'application/octet-stream', name: res.data?.document_name || doc.document_name || 'document' };
  };

  const downloadDocument = async (doc: any) => {
    setBusyDoc(`${doc.id}:save`);
    try {
      const f = await fetchDocFile(doc);
      await saveFile(f);
    } catch (error) {
      showAlert('Error', 'Could not download the document. Please try again.');
    } finally {
      setBusyDoc(null);
    }
  };

  const shareDocument = async (doc: any) => {
    setBusyDoc(`${doc.id}:share`);
    try {
      const f = await fetchDocFile(doc);
      await shareFile({ ...f, title: doc.title || f.name });
    } catch (error) {
      showAlert('Error', 'Could not share the document. Please try again.');
    } finally {
      setBusyDoc(null);
    }
  };

  // KYC cards in the locker: PAN / Aadhaar share their details as text; the bank passbook shares the photo.
  const shareKycCard = async (key: string) => {
    const c = kycCards[key];
    if (!c) return;
    setBusyDoc(`kyc-${key}`);
    try {
      if (key === 'bank' && c.has_file) {
        const res = await axios.get(`${BACKEND_URL}/api/kyc/${user?.employee_id}/document/bank`, { noCache: true } as any);
        await shareFile({ base64: res.data?.file_base64 || '', mime: res.data?.mime_type || 'image/jpeg', name: res.data?.file_name || c.file_name || 'passbook.jpg', title: c.title });
      } else {
        const lines = [c.title, c.name ? `Name: ${c.name}` : '', c.number ? `Number: ${c.number}` : '', c.bank_name ? `Bank: ${c.bank_name}` : '', c.ifsc ? `IFSC: ${c.ifsc}` : ''].filter(Boolean);
        await shareText(c.title, lines.join('\n'));
      }
    } catch (error) {
      showAlert('Error', 'Could not share. Please try again.');
    } finally {
      setBusyDoc(null);
    }
  };

  const deleteDocument = (doc: any) => {
    confirmAction('Delete Document', `Delete ${doc.title || 'this document'} from your locker?`, async () => {
      try {
        await axios.delete(`${BACKEND_URL}/api/locker/documents/${doc.id}`, { params: { employee_id: user?.employee_id } });
        setDocuments((cur) => cur.filter((d) => d.id !== doc.id));
      } catch (error: any) {
        showAlert('Error', error.response?.data?.detail || 'Failed to delete document');
      }
    });
  };

  const docEmoji = (cat?: string) => CATEGORIES.find((c) => c.key === cat)?.emoji || '📄';

  /* ---- render ---- */
  if (loading) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.loader}><ActivityIndicator size="large" color={C.mint} /></View>
      </MobileSafeScreen>
    );
  }

  if (showWizard) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        {/* header */}
        <View style={styles.head}>
          <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 5}>
            <Ionicons name="chevron-back" size={18} color={C.inkDim} />
          </TouchableOpacity>
          <View style={styles.headProgress}>
            <LinearGradient
              colors={[C.mint, C.teal700]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.headProgressFill, { width: `${(step / 6) * 100}%` }]}
            />
          </View>
          {step !== 5 ? (
            <TouchableOpacity style={styles.headBtn} onPress={closeWizard}>
              <Ionicons name="close" size={18} color={C.inkDim} />
            </TouchableOpacity>
          ) : (
            <View style={styles.headBtn} />
          )}
        </View>

        <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {/* STEP 1 — Member */}
          {step === 1 && (
            <View>
              <View style={styles.mascotRow}>
                <Mascot />
                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>Whose document is this? 👀</Text>
                </View>
              </View>
              <Text style={styles.title}>Whose document is this?</Text>

              <View style={styles.chipWrap}>
                {members.map((m) => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => setMember(m)}
                    style={[styles.memberChip, member === m && styles.memberChipActive]}
                  >
                    <Text style={[styles.memberChipText, member === m && styles.memberChipTextActive]}>
                      {m === 'Myself' ? '🧑 ' : '👤 '}{m}
                    </Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  onPress={() => setShowAddMember((v) => !v)}
                  style={[styles.memberChip, styles.memberChipAdd]}
                >
                  <Text style={[styles.memberChipText, { color: C.inkDim }]}>+ Add member</Text>
                </TouchableOpacity>
              </View>

              {showAddMember && (
                <View style={styles.addMemberForm}>
                  <Text style={styles.fieldLabel}>Name</Text>
                  <View style={styles.fieldBox}>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. Priya"
                      value={newMemberName}
                      onChangeText={setNewMemberName}
                      placeholderTextColor={C.inkFaint}
                    />
                  </View>
                  <View style={[styles.chipRow, { marginTop: 12 }]}>
                    {RELATIONS.map((r) => (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setNewMemberRel(r)}
                        style={[styles.chip, newMemberRel === r && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, newMemberRel === r && styles.chipTextActive]}>{r}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TouchableOpacity onPress={saveNewMember} activeOpacity={0.9} style={{ marginTop: 14 }}>
                    <LinearGradient
                      colors={[C.mint, C.teal700]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.miniBtn}
                    >
                      <Text style={styles.miniBtnText}>Add to family</Text>
                    </LinearGradient>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* STEP 2 — Category */}
          {step === 2 && (
            <View>
              <View style={styles.mascotRow}>
                <Mascot mouth="wink" />
                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>{categoryLine}</Text>
                </View>
              </View>
              <Text style={styles.title}>What type of document?</Text>
              <View style={styles.catGrid}>
                {CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c.key}
                    onPress={() => selectCategory(c)}
                    style={[styles.catCard, category === c.key && styles.catCardActive]}
                  >
                    <Text style={styles.catEmoji}>{c.emoji}</Text>
                    <Text style={styles.catLabel}>{c.short}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* STEP 3 — Scan */}
          {step === 3 && (
            <View>
              <Text style={styles.title}>Scan or upload it</Text>
              <TouchableOpacity
                onPress={startScan}
                activeOpacity={0.9}
                style={[
                  styles.scanCard,
                  scanning && styles.scanCardScanning,
                  scanDone && styles.scanCardDone,
                ]}
              >
                <Text style={styles.scanDocIcon}>{scanDone ? '✅' : '📄'}</Text>
                <ScanBeam scanning={scanning} />
                <Text style={styles.scanLabel}>
                  {scanDone ? 'Scanned successfully' : scanning ? 'Scanning…' : 'Tap to scan your document'}
                </Text>
                {(scanning || scanDone) && (
                  <View style={styles.scanProgressTrack}>
                    <LinearGradient
                      colors={[C.mint, C.teal700]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.scanProgressFill, { width: scanDone ? '100%' : '60%' }]}
                    />
                  </View>
                )}
                {!!scanCaption && <Text style={styles.scanCaption}>{scanCaption}</Text>}
              </TouchableOpacity>
            </View>
          )}

          {/* STEP 4 — Label + review */}
          {step === 4 && (
            <View>
              <Text style={styles.title}>Give it a name</Text>
              <Text style={styles.fieldLabel}>Document label</Text>
              <View style={styles.fieldBox}>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Aadhaar — front side"
                  value={docLabel}
                  onChangeText={setDocLabel}
                  placeholderTextColor={C.inkFaint}
                />
              </View>
              <View style={[styles.reviewCard, { marginTop: 20 }]}>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewKey}>Belongs to</Text>
                  <Text style={styles.reviewValue}>{member}</Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewKey}>Type</Text>
                  <Text style={styles.reviewValue}>{CATEGORIES.find((c) => c.key === category)?.label || 'Not specified'}</Text>
                </View>
                <View style={[styles.reviewRow, styles.reviewRowLast]}>
                  <Text style={styles.reviewKey}>Status</Text>
                  <Text style={styles.reviewValue}>Scanned ✓</Text>
                </View>
              </View>
            </View>
          )}

          {/* STEP 5 — Vault animation */}
          {step === 5 && (
            <View style={{ alignItems: 'center', marginTop: 20 }}>
              <Text style={[styles.title, { textAlign: 'center' }]}>Tucking it away safely…</Text>
              <VaultScene />
              <Text style={styles.vaultCaption}>{vaultCaption}</Text>
              {saving && <ActivityIndicator color={C.mint} style={{ marginTop: 16 }} />}
            </View>
          )}

          {/* STEP 6 — Success */}
          {step === 6 && (
            <View style={{ position: 'relative' }}>
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 380 }}>
                <Confetti />
              </View>
              <View style={styles.successBadge}>
                <LinearGradient
                  colors={[C.mint, C.teal700]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <Ionicons name="checkmark" size={34} color="#fff" />
              </View>
              <Text style={[styles.title, { textAlign: 'center' }]}>Saved to your locker!</Text>

              <View style={styles.savedDocCard}>
                <View style={styles.savedDocIcon}>
                  <Text style={{ fontSize: 20 }}>{docEmoji(category || undefined)}</Text>
                </View>
                <View style={styles.savedDocText}>
                  <Text style={styles.savedDocTitle} numberOfLines={1}>{docLabel || CATEGORIES.find((c) => c.key === category)?.label}</Text>
                  <Text style={styles.savedDocSub}>{member}</Text>
                </View>
                <View style={styles.savedDocActions}>
                  <TouchableOpacity style={styles.docIconBtn} onPress={() => documents[0] && downloadDocument(documents[0])}>
                    <Ionicons name="download-outline" size={15} color={C.inkDim} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.docIconBtn} onPress={() => documents[0] && shareDocument(documents[0])}>
                    <Ionicons name="share-social-outline" size={15} color={C.inkDim} />
                  </TouchableOpacity>
                </View>
              </View>
              <Text style={styles.successSub}>This is your document #{documents.length} on file</Text>
            </View>
          )}
          <LendingPartner />
        </ScrollView>

        {step !== 5 && (step !== 3 || scanDone) && (
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={goNext}
              activeOpacity={0.9}
              disabled={
                (step === 2 && !category) ||
                (step === 3 && !documentFile) ||
                saving
              }
              style={[styles.nextWrap, ((step === 2 && !category) || (step === 3 && !documentFile) || saving) && { opacity: 0.5 }]}
            >
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.nextBtn}>
                <Text style={styles.nextText}>{step === 6 ? 'Done' : 'Continue'}</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        )}
      </MobileSafeScreen>
    );
  }

  /* ---------- HOME VIEW ---------- */
  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <Text style={styles.headTitle}>My Locker</Text>
        <View style={styles.headBtn} />
      </View>

      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={styles.mascotRow}>
          <Mascot mouth="smile" />
          <View style={styles.bubble}>
            <Text style={styles.bubbleText}>Everything safe and sound here 🔒</Text>
          </View>
        </View>

        <TouchableOpacity onPress={() => openWizard()} activeOpacity={0.9} style={{ marginTop: 18 }}>
          <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.addDocBtn}>
            <Text style={styles.addDocPlus}>+</Text>
            <Text style={styles.addDocText}>Add a document</Text>
          </LinearGradient>
        </TouchableOpacity>

        {/* One field per document type. KYC-verified PAN / Aadhaar / bank show in their own field. */}
        <View style={styles.lockerList}>
          {LOCKER_FIELDS.map((field) => {
            const kyc = kycCards[field.kycKey || ''];
            const docs = documents.filter((d) => (field.key === 'other' ? !['aadhaar', 'pan', 'passport', 'licence', 'education'].includes(d.category) : d.category === field.key));
            return (
              <View key={field.key} style={styles.lockerField}>
                <View style={styles.fieldHead}>
                  <Text style={{ fontSize: 18 }}>{field.emoji}</Text>
                  <Text style={styles.fieldTitle}>{field.label}</Text>
                  {field.addable ? (
                    <TouchableOpacity style={styles.fieldAdd} onPress={() => openWizard(field.key as LockerCategory)}>
                      <Ionicons name="add" size={14} color={C.teal700} />
                      <Text style={styles.fieldAddText}>Add</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {kyc ? (
                  <View style={[styles.docCard, styles.kycCard]}>
                    <View style={[styles.docCardIcon, { backgroundColor: C.mint + '22' }]}>
                      <Ionicons name="shield-checkmark" size={18} color={C.mint} />
                    </View>
                    <View style={styles.docCardText}>
                      <Text style={styles.docCardTitle} numberOfLines={1}>{kyc.name || kyc.title}</Text>
                      <Text style={styles.docCardSub} numberOfLines={1}>
                        {[kyc.number, kyc.bank_name].filter(Boolean).join(' · ') || kyc.title} · Verified in KYC
                      </Text>
                    </View>
                    <View style={styles.docCardActions}>
                      <TouchableOpacity style={styles.docIconBtn} onPress={() => shareKycCard(field.kycKey as string)} disabled={Boolean(busyDoc)}>
                        {busyDoc === `kyc-${field.kycKey}` ? <ActivityIndicator size="small" color={C.inkDim} /> : <Ionicons name="share-social-outline" size={15} color={C.inkDim} />}
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : null}

                {docs.map((d) => (
                  <View key={d.id} style={styles.docCard}>
                    <View style={styles.docCardIcon}>
                      <Text style={{ fontSize: 19 }}>{docEmoji(d.category)}</Text>
                    </View>
                    <View style={styles.docCardText}>
                      <Text style={styles.docCardTitle} numberOfLines={1}>{d.title || 'Document'}</Text>
                      <Text style={styles.docCardSub} numberOfLines={1}>{d.document_name || CATEGORIES.find((c) => c.key === d.category)?.label || 'Document'}</Text>
                    </View>
                    <View style={styles.docCardActions}>
                      <TouchableOpacity style={styles.docIconBtn} onPress={() => downloadDocument(d)} disabled={Boolean(busyDoc)}>
                        {busyDoc === `${d.id}:save` ? <ActivityIndicator size="small" color={C.inkDim} /> : <Ionicons name="download-outline" size={15} color={C.inkDim} />}
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.docIconBtn} onPress={() => shareDocument(d)} disabled={Boolean(busyDoc)}>
                        {busyDoc === `${d.id}:share` ? <ActivityIndicator size="small" color={C.inkDim} /> : <Ionicons name="share-social-outline" size={15} color={C.inkDim} />}
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.docIconBtn} onPress={() => deleteDocument(d)}>
                        <Ionicons name="trash-outline" size={15} color="#B3483F" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}

                {!kyc && !docs.length ? (
                  <Text style={styles.fieldEmpty}>
                    {field.kycKey === 'bank' ? 'Added when you apply for early salary.' : field.kycKey ? 'Shows here after KYC, or add a copy.' : 'Nothing added yet.'}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  headBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.line,
  },
  headTitle: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700', color: C.teal900 },
  headProgress: { flex: 1, height: 6, borderRadius: 100, backgroundColor: C.line, overflow: 'hidden' },
  headProgressFill: { height: '100%', borderRadius: 100 },

  body: { flex: 1, paddingHorizontal: 22 },

  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  bubble: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 14,
    borderTopLeftRadius: 4,
    paddingHorizontal: 13,
    paddingVertical: 9,
    flexShrink: 1,
  },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  title: {
    fontSize: 19,
    fontWeight: '700',
    color: C.teal900,
    marginTop: 14,
    marginBottom: 18,
    lineHeight: 25,
  },

  /* member chips */
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  memberChip: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 100,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.card,
  },
  memberChipActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  memberChipAdd: { borderStyle: 'dashed' },
  memberChipText: { fontSize: 13, color: C.ink, fontWeight: '600' },
  memberChipTextActive: { color: C.teal900 },

  addMemberForm: { marginTop: 18 },

  /* fields */
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600', marginBottom: 6 },
  fieldBox: {
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 14,
    paddingHorizontal: 15,
  },
  input: { paddingVertical: 13, fontSize: 14.5, color: C.ink },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexGrow: 1,
    minWidth: 74,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.card,
    alignItems: 'center',
  },
  chipActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  chipText: { fontSize: 12.5, fontWeight: '600', color: C.ink },
  chipTextActive: { color: C.teal900 },

  miniBtn: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
  },
  miniBtnText: { color: '#fff', fontWeight: '700', fontSize: 13.5 },

  /* categories */
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  catCard: {
    width: '31.5%',
    paddingVertical: 16,
    paddingHorizontal: 4,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.card,
    alignItems: 'center',
    gap: 6,
  },
  catCardActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  catEmoji: { fontSize: 24 },
  catLabel: { fontSize: 11, fontWeight: '600', color: C.inkDim },

  /* scan */
  scanCard: {
    backgroundColor: C.card,
    borderWidth: 2,
    borderColor: C.line,
    borderStyle: 'dashed',
    borderRadius: 18,
    paddingVertical: 30,
    paddingHorizontal: 20,
    alignItems: 'center',
    marginTop: 10,
    position: 'relative',
    overflow: 'hidden',
  },
  scanCardScanning: { borderStyle: 'solid', borderColor: C.mint },
  scanCardDone: { borderStyle: 'solid', borderColor: C.mint, backgroundColor: C.mintLight },
  scanDocIcon: { fontSize: 46 },
  scanBeam: {
    position: 'absolute',
    left: '6%',
    width: '88%',
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    shadowColor: C.mint,
    shadowOpacity: 0.5,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  scanLabel: { fontSize: 13.5, fontWeight: '600', color: C.ink, marginTop: 14 },
  scanProgressTrack: {
    height: 6,
    borderRadius: 100,
    backgroundColor: C.line,
    marginTop: 14,
    width: '100%',
    overflow: 'hidden',
  },
  scanProgressFill: { height: '100%', borderRadius: 100 },
  scanCaption: { fontSize: 12, color: C.inkFaint, marginTop: 10, minHeight: 16 },

  /* review */
  reviewCard: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    paddingHorizontal: 16,
  },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  reviewRowLast: { borderBottomWidth: 0 },
  reviewKey: { fontSize: 13, color: C.inkDim },
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '700' },

  /* vault */
  vaultScene: {
    height: 120,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    marginTop: 30,
    position: 'relative',
    width: '100%',
  },
  vaultCaption: {
    textAlign: 'center',
    fontSize: 13,
    color: C.inkDim,
    fontWeight: '500',
    marginTop: 12,
  },

  /* success */
  successBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignSelf: 'center',
    marginTop: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: C.teal700,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  savedDocCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    padding: 14,
    marginTop: 20,
  },
  savedDocIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: C.mintLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedDocText: { flex: 1, minWidth: 0 },
  savedDocTitle: { fontSize: 13.5, fontWeight: '700', color: C.ink },
  savedDocSub: { fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  savedDocActions: { flexDirection: 'row', gap: 6 },
  successSub: {
    textAlign: 'center',
    fontSize: 12,
    color: C.inkFaint,
    marginTop: 14,
  },

  /* home list */
  addDocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    shadowColor: C.teal700,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  addDocPlus: { color: '#fff', fontSize: 18, fontWeight: '700', lineHeight: 20 },
  addDocText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  lockerEmpty: { alignItems: 'center', marginTop: 60 },
  lockerEmptyIcon: { fontSize: 44, opacity: 0.8 },
  lockerEmptyTitle: { fontSize: 15, fontWeight: '700', color: C.teal900, marginTop: 12 },
  lockerEmptySub: { fontSize: 12.5, color: C.inkFaint, marginTop: 4 },

  lockerList: { gap: 12, marginTop: 18 },
  lockerField: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 12, gap: 8 },
  fieldHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fieldTitle: { flex: 1, fontSize: 14.5, fontWeight: '800', color: C.teal900 },
  fieldAdd: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100, backgroundColor: C.mint + '1A' },
  fieldAddText: { fontSize: 12, fontWeight: '800', color: C.teal700 },
  fieldEmpty: { fontSize: 12.5, color: C.inkFaint, paddingVertical: 4 },
  kycCard: { borderColor: C.mint + '66' },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    padding: 13,
  },
  docCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: C.mintLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docCardText: { flex: 1, minWidth: 0 },
  docCardTitle: { fontSize: 13.5, fontWeight: '700', color: C.ink },
  docCardSub: { fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  docCardActions: { flexDirection: 'row', gap: 6 },
  docIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* footer */
  footer: { paddingHorizontal: 22, paddingVertical: 16, backgroundColor: C.bg },
  nextWrap: {
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: C.teal700,
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 4,
  },
  nextBtn: { paddingVertical: 15, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
