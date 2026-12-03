/**
 * Admin → App features and banners (Claude design). Uses the existing admin login and role.
 *   GET/PUT /api/v2/admin/features[/{key}]   enable / disable each new feature for everyone,
 *                                             selected employers or selected employees
 *   GET/POST/PUT /api/v2/admin/banners        home scrolling banner content
 * The server enforces both (a disabled feature is refused by its API, not only hidden).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { FONT } from '../lib/fonts';
import { EM, P } from '../lib/emerald';
import { Banner, Card, ClaudeScreen, Field, GhostButton, PrimaryButton, SectionTitle, Segmented, Skeleton } from '../components/claude/ui';
import { GLYPHS, TONES, TileIcon, Glyph, Tone } from '../components/claude/icons';

type Feature = { key: string; label: string; enabled: boolean; scope: 'all' | 'employers' | 'employees'; employer_ids: string[]; employee_ids: string[] };
type BannerRow = { id: string; title: string; subtitle: string; cta: string; route: string; tone: string; glyph: string; order: number; active: boolean; starts_on?: string; ends_on?: string };
type Tab = 'features' | 'banners';

export default function AdminFeatures() {
  const [tab, setTab] = useState<Tab>('features');
  const [features, setFeatures] = useState<Feature[] | null>(null);
  const [banners, setBanners] = useState<BannerRow[] | null>(null);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [f, b] = await Promise.all([axios.get(`${BACKEND_URL}/api/v2/admin/features`), axios.get(`${BACKEND_URL}/api/v2/admin/banners`)]);
      setFeatures(f.data?.features || []); setBanners(b.data?.banners || []);
    } catch (e: any) { setError(e?.response?.data?.detail || 'Could not load settings (admin access required).'); setFeatures([]); setBanners([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const saveFeature = async (f: Feature) => {
    setOk(''); setError('');
    try { const r = await axios.put(`${BACKEND_URL}/api/v2/admin/features/${f.key}`, f); setFeatures(r.data?.features || features); setOk(`Saved: ${f.label}`); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not save.'); }
  };
  const saveBanner = async (b: BannerRow, isNew: boolean) => {
    setOk(''); setError('');
    try {
      if (isNew) await axios.post(`${BACKEND_URL}/api/v2/admin/banners`, b); else await axios.put(`${BACKEND_URL}/api/v2/admin/banners/${b.id}`, b);
      setOk(`Saved banner: ${b.title}`); load();
    } catch (e: any) { setError(e?.response?.data?.detail || 'Could not save the banner.'); }
  };

  return (
    <ClaudeScreen title="App features and banners" subtitle="Admin">
      <Segmented<Tab> options={[{ key: 'features', label: 'Features' }, { key: 'banners', label: 'Home banners' }]} value={tab} onChange={setTab} />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {ok ? <Banner tone="good">{ok}</Banner> : null}
      {tab === 'features' ? (
        features === null ? <Skeleton rows={4} /> : features.map((f, i) => <FeatureCard key={f.key} f={f} index={i} onSave={saveFeature} />)
      ) : banners === null ? <Skeleton rows={3} /> : (
        <>
          {banners.map((b, i) => <BannerEditor key={b.id} b={b} index={i} onSave={(x) => saveBanner(x, false)} />)}
          <SectionTitle>New banner</SectionTitle>
          <BannerEditor b={{ id: 'new', title: '', subtitle: '', cta: 'Open', route: '/dashboard', tone: 'royal', glyph: 'sparkle', order: 10, active: true }} index={banners.length} onSave={(x) => saveBanner(x, true)} isNew />
        </>
      )}
    </ClaudeScreen>
  );
}

function FeatureCard({ f, index, onSave }: { f: Feature; index: number; onSave: (f: Feature) => void }) {
  const [x, setX] = useState<Feature>(f);
  useEffect(() => setX(f), [f]);
  const ids = x.scope === 'employers' ? x.employer_ids : x.employee_ids;
  return (
    <Card index={index}>
      <View style={s.row}>
        <Text style={s.title}>{x.label}</Text>
        <Switch value={x.enabled} onValueChange={(v) => setX({ ...x, enabled: v })} trackColor={{ true: EM[500], false: P.line }} thumbColor="#fff" accessibilityLabel={x.label} />
      </View>
      {x.enabled ? (
        <>
          <Segmented options={[{ key: 'all', label: 'Everyone' }, { key: 'employers', label: 'Employers' }, { key: 'employees', label: 'Employees' }]} value={x.scope} onChange={(k) => setX({ ...x, scope: k as Feature['scope'] })} />
          {x.scope !== 'all' ? (
            <View style={{ marginBottom: 10 }}>
              <Text style={s.label}>{x.scope === 'employers' ? 'Employer IDs' : 'Employee IDs'} (comma separated)</Text>
              <TextInput
                value={ids.join(', ')}
                onChangeText={(t) => { const list = t.split(',').map((v) => v.trim()).filter(Boolean); setX(x.scope === 'employers' ? { ...x, employer_ids: list } : { ...x, employee_ids: list }); }}
                style={s.input}
                multiline
                accessibilityLabel="IDs"
              />
            </View>
          ) : null}
        </>
      ) : <Text style={s.hint}>Off for everyone. Its screens and API are blocked.</Text>}
      <PrimaryButton title="Save" onPress={() => onSave(x)} />
    </Card>
  );
}

function BannerEditor({ b, index, onSave, isNew }: { b: BannerRow; index: number; onSave: (b: BannerRow) => void; isNew?: boolean }) {
  const [x, setX] = useState<BannerRow>(b);
  const tone = (x.tone in TONES ? x.tone : 'royal') as Tone;
  const glyph = (x.glyph in GLYPHS ? x.glyph : 'sparkle') as Glyph;
  return (
    <Card index={index}>
      <View style={s.row}>
        <TileIcon glyph={glyph} tone={tone} size={44} />
        <Text style={[s.title, { flex: 1, marginLeft: 10 }]} numberOfLines={1}>{x.title || 'New banner'}</Text>
        {!isNew ? <Switch value={x.active} onValueChange={(v) => setX({ ...x, active: v })} trackColor={{ true: EM[500], false: P.line }} thumbColor="#fff" accessibilityLabel="Active" /> : null}
      </View>
      <Field label="Title" value={x.title} onChangeText={(t) => setX({ ...x, title: t })} maxLength={60} />
      <Field label="Subtitle" value={x.subtitle} onChangeText={(t) => setX({ ...x, subtitle: t })} maxLength={120} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Button" value={x.cta} onChangeText={(t) => setX({ ...x, cta: t })} maxLength={20} /></View>
        <View style={{ flex: 1 }}><Field label="Opens (in-app path)" value={x.route} onChangeText={(t) => setX({ ...x, route: t })} maxLength={80} /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Colour" value={x.tone} onChangeText={(t) => setX({ ...x, tone: t })} hint={Object.keys(TONES).join(', ')} /></View>
        <View style={{ flex: 1 }}><Field label="Icon" value={x.glyph} onChangeText={(t) => setX({ ...x, glyph: t })} hint="e.g. folder, target, shield, card, gift" /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Order" value={String(x.order)} onChangeText={(t) => setX({ ...x, order: Number(t.replace(/\D/g, '')) || 0 })} keyboardType="number-pad" /></View>
        <View style={{ flex: 1 }}><Field label="Ends on (YYYY-MM-DD)" value={x.ends_on || ''} onChangeText={(t) => setX({ ...x, ends_on: t })} maxLength={10} /></View>
      </View>
      {isNew ? <PrimaryButton title="Add banner" disabled={!x.title.trim()} onPress={() => onSave(x)} /> : <GhostButton title="Save banner" onPress={() => onSave(x)} />}
    </Card>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  title: { fontFamily: FONT.head, fontSize: 14, color: P.ink, flexShrink: 1 },
  label: { fontFamily: FONT.semibold, fontSize: 12, color: P.inkDim, marginBottom: 6 },
  input: { fontFamily: FONT.regular, borderWidth: 1.5, borderColor: P.line, borderRadius: 12, padding: 10, minHeight: 60, color: P.ink, textAlignVertical: 'top' },
  hint: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginBottom: 10 },
});
