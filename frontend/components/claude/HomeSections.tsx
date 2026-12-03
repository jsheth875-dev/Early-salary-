/**
 * Claude home sections, ported from the prototype's home (t-hero header, t-bills, t-locker,
 * t-intel, t-expense, t-bottom). Every button opens an EXISTING GitHub route (or a V2 screen),
 * so the GitHub workflows stay the same. Art images are the prototype's own renders
 * (assets/images/claude/*).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SavedVehicle, VEHICLE_LIST_KEY, VEHICLE_STORAGE_KEY } from '../VehicleDetailsCard';
import { BACKEND_URL } from '../../constants';
import { useReducedMotion } from '../../lib/reducedMotion';
import { Float, PressScale, Pulse, Reveal, ShineSweep } from './motion';
import { LineIcon, MetalIcon, MetalName, TileIcon } from './icons';
import { DemoBadge } from './ComingSoon';
import { useAppMode } from '../../lib/appMode';
import { FONT } from '../../lib/fonts';

const native = Platform.OS !== 'web';
const IMG = {
  insurance: require('../../assets/images/claude/locker-insurance.png'),
  goals: require('../../assets/images/claude/locker-goals.png'),
  documents: require('../../assets/images/claude/locker-documents.png'),
  networth: require('../../assets/images/claude/intel-networth.png'),
  tax: require('../../assets/images/claude/intel-tax.png'),
  expense: require('../../assets/images/claude/expense-card.png'),
  pink: require('../../assets/images/claude/pixel-pink.webp'),
  yellow: require('../../assets/images/claude/pixel-yellow.webp'),
  skyline: require('../../assets/images/claude/skyline.webp'),
};
const T = { ink: '#101C17', dim: '#566A5F', royal: '#046A4D', radiant: '#00B97B', gold: '#7F5F22', card: '#FFFFFF', line: 'rgba(16,28,23,0.07)' };
const go = (route: string) => router.push(route as any);

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
const initials = (n?: string) => (n || 'U').split(' ').filter(Boolean).map((x) => x[0]).join('').toUpperCase().slice(0, 2);

/* ------------------------------------------------------------------ header */
export function ClaudeHomeHeader({ name, brand, logoUri, unread, showSettings, onSettings }: {
  name?: string; brand?: string; logoUri?: string; unread: number; showSettings?: boolean; onSettings?: () => void;
}) {
  const mode = useAppMode();
  return (
    <View style={s.hdr}>
      <Pressable onPress={() => go('/profile-hub')} accessibilityLabel="Open profile" hitSlop={6}>
        <LinearGradient colors={['#D4AF77', '#00D68F', '#003D2B', '#D4AF77']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avRing}>
          <View style={s.avInner}>
            {logoUri ? <Image source={{ uri: logoUri }} style={{ width: '100%', height: '100%', borderRadius: 22 }} resizeMode="cover" /> : <Text style={s.avText}>{initials(name)}</Text>}
          </View>
        </LinearGradient>
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.hello}>{greeting()}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={s.name} numberOfLines={1}>{(name || 'Employee').split(' ')[0]}</Text>
          {mode?.demo ? <DemoBadge /> : null}
        </View>
      </View>
      {brand ? <Text style={s.brand} numberOfLines={1}>{brand}</Text> : null}
      {showSettings ? (
        <Pressable onPress={onSettings} style={s.glassBtn} accessibilityLabel="Open admin panel"><LineIcon glyph="settings" size={19} color={T.ink} /></Pressable>
      ) : null}
      <Pressable onPress={() => go('/appearance')} style={s.glassBtn} accessibilityLabel="Appearance"><LineIcon glyph="sparkle" size={19} color={T.ink} /></Pressable>
      <Pressable onPress={() => go('/notifications')} style={s.glassBtn} accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
        <LineIcon glyph="bell" size={19} color={T.ink} />
        {unread > 0 ? <View style={s.bellDot}><Pulse size={7} color="#00D68F" /></View> : null}
      </Pressable>
    </View>
  );
}

/* ------------------------------------------------------------------ Payments, simplified. */
const PAY: { id: MetalName; label: string; route: string }[] = [
  { id: 'electricity', label: 'Electricity', route: '/pay?cat=electricity' },
  { id: 'mobile', label: 'Mobile Recharge', route: '/pay?cat=mobile' },
  { id: 'card', label: 'Credit Card Payment', route: '/credit-card' },
  { id: 'broadband', label: 'Broadband', route: '/pay?cat=broadband' },
  { id: 'gas', label: 'Gas', route: '/pay?cat=gas' },
  { id: 'all', label: 'View All', route: '/all-services' },
];
export function PaymentsSimplified() {
  return (
    <View>
      <Text style={s.h3}>Payments, simplified.</Text>
      <View style={s.payGrid}>
        {PAY.map((p, i) => (
          <Reveal key={p.id} index={i} style={s.payCell}>
            <PressScale onPress={() => go(p.route)} style={s.payTile} accessibilityLabel={p.label}>
              <Float amplitude={2} period={3000 + i * 260}><MetalIcon name={p.id} size={46} /></Float>
              <Text style={s.payLabel} numberOfLines={2}>{p.label}</Text>
            </PressScale>
          </Reveal>
        ))}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ Locker bento */
type Policy = { category?: string; provider_name?: string; renewal_date?: string; expiry_date?: string };
const short = (d?: string) => { if (!d) return ''; const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }); };

export function LockerBento({ employeeId }: { employeeId?: string }) {
  const [policies, setPolicies] = useState<Policy[]>([]);
  useEffect(() => {
    if (!employeeId) return;
    axios.get(`${BACKEND_URL}/api/insurance/policies/${employeeId}`, { params: { limit: 20 } })
      .then((r) => setPolicies(r.data?.policies || [])).catch(() => setPolicies([]));
  }, [employeeId]);
  const upcoming = useMemo(() => policies
    .map((p) => ({ label: `${String(p.category || 'Insurance').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} policy`, date: p.renewal_date || p.expiry_date || '' }))
    .filter((p) => p.date && new Date(p.date).getTime() >= Date.now() - 86400000)
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 2), [policies]);

  return (
    <View style={s.bento}>
      <Reveal index={0} style={{ flex: 1 }}>
        <View style={[s.bCard, s.bTall]}>
          <LinearGradient colors={['#FFFFFF', '#EEF3FF', '#E4F4EE']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Float amplitude={4} period={4200} style={{ alignItems: 'center', marginTop: 6 }}><Image source={IMG.insurance} style={{ width: 138, height: 130 }} resizeMode="contain" /></Float>
          <View style={{ flex: 1 }} />
          <Text style={s.bTitle}>Protection, organised.</Text>
          <Text style={s.bSub}>All your policies. One secure place.</Text>
          {upcoming.length ? upcoming.map((u) => (
            <View key={u.label + u.date} style={s.polRow}><View style={s.polDot} /><Text style={s.polName} numberOfLines={1}>{u.label}</Text><Text style={s.polDate}>{short(u.date)}</Text></View>
          )) : <Text style={[s.bSub, { marginTop: 6 }]}>No renewals due. Add a policy to get reminders.</Text>}
          <PressScale onPress={() => go('/my-insurance')} style={[s.pill, { backgroundColor: '#2F6BEA' }]} accessibilityLabel="View Policies"><Text style={s.pillText}>View Policies</Text></PressScale>
        </View>
      </Reveal>
      <View style={{ flex: 1, gap: 12 }}>
        <Reveal index={1}>
          <View style={[s.bCard, { minHeight: 150 }]}>
            <LinearGradient colors={['#FFFFFF', '#F4EEFC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Float amplitude={3} period={3800} style={s.bArtTR}><Image source={IMG.goals} style={{ width: 66, height: 66 }} resizeMode="contain" /></Float>
            <Text style={[s.bTitle, { marginTop: 22, width: '70%' }]}>Dream it. Achieve it.</Text>
            <Text style={s.bSub}>Turn your goals into milestones.</Text>
            <PressScale onPress={() => go('/goal-tracker')} style={[s.pill, { backgroundColor: '#7B5BB0' }]} accessibilityLabel="Create Goal"><Text style={s.pillText}>Create Goal</Text></PressScale>
          </View>
        </Reveal>
        <Reveal index={2}>
          <View style={[s.bCard, { minHeight: 150 }]}>
            <LinearGradient colors={['#FFFFFF', '#F1F4F6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Float amplitude={3} period={4100} style={s.bArtTR}><Image source={IMG.documents} style={{ width: 54, height: 59 }} resizeMode="contain" /></Float>
            <View style={s.docChips}>{['PAN', 'Aadhaar', 'Passport'].map((d) => <Text key={d} style={s.docChip}>{d}</Text>)}</View>
            <Text style={[s.bTitle, { width: '80%' }]}>Your documents. Always with you.</Text>
            <Text style={s.bSub}>Store, access and share securely.</Text>
            <PressScale onPress={() => go('/document-locker')} style={[s.pill, { backgroundColor: '#E5ECE8' }]} accessibilityLabel="Open Locker"><Text style={[s.pillText, { color: T.ink }]}>Open Locker</Text></PressScale>
          </View>
        </Reveal>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ Vehicle Locker (first-class vehicle module) */
const daysTo = (d?: string) => { if (!d) return null; const t = new Date(d).getTime(); return Number.isNaN(t) ? null : Math.ceil((t - Date.now()) / 86400000); };
export function VehicleLockerCard() {
  const reduced = useReducedMotion();
  const [list, setList] = useState<SavedVehicle[]>([]);
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let alive = true;
    Promise.all([AsyncStorage.getItem(VEHICLE_LIST_KEY), AsyncStorage.getItem(VEHICLE_STORAGE_KEY)]).then(([a, b]) => {
      if (!alive) return;
      try { let l: SavedVehicle[] = a ? JSON.parse(a) || [] : []; if (!l.length && b) l = [JSON.parse(b)]; setList(l.filter((v) => v && v.regNo)); } catch { setList([]); }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (reduced) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      Animated.timing(glow, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [glow, reduced]);
  const rows = list.slice(0, 2).map((v) => {
    const ins = daysTo(v.insuranceDate); const puc = daysTo(v.pucDate);
    const soon = [ins, puc].filter((d): d is number => d !== null).sort((x, y) => x - y)[0];
    return { reg: v.regNo, label: soon === undefined ? (v.rcStatus || 'RC on file') : soon < 0 ? 'Insurance or PUC expired' : `Next renewal in ${soon} day${soon === 1 ? '' : 's'}`, warn: soon !== undefined && soon <= 30 };
  });
  return (
    <Reveal>
      <View style={[s.bCard, { marginTop: 12, flexDirection: 'row', gap: 14, alignItems: 'center' }]}>
        <LinearGradient colors={['#FFFFFF', '#E8F7FA', '#E4F4EE']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <ShineSweep delay={2600} every={6400} intensity={0.6} />
        <View style={{ flex: 1 }}>
          <Text style={s.bTitle}>Vehicle Locker</Text>
          <Text style={s.bSub}>RC, insurance and PUC. Always road-ready.</Text>
          {rows.length ? rows.map((r) => (
            <View key={r.reg} style={s.polRow}>
              <View style={[s.polDot, { backgroundColor: r.warn ? '#B45F06' : '#00A8CC' }]} />
              <Text style={s.polName} numberOfLines={1}>{r.reg}</Text>
              <Text style={[s.polDate, r.warn && { color: '#B45F06' }]} numberOfLines={1}>{r.label}</Text>
            </View>
          )) : <Text style={[s.bSub, { marginTop: 6 }]}>Add your vehicle number. We fetch the RC, insurance and PUC from VAHAN.</Text>}
          <PressScale onPress={() => go('/my-vehicle')} style={[s.pill, { backgroundColor: '#00788F' }]} accessibilityLabel={list.length ? 'Open Vehicle Locker' : 'Add vehicle'}>
            <Text style={s.pillText}>{list.length ? 'Open Vehicle Locker' : 'Add vehicle'}</Text>
          </PressScale>
        </View>
        <Float amplitude={4} period={3800}>
          <View>
            <Animated.View pointerEvents="none" style={[s.vGlow, { opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.7] }), transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.15] }) }] }]} />
            <TileIcon glyph="vehicleClaude" tone="cyan" size={84} />
          </View>
        </Float>
      </View>
    </Reveal>
  );
}

/* ------------------------------------------------------------------ Financial Intelligence */
export function FinancialIntelligence() {
  return (
    <View>
      <Text style={s.h3}>Financial Intelligence</Text>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {([['EMI Calculator', 'calc', 'cyan', '/emi-calculator'], ['SIP Calculator', 'chart', 'gold', '/sip-calculator']] as const).map(([label, glyph, tone, route], i) => (
          <Reveal key={label} index={i} style={{ flex: 1 }}>
            <PressScale onPress={() => go(route)} style={s.calcTile} accessibilityLabel={label}>
              <TileIcon glyph={glyph} tone={tone} size={36} />
              <Text style={s.calcLabel}>{label}</Text>
            </PressScale>
          </Reveal>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
        <Reveal index={2} style={{ flex: 1 }}>
          <View style={s.intelCard}>
            <LinearGradient colors={['#E8F5EF', '#FFFFFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Float amplitude={3} period={3600} style={{ alignItems: 'flex-end' }}><Image source={IMG.networth} style={{ width: 102, height: 63 }} resizeMode="contain" /></Float>
            <Text style={s.iTitle}>Know Your Worth</Text>
            <Text style={s.bSub}>Assets. Liabilities. Clarity.</Text>
            <PressScale onPress={() => go('/networth-calculator')} style={[s.pill, { backgroundColor: T.royal }]} accessibilityLabel="Calculate net worth"><Text style={s.pillText}>Calculate</Text></PressScale>
          </View>
        </Reveal>
        <Reveal index={3} style={{ flex: 1 }}>
          <View style={s.intelCard}>
            <LinearGradient colors={['#FDEFE3', '#FFFFFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Float amplitude={3} period={3900} style={{ alignItems: 'flex-end' }}><Image source={IMG.tax} style={{ width: 102, height: 63 }} resizeMode="contain" /></Float>
            <Text style={s.iTitle}>Smarter Tax Planning</Text>
            <Text style={s.bSub}>Compare tax regimes.</Text>
            <PressScale onPress={() => go('/tax-calculator')} style={[s.pill, { backgroundColor: '#C2A06E' }]} accessibilityLabel="Calculate Tax"><Text style={s.pillText}>Calculate Tax</Text></PressScale>
          </View>
        </Reveal>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ Expense Management */
export function ExpenseManagementCard({ route = '/my-requests' }: { route?: string }) {
  return (
    <Reveal>
      <View style={s.expCard}>
        <LinearGradient colors={['#EAF6F0', '#FFFFFF', '#E9EEFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <ShineSweep delay={2200} every={6000} intensity={0.7} />
        <View style={{ flex: 1 }}>
          <Text style={s.expTitle}>Expense Management</Text>
          <Text style={s.bSub}>Manage corporate spending</Text>
          <PressScale onPress={() => go(route)} style={[s.pill, { backgroundColor: T.royal, marginTop: 14 }]} accessibilityLabel="Open expense management"><Text style={s.pillText}>Open</Text></PressScale>
        </View>
        <Float amplitude={4} period={4400}><Image source={IMG.expense} style={{ width: 168, height: 117 }} resizeMode="contain" /></Float>
      </View>
    </Reveal>
  );
}

/* ------------------------------------------------------------------ HDFC PIXEL card fan */
export function PixelFanBanner() {
  const reduced = useReducedMotion();
  const tilt = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(tilt, { toValue: 1, duration: 3500, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      Animated.timing(tilt, { toValue: 0, duration: 3500, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduced, tilt]);
  return (
    <Reveal>
      <View style={{ alignItems: 'center', paddingTop: 6 }}>
        <Text style={s.pxEyebrow}>HDFC Bank PIXEL Credit Card</Text>
        <View style={s.fan}>
          <Animated.View style={[s.fcY, { transform: [{ rotate: tilt.interpolate({ inputRange: [0, 1], outputRange: ['9deg', '11deg'] }) }, { translateY: tilt.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }] }]}>
            <Image source={IMG.yellow} style={{ width: 150, height: 164 }} resizeMode="contain" />
          </Animated.View>
          <Animated.View style={[s.fcP, { transform: [{ rotate: tilt.interpolate({ inputRange: [0, 1], outputRange: ['-5deg', '-3deg'] }) }, { translateY: tilt.interpolate({ inputRange: [0, 1], outputRange: [-2, 2] }) }] }]}>
            <Image source={IMG.pink} style={{ width: 150, height: 164 }} resizeMode="contain" />
          </Animated.View>
        </View>
        <PressScale onPress={() => go('/pixel')} style={s.pxCta} accessibilityLabel="Apply for HDFC Bank PIXEL"><Text style={s.pxCtaText}>Apply Now</Text></PressScale>
        <Text style={s.legal}>Issued by HDFC Bank Limited. Advance Money is not the issuer; HDFC Bank decides every application. Card images © HDFC Bank.</Text>
      </View>
    </Reveal>
  );
}

/* ------------------------------------------------------------------ page footer */
export function IndiaFooter() {
  return (
    <View style={s.foot}>
      <Text style={s.tag}>Built for the way India moves.</Text>
      <View style={s.art} pointerEvents="none">
        <Image source={IMG.skyline} style={s.sky} resizeMode="cover" accessibilityIgnoresInvertColors />
        <LinearGradient colors={['#F7F9F8', 'rgba(247,249,248,0)']} style={[StyleSheet.absoluteFill, { height: '45%' }]} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  hdr: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 56 },
  avRing: { width: 44, height: 44, borderRadius: 22, padding: 2 },
  avInner: { flex: 1, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avText: { fontFamily: FONT.bold, fontSize: 14, fontWeight: 'normal', color: '#7F5F22' },
  hello: { fontFamily: FONT.regular, fontSize: 10.5, color: T.dim },
  name: { fontFamily: FONT.bold, fontSize: 16, fontWeight: 'normal', color: T.ink },
  brand: { fontFamily: FONT.semibold, fontSize: 10.5, fontWeight: 'normal', letterSpacing: 0.6, color: '#7F5F22', maxWidth: 90 },
  glassBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(4,106,77,0.06)' },
  bellDot: { position: 'absolute', top: 10, right: 11 },
  h3: { fontFamily: FONT.bold, fontSize: 16, fontWeight: 'normal', color: T.ink, marginTop: 26, marginBottom: 12, letterSpacing: -0.2 },
  payGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  payCell: { width: '25%', padding: 4 },
  payTile: { backgroundColor: T.card, borderRadius: 18, paddingVertical: 10, alignItems: 'center', gap: 4, minHeight: 92, shadowColor: '#142C22', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  payLabel: { fontFamily: FONT.regular, fontSize: 10.5, color: T.ink, textAlign: 'center', paddingHorizontal: 4, lineHeight: 13 },
  bento: { flexDirection: 'row', gap: 12, marginTop: 26 },
  bCard: { borderRadius: 22, padding: 14, overflow: 'hidden', backgroundColor: T.card, shadowColor: '#142C22', shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  bTall: { minHeight: 312 },
  bArtTR: { position: 'absolute', right: 8, top: 6 },
  bTitle: { fontFamily: FONT.bold, fontSize: 13.5, fontWeight: 'normal', color: T.ink, lineHeight: 17 },
  bSub: { fontFamily: FONT.regular, fontSize: 10.5, color: T.dim, marginTop: 4, lineHeight: 14 },
  polRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  polDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#2F6BEA' },
  polName: { fontFamily: FONT.regular, flex: 1, fontSize: 10.5, color: T.dim },
  polDate: { fontFamily: FONT.regular, fontSize: 10.5, color: T.ink },
  pill: { alignSelf: 'flex-start', marginTop: 12, height: 32, paddingHorizontal: 16, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: FONT.bold, fontSize: 11, fontWeight: 'normal', color: '#FFFFFF' },
  docChips: { flexDirection: 'row', gap: 4, marginBottom: 8, marginTop: 4, flexWrap: 'wrap', width: '68%' },
  docChip: { fontFamily: FONT.bold, fontSize: 9, fontWeight: 'normal', color: T.dim, backgroundColor: '#F1F7F4', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  calcTile: { backgroundColor: T.card, borderRadius: 18, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, shadowColor: '#142C22', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  calcLabel: { fontFamily: FONT.bold, fontSize: 12.5, fontWeight: 'normal', color: T.ink, flexShrink: 1 },
  intelCard: { borderRadius: 22, padding: 12, overflow: 'hidden', minHeight: 196, backgroundColor: T.card, shadowColor: '#142C22', shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 2 },
  iTitle: { fontFamily: FONT.bold, fontSize: 12.5, fontWeight: 'normal', color: T.ink, marginTop: 6 },
  expCard: { marginTop: 26, borderRadius: 24, padding: 16, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', backgroundColor: T.card, shadowColor: '#142C22', shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  expTitle: { fontFamily: FONT.bold, fontSize: 16, fontWeight: 'normal', color: T.ink },
  pxEyebrow: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: T.dim, marginTop: 26 },
  fan: { width: 300, height: 196 },
  fcY: { position: 'absolute', left: 116, top: 4 },
  fcP: { position: 'absolute', left: 34, top: 14 },
  pxCta: { marginTop: 12, height: 44, paddingHorizontal: 44, borderRadius: 99, backgroundColor: '#7B4AA6', alignItems: 'center', justifyContent: 'center' },
  pxCtaText: { fontFamily: FONT.bold, color: '#FFFFFF', fontSize: 12.5, fontWeight: 'normal' },
  legal: { fontFamily: FONT.regular, marginTop: 10, marginHorizontal: 6, fontSize: 10, lineHeight: 14.5, color: T.dim, textAlign: 'center' },
  foot: { marginTop: 22, alignItems: 'center' },
  tag: { fontFamily: FONT.medium, fontSize: 12, fontWeight: 'normal', color: T.dim, letterSpacing: 0.2 },
  art: { width: '100%', height: 150, marginTop: 10, overflow: 'hidden' },
  sky: { width: '100%', height: '100%', opacity: 0.42 },
  vGlow: { position: 'absolute', left: 6, top: 6, width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(0,168,204,0.35)' },
});
