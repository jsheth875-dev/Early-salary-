/**
 * Conveyance claim, Claude design (route → mode → amount → review → done).
 * Same API and payload: POST /api/conveyance/submit. GPS capture of the start point works on
 * the web build (as before); elsewhere the start is typed.
 */
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { Banner, Card, ClaudeScreen, Field, GhostButton, KeyValue, PrimaryButton, StateBlock } from '../components/claude/ui';
import { PressScale } from '../components/claude/motion';
import { Glyph, LineIcon, TileIcon, Tone } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money } from '../lib/emerald';

const MODES: { key: string; label: string; glyph: Glyph; tone: Tone }[] = [
  { key: 'cab', label: 'Cab / taxi', glyph: 'car', tone: 'gold' }, { key: 'auto', label: 'Auto', glyph: 'car', tone: 'orange' },
  { key: 'bike', label: 'Bike', glyph: 'vehicle', tone: 'cyan' }, { key: 'bus', label: 'Bus', glyph: 'vehicle', tone: 'sapphire' },
  { key: 'metro', label: 'Metro', glyph: 'swap', tone: 'violet' }, { key: 'car', label: 'Own car', glyph: 'vehicleClaude', tone: 'emerald' },
];
const STEPS = ['Route', 'Mode', 'Amount', 'Review'];

export default function ConveyanceRequest() {
  const [step, setStep] = useState(0);
  const [eid, setEid] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [mode, setMode] = useState<string | null>(null);
  const [km, setKm] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [ret, setRet] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [claimId, setClaimId] = useState('');

  useEffect(() => {
    (async () => { await configureAuthHeader(); const u = JSON.parse((await AsyncStorage.getItem('user')) || 'null'); if (u) setEid(u.employee_id || ''); })();
  }, []);

  const locate = () => {
    setError('');
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.geolocation) { setError('Location capture is not available here. Type the start point.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setCoords({ lat: p.coords.latitude, lon: p.coords.longitude }); if (!from.trim()) setFrom('Current location'); setLocating(false); },
      () => { setError('Could not get your current location.'); setLocating(false); },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  };
  const pickReceipt = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!r.canceled) { const f = r.assets[0]; setReceipt({ name: f.name, size: f.size || 0, mimeType: f.mimeType || '', uri: f.uri }); }
  };
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await axios.post(`${BACKEND_URL}/api/conveyance/submit`, {
        employee_id: eid, from_location: from.trim(), to_location: to.trim(), travel_date: date, mode_of_transport: mode,
        distance_km: parseFloat(km) || 0, amount_claimed: parseFloat(amount) || 0, purpose: purpose.trim(), return_trip: ret,
        gps_verification: coords ? 'captured' : 'unavailable', actual_lat: coords?.lat, actual_lon: coords?.lon, receipt: receipt || {}, waypoints: [],
      });
      const id = String(r.data?.expense?.id || r.data?.id || '').replace(/\D/g, '').slice(-6);
      setClaimId(id ? `CON-${id}` : ''); setStep(4);
    } catch (e: any) { setError(e.response?.data?.detail || 'Submission failed. Please try again.'); }
    finally { setBusy(false); }
  };

  const ok = [from.trim() && to.trim(), mode && /^\d{4}-\d{2}-\d{2}$/.test(date), parseFloat(amount) > 0 && purpose.trim()];
  const modeObj = MODES.find((m) => m.key === mode);
  const back = () => (step === 0 || step === 4 ? (router.canGoBack() ? router.back() : router.replace('/dashboard')) : setStep(step - 1));

  return (
    <ClaudeScreen title={step === 4 ? 'Claim submitted' : 'Conveyance claim'} subtitle={step < 4 ? `Step ${step + 1} of 4 · ${STEPS[step]}` : undefined} onBack={back}>
      {step < 4 ? <View style={s.steps}>{STEPS.map((x, i) => <View key={x} style={[s.bar, i <= step && s.barOn]} />)}</View> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}

      {step === 0 ? (
        <Card>
          <View style={s.route}>
            <View style={s.rail}><View style={[s.pin, { backgroundColor: EM[500] }]} /><View style={s.dash} /><View style={[s.pin, { backgroundColor: EM[900] }]} /></View>
            <View style={{ flex: 1 }}>
              <Field label="From" value={from} onChangeText={setFrom} placeholder="Start point" />
              <Field label="To" value={to} onChangeText={setTo} placeholder="Destination" />
            </View>
          </View>
          <TouchableOpacity onPress={locate} style={s.gps} disabled={locating} accessibilityRole="button">
            <LineIcon glyph="location" size={15} color={EM[700]} />
            <Text style={s.gpsT}>{locating ? 'Locating…' : coords ? 'Start point captured' : 'Use my current location'}</Text>
          </TouchableOpacity>
          <PrimaryButton title="Continue" disabled={!ok[0]} onPress={() => setStep(1)} />
        </Card>
      ) : null}

      {step === 1 ? (
        <>
          <View style={s.grid}>
            {MODES.map((m) => (
              <View key={m.key} style={s.cell}>
                <PressScale onPress={() => setMode(m.key)} style={[s.tile, mode === m.key && s.tileOn]} accessibilityLabel={m.label}>
                  <TileIcon glyph={m.glyph} tone={m.tone} size={40} />
                  <Text style={s.tileT}>{m.label}</Text>
                </PressScale>
              </View>
            ))}
          </View>
          <Card>
            <Field label="Travel date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" maxLength={10} />
            <View style={s.switchRow}><Text style={s.switchT}>Return trip</Text><Switch value={ret} onValueChange={setRet} trackColor={{ true: EM[500], false: P.line }} thumbColor="#fff" accessibilityLabel="Return trip" /></View>
            <PrimaryButton title="Continue" disabled={!ok[1]} onPress={() => setStep(2)} />
          </Card>
        </>
      ) : null}

      {step === 2 ? (
        <Card>
          <Field label="Amount" value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))} prefix="₹" keyboardType="decimal-pad" />
          <Field label="Distance (km)" value={km} onChangeText={(v) => setKm(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" placeholder="Optional" />
          <Field label="Purpose" value={purpose} onChangeText={setPurpose} placeholder="Client visit, bank, courier…" multiline />
          <TouchableOpacity onPress={pickReceipt} style={[s.drop, receipt && s.dropOn]} accessibilityRole="button">
            <TileIcon glyph={receipt ? 'check' : 'upload'} tone={receipt ? 'emerald' : 'titanium'} size={38} />
            <Text style={s.dropT} numberOfLines={1}>{receipt ? receipt.name : 'Attach receipt (optional)'}</Text>
          </TouchableOpacity>
          <PrimaryButton title="Review" disabled={!ok[2]} onPress={() => setStep(3)} />
        </Card>
      ) : null}

      {step === 3 ? (
        <>
          <Card>
            <View style={{ alignItems: 'center', paddingVertical: 6 }}><Text style={s.big}>{money(parseFloat(amount) || 0)}</Text><Text style={s.sub}>{from} → {to}{ret ? ' (return)' : ''}</Text></View>
            <KeyValue label="Date" value={date} />
            <KeyValue label="Mode" value={modeObj?.label || '—'} />
            {km ? <KeyValue label="Distance" value={`${km} km`} /> : null}
            <KeyValue label="Purpose" value={purpose} />
            <KeyValue label="Location check" value={coords ? 'Captured' : 'Not captured'} />
            <KeyValue label="Receipt" value={receipt ? receipt.name : 'None'} />
          </Card>
          <PrimaryButton title="Submit claim" loading={busy} onPress={submit} />
          <View style={{ height: 10 }} />
          <GhostButton title="Edit" onPress={() => setStep(0)} />
        </>
      ) : null}

      {step === 4 ? (
        <StateBlock glyph="check" tone="emerald" title="Sent for approval" body={`${claimId ? `${claimId} · ` : ''}${money(parseFloat(amount) || 0)} for ${from} → ${to}.`}>
          <PrimaryButton title="Track my claims" onPress={() => router.replace('/conveyance-history' as any)} />
          <GhostButton title="Back to Home" onPress={() => router.replace('/dashboard')} />
        </StateBlock>
      ) : null}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  steps: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: P.line },
  barOn: { backgroundColor: EM[500] },
  route: { flexDirection: 'row', gap: 12 },
  rail: { width: 14, alignItems: 'center', paddingTop: 34 },
  pin: { width: 12, height: 12, borderRadius: 6 },
  dash: { width: 2, flex: 1, maxHeight: 56, backgroundColor: EM[200], marginVertical: 4 },
  gps: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: EM[100], paddingHorizontal: 12, height: 32, borderRadius: 99, marginBottom: 14 },
  gpsT: { fontFamily: FONT.semibold, fontSize: 12, color: EM[700] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginBottom: 8 },
  cell: { width: '33.33%', padding: 5 },
  tile: { backgroundColor: P.card, borderRadius: 16, padding: 12, alignItems: 'center', borderWidth: 1.5, borderColor: P.line, gap: 8 },
  tileOn: { borderColor: EM[500], backgroundColor: EM[50] },
  tileT: { fontFamily: FONT.semibold, fontSize: 12, color: P.ink, textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  switchT: { fontFamily: FONT.medium, fontSize: 13.5, color: P.ink },
  drop: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: EM[200], borderRadius: 16, padding: 10, marginBottom: 14 },
  dropOn: { borderStyle: 'solid', borderColor: EM[500], backgroundColor: EM[50] },
  dropT: { flex: 1, fontFamily: FONT.semibold, fontSize: 13, color: P.ink },
  big: { fontFamily: FONT.headBold, fontSize: 30, color: P.ink },
  sub: { fontFamily: FONT.regular, fontSize: 12.5, color: P.inkDim, marginTop: 2, textAlign: 'center' },
});
