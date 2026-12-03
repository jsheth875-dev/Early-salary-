/**
 * Document locker, Claude design. Same APIs:
 *   GET /api/locker/documents/{eid}, GET /api/locker/kyc/{eid} (verified PAN / Aadhaar / bank),
 *   POST /api/locker/documents (base64, max 2 MB), GET /api/locker/documents/{id}/download,
 *   DELETE /api/locker/documents/{id}, GET /api/kyc/{eid}/document/bank (passbook share).
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { readFileBase64 } from '../lib/readFileBase64';
import { saveFile, shareFile, shareText } from '../lib/shareFile';
import { BACKEND_URL } from '../constants';
import { Banner, Card, ClaudeScreen, Field, GhostButton, KeyValue, PrimaryButton, SectionTitle, Skeleton } from '../components/claude/ui';
import { Float, Reveal, ShineSweep } from '../components/claude/motion';
import { Glyph, LineIcon, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P } from '../lib/emerald';

type Cat = 'aadhaar' | 'pan' | 'passport' | 'licence' | 'education' | 'other';
const CATS: { key: Cat; label: string; glyph: Glyph; tone: Tone }[] = [
  { key: 'aadhaar', label: 'Aadhaar', glyph: 'user', tone: 'sapphire' }, { key: 'pan', label: 'PAN', glyph: 'card', tone: 'gold' },
  { key: 'passport', label: 'Passport', glyph: 'globe', tone: 'royal' }, { key: 'licence', label: 'Driving licence', glyph: 'car', tone: 'cyan' },
  { key: 'education', label: 'Education', glyph: 'star', tone: 'violet' }, { key: 'other', label: 'Other', glyph: 'doc', tone: 'titanium' },
];
const FIELDS: { key: string; label: string; glyph: Glyph; tone: Tone; kyc?: string; addable: boolean }[] = [
  { key: 'pan', label: 'PAN card', glyph: 'card', tone: 'gold', kyc: 'pan', addable: true },
  { key: 'aadhaar', label: 'Aadhaar card', glyph: 'user', tone: 'sapphire', kyc: 'aadhaar', addable: true },
  { key: 'bank', label: 'Bank passbook / cheque', glyph: 'bank', tone: 'emerald', kyc: 'bank', addable: false },
  { key: 'passport', label: 'Passport', glyph: 'globe', tone: 'royal', addable: true },
  { key: 'licence', label: 'Driving licence', glyph: 'car', tone: 'cyan', addable: true },
  { key: 'education', label: 'Education', glyph: 'star', tone: 'violet', addable: true },
  { key: 'other', label: 'Other documents', glyph: 'doc', tone: 'titanium', addable: true },
];
const RELATIONS = ['Spouse', 'Child', 'Parent', 'Other'];
const MAX = 2 * 1024 * 1024;
const toBase64 = async (file: any) => {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(file.uri)).blob();
    return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onloadend = () => res(String(r.result || '').split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
  }
  return readFileBase64(file.uri);
};
const confirmDelete = (title: string, msg: string, yes: () => void) => {
  if (Platform.OS === 'web') { if (window.confirm(`${title}\n${msg}`)) yes(); return; }
  Alert.alert(title, msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: yes }]);
};

export default function DocumentLocker() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [kyc, setKyc] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [cat, setCat] = useState<Cat | null>(null);
  const [member, setMember] = useState('Myself');
  const [members, setMembers] = useState(['Myself']);
  const [newName, setNewName] = useState('');
  const [newRel, setNewRel] = useState('');
  const [file, setFile] = useState<any>(null);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null');
        if (!u) return;
        setUser(u);
        const [d, k] = await Promise.all([
          axios.get(`${BACKEND_URL}/api/locker/documents/${u.employee_id}`),
          axios.get(`${BACKEND_URL}/api/locker/kyc/${u.employee_id}`).catch(() => null),
        ]);
        setDocs(d.data.documents || []); setKyc(k?.data?.cards || {});
      } catch { setError('Could not load your locker.'); }
      finally { setLoading(false); }
    })();
  }, []);

  const startAdd = (preset?: Cat) => { setAdding(true); setCat(preset || null); setFile(null); setLabel(preset ? CATS.find((c) => c.key === preset)?.label || '' : ''); setMember('Myself'); setError(''); };
  const pick = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    if (Number(a.size || 0) > MAX) { setError('Please choose a file up to 2 MB.'); return; }
    setError(''); setFile(a);
    if (!label && a.name) setLabel(a.name.replace(/\.[^/.]+$/, ''));
  };
  const save = async () => {
    if (!user?.employee_id || !cat || !file) return;
    setSaving(true); setError('');
    try {
      const r = await axios.post(`${BACKEND_URL}/api/locker/documents`, {
        employee_id: user.employee_id, category: cat, title: `${label || cat} — ${member}`, document_number: '', expiry_date: '',
        document_name: file.name || 'locker-document.pdf', document_type: file.mimeType || 'application/pdf', document_base64: await toBase64(file),
      });
      setDocs((cur) => [r.data.document, ...cur]);
      setAdding(false);
    } catch (e: any) { setError(e.response?.data?.detail || 'Failed to save the document.'); }
    finally { setSaving(false); }
  };
  const fetchDoc = async (d: any) => {
    const r = await axios.get(`${BACKEND_URL}/api/locker/documents/${d.id}/download`, { params: { format: 'json' }, noCache: true } as any);
    return { base64: String(r.data?.file_base64 || ''), mime: r.data?.document_type || 'application/octet-stream', name: r.data?.document_name || d.document_name || 'document' };
  };
  const act = async (key: string, fn: () => Promise<void>, fail: string) => { setBusy(key); try { await fn(); } catch { setError(fail); } finally { setBusy(null); } };
  const shareKyc = (k: string) => act(`kyc-${k}`, async () => {
    const c = kyc[k];
    if (k === 'bank' && c.has_file) {
      const r = await axios.get(`${BACKEND_URL}/api/kyc/${user?.employee_id}/document/bank`, { noCache: true } as any);
      await shareFile({ base64: r.data?.file_base64 || '', mime: r.data?.mime_type || 'image/jpeg', name: r.data?.file_name || c.file_name || 'passbook.jpg', title: c.title });
    } else {
      await shareText(c.title, [c.title, c.name ? `Name: ${c.name}` : '', c.number ? `Number: ${c.number}` : '', c.bank_name ? `Bank: ${c.bank_name}` : '', c.ifsc ? `IFSC: ${c.ifsc}` : ''].filter(Boolean).join('\n'));
    }
  }, 'Could not share. Please try again.');
  const remove = (d: any) => confirmDelete('Delete document', `Delete ${d.title || 'this document'} from your locker?`, async () => {
    try { await axios.delete(`${BACKEND_URL}/api/locker/documents/${d.id}`, { params: { employee_id: user?.employee_id } }); setDocs((cur) => cur.filter((x) => x.id !== d.id)); }
    catch (e: any) { setError(e.response?.data?.detail || 'Failed to delete the document.'); }
  });

  if (adding) {
    return (
      <ClaudeScreen title="Add a document" subtitle="PDF or image, up to 2 MB" onBack={() => setAdding(false)}>
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <SectionTitle>Whose document?</SectionTitle>
        <View style={s.chips}>
          {members.map((m) => <TouchableOpacity key={m} onPress={() => setMember(m)} style={[s.chip, member === m && s.chipOn]}><Text style={[s.chipT, member === m && { color: '#fff' }]}>{m}</Text></TouchableOpacity>)}
        </View>
        <Card>
          <View style={s.two}>
            <View style={{ flex: 1.3 }}><Field label="Add family member" value={newName} onChangeText={setNewName} placeholder="Name" /></View>
            <View style={{ flex: 1, paddingTop: 22 }}>
              <GhostButton title="Add" disabled={!newName.trim()} onPress={() => { const l = newRel ? `${newName.trim()} (${newRel})` : newName.trim(); setMembers((c) => [...c.filter((x) => x !== l), l]); setMember(l); setNewName(''); setNewRel(''); }} />
            </View>
          </View>
          <View style={s.chips}>{RELATIONS.map((r) => <TouchableOpacity key={r} onPress={() => setNewRel(newRel === r ? '' : r)} style={[s.chipSm, newRel === r && s.chipOn]}><Text style={[s.chipT, newRel === r && { color: '#fff' }]}>{r}</Text></TouchableOpacity>)}</View>
        </Card>
        <SectionTitle>Document type</SectionTitle>
        <View style={s.grid}>
          {CATS.map((c) => (
            <TouchableOpacity key={c.key} onPress={() => { setCat(c.key); if (!label) setLabel(c.label); }} style={[s.tile, cat === c.key && s.tileOn]} accessibilityRole="radio" accessibilityState={{ selected: cat === c.key }}>
              <TileIcon glyph={c.glyph} tone={c.tone} size={36} />
              <Text style={s.tileT}>{c.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Card>
          <TouchableOpacity onPress={pick} style={[s.drop, file && s.dropOn]} accessibilityRole="button" accessibilityLabel="Choose file">
            <TileIcon glyph={file ? 'check' : 'upload'} tone={file ? 'emerald' : 'titanium'} size={42} />
            <View style={{ flex: 1 }}>
              <Text style={s.dropT} numberOfLines={1}>{file ? file.name : 'Choose a file'}</Text>
              <Text style={s.dropS}>{file ? `${Math.max(1, Math.round(Number(file.size || 0) / 1024))} KB · tap to change` : 'PDF or image'}</Text>
            </View>
          </TouchableOpacity>
          <Field label="Label" value={label} onChangeText={setLabel} placeholder="e.g. Passport (front)" maxLength={60} />
          <PrimaryButton title="Save to locker" loading={saving} disabled={!cat || !file} onPress={save} />
        </Card>
      </ClaudeScreen>
    );
  }

  return (
    <ClaudeScreen title="Locker" subtitle="Your documents, always with you"
      right={<TouchableOpacity onPress={() => startAdd()} style={s.add} accessibilityLabel="Add document"><LineIcon glyph="plus" size={18} color="#fff" /></TouchableOpacity>}>
      <Reveal>
        <View style={s.hero}>
          <LinearGradient colors={[EM[700], EM[800], EM[900]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <ShineSweep delay={700} />
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>SECURE LOCKER</Text>
            <Text style={s.heroT}>{docs.length + Object.keys(kyc).length} documents</Text>
            <Text style={s.heroS}>Encrypted and only visible to you.</Text>
          </View>
          <Float amplitude={4}><Image source={require('../assets/images/claude/locker-documents.png')} style={s.art} resizeMode="contain" /></Float>
        </View>
      </Reveal>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {loading ? <Skeleton rows={4} /> : FIELDS.map((f, i) => {
        const k = f.kyc ? kyc[f.kyc] : null;
        const list = docs.filter((d) => (f.key === 'other' ? !['aadhaar', 'pan', 'passport', 'licence', 'education'].includes(d.category) : d.category === f.key));
        return (
          <Card key={f.key} index={Math.min(i + 1, 8)}>
            <View style={s.fHead}>
              <TileIcon glyph={f.glyph} tone={f.tone} size={36} />
              <Text style={s.fTitle}>{f.label}</Text>
              {f.addable ? <TouchableOpacity onPress={() => startAdd(f.key as Cat)} style={s.fAdd}><Text style={s.fAddT}>Add</Text></TouchableOpacity> : null}
            </View>
            {k ? (
              <View style={[s.doc, s.kyc]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.docT} numberOfLines={1}>{k.name || k.title}</Text>
                  <Text style={s.docS} numberOfLines={1}>{[k.number, k.bank_name].filter(Boolean).join(' · ') || k.title} · Verified in KYC</Text>
                </View>
                <IconBtn glyph="swap" label="Share" busy={busy === `kyc-${f.kyc}`} onPress={() => shareKyc(f.kyc as string)} />
              </View>
            ) : null}
            {list.map((d) => (
              <View key={d.id} style={s.doc}>
                <View style={{ flex: 1 }}>
                  <Text style={s.docT} numberOfLines={1}>{d.title || 'Document'}</Text>
                  <Text style={s.docS} numberOfLines={1}>{d.document_name || 'Document'}</Text>
                </View>
                <IconBtn glyph="upload" label="Download" busy={busy === `${d.id}:save`} onPress={() => act(`${d.id}:save`, async () => saveFile(await fetchDoc(d)), 'Could not download the document.')} />
                <IconBtn glyph="swap" label="Share" busy={busy === `${d.id}:share`} onPress={() => act(`${d.id}:share`, async () => { const x = await fetchDoc(d); await shareFile({ ...x, title: d.title || x.name }); }, 'Could not share the document.')} />
                <IconBtn glyph="plus" label="Delete" danger onPress={() => remove(d)} />
              </View>
            ))}
            {!k && !list.length ? <Text style={s.empty}>{f.kyc === 'bank' ? 'Added when you apply for early salary.' : f.kyc ? 'Shows here after KYC, or add a copy.' : 'Nothing added yet.'}</Text> : null}
          </Card>
        );
      })}
      <KeyValue label="Max file size" value="2 MB" />
    </ClaudeScreen>
  );
}

function IconBtn({ glyph, label, onPress, busy, danger }: { glyph: Glyph; label: string; onPress: () => void; busy?: boolean; danger?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={busy} style={[s.ib, danger && { backgroundColor: P.dangerBg }]} accessibilityLabel={label}>
      {busy ? <ActivityIndicator size="small" color={EM[700]} /> : <View style={danger ? { transform: [{ rotate: '45deg' }] } : undefined}><LineIcon glyph={glyph} size={14} color={danger ? P.danger : EM[700]} /></View>}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  add: { width: 38, height: 38, borderRadius: 12, backgroundColor: EM[700], alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: 24, padding: 18, overflow: 'hidden', marginBottom: 14, flexDirection: 'row', alignItems: 'center', minHeight: 130 },
  eyebrow: { fontFamily: FONT.semibold, fontSize: 10.5, letterSpacing: 0.8, color: EM[200] },
  heroT: { fontFamily: FONT.headBold, fontSize: 22, color: '#fff', marginTop: 4 },
  heroS: { fontFamily: FONT.regular, fontSize: 12, color: EM[100], marginTop: 4 },
  art: { width: 96, height: 96 },
  fHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  fTitle: { flex: 1, fontFamily: FONT.head, fontSize: 14, color: P.ink },
  fAdd: { paddingHorizontal: 12, height: 28, borderRadius: 99, backgroundColor: EM[100], justifyContent: 'center' },
  fAddT: { fontFamily: FONT.semibold, fontSize: 12, color: EM[700] },
  doc: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, borderTopWidth: 1, borderTopColor: P.line },
  kyc: { backgroundColor: EM[50], borderRadius: 12, paddingHorizontal: 10, borderTopWidth: 0, marginTop: 4 },
  docT: { fontFamily: FONT.semibold, fontSize: 13, color: P.ink },
  docS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 1 },
  ib: { width: 32, height: 32, borderRadius: 10, backgroundColor: EM[100], alignItems: 'center', justifyContent: 'center' },
  empty: { fontFamily: FONT.regular, fontSize: 12, color: P.inkFaint, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: 99, borderWidth: 1, borderColor: P.line, backgroundColor: P.card, justifyContent: 'center' },
  chipSm: { paddingHorizontal: 12, height: 28, borderRadius: 99, borderWidth: 1, borderColor: P.line, justifyContent: 'center' },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipT: { fontFamily: FONT.medium, fontSize: 12.5, color: P.inkDim },
  two: { flexDirection: 'row', gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  tile: { width: '31%', flexGrow: 1, alignItems: 'center', gap: 6, padding: 10, borderRadius: 16, borderWidth: 1.5, borderColor: P.line, backgroundColor: P.card },
  tileOn: { borderColor: EM[500], backgroundColor: EM[50] },
  tileT: { fontFamily: FONT.semibold, fontSize: 11.5, color: P.ink, textAlign: 'center' },
  drop: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: EM[200], borderRadius: 16, padding: 12, marginBottom: 14 },
  dropOn: { borderStyle: 'solid', borderColor: EM[500], backgroundColor: EM[50] },
  dropT: { fontFamily: FONT.semibold, fontSize: 13.5, color: P.ink },
  dropS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
});
