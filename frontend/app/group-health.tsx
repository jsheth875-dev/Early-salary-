/**
 * Group health insurance, Claude design. Same APIs:
 *   GET /api/group-health/employee/{eid}, POST /api/group-health/family-members,
 *   DELETE /api/group-health/family-members/{id}, GET /api/group-health/cards/{id}/download
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useApiRevalidate } from '../lib/apiCache';
import { Banner, Card, ClaudeScreen, Field, GhostButton, HeroCard, PrimaryButton, SectionTitle, Skeleton, StateBlock } from '../components/claude/ui';
import { LineIcon, TileIcon } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P } from '../lib/emerald';
import { router } from 'expo-router';

const REL: Record<string, string> = { spouse: 'Spouse', child: 'Child', parent: 'Parent' };

export default function GroupHealth() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState({ name: '', dob: '', relation: 'spouse' });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem('user');
      const u = raw ? JSON.parse(raw) : null;
      setUser(u);
      if (!u?.employee_id) return;
      const r = await axios.get(`${BACKEND_URL}/api/group-health/employee/${u.employee_id}`);
      setData(r.data);
      const allowed = r.data.allowed_relations || [];
      if (allowed.length) setForm((f) => ({ ...f, relation: allowed.includes(f.relation) ? f.relation : allowed[0] }));
    } catch { setError('Unable to load group health details.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useApiRevalidate(['/api/group-health/employee/', '/api/employee/'], () => load());

  const add = async () => {
    setError(''); setMsg('');
    if (!form.name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(form.dob.trim())) return setError('Enter the full name and date of birth (YYYY-MM-DD).');
    setBusy(true);
    try {
      await axios.post(`${BACKEND_URL}/api/group-health/family-members`, { employee_id: user.employee_id, name: form.name.trim(), dob: form.dob.trim(), relation: form.relation });
      setForm({ name: '', dob: '', relation: data.allowed_relations?.[0] || 'spouse' });
      setMsg('Family member added.');
      await load();
    } catch (e: any) { setError(e.response?.data?.detail || 'Failed to save family member.'); }
    finally { setBusy(false); }
  };
  const remove = async (m: any) => {
    setError('');
    try { await axios.delete(`${BACKEND_URL}/api/group-health/family-members/${m.id}?employee_id=${user.employee_id}`); await load(); }
    catch (e: any) { setError(e.response?.data?.detail || 'Failed to delete family member.'); }
  };
  const openCard = () => {
    const card = data?.health_card;
    if (!card?.id) return;
    const url = `${BACKEND_URL}/api/group-health/cards/${card.id}/download?employee_id=${user.employee_id}`;
    if (Platform.OS === 'web') window.open(url, '_blank');
    else setMsg('Open the app on the web to download your health card.');
  };

  const program = data?.program || {};
  const allowed: string[] = data?.allowed_relations || [];
  const locked = program.enrollment_locked;
  const tier = data?.coverage_options?.[program.selected_coverage_tier]?.label;

  return (
    <ClaudeScreen title="Group health" subtitle="Corporate cover for you and family" onRefresh={load} refreshing={false}>
      {loading ? <Skeleton rows={3} /> : !data?.enabled ? (
        <StateBlock
          glyph="shield"
          tone="titanium"
          title={data?.facility_disabled ? 'Group health is unavailable' : 'Group health isn’t open yet'}
          body={data?.facility_disabled ? (data?.reason || 'Group health is switched off for your employer.') : 'Your employer hasn’t chosen a group health plan yet.'}
        >
          <GhostButton title="Back" onPress={() => router.back()} />
        </StateBlock>
      ) : (
        <>
          <HeroCard eyebrow="Your plan" title={tier || 'Selected coverage'} subtitle={locked ? 'Family details are locked: the quotation has been sent.' : 'Add eligible family members before the quotation.'} icon="shield-checkmark-outline" />
          {error ? <Banner tone="danger">{error}</Banner> : null}
          {msg ? <Banner tone="good">{msg}</Banner> : null}

          <SectionTitle>Family</SectionTitle>
          <Card index={1}>
            {(data.family_members || []).length === 0 ? <Text style={s.muted}>No family members added yet.</Text> : data.family_members.map((m: any, i: number) => (
              <View key={m.id} style={[s.member, i > 0 && s.divider]}>
                <TileIcon glyph="user" tone={m.relation === 'child' ? 'pink' : m.relation === 'parent' ? 'gold' : 'violet'} size={38} />
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{m.name}</Text>
                  <Text style={s.muted}>{REL[m.relation] || m.relation} · Born {m.dob}</Text>
                </View>
                {!locked ? (
                  <TouchableOpacity onPress={() => remove(m)} style={s.del} accessibilityLabel={`Remove ${m.name}`}>
                    <LineIcon glyph="plus" size={14} color={P.danger} />
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </Card>

          {allowed.length > 0 && !locked ? (
            <Card index={2}>
              <Text style={s.cardTitle}>Add a family member</Text>
              <View style={s.chips}>
                {allowed.map((r) => (
                  <TouchableOpacity key={r} onPress={() => setForm({ ...form, relation: r })} style={[s.chip, form.relation === r && s.chipOn]} accessibilityState={{ selected: form.relation === r }}>
                    <Text style={[s.chipText, form.relation === r && { color: '#fff' }]}>{REL[r] || r}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Field label="Full name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} placeholder="As on ID" />
              <Field label="Date of birth" value={form.dob} onChangeText={(dob) => setForm({ ...form, dob })} placeholder="YYYY-MM-DD" maxLength={10} />
              <PrimaryButton title="Add member" loading={busy} onPress={add} />
            </Card>
          ) : null}

          <SectionTitle>Health card</SectionTitle>
          <Card index={3}>
            <View style={s.member}>
              <TileIcon glyph="card" tone="sapphire" size={42} />
              <View style={{ flex: 1 }}>
                <Text style={s.name}>E-card</Text>
                <Text style={s.muted}>{data.health_card ? 'Ready to download' : 'Appears here once your admin uploads it'}</Text>
              </View>
            </View>
            {data.health_card ? <View style={{ marginTop: 10 }}><GhostButton title="View / download" onPress={openCard} /></View> : null}
          </Card>
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  cardTitle: { fontFamily: FONT.head, fontSize: 15, color: P.ink, marginBottom: 10 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: P.line },
  name: { fontFamily: FONT.semibold, fontSize: 14, color: P.ink },
  muted: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginTop: 2 },
  del: { width: 32, height: 32, borderRadius: 10, backgroundColor: P.dangerBg, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '45deg' }] },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 14, height: 32, borderRadius: 99, borderWidth: 1, borderColor: P.line, justifyContent: 'center', backgroundColor: P.card },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipText: { fontFamily: FONT.medium, fontSize: 12.5, color: P.inkDim },
});
