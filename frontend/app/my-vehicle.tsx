/**
 * Vehicle module, Claude design. Live RC lookup (VAHAN via Surepass) through the same API:
 * POST /api/vehicle/lookup. Vehicles are kept on this device (same storage keys as before, so
 * nothing already saved is lost). Shows RC, insurance and PUC validity with expiry nudges.
 * Admin switch: "vehicle_locker" (enforced by the server on the lookup).
 */
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { LinearGradient } from 'expo-linear-gradient';
import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { featureOn, useAppMode } from '../lib/appMode';
import { Banner, Card, ClaudeScreen, Field, GhostButton, KeyValue, PrimaryButton, SectionTitle, StateBlock } from '../components/claude/ui';
import { Float, Pulse, Reveal, ShineSweep } from '../components/claude/motion';
import { LineIcon, TileIcon } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P } from '../lib/emerald';

type Vehicle = {
  regNo: string; model: string; colour: string; owner: string; fuel: string; regDate: string; rcStatus: string;
  insuranceDate: string; insuranceStatus: 'Valid' | 'Expired'; pucDate: string; pucStatus: 'Valid' | 'Expired';
  maker?: string; modelName?: string; bodyType?: string; vehicleClass?: string; lastService?: string;
};
const STORAGE_KEY = 'my_vehicle_data';
const LIST_KEY = 'my_vehicles_list';
const norm = (v: string) => v.trim().toUpperCase().replace(/\s+/g, '');
const validReg = (v: string) => /^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$/.test(norm(v));
const fmtReg = (r: string) => { const m = norm(r).match(/^([A-Z]{2})([0-9]{1,2})([A-Z]{1,3})([0-9]{4})$/); return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : r; };
const tc = (v: string) => (v || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
const parseD = (v: string) => { const d = new Date((v || '').trim().replace(/-/g, ' ')); return Number.isNaN(d.getTime()) ? null : d; };
const fmtD = (v: string) => { const d = parseD(v); return d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : (v || '—'); };
const daysTo = (v: string) => { const d = parseD(v); return d ? Math.ceil((d.getTime() - Date.now()) / 86400000) : null; };

type Phase = 'home' | 'enter' | 'fetching' | 'confirm';

export default function MyVehicle() {
  const params = useLocalSearchParams<{ reg?: string; add?: string }>();
  const mode = useAppMode();
  const [list, setList] = useState<Vehicle[]>([]);
  const [sel, setSel] = useState('');
  const [phase, setPhase] = useState<Phase>('home');
  const [reg, setReg] = useState('');
  const [found, setFound] = useState<Vehicle | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [service, setService] = useState('');
  const [editService, setEditService] = useState(false);
  const v = list.find((x) => norm(x.regNo) === sel) || list[0] || null;

  useEffect(() => {
    (async () => {
      try {
        let l: Vehicle[] = JSON.parse((await AsyncStorage.getItem(LIST_KEY)) || '[]') || [];
        if (!l.length) { const old = await AsyncStorage.getItem(STORAGE_KEY); if (old) l = [JSON.parse(old)]; }
        l = l.filter((x) => x && x.regNo);
        setList(l);
        const want = norm(String(params.reg || ''));
        setSel(want && l.some((x) => norm(x.regNo) === want) ? want : l[0] ? norm(l[0].regNo) : '');
      } catch { /* empty */ }
      if (params.add === '1') setPhase('enter');
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (next: Vehicle[]) => {
    setList(next);
    try {
      await AsyncStorage.setItem(LIST_KEY, JSON.stringify(next));
      if (next[0]) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next[0])); else await AsyncStorage.removeItem(STORAGE_KEY);
    } catch { /* storage unavailable */ }
  };
  const upsert = (x: Vehicle) => {
    const k = norm(x.regNo);
    const i = list.findIndex((y) => norm(y.regNo) === k);
    save(i >= 0 ? list.map((y, j) => (j === i ? { ...y, ...x, lastService: x.lastService ?? y.lastService } : y)) : [...list, x]);
    setSel(k);
  };

  const lookup = async (r: string, refresh = false) => {
    setError(''); setMsg('');
    setPhase('fetching');
    try {
      await configureAuthHeader();
      const res = await axios.post(`${BACKEND_URL}/api/vehicle/lookup`, { registration_number: norm(r) }, { timeout: 60000 });
      const data: Vehicle = res.data?.vehicle;
      if (!data?.regNo) throw new Error('empty');
      if (refresh) { upsert(data); setPhase('home'); setMsg('Updated from VAHAN.'); }
      else { setFound(data); setPhase('confirm'); }
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      setError(typeof d === 'string' ? d : e?.code === 'ECONNABORTED' ? 'The lookup took too long. Please try again.' : e?.response?.status === 401 ? 'Your session has expired. Please log in again.' : 'Could not fetch the vehicle details. Please try again.');
      setPhase(refresh ? 'home' : 'enter');
    }
  };

  if (mode && !featureOn(mode, 'vehicle_locker')) {
    return <ClaudeScreen title="My vehicles"><StateBlock glyph="vehicleClaude" tone="titanium" title="Not available" body="The vehicle module isn't switched on for your account." /></ClaudeScreen>;
  }

  const back = () => (phase === 'home' ? (router.canGoBack() ? router.back() : router.replace('/dashboard')) : setPhase(phase === 'confirm' ? 'enter' : 'home'));

  return (
    <ClaudeScreen title={phase === 'home' ? 'My vehicles' : 'Add a vehicle'} subtitle={phase === 'home' ? 'RC, insurance and PUC' : 'Live from VAHAN'} onBack={back}
      right={phase === 'home' && list.length ? <TouchableOpacity onPress={() => { setReg(''); setPhase('enter'); }} style={s.add} accessibilityLabel="Add a vehicle"><LineIcon glyph="plus" size={18} color="#fff" /></TouchableOpacity> : undefined}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {msg ? <Banner tone="good">{msg}</Banner> : null}

      {phase === 'enter' ? (
        <Card>
          <View style={{ alignItems: 'center', marginBottom: 14 }}><Float amplitude={4}><TileIcon glyph="vehicleClaude" tone="cyan" size={78} /></Float></View>
          <Text style={s.h}>Enter the registration number</Text>
          <Text style={s.p}>We fetch the RC, insurance and PUC from VAHAN.</Text>
          <View style={s.plate}>
            <View style={s.plateIn}><Text style={s.plateIN}>IND</Text></View>
            <Field label="" value={reg} onChangeText={(t) => setReg(t.toUpperCase().replace(/[^A-Z0-9 ]/g, ''))} placeholder="MH 02 AB 1234" maxLength={13} />
          </View>
          {reg && !validReg(reg) ? <Text style={s.hint}>Format: state, district, series, number (e.g. MH02AB1234).</Text> : null}
          <PrimaryButton title="Fetch details" disabled={!validReg(reg)} onPress={() => lookup(reg)} />
        </Card>
      ) : null}

      {phase === 'fetching' ? (
        <StateBlock glyph="vehicleClaude" tone="cyan" title="Reading your RC…" body="Connecting to VAHAN and checking insurance and PUC. This can take up to a minute." />
      ) : null}

      {phase === 'confirm' && found ? (
        <>
          <PlateCard v={found} />
          <Card>
            <KeyValue label="Owner" value={tc(found.owner)} />
            <KeyValue label="Model" value={found.modelName || found.model || '—'} />
            <KeyValue label="Fuel" value={tc(found.fuel)} />
            <KeyValue label="Registered" value={fmtD(found.regDate)} />
          </Card>
          <Banner tone="info">Is this your vehicle? It’s saved on this phone only.</Banner>
          <PrimaryButton title="Save vehicle" onPress={() => { upsert(found); setFound(null); setPhase('home'); setMsg('Vehicle added.'); }} />
          <View style={{ height: 10 }} />
          <GhostButton title="Not mine" onPress={() => setPhase('enter')} />
        </>
      ) : null}

      {phase === 'home' && !v ? (
        <StateBlock glyph="vehicleClaude" tone="cyan" title="Add your vehicle" body="Keep the RC, insurance and PUC in one place. We remind you before they expire.">
          <PrimaryButton title="Add a vehicle" onPress={() => setPhase('enter')} />
        </StateBlock>
      ) : null}

      {phase === 'home' && v ? (
        <>
          {list.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
              {list.map((x) => {
                const on = norm(x.regNo) === norm(v.regNo);
                return (
                  <TouchableOpacity key={x.regNo} onPress={() => setSel(norm(x.regNo))} style={[s.chip, on && s.chipOn]} accessibilityState={{ selected: on }}>
                    <Text style={[s.chipT, on && { color: '#fff' }]}>{fmtReg(x.regNo)}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
          <PlateCard v={v} />
          <SectionTitle>Status</SectionTitle>
          <View style={s.status}>
            <StatusTile label="RC" date="" status={/active/i.test(v.rcStatus || '') ? 'Valid' : (v.rcStatus ? tc(v.rcStatus) : '—')} ok={/active/i.test(v.rcStatus || '')} />
            <StatusTile label="Insurance" date={v.insuranceDate} status={v.insuranceStatus} ok={v.insuranceStatus === 'Valid'} />
            <StatusTile label="PUC" date={v.pucDate} status={v.pucStatus} ok={v.pucStatus === 'Valid'} />
          </View>
          <SectionTitle>Details</SectionTitle>
          <Card>
            <KeyValue label="Maker" value={v.maker || '—'} />
            <KeyValue label="Model" value={v.modelName || v.model || '—'} />
            {v.bodyType ? <KeyValue label="Body type" value={v.bodyType} /> : null}
            <KeyValue label="Fuel" value={tc((v.fuel || '').replace(/\s*\/\s*/g, ' + '))} />
            <KeyValue label="Colour" value={tc(v.colour)} />
            <KeyValue label="Owner" value={tc(v.owner)} />
            <KeyValue label="Registered on" value={fmtD(v.regDate)} />
          </Card>
          <SectionTitle>Service</SectionTitle>
          <Card>
            {editService ? (
              <>
                <Field label="Last service date" value={service} onChangeText={setService} placeholder="e.g. 12 Mar 2026" maxLength={20} />
                <PrimaryButton title="Save" onPress={() => { upsert({ ...v, lastService: service.trim() }); setEditService(false); }} />
              </>
            ) : (
              <TouchableOpacity onPress={() => { setService(v.lastService || ''); setEditService(true); }} style={s.svc} accessibilityRole="button">
                <TileIcon glyph="settings" tone="gold" size={38} />
                <View style={{ flex: 1 }}><Text style={s.svcT}>Last service</Text><Text style={s.svcS}>{v.lastService || 'Add date'}</Text></View>
                <LineIcon glyph="chev" size={16} color={P.inkFaint} />
              </TouchableOpacity>
            )}
          </Card>
          <View style={{ gap: 10 }}>
            <GhostButton title="Refresh from VAHAN" onPress={() => lookup(v.regNo, true)} />
            <TouchableOpacity onPress={() => { const k = norm(v.regNo); const next = list.filter((x) => norm(x.regNo) !== k); save(next); setSel(next[0] ? norm(next[0].regNo) : ''); setMsg('Vehicle removed.'); }} style={s.remove}>
              <Text style={s.removeT}>Remove this vehicle</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : null}
    </ClaudeScreen>
  );
}

function PlateCard({ v }: { v: Vehicle }) {
  return (
    <Reveal>
      <View style={s.hero}>
        <LinearGradient colors={[EM[700], EM[800], EM[900]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={s.glow} />
        <ShineSweep delay={700} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>{(v.maker || 'Vehicle').toUpperCase()}</Text>
            <Text style={s.model} numberOfLines={2}>{v.modelName || v.model || 'Your vehicle'}</Text>
            <View style={s.regPlate}><Text style={s.regText}>{fmtReg(v.regNo)}</Text></View>
          </View>
          <Float amplitude={4}><TileIcon glyph="vehicleClaude" tone="cyan" size={72} /></Float>
        </View>
      </View>
    </Reveal>
  );
}

function StatusTile({ label, date, status, ok }: { label: string; date: string; status: string; ok: boolean }) {
  const d = date ? daysTo(date) : null;
  const soon = ok && d !== null && d <= 30;
  const color = !ok ? P.danger : soon ? P.warn : P.good;
  return (
    <View style={[s.tile, { borderColor: !ok ? '#F1C9C5' : soon ? '#EBD9B4' : EM[200] }]}>
      <View style={s.tileHead}>{!ok || soon ? <Pulse color={color} size={7} /> : <View style={[s.dot, { backgroundColor: color }]} />}<Text style={s.tileL}>{label}</Text></View>
      <Text style={[s.tileS, { color }]}>{!ok ? 'Expired' : soon ? `${d} days left` : status}</Text>
      {date ? <Text style={s.tileD}>{fmtD(date)}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  add: { width: 38, height: 38, borderRadius: 12, backgroundColor: EM[700], alignItems: 'center', justifyContent: 'center' },
  h: { fontFamily: FONT.head, fontSize: 17, color: P.ink, textAlign: 'center' },
  p: { fontFamily: FONT.regular, fontSize: 12.5, color: P.inkDim, textAlign: 'center', marginTop: 4, marginBottom: 16 },
  plate: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  plateIn: { height: 48, width: 42, borderRadius: 10, backgroundColor: '#1D4ED8', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  plateIN: { fontFamily: FONT.headBold, fontSize: 11, color: '#fff' },
  hint: { fontFamily: FONT.regular, fontSize: 11.5, color: P.warn, marginTop: -6, marginBottom: 12 },
  chip: { paddingHorizontal: 14, height: 32, borderRadius: 99, borderWidth: 1, borderColor: P.line, backgroundColor: P.card, justifyContent: 'center' },
  chipOn: { backgroundColor: EM[700], borderColor: EM[700] },
  chipT: { fontFamily: FONT.semibold, fontSize: 12, color: P.inkDim, letterSpacing: 0.5 },
  hero: { borderRadius: 24, padding: 18, overflow: 'hidden', marginBottom: 12 },
  glow: { position: 'absolute', right: -40, top: -50, width: 180, height: 180, borderRadius: 180, backgroundColor: 'rgba(0,214,143,0.26)' },
  eyebrow: { fontFamily: FONT.semibold, fontSize: 10.5, letterSpacing: 0.8, color: EM[200] },
  model: { fontFamily: FONT.headBold, fontSize: 19, color: '#fff', marginTop: 4 },
  regPlate: { alignSelf: 'flex-start', marginTop: 12, backgroundColor: '#FFFFFF', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1.5, borderColor: '#101C17' },
  regText: { fontFamily: FONT.headBold, fontSize: 14, color: '#101C17', letterSpacing: 1.5 },
  status: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  tile: { flex: 1, backgroundColor: P.card, borderRadius: 16, padding: 12, borderWidth: 1.5 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  tileL: { fontFamily: FONT.semibold, fontSize: 12, color: P.inkDim },
  tileS: { fontFamily: FONT.head, fontSize: 14, marginTop: 6 },
  tileD: { fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint, marginTop: 2 },
  svc: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  svcT: { fontFamily: FONT.semibold, fontSize: 13.5, color: P.ink },
  svcS: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginTop: 2 },
  remove: { alignItems: 'center', paddingVertical: 10 },
  removeT: { fontFamily: FONT.semibold, fontSize: 13, color: P.danger },
});
