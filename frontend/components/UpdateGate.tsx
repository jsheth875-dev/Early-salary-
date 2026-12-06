/**
 * Store app updates (Play Store / App Store).
 * On start and whenever the app comes back to the screen (at most every 6 hours) the app asks the server
 * which versions are current (GET /api/app/version, set by the admin):
 *   this app older than min_version    -> full screen "Update required" with a button to the store
 *   this app older than latest_version -> a small "Update available" message, shown once per new version
 * The screens inside the app (public/claude) come from the website and update by themselves.
 * Phone app only; the website is always current.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BACKEND_URL } from '../constants';

const SEEN_KEY = 'am_update_seen';
const EVERY_MS = 6 * 60 * 60 * 1000;

const parts = (v: string) => {
  const n = String(v || '').match(/\d+/g)?.slice(0, 4).map(Number) || [];
  while (n.length < 4) n.push(0);
  return n;
};
export const olderThan = (a: string, b: string) => {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 4; i += 1) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};

export default function UpdateGate() {
  const [info, setInfo] = useState<any>(null);
  const [mode, setMode] = useState<'none' | 'soft' | 'hard'>('none');
  const last = useRef(0);
  const mine = String((Constants.expoConfig as any)?.version || '0');

  const check = useCallback(async () => {
    if (Platform.OS === 'web' || !BACKEND_URL) return;
    if (Date.now() - last.current < EVERY_MS) return;
    last.current = Date.now();
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 10000);
      const r = await fetch(`${BACKEND_URL}/api/app/version`, { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) return;
      const d = await r.json();
      setInfo(d);
      if (d.min_version && olderThan(mine, d.min_version)) { setMode('hard'); return; }
      if (d.latest_version && olderThan(mine, d.latest_version)) {
        const seen = await AsyncStorage.getItem(SEEN_KEY);
        if (seen !== d.latest_version) setMode('soft');
        return;
      }
      setMode('none');
    } catch {
      // no network: try again next time the app comes back
      last.current = 0;
    }
  }, [mine]);

  useEffect(() => {
    const first = setTimeout(check, 4000); // after the first screen is up
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => { clearTimeout(first); sub.remove(); };
  }, [check]);

  const storeUrl = Platform.OS === 'ios' ? info?.ios_url : info?.android_url;
  const openStore = () => { if (storeUrl) Linking.openURL(storeUrl).catch(() => undefined); };
  const later = async () => { setMode('none'); try { await AsyncStorage.setItem(SEEN_KEY, String(info?.latest_version || '')); } catch { /* ignore */ } };

  if (mode === 'none') return null;
  if (mode === 'hard') {
    return (
      <View style={st.full}>
        <Text style={st.icon}>⬆️</Text>
        <Text style={st.h}>Please update Advance Money</Text>
        <Text style={st.p}>This version ({mine}) is no longer supported. Update to the latest version ({info?.latest_version}) to keep using the app. Your account and money are safe.</Text>
        {storeUrl ? <Pressable style={st.btn} onPress={openStore}><Text style={st.btnT}>Update now</Text></Pressable>
          : <Text style={st.p}>Open the {Platform.OS === 'ios' ? 'App Store' : 'Play Store'} and update Advance Money.</Text>}
      </View>
    );
  }
  return (
    <View style={st.soft} pointerEvents="box-none">
      <View style={st.card}>
        <Text style={st.sh}>Update available</Text>
        <Text style={st.sp}>{info?.message || 'A new version of Advance Money is ready.'}</Text>
        <View style={st.row}>
          <Pressable onPress={later} style={st.ghost}><Text style={st.ghostT}>Later</Text></Pressable>
          {storeUrl ? <Pressable onPress={() => { later(); openStore(); }} style={st.btnSm}><Text style={st.btnT}>Update</Text></Pressable> : null}
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  full: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, elevation: 1000, backgroundColor: '#080B0A', alignItems: 'center', justifyContent: 'center', padding: 32 },
  icon: { fontSize: 44 },
  h: { color: '#F5F7F6', fontSize: 22, fontWeight: '700', marginTop: 16, textAlign: 'center' },
  p: { color: '#A0B8AB', fontSize: 15, lineHeight: 22, marginTop: 10, textAlign: 'center', maxWidth: 340 },
  btn: { marginTop: 26, backgroundColor: '#00D68F', borderRadius: 99, paddingHorizontal: 34, paddingVertical: 15 },
  btnSm: { backgroundColor: '#00D68F', borderRadius: 99, paddingHorizontal: 20, paddingVertical: 10 },
  btnT: { color: '#04140E', fontWeight: '700', fontSize: 15 },
  soft: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 900, elevation: 900, padding: 16, paddingBottom: 34 },
  card: { backgroundColor: '#111715', borderRadius: 20, padding: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,.08)' },
  sh: { color: '#F5F7F6', fontSize: 16, fontWeight: '700' },
  sp: { color: '#A0B8AB', fontSize: 14, lineHeight: 20, marginTop: 6 },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 14 },
  ghost: { paddingHorizontal: 16, paddingVertical: 10 },
  ghostT: { color: '#A0B8AB', fontWeight: '600', fontSize: 15 },
});
