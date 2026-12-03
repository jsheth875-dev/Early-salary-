/**
 * Insurance, Claude design. Same APIs:
 *   GET /api/insurance/recommendations/{eid}, GET /api/insurance/policies/{eid},
 *   POST /api/insurance/policies (with base64 document, max 2 MB),
 *   GET /api/insurance/policies/{id}/download, GET /api/group-health/employee/{eid}.
 * Family members and which policy belongs to whom stay on this device (same storage key).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { LinearGradient } from 'expo-linear-gradient';
import { readFileBase64 } from '../lib/readFileBase64';
import { BACKEND_URL } from '../constants';
import { useApiRevalidate } from '../lib/apiCache';
import { configureAuthHeader } from '../lib/auth';
import { Banner, Card, ClaudeScreen, Field, GhostButton, MenuRow, PrimaryButton, SectionTitle, Segmented, Skeleton } from '../components/claude/ui';
import { CountUp, Float, Reveal, ShineSweep } from '../components/claude/motion';
import { Glyph, LineIcon, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

type Cat = 'health' | 'life' | 'personal_accident';
type Member = { id: string; name: string; relationship: string };
const FAMILY_KEY = 'insurance_family_members';
const SELF: Member = { id: 'self', name: 'Myself', relationship: 'Primary' };
const RELS = ['Spouse', 'Child', 'Parent', 'Sibling'];
const META: Record<string, { title: string; short: string; glyph: Glyph; tone: Tone }> = {
  health: { title: 'Health insurance', short: 'Health', glyph: 'shield', tone: 'pink' },
  life: { title: 'Life insurance', short: 'Life', glyph: 'sparkle', tone: 'emerald' },
  personal_accident: { title: 'Personal accident', short: 'Accident', glyph: 'help', tone: 'gold' },
  vehicle: { title: 'Personal accident', short: 'Accident', glyph: 'help', tone: 'gold' },
};
const FREQ = [{ key: 'annually', label: 'Yearly' }, { key: 'half_yearly', label: 'Half-yearly' }, { key: 'quarterly', label: 'Quarterly' }];
const EMPTY = { provider_name: '', policy_number: '', coverage_amount: '', premium_amount: '', payment_frequency: 'annually', premium_paying_term: '', renewal_date: '', expiry_date: '', maturity_date: '' };
const MAX = 2 * 1024 * 1024;
const toB64 = async (file: any) => {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(file.uri)).blob();
    return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onloadend = () => res(String(r.result || '').split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
  }
  return readFileBase64(file.uri);
};

export default function MyInsurance() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [salary, setSalary] = useState(0);
  const [recs, setRecs] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [gh, setGh] = useState<any>(null);
  const [members, setMembers] = useState<Member[]>([SELF]);
  const [memberMap, setMemberMap] = useState<Record<string, Member>>({});
  const [view, setView] = useState<'home' | 'add'>('home');
  const [memberId, setMemberId] = useState('self');
  const [newName, setNewName] = useState('');
  const [newRel, setNewRel] = useState('');
  const [cat, setCat] = useState<Cat>('health');
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const st = JSON.parse((await AsyncStorage.getItem(FAMILY_KEY)) || 'null');
        if (st?.members?.length) setMembers(st.members.some((m: Member) => m.id === 'self') ? st.members : [SELF, ...st.members]);
        if (st?.policyMemberMap) setMemberMap(st.policyMemberMap);
      } catch { /* no saved family */ }
    })();
  }, []);
  const persist = (m: Member[], map: Record<string, Member>) => AsyncStorage.setItem(FAMILY_KEY, JSON.stringify({ members: m, policyMemberMap: map })).catch(() => undefined);

  const load = useCallback(async () => {
    try {
      await configureAuthHeader();
      const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null');
      if (!u) return;
      setUser(u);
      const [r, p, g] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/insurance/recommendations/${u.employee_id}`),
        axios.get(`${BACKEND_URL}/api/insurance/policies/${u.employee_id}`),
        axios.get(`${BACKEND_URL}/api/group-health/employee/${u.employee_id}`).catch(() => ({ data: null })),
      ]);
      setSalary(r.data.monthly_salary || u.monthly_salary || 0); setRecs(r.data.recommendations || []); setPolicies(p.data.policies || []); setGh(g.data);
    } catch { setMsg({ tone: 'danger', text: 'Could not load your insurance.' }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useApiRevalidate(['/api/employee/', '/api/group-health/employee/'], () => load());

  const totals = useMemo(() => ({
    cover: policies.reduce((n, x) => n + Number(x.coverage_amount || 0), 0),
    premium: policies.reduce((n, x) => n + Number(x.premium_amount || 0), 0),
    expiring: policies.filter((x) => { if (!x.expiry_date) return false; const d = Math.ceil((new Date(x.expiry_date).getTime() - Date.now()) / 86400000); return d >= 0 && d <= 30; }).length,
  }), [policies]);
  const member = members.find((m) => m.id === memberId) || SELF;
  const rec = recs.find((r) => r.category === cat);
  const up = (k: keyof typeof EMPTY, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const pick = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.length) return;
    if (Number(r.assets[0].size || 0) > MAX) { setMsg({ tone: 'danger', text: 'Please choose a file up to 2 MB.' }); return; }
    setMsg(null); setFile(r.assets[0]);
  };
  const save = async () => {
    const cover = parseFloat(form.coverage_amount) || 0;
    if (!form.provider_name.trim()) return setMsg({ tone: 'danger', text: 'Enter the insurer name.' });
    if (cover <= 0) return setMsg({ tone: 'danger', text: 'Enter a valid cover amount.' });
    if (!file) return setMsg({ tone: 'danger', text: 'Attach the policy document.' });
    setSaving(true); setMsg(null);
    try {
      const r = await axios.post(`${BACKEND_URL}/api/insurance/policies`, {
        employee_id: user?.employee_id, category: cat, provider_name: form.provider_name, policy_number: form.policy_number, coverage_amount: cover,
        premium_amount: parseFloat(form.premium_amount) || 0, payment_frequency: form.payment_frequency, premium_paying_term: cat === 'life' ? form.premium_paying_term : '',
        renewal_date: form.renewal_date, expiry_date: cat === 'life' ? '' : form.expiry_date, maturity_date: cat === 'life' ? form.maturity_date : '',
        document_name: file.name || 'policy-document.pdf', document_type: file.mimeType || 'application/pdf', document_base64: await toB64(file),
      });
      setPolicies((cur) => [r.data.policy, ...cur]);
      if (r.data.policy?.id != null) { const map = { ...memberMap, [String(r.data.policy.id)]: member }; setMemberMap(map); persist(members, map); }
      setForm(EMPTY); setFile(null); setView('home');
      setMsg({ tone: 'good', text: `Policy saved for ${member.name}.` });
    } catch (e: any) { setMsg({ tone: 'danger', text: e.response?.data?.detail || 'Failed to save the policy.' }); }
    finally { setSaving(false); }
  };
  const download = async (p: any) => {
    const url = `${BACKEND_URL}/api/insurance/policies/${p.id}/download`;
    try {
      if (Platform.OS === 'web') { const a = document.createElement('a'); a.href = url; a.setAttribute('download', p.document_name || 'policy-document.pdf'); document.body.appendChild(a); a.click(); a.remove(); return; }
      const fs = FileSystem as any;
      const out = await fs.downloadAsync(url, `${fs.documentDirectory}${(p.document_name || 'policy-document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_')}`);
      if (out.status !== 200) throw new Error('download');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(out.uri, { mimeType: p.document_type || 'application/pdf', dialogTitle: 'Policy document' });
    } catch { setMsg({ tone: 'danger', text: 'Failed to download the policy document.' }); }
  };

  if (view === 'add') {
    return (
      <ClaudeScreen title="Add a policy" subtitle={`For ${member.name}`} onBack={() => setView('home')}>
        {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
        <SectionTitle>Whose policy?</SectionTitle>
        <View style={s.chips}>
          {members.map((m) => <TouchableOpacity key={m.id} onPress={() => setMemberId(m.id)} style={[s.chip, memberId === m.id && s.chipOn]}><Text style={[s.chipT, memberId === m.id && { color: '#fff' }]}>{m.name}</Text></TouchableOpacity>)}
        </View>
        <Card>
          <View style={s.two}>
            <View style={{ flex: 1.3 }}><Field label="Add family member" value={newName} onChangeText={setNewName} placeholder="Name" /></View>
            <View style={{ flex: 1, paddingTop: 22 }}>
              <GhostButton title="Add" disabled={!newName.trim()} onPress={() => { const m = { id: `m_${Date.now()}`, name: newName.trim(), relationship: newRel || 'Family' }; const next = [...members, m]; setMembers(next); setMemberId(m.id); setNewName(''); setNewRel(''); persist(next, memberMap); }} />
            </View>
          </View>
          <View style={s.chips}>{RELS.map((r) => <TouchableOpacity key={r} onPress={() => setNewRel(newRel === r ? '' : r)} style={[s.chipSm, newRel === r && s.chipOn]}><Text style={[s.chipT, newRel === r && { color: '#fff' }]}>{r}</Text></TouchableOpacity>)}</View>
        </Card>
        <SectionTitle>Type</SectionTitle>
        <Segmented<Cat> options={[{ key: 'health', label: 'Health' }, { key: 'life', label: 'Life' }, { key: 'personal_accident', label: 'Accident' }]} value={cat} onChange={(k) => setCat(k)} />
        {rec ? (
          <Card style={{ backgroundColor: EM[50], borderColor: EM[100] }}>
            <Text style={s.recL}>Recommended for you</Text>
            <Text style={s.recV}>{money(rec.recommended_cover)}</Text>
            <Text style={s.recS}>{rec.reason}</Text>
            <TouchableOpacity onPress={() => up('coverage_amount', String(Math.round(rec.recommended_cover)))} style={s.use}><Text style={s.useT}>Use this cover</Text></TouchableOpacity>
          </Card>
        ) : null}
        <Card>
          <Field label="Insurer" value={form.provider_name} onChangeText={(v) => up('provider_name', v)} placeholder="e.g. HDFC ERGO" />
          <Field label="Policy number" value={form.policy_number} onChangeText={(v) => up('policy_number', v)} placeholder="Optional" />
          <View style={s.two}>
            <View style={{ flex: 1 }}><Field label="Cover" value={form.coverage_amount} onChangeText={(v) => up('coverage_amount', v.replace(/[^\d]/g, ''))} prefix="₹" keyboardType="number-pad" /></View>
            <View style={{ flex: 1 }}><Field label="Premium" value={form.premium_amount} onChangeText={(v) => up('premium_amount', v.replace(/[^\d]/g, ''))} prefix="₹" keyboardType="number-pad" /></View>
          </View>
          <Text style={s.label}>Premium paid</Text>
          <Segmented options={FREQ} value={form.payment_frequency} onChange={(k) => up('payment_frequency', k)} />
          <View style={s.two}>
            <View style={{ flex: 1 }}><Field label="Renewal date" value={form.renewal_date} onChangeText={(v) => up('renewal_date', v)} placeholder="YYYY-MM-DD" maxLength={10} /></View>
            {cat === 'life'
              ? <View style={{ flex: 1 }}><Field label="Maturity date" value={form.maturity_date} onChangeText={(v) => up('maturity_date', v)} placeholder="YYYY-MM-DD" maxLength={10} /></View>
              : <View style={{ flex: 1 }}><Field label="Expiry date" value={form.expiry_date} onChangeText={(v) => up('expiry_date', v)} placeholder="YYYY-MM-DD" maxLength={10} /></View>}
          </View>
          {cat === 'life' ? <Field label="Premium paying term (years)" value={form.premium_paying_term} onChangeText={(v) => up('premium_paying_term', v.replace(/\D/g, ''))} keyboardType="number-pad" /> : null}
          <TouchableOpacity onPress={pick} style={[s.drop, file && s.dropOn]} accessibilityRole="button">
            <TileIcon glyph={file ? 'check' : 'upload'} tone={file ? 'emerald' : 'titanium'} size={40} />
            <View style={{ flex: 1 }}><Text style={s.dropT} numberOfLines={1}>{file ? file.name : 'Attach policy document'}</Text><Text style={s.dropS}>PDF or image, up to 2 MB</Text></View>
          </TouchableOpacity>
          <PrimaryButton title="Save policy" loading={saving} onPress={save} />
        </Card>
      </ClaudeScreen>
    );
  }

  return (
    <ClaudeScreen title="Insurance" subtitle="Protect what matters"
      right={<TouchableOpacity onPress={() => { setView('add'); setMsg(null); }} style={s.add} accessibilityLabel="Add policy"><LineIcon glyph="plus" size={18} color="#fff" /></TouchableOpacity>}>
      {loading ? <Skeleton rows={3} /> : (
        <>
          <Reveal>
            <View style={s.hero}>
              <LinearGradient colors={[EM[700], EM[800], EM[900]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <ShineSweep delay={700} />
              <View style={{ flex: 1 }}>
                <Text style={s.eyebrow}>TOTAL COVER</Text>
                <CountUp value={totals.cover} format={(n) => money(n)} style={s.heroAmt} />
                <Text style={s.heroS}>{policies.length} polic{policies.length === 1 ? 'y' : 'ies'} · {money(totals.premium)} premium{totals.expiring ? ` · ${totals.expiring} expiring soon` : ''}</Text>
              </View>
              <Float amplitude={4}><Image source={require('../assets/images/claude/locker-insurance.png')} style={s.art} resizeMode="contain" /></Float>
            </View>
          </Reveal>
          {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
          {gh?.enabled ? (
            <Card><MenuRow icon="shield-checkmark-outline" title="Corporate group health" subtitle="Add family and view your health card" onPress={() => router.push('/group-health')} last /></Card>
          ) : null}
          {recs.length ? (
            <>
              <SectionTitle>Recommended cover{salary ? ` · salary ${money(salary)}` : ''}</SectionTitle>
              <View style={s.recRow}>
                {recs.filter((r) => META[r.category]).slice(0, 3).map((r) => (
                  <View key={r.category} style={s.recTile}>
                    <TileIcon glyph={META[r.category].glyph} tone={META[r.category].tone} size={36} />
                    <Text style={s.recTileL}>{META[r.category].short}</Text>
                    <Text style={s.recTileV}>{money(r.recommended_cover)}</Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}
          <SectionTitle>Your policies</SectionTitle>
          {policies.length === 0 ? (
            <Card><Text style={s.empty}>No policies yet. Add one to keep the document and renewal date handy.</Text><PrimaryButton title="Add a policy" onPress={() => setView('add')} /></Card>
          ) : policies.map((p, i) => {
            const m = META[p.category] || META.health;
            const who = memberMap[String(p.id)];
            return (
              <Card key={p.id} index={Math.min(i + 1, 8)}>
                <View style={s.pRow}>
                  <TileIcon glyph={m.glyph} tone={m.tone} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.pT} numberOfLines={1}>{p.provider_name}</Text>
                    <Text style={s.pS}>{m.title}{p.policy_number ? ` · ${p.policy_number}` : ''}{who ? ` · ${who.name}` : ''}</Text>
                  </View>
                  <Text style={s.pA}>{money(p.coverage_amount)}</Text>
                </View>
                <Text style={s.pMeta}>
                  {money(p.premium_amount)} {(p.payment_frequency || 'annually').replace('_', '-')}
                  {p.renewal_date ? ` · Renews ${p.renewal_date}` : ''}{p.expiry_date ? ` · Expires ${p.expiry_date}` : ''}{p.maturity_date ? ` · Matures ${p.maturity_date}` : ''}
                </Text>
                <TouchableOpacity onPress={() => download(p)} style={s.dl}><LineIcon glyph="upload" size={13} color={EM[700]} /><Text style={s.dlT}>Policy document</Text></TouchableOpacity>
              </Card>
            );
          })}
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  add: { width: 38, height: 38, borderRadius: 12, backgroundColor: EM[700], alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: 24, padding: 18, overflow: 'hidden', marginBottom: 14, flexDirection: 'row', alignItems: 'center', minHeight: 130 },
  eyebrow: { fontFamily: FONT.semibold, fontSize: 10.5, letterSpacing: 0.8, color: EM[200] },
  heroAmt: { fontFamily: FONT.headBold, fontSize: 28, color: '#fff', marginTop: 2 },
  heroS: { fontFamily: FONT.regular, fontSize: 12, color: EM[100], marginTop: 4 },
  art: { width: 92, height: 92 },
  recRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  recTile: { flex: 1, backgroundColor: P.card, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: P.line, gap: 4 },
  recTileL: { fontFamily: FONT.medium, fontSize: 11.5, color: P.inkDim, marginTop: 4 },
  recTileV: { fontFamily: FONT.head, fontSize: 13.5, color: P.ink },
  empty: { fontFamily: FONT.regular, fontSize: 13, color: P.inkDim, marginBottom: 12 },
  pRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pT: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
  pS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  pA: { fontFamily: FONT.headBold, fontSize: 14, color: P.ink },
  pMeta: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkFaint, marginTop: 10 },
  dl: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, backgroundColor: EM[100], paddingHorizontal: 12, height: 30, borderRadius: 99 },
  dlT: { fontFamily: FONT.semibold, fontSize: 12, color: EM[700] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: 99, borderWidth: 1, borderColor: P.line, backgroundColor: P.card, justifyContent: 'center' },
  chipSm: { paddingHorizontal: 12, height: 28, borderRadius: 99, borderWidth: 1, borderColor: P.line, justifyContent: 'center' },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipT: { fontFamily: FONT.medium, fontSize: 12.5, color: P.inkDim },
  two: { flexDirection: 'row', gap: 10 },
  label: { fontFamily: FONT.bold, fontSize: 12, color: P.inkDim, marginBottom: 6 },
  recL: { fontFamily: FONT.medium, fontSize: 12, color: EM[800] },
  recV: { fontFamily: FONT.headBold, fontSize: 22, color: EM[900], marginTop: 2 },
  recS: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginTop: 4, lineHeight: 17 },
  use: { alignSelf: 'flex-start', marginTop: 10, backgroundColor: EM[700], paddingHorizontal: 14, height: 30, borderRadius: 99, justifyContent: 'center' },
  useT: { fontFamily: FONT.semibold, fontSize: 12, color: '#fff' },
  drop: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: EM[200], borderRadius: 16, padding: 12, marginBottom: 14 },
  dropOn: { borderStyle: 'solid', borderColor: EM[500], backgroundColor: EM[50] },
  dropT: { fontFamily: FONT.semibold, fontSize: 13.5, color: P.ink },
  dropS: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
});
