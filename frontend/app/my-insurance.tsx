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
import Svg, {
  Circle,
  Defs,
  Ellipse,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
} from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { readFileBase64 } from '../lib/readFileBase64';
import * as Sharing from 'expo-sharing';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from '../constants';
import { useApiRevalidate } from '../lib/apiCache';
import { configureAuthHeader } from '../lib/auth';
import LendingPartner from '../components/LendingPartner';

type InsuranceCategory = 'health' | 'life' | 'personal_accident' | 'vehicle';

type FamilyMember = { id: string; name: string; relationship: string };

const FAMILY_STORAGE_KEY = 'insurance_family_members';
const DEFAULT_MEMBER: FamilyMember = { id: 'self', name: 'Myself', relationship: 'Primary' };
const relationshipOptions = ['Spouse', 'Child', 'Parent', 'Sibling'];

const COLORS = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  teal500: '#1E7A72',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintSoft: '#EBF7F0',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  coral: '#F06E5B',
  sky: '#7BB8E8',
  lilac: '#B5A6E0',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

const categoryMeta: Record<InsuranceCategory, { title: string; short: string; icon: any; color: string; tone: string }> = {
  health: { title: 'Health Insurance', short: 'Health', icon: 'hospital-box-outline', color: COLORS.coral, tone: '#FDE7E3' },
  life: { title: 'Life Insurance', short: 'Life', icon: 'heart-pulse', color: COLORS.teal700, tone: COLORS.mintLight },
  personal_accident: { title: 'Personal Accident Cover', short: 'Accident', icon: 'shield-alert-outline', color: COLORS.gold, tone: COLORS.goldLight },
  vehicle: { title: 'Personal Accident Cover', short: 'Accident', icon: 'shield-alert-outline', color: COLORS.gold, tone: COLORS.goldLight },
};
const visibleInsuranceCategories: InsuranceCategory[] = ['health', 'life', 'personal_accident'];

const initialForm = {
  provider_name: '',
  policy_number: '',
  coverage_amount: '',
  premium_amount: '',
  payment_frequency: 'annually',
  premium_paying_term: '',
  renewal_date: '',
  expiry_date: '',
  maturity_date: '',
};

const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const NativeFileSystem = FileSystem as any;
const paymentOptions = [
  { label: 'ANNUALLY', value: 'annually' },
  { label: 'QTRLY', value: 'quarterly' },
  { label: 'HALF YEARLY', value: 'half_yearly' },
];

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const money = (value: number) => `Rs. ${Math.round(value || 0).toLocaleString('en-IN')}`;
const fileSize = (file: any) => Number(file?.size || 0);
const fileSizeLabel = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/* ---- Animated Umbrella Scene ---- */
function UmbrellaScene() {
  const sway = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  const drop1 = useRef(new Animated.Value(0)).current;
  const drop2 = useRef(new Animated.Value(0)).current;
  const drop3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(sway, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(sway, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const rainAnim = (val: Animated.Value, delay: number) =>
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }),
          Animated.timing(val, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      );
    rainAnim(drop1, 0);
    rainAnim(drop2, 400);
    rainAnim(drop3, 800);
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);

  const swayRotate = sway.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] });
  const bobY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  const dropY = (v: Animated.Value) => v.interpolate({ inputRange: [0, 1], outputRange: [-6, 44] });
  const dropOpacity = (v: Animated.Value) => v.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 1, 0] });

  return (
    <View style={{ width: 120, height: 100, alignItems: 'center', justifyContent: 'center' }}>
      {/* Rain drops */}
      <Animated.View style={{ position: 'absolute', left: 12, top: 6, transform: [{ translateY: dropY(drop1) }], opacity: dropOpacity(drop1) }}>
        <Svg width={4} height={14} viewBox="0 0 4 14"><Line x1="2" y1="0" x2="2" y2="14" stroke="rgba(255,255,255,0.7)" strokeWidth="2" strokeLinecap="round" /></Svg>
      </Animated.View>
      <Animated.View style={{ position: 'absolute', left: 44, top: 0, transform: [{ translateY: dropY(drop2) }], opacity: dropOpacity(drop2) }}>
        <Svg width={4} height={14} viewBox="0 0 4 14"><Line x1="2" y1="0" x2="2" y2="14" stroke="rgba(255,255,255,0.7)" strokeWidth="2" strokeLinecap="round" /></Svg>
      </Animated.View>
      <Animated.View style={{ position: 'absolute', right: 12, top: 6, transform: [{ translateY: dropY(drop3) }], opacity: dropOpacity(drop3) }}>
        <Svg width={4} height={14} viewBox="0 0 4 14"><Line x1="2" y1="0" x2="2" y2="14" stroke="rgba(255,255,255,0.7)" strokeWidth="2" strokeLinecap="round" /></Svg>
      </Animated.View>

      {/* Umbrella + person */}
      <Animated.View style={{ transform: [{ rotate: swayRotate }] }}>
        <Svg width={110} height={100} viewBox="0 0 110 100">
          <Defs>
            <SvgLinearGradient id="umb" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#F4CC7C" />
              <Stop offset="1" stopColor={COLORS.gold} />
            </SvgLinearGradient>
          </Defs>
          {/* umbrella canopy */}
          <Path d="M12 40 Q55 -6 98 40 Z" fill="url(#umb)" />
          <Path d="M12 40 Q55 -6 98 40" fill="none" stroke={COLORS.teal900} strokeWidth="1.4" />
          <Path d="M28 40 Q40 14 52 40" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
          <Path d="M52 40 Q65 14 78 40" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
          {/* handle */}
          <Line x1="55" y1="40" x2="55" y2="76" stroke={COLORS.teal900} strokeWidth="2.4" strokeLinecap="round" />
          <Path d="M55 76 Q55 84 62 84" fill="none" stroke={COLORS.teal900} strokeWidth="2.4" strokeLinecap="round" />
        </Svg>
      </Animated.View>

      {/* person under umbrella */}
      <Animated.View style={{ position: 'absolute', bottom: 4, transform: [{ translateY: bobY }] }}>
        <Svg width={26} height={30} viewBox="0 0 26 30">
          <Circle cx="13" cy="8" r="7" fill="#F2C29B" />
          <Path d="M3 30 Q3 16 13 16 Q23 16 23 30 Z" fill={COLORS.mint} />
          <Circle cx="10" cy="8" r="0.8" fill={COLORS.teal900} />
          <Circle cx="16" cy="8" r="0.8" fill={COLORS.teal900} />
          <Path d="M10 11 Q13 13 16 11" stroke={COLORS.teal900} strokeWidth="0.8" fill="none" strokeLinecap="round" />
        </Svg>
      </Animated.View>
    </View>
  );
}

/* ---- Animated category tile illustration ---- */
function CategoryArt({ category, active }: { category: InsuranceCategory; active: boolean }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let a1: Animated.CompositeAnimation | null = null;
    let a2: Animated.CompositeAnimation | null = null;
    if (active) {
      a1 = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0, duration: 600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      );
      a1.start();
      a2 = Animated.loop(
        Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }),
      );
      a2.start();
    } else {
      pulse.setValue(0);
      spin.setValue(0);
    }
    return () => { if (a1) a1.stop(); if (a2) a2.stop(); };
  }, [active]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] });
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  if (category === 'health') {
    return (
      <Animated.View style={{ transform: [{ scale }] }}>
        <Svg width={36} height={36} viewBox="0 0 36 36">
          <Path d="M18 30 C4 20 6 10 14 10 C17 10 18 13 18 13 C18 13 19 10 22 10 C30 10 32 20 18 30 Z" fill={COLORS.coral} />
        </Svg>
      </Animated.View>
    );
  }
  if (category === 'life') {
    return (
      <Animated.View style={{ transform: [{ scale }] }}>
        <Svg width={36} height={36} viewBox="0 0 36 36">
          <Path d="M18 4 L30 9 L30 20 Q30 28 18 33 Q6 28 6 20 L6 9 Z" fill={COLORS.teal700} />
          <Path d="M12 18 L16 22 L24 14" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    );
  }
  if (category === 'personal_accident') {
    return (
      <Animated.View style={{ transform: [{ scale }] }}>
        <Svg width={36} height={36} viewBox="0 0 36 36">
          <Path d="M18 4 L30 9 L30 20 Q30 28 18 33 Q6 28 6 20 L6 9 Z" fill={COLORS.gold} />
          <Path d="M18 12 L18 20 M18 24 L18 26" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
        </Svg>
      </Animated.View>
    );
  }
  // vehicle (not in visibleInsuranceCategories, but keep valid)
  return (
    <Animated.View style={{ transform: [{ scale }, { rotate }] }}>
      <Svg width={40} height={30} viewBox="0 0 40 30">
        <Path d="M4 20 L8 10 L32 10 L36 20 L36 26 L4 26 Z" fill={COLORS.sky} />
        <Circle cx="12" cy="26" r="3.5" fill="#2b2b2b" />
        <Circle cx="28" cy="26" r="3.5" fill="#2b2b2b" />
      </Svg>
    </Animated.View>
  );
}

/* ---- Animated Upload Cloud ---- */
function UploadArt({ hasFile }: { hasFile: boolean }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);
  const y = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });
  return (
    <Animated.View style={{ transform: [{ translateY: y }] }}>
      {hasFile ? (
        <Svg width={44} height={44} viewBox="0 0 44 44">
          <Circle cx="22" cy="22" r="20" fill={COLORS.mint} />
          <Path d="M14 22 L20 28 L30 16" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : (
        <Svg width={44} height={44} viewBox="0 0 44 44">
          <Path d="M14 26 Q6 26 6 20 Q6 14 14 14 Q14 6 22 6 Q30 6 30 14 Q38 14 38 22 Q38 28 30 28 L14 28 Z" fill={COLORS.mintLight} />
          <Path d="M22 20 L22 32 M17 25 L22 20 L27 25" stroke={COLORS.teal700} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      )}
    </Animated.View>
  );
}

/* ---- Big animated Family Scene (umbrella + 3 figures + rain + hearts) ---- */
function FamilyScene() {
  const sway = useRef(new Animated.Value(0)).current;
  const bob1 = useRef(new Animated.Value(0)).current;
  const bob2 = useRef(new Animated.Value(0)).current;
  const bob3 = useRef(new Animated.Value(0)).current;
  const drops = useRef([0, 1, 2, 3, 4, 5].map(() => new Animated.Value(0))).current;
  const hearts = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const blob1 = useRef(new Animated.Value(0)).current;
  const blob2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    const loopSin = (val: Animated.Value, duration: number, delay = 0) =>
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(val, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      );
    loopSin(sway, 1800);
    loopSin(bob1, 1200);
    loopSin(bob2, 1200, 300);
    loopSin(bob3, 1200, 600);
    loopSin(blob1, 3200);
    loopSin(blob2, 2800, 800);
    drops.forEach((d, i) => {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(i * 200),
          Animated.timing(d, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true }),
          Animated.timing(d, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      );
    });
    hearts.forEach((h, i) => {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(i * 900),
          Animated.timing(h, { toValue: 1, duration: 2600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(h, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      );
    });
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);

  const rot = sway.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] });
  const bobY = (v: Animated.Value) => v.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const dropY = (v: Animated.Value) => v.interpolate({ inputRange: [0, 1], outputRange: [-14, 70] });
  const dropOp = (v: Animated.Value) => v.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 1, 0] });
  const heartY = (v: Animated.Value) => v.interpolate({ inputRange: [0, 1], outputRange: [0, -50] });
  const heartOp = (v: Animated.Value) => v.interpolate({ inputRange: [0, 0.2, 0.7, 1], outputRange: [0, 1, 0.6, 0] });
  const heartScale = (v: Animated.Value) => v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.5, 1.2, 0.8] });
  const blobTX = (v: Animated.Value, dist: number) => v.interpolate({ inputRange: [0, 1], outputRange: [0, dist] });

  // rain drop offsets from center (left of center = negative, right = positive)
  const dropOffsets = [-110, -70, -30, 30, 70, 110];
  // hearts: {offsetX, bottom}
  const heartLayout = [
    { offsetX: -100, bottom: 50 },
    { offsetX: 100, bottom: 60 },
    { offsetX: -120, bottom: 30 },
  ];

  return (
    <View style={{ width: '100%', height: 210, position: 'relative', overflow: 'hidden' }}>
      {/* decorative floating blobs */}
      <Animated.View
        style={{
          position: 'absolute', top: -30, right: -20, width: 140, height: 140, borderRadius: 70,
          backgroundColor: COLORS.mintLight, opacity: 0.5,
          transform: [{ translateX: blobTX(blob1, -10) }, { translateY: blobTX(blob1, -8) }],
        }}
      />
      <Animated.View
        style={{
          position: 'absolute', bottom: -40, left: -30, width: 130, height: 130, borderRadius: 65,
          backgroundColor: COLORS.goldLight, opacity: 0.55,
          transform: [{ translateX: blobTX(blob2, 12) }, { translateY: blobTX(blob2, -6) }],
        }}
      />

      {/* rain drops (centered horizontally by translateX from 50%) */}
      {drops.map((d, i) => (
        <Animated.View
          key={`d${i}`}
          style={{
            position: 'absolute', top: 4, left: '50%',
            transform: [{ translateX: dropOffsets[i] }, { translateY: dropY(d) }],
            opacity: dropOp(d),
          }}
        >
          <Svg width={4} height={18} viewBox="0 0 4 18">
            <Line x1="2" y1="0" x2="2" y2="18" stroke={COLORS.sky} strokeWidth="2.2" strokeLinecap="round" />
          </Svg>
        </Animated.View>
      ))}

      {/* Umbrella (swaying) - centered */}
      <View style={{ position: 'absolute', top: 12, left: 0, right: 0, alignItems: 'center' }}>
        <Animated.View style={{ transform: [{ rotate: rot }] }}>
          <Svg width={240} height={140} viewBox="0 0 240 140">
            <Defs>
              <SvgLinearGradient id="umb2" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={COLORS.mint} />
                <Stop offset="1" stopColor={COLORS.teal700} />
              </SvgLinearGradient>
            </Defs>
            <Path d="M20 70 Q120 -8 220 70 Z" fill="url(#umb2)" />
            <Path d="M20 70 Q120 -8 220 70" fill="none" stroke={COLORS.teal900} strokeWidth="1.6" />
            <Path d="M50 70 Q70 30 90 70" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <Path d="M90 70 Q110 20 130 70" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <Path d="M130 70 Q150 20 170 70" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <Path d="M170 70 Q188 30 208 70" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <Line x1="120" y1="70" x2="120" y2="128" stroke={COLORS.teal900} strokeWidth="3" strokeLinecap="round" />
            <Path d="M120 128 Q120 138 132 138" fill="none" stroke={COLORS.teal900} strokeWidth="3" strokeLinecap="round" />
          </Svg>
        </Animated.View>
      </View>

      {/* Family figures under the umbrella - centered row */}
      <View style={{ position: 'absolute', bottom: 12, left: 0, right: 0, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
          <Animated.View style={{ transform: [{ translateY: bobY(bob1) }] }}>
            <Svg width={32} height={50} viewBox="0 0 32 50">
              <Circle cx="16" cy="14" r="12" fill="#F2C29B" />
              <Path d="M2 50 Q2 30 16 30 Q30 30 30 50 Z" fill={COLORS.teal700} />
              <Circle cx="12" cy="14" r="1.2" fill="#20302c" />
              <Circle cx="20" cy="14" r="1.2" fill="#20302c" />
              <Path d="M12 18 Q16 21 20 18" stroke="#20302c" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            </Svg>
          </Animated.View>
          <Animated.View style={{ transform: [{ translateY: bobY(bob2) }] }}>
            <Svg width={28} height={42} viewBox="0 0 28 42">
              <Circle cx="14" cy="11" r="9" fill="#E0A87F" />
              <Path d="M2 42 Q2 24 14 24 Q26 24 26 42 Z" fill={COLORS.coral} />
              <Circle cx="11" cy="11" r="1" fill="#20302c" />
              <Circle cx="17" cy="11" r="1" fill="#20302c" />
              <Path d="M11 15 Q14 17 17 15" stroke="#20302c" strokeWidth="1" fill="none" strokeLinecap="round" />
            </Svg>
          </Animated.View>
          <Animated.View style={{ transform: [{ translateY: bobY(bob3) }] }}>
            <Svg width={24} height={36} viewBox="0 0 24 36">
              <Circle cx="12" cy="9" r="8" fill="#C68A6A" />
              <Path d="M2 36 Q2 20 12 20 Q22 20 22 36 Z" fill={COLORS.gold} />
              <Circle cx="10" cy="9" r="0.9" fill="#20302c" />
              <Circle cx="14" cy="9" r="0.9" fill="#20302c" />
              <Path d="M10 13 Q12 14 14 13" stroke="#20302c" strokeWidth="0.9" fill="none" strokeLinecap="round" />
            </Svg>
          </Animated.View>
        </View>
      </View>

      {/* floating hearts - centered horizontally with offset */}
      {hearts.map((h, i) => (
        <Animated.View
          key={`h${i}`}
          style={{
            position: 'absolute', left: '50%', bottom: heartLayout[i].bottom,
            transform: [
              { translateX: heartLayout[i].offsetX },
              { translateY: heartY(h) },
              { scale: heartScale(h) },
            ],
            opacity: heartOp(h),
          }}
        >
          <Svg width={16} height={16} viewBox="0 0 16 16">
            <Path d="M8 3 C8 0 0 0 0 5 C0 9 8 14 8 14 C8 14 16 9 16 5 C16 0 8 0 8 3 Z" fill={COLORS.coral} />
          </Svg>
        </Animated.View>
      ))}

      {/* ground shadow - centered */}
      <View style={{ position: 'absolute', bottom: 4, left: 0, right: 0, alignItems: 'center' }}>
        <View style={{ width: 160, height: 6, borderRadius: 3, backgroundColor: 'rgba(14,35,33,0.1)' }} />
      </View>
    </View>
  );
}

/* ---- Member avatar with pulsing selection ring ---- */
function MemberAvatar({ initial, active, color }: { initial: string; active: boolean; color?: string }) {
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    if (active) {
      loop = Animated.loop(
        Animated.timing(ring, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      );
      loop.start();
    } else {
      ring.setValue(0);
    }
    return () => { if (loop) loop.stop(); };
  }, [active]);
  const ringScale = ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });
  const ringOpacity = ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] });
  return (
    <View style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}>
      {active && (
        <Animated.View style={{ position: 'absolute', width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: color || COLORS.mint, transform: [{ scale: ringScale }], opacity: ringOpacity }} />
      )}
      <LinearGradient colors={[COLORS.mint, COLORS.teal700]} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>{initial}</Text>
      </LinearGradient>
    </View>
  );
}

/* ---- Family-friendly mascot (little illustrated person) ---- */
function FamilyMascot() {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);
  const y = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  return (
    <Animated.View style={{ transform: [{ translateY: y }] }}>
      <Svg width={44} height={44} viewBox="0 0 60 60">
        <Path d="M8 54c0-10 5-16 22-16s22 6 22 16" fill="#BFE3F5" />
        <Path d="M22 40h16l-1 6-7 4-7-4z" fill={COLORS.teal700} opacity={0.9} />
        <Circle cx="30" cy="22" r="14" fill="#F2C29B" />
        <Path d="M16 22a14 14 0 0 1 14-14c5 0 8 2 10 5-4-1-9-1-13 1-4 2-7 5-8 9-1 2-2 2-3-1z" fill="#3B2A20" />
        <Circle cx="25" cy="23" r="1.6" fill="#20302c" />
        <Circle cx="35" cy="23" r="1.6" fill="#20302c" />
        <Path d="M24 29 q6 5 12 0" stroke="#20302c" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </Svg>
    </Animated.View>
  );
}

/* ---- Empty state illustration ---- */
function EmptyArt() {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);
  const y = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  return (
    <Animated.View style={{ transform: [{ translateY: y }] }}>
      <Svg width={110} height={110} viewBox="0 0 110 110">
        <Ellipse cx="55" cy="98" rx="34" ry="4" fill="rgba(14,35,33,0.08)" />
        <Path d="M55 14 L85 24 L85 52 Q85 78 55 92 Q25 78 25 52 L25 24 Z" fill={COLORS.mintLight} stroke={COLORS.mint} strokeWidth="1.5" />
        <Path d="M40 52 L52 62 L72 42" fill="none" stroke={COLORS.teal700} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  );
}

export default function MyInsurance() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [monthlySalary, setMonthlySalary] = useState(0);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<InsuranceCategory>('health');
  const [form, setForm] = useState(initialForm);
  const [documentFile, setDocumentFile] = useState<any>(null);
  const [activeDateField, setActiveDateField] = useState<null | 'expiry_date' | 'renewal_date' | 'maturity_date'>(null);
  const [groupHealthData, setGroupHealthData] = useState<any>(null);

  // family member state
  const [viewMode, setViewMode] = useState<'family' | 'policy'>('family');
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([DEFAULT_MEMBER]);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('self');
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRel, setNewMemberRel] = useState<string>('');
  const [policyMemberMap, setPolicyMemberMap] = useState<Record<string, FamilyMember>>({});
  const addFormAnim = useRef(new Animated.Value(0)).current;

  // entrance animations
  const heroAnim = useRef(new Animated.Value(0)).current;
  const contentAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(FAMILY_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed.members) && parsed.members.length) {
            const hasSelf = parsed.members.some((m: FamilyMember) => m.id === 'self');
            setFamilyMembers(hasSelf ? parsed.members : [DEFAULT_MEMBER, ...parsed.members]);
          }
          if (parsed.policyMemberMap) setPolicyMemberMap(parsed.policyMemberMap);
        }
      } catch (err) {
        console.warn('Family storage read failed', err);
      }
    })();
  }, []);

  const persistFamily = async (members: FamilyMember[], map: Record<string, FamilyMember>) => {
    try {
      await AsyncStorage.setItem(FAMILY_STORAGE_KEY, JSON.stringify({ members, policyMemberMap: map }));
    } catch (err) {
      console.warn('Family storage write failed', err);
    }
  };

  useEffect(() => {
    Animated.timing(addFormAnim, { toValue: showAddMember ? 1 : 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [showAddMember]);

  const selectedMember = familyMembers.find((m) => m.id === selectedMemberId) || DEFAULT_MEMBER;

  const addFamilyMember = () => {
    const name = newMemberName.trim();
    if (!name) return showAlert('Missing Name', 'Enter the family member\'s name');
    const rel = newMemberRel || 'Family';
    const member: FamilyMember = { id: `m_${Date.now()}`, name, relationship: rel };
    const next = [...familyMembers, member];
    setFamilyMembers(next);
    setSelectedMemberId(member.id);
    setNewMemberName('');
    setNewMemberRel('');
    setShowAddMember(false);
    persistFamily(next, policyMemberMap);
  };

  useEffect(() => {
    loadInsurance();
  }, []);
  // Re-draw when a background refresh brings newer data.
  useApiRevalidate(['/api/employee/', '/api/group-health/employee/'], () => loadInsurance());

  useEffect(() => {
    if (!loading) {
      Animated.stagger(120, [
        Animated.timing(heroAnim, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(contentAnim, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
    }
  }, [loading]);

  const loadInsurance = async () => {
    try {
      await configureAuthHeader();
      const userData = await AsyncStorage.getItem('user');
      if (!userData) return;
      const parsed = JSON.parse(userData);
      setUser(parsed);
      const employeeId = parsed.employee_id;
      const [recRes, policyRes, groupHealthRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/insurance/recommendations/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/insurance/policies/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/group-health/employee/${employeeId}`).catch(() => ({ data: null })),
      ]);
      setMonthlySalary(recRes.data.monthly_salary || parsed.monthly_salary || 0);
      setRecommendations(recRes.data.recommendations || []);
      setPolicies(policyRes.data.policies || []);
      setGroupHealthData(groupHealthRes.data);
    } catch (error) {
      console.error('Insurance load error:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateForm = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const applyRecommendedCover = (amount: number) => {
    updateForm('coverage_amount', String(Math.round(amount)));
  };

  const selectCategory = (category: InsuranceCategory) => {
    setSelectedCategory(category);
    setActiveDateField(null);
    if (category !== 'life') {
      updateForm('maturity_date', '');
    }
  };

  const openDatePicker = (field: 'expiry_date' | 'renewal_date' | 'maturity_date') => {
    setActiveDateField((current) => current === field ? null : field);
  };

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.length) {
      const asset = result.assets[0];
      if (fileSize(asset) > MAX_DOCUMENT_BYTES) {
        showAlert('File Too Large', `Please upload a file up to ${fileSizeLabel(MAX_DOCUMENT_BYTES)}. Selected file is ${fileSizeLabel(fileSize(asset))}.`);
        return;
      }
      setDocumentFile(asset);
    }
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

  const savePolicy = async () => {
    const coverage = parseFloat(form.coverage_amount) || 0;
    const premium = parseFloat(form.premium_amount) || 0;
    if (!form.provider_name.trim()) return showAlert('Missing Details', 'Enter insurance provider name');
    if (coverage <= 0) return showAlert('Invalid Cover', 'Enter a valid coverage amount');
    if (!documentFile) return showAlert('Document Required', 'Upload policy document before saving');
    if (fileSize(documentFile) > MAX_DOCUMENT_BYTES) {
      return showAlert('File Too Large', `Please upload a file up to ${fileSizeLabel(MAX_DOCUMENT_BYTES)} before saving.`);
    }

    setSaving(true);
    try {
      const documentBase64 = await readFileAsBase64(documentFile);
      const res = await axios.post(`${BACKEND_URL}/api/insurance/policies`, {
        employee_id: user?.employee_id,
        category: selectedCategory,
        provider_name: form.provider_name,
        policy_number: form.policy_number,
        coverage_amount: coverage,
        premium_amount: premium,
        payment_frequency: form.payment_frequency,
        premium_paying_term: selectedCategory === 'life' ? form.premium_paying_term : '',
        renewal_date: form.renewal_date,
        expiry_date: selectedCategory === 'life' ? '' : form.expiry_date,
        maturity_date: selectedCategory === 'life' ? form.maturity_date : '',
        document_name: documentFile.name || 'policy-document.pdf',
        document_type: documentFile.mimeType || 'application/pdf',
        document_base64: documentBase64,
      });
      setPolicies((current) => [res.data.policy, ...current]);
      const savedId = res.data.policy?.id;
      if (savedId != null) {
        const nextMap = { ...policyMemberMap, [String(savedId)]: selectedMember };
        setPolicyMemberMap(nextMap);
        persistFamily(familyMembers, nextMap);
      }
      setForm(initialForm);
      setDocumentFile(null);
      showAlert('Saved', `Policy saved for ${selectedMember.name}`);
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save policy');
    } finally {
      setSaving(false);
    }
  };

  const downloadPolicy = async (policy: any) => {
    const url = `${BACKEND_URL}/api/insurance/policies/${policy.id}/download`;
    try {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', policy.document_name || 'policy-document.pdf');
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
      }

      const safeName = (policy.document_name || 'policy-document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileUri = `${NativeFileSystem.documentDirectory}${safeName}`;
      const downloaded = await NativeFileSystem.downloadAsync(url, fileUri);
      if (downloaded.status !== 200) return showAlert('Error', 'Failed to download policy document');
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(downloaded.uri, {
          mimeType: policy.document_type || 'application/pdf',
          dialogTitle: 'Download Policy Document',
        });
      } else {
        showAlert('Downloaded', `Saved to ${downloaded.uri}`);
      }
    } catch (error) {
      console.error('Policy download error:', error);
      showAlert('Error', 'Failed to download policy document');
    }
  };

  const selectedRecommendation = recommendations.find((item) => item.category === selectedCategory);
  const totals = useMemo(() => {
    const cover = policies.reduce((sum, item) => sum + Number(item.coverage_amount || 0), 0);
    const premium = policies.reduce((sum, item) => sum + Number(item.premium_amount || 0), 0);
    const expiring = policies.filter((item) => {
      if (!item.expiry_date) return false;
      const days = Math.ceil((new Date(item.expiry_date).getTime() - Date.now()) / 86400000);
      return days >= 0 && days <= 30;
    }).length;
    return { cover, premium, expiring };
  }, [policies]);

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.loader}><ActivityIndicator size="large" color={COLORS.teal700} /></View>
      </MobileSafeScreen>
    );
  }

  const heroTranslate = heroAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] });
  const contentTranslate = contentAnim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] });

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconButton}>
          <Ionicons name="chevron-back" size={22} color={COLORS.teal900} />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>My Insurance</Text>
          <Text style={styles.headerSub}>Protect what matters</Text>
        </View>
        <View style={[styles.iconButton, { backgroundColor: COLORS.mintLight, borderColor: COLORS.mintLight }]}>
          <MaterialCommunityIcons name="shield-check" size={20} color={COLORS.teal700} />
        </View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {viewMode === 'family' ? (
          <Animated.View style={{ opacity: heroAnim, transform: [{ translateY: heroTranslate }] }}>
            {/* --- Step progress dots --- */}
            <View style={styles.stepDotsRow}>
              <View style={[styles.stepDot, styles.stepDotActive]} />
              <View style={styles.stepDotLine} />
              <View style={styles.stepDot} />
              <Text style={styles.stepDotsLabel}>Step 1 of 2 · Family</Text>
            </View>

            {/* --- Big animated umbrella + family scene --- */}
            <LinearGradient
              colors={[COLORS.mintSoft, COLORS.mintLight, '#F8F0DC']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.familyHero}
            >
              <FamilyScene />
            </LinearGradient>

            <View style={styles.mascotRow}>
              <FamilyMascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Let's keep everyone covered 🛡️</Text>
              </View>
            </View>

            <Text style={styles.stepTitle}>Whose policy are we saving?</Text>
            <Text style={styles.stepSub}>Pick a family member first — then you can upload their policies category-wise.</Text>

            <View style={styles.memberGrid}>
              {familyMembers.map((m) => {
                const active = selectedMemberId === m.id;
                const initial = (m.name || '?').charAt(0).toUpperCase();
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setSelectedMemberId(m.id)}
                    activeOpacity={0.85}
                    style={[styles.memberCard, active && styles.memberCardActive]}
                  >
                    <MemberAvatar initial={initial} active={active} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.memberName} numberOfLines={1}>{m.name}</Text>
                      <Text style={styles.memberRel} numberOfLines={1}>{m.relationship}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.addMemberTile}
              onPress={() => setShowAddMember((v) => !v)}
              activeOpacity={0.85}
            >
              <View style={styles.plusIc}><Text style={styles.plusText}>+</Text></View>
              <Text style={styles.addMemberText}>{showAddMember ? 'Cancel' : 'Add a family member'}</Text>
            </TouchableOpacity>

            <Animated.View
              style={{
                overflow: 'hidden',
                maxHeight: addFormAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 260] }),
                opacity: addFormAnim,
                marginTop: addFormAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 12] }),
              }}
            >
              <View style={styles.inputShell}>
                <MaterialCommunityIcons name="account-outline" size={18} color={COLORS.inkDim} />
                <TextInput
                  style={styles.input}
                  value={newMemberName}
                  onChangeText={setNewMemberName}
                  placeholder="Name (e.g. Priya)"
                  placeholderTextColor={COLORS.inkFaint}
                />
              </View>
              <Text style={styles.fieldLabel}>Relationship</Text>
              <View style={styles.relRow}>
                {relationshipOptions.map((rel) => {
                  const active = newMemberRel === rel;
                  return (
                    <TouchableOpacity
                      key={rel}
                      style={[styles.relChip, active && styles.relChipActive]}
                      onPress={() => setNewMemberRel(rel)}
                      activeOpacity={0.85}
                    >
                      <Text style={[styles.relChipText, active && styles.relChipTextActive]}>{rel}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TouchableOpacity style={[styles.primaryBtn, { marginTop: 12 }]} onPress={addFamilyMember} activeOpacity={0.9}>
                <Text style={styles.primaryBtnText}>Add to family</Text>
                <Ionicons name="checkmark" size={18} color="#fff" style={{ marginLeft: 8 }} />
              </TouchableOpacity>
            </Animated.View>

            <View style={{ height: 22 }} />

            <TouchableOpacity style={styles.continueBtn} onPress={() => setViewMode('policy')} activeOpacity={0.9}>
              <Text style={styles.continueBtnText}>Continue with {selectedMember.name}</Text>
              <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 8 }} />
            </TouchableOpacity>

            <View style={{ height: 40 }} />
          </Animated.View>
        ) : (
        <>
        {/* HERO with animated umbrella */}
        <Animated.View style={{ opacity: heroAnim, transform: [{ translateY: heroTranslate }] }}>
          <LinearGradient colors={[COLORS.teal900, COLORS.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
            <View style={styles.heroTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroLabel}>INSURANCE WALLET</Text>
                <Text style={styles.heroTitle}>Coverage that has your back</Text>
                <Text style={styles.heroSub}>Based on salary · {money(monthlySalary)}</Text>
              </View>
              <UmbrellaScene />
            </View>
            <View style={styles.heroStats}>
              <View style={styles.heroCell}>
                <Text style={styles.heroCellLabel}>Total cover</Text>
                <Text style={styles.heroCellValue}>{money(totals.cover)}</Text>
              </View>
              <View style={styles.heroCell}>
                <Text style={styles.heroCellLabel}>Policies</Text>
                <Text style={styles.heroCellValue}>{policies.length}</Text>
              </View>
              <View style={styles.heroCell}>
                <Text style={styles.heroCellLabel}>Expiring</Text>
                <Text style={[styles.heroCellValue, totals.expiring > 0 && { color: COLORS.gold }]}>{totals.expiring}</Text>
              </View>
            </View>
          </LinearGradient>
        </Animated.View>

        <Animated.View style={{ opacity: contentAnim, transform: [{ translateY: contentTranslate }] }}>
          {groupHealthData?.enabled ? (
            <TouchableOpacity style={styles.corporateCard} onPress={() => router.push('/group-health')} activeOpacity={0.85}>
              <View style={styles.corporateIcon}>
                <MaterialCommunityIcons name="hospital-building" size={22} color={COLORS.teal700} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.corporateTitle}>Corporate Group Health</Text>
                <Text style={styles.corporateSub}>Add family details and view your health card.</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={COLORS.teal700} />
            </TouchableOpacity>
          ) : null}

          {/* -------- Selected member bar -------- */}
          <View style={styles.selectedMemberBar}>
            <MemberAvatar initial={(selectedMember.name || '?').charAt(0).toUpperCase()} active={true} />
            <View style={{ flex: 1 }}>
              <Text style={styles.selectedMemberLbl}>Adding policy for</Text>
              <Text style={styles.selectedMemberName}>{selectedMember.name} <Text style={styles.selectedMemberRel}>· {selectedMember.relationship}</Text></Text>
            </View>
            <TouchableOpacity style={styles.changeBtn} onPress={() => setViewMode('family')} activeOpacity={0.85}>
              <Ionicons name="swap-horizontal" size={14} color={COLORS.teal700} />
              <Text style={styles.changeBtnText}>Change</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.sectionLbl}>CHOOSE CATEGORY</Text>
          <View style={styles.categoryRow}>
            {visibleInsuranceCategories.map((key) => {
              const meta = categoryMeta[key];
              const active = selectedCategory === key;
              return (
                <TouchableOpacity
                  key={key}
                  style={[styles.categoryCard, active && { borderColor: meta.color, backgroundColor: meta.tone, transform: [{ scale: 1.03 }] }]}
                  onPress={() => selectCategory(key)}
                  activeOpacity={0.85}
                >
                  <View style={styles.categoryArt}>
                    <CategoryArt category={key} active={active} />
                  </View>
                  <Text style={[styles.categoryText, active && { color: meta.color, fontWeight: '700' }]}>{meta.short}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {selectedRecommendation && (
            <View style={styles.recommendCard}>
              <View style={[styles.policyIcon, { backgroundColor: categoryMeta[selectedCategory].color }]}>
                <MaterialCommunityIcons name={categoryMeta[selectedCategory].icon} size={22} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.policyTitle}>{selectedRecommendation.title}</Text>
                <Text style={styles.policySub}>{selectedRecommendation.reason}</Text>
                <Text style={styles.recommendAmount}>{money(selectedRecommendation.recommended_cover)}</Text>
              </View>
              <TouchableOpacity style={styles.useBtn} onPress={() => applyRecommendedCover(selectedRecommendation.recommended_cover)}>
                <Text style={styles.useBtnText}>Use</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.formCard}>
            <View style={styles.cardHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Add Policy</Text>
                <Text style={styles.sectionSub}>For <Text style={{ color: COLORS.teal700, fontWeight: '700' }}>{selectedMember.name}</Text>{selectedCategory === 'life' ? ' · life policy details, term & maturity' : ' · upload proof and track expiry'}</Text>
              </View>
              <View style={[styles.stepBadge, { backgroundColor: categoryMeta[selectedCategory].tone }]}>
                <Text style={[styles.stepBadgeText, { color: categoryMeta[selectedCategory].color }]}>{categoryMeta[selectedCategory].short}</Text>
              </View>
            </View>

            <View style={styles.inputShell}>
              <MaterialCommunityIcons name="office-building-outline" size={18} color={COLORS.inkDim} />
              <TextInput style={styles.input} value={form.provider_name} onChangeText={(value) => updateForm('provider_name', value)} placeholder="Provider name" placeholderTextColor={COLORS.inkFaint} />
            </View>
            <View style={styles.inputShell}>
              <MaterialCommunityIcons name="identifier" size={18} color={COLORS.inkDim} />
              <TextInput style={styles.input} value={form.policy_number} onChangeText={(value) => updateForm('policy_number', value)} placeholder="Policy number" placeholderTextColor={COLORS.inkFaint} />
            </View>
            <View style={styles.inputShell}>
              <Text style={styles.prefix}>Rs.</Text>
              <TextInput style={styles.input} value={form.coverage_amount} onChangeText={(value) => updateForm('coverage_amount', value.replace(/[^0-9.]/g, ''))} placeholder="Coverage amount" placeholderTextColor={COLORS.inkFaint} keyboardType="numeric" />
            </View>
            <View style={styles.inputShell}>
              <Text style={styles.prefix}>Rs.</Text>
              <TextInput style={styles.input} value={form.premium_amount} onChangeText={(value) => updateForm('premium_amount', value.replace(/[^0-9.]/g, ''))} placeholder="Premium amount" placeholderTextColor={COLORS.inkFaint} keyboardType="numeric" />
            </View>

            <View style={styles.frequencyBox}>
              <Text style={styles.fieldLabel}>Payment frequency</Text>
              <View style={styles.frequencyRow}>
                {paymentOptions.map((option) => {
                  const active = form.payment_frequency === option.value;
                  return (
                    <TouchableOpacity key={option.value} style={[styles.frequencyChip, active && styles.frequencyChipActive]} onPress={() => updateForm('payment_frequency', option.value)} activeOpacity={0.85}>
                      <Text style={[styles.frequencyText, active && styles.frequencyTextActive]}>{option.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {selectedCategory === 'life' && (
              <View style={styles.inputShell}>
                <MaterialCommunityIcons name="timer-sand" size={18} color={COLORS.teal700} />
                <TextInput
                  style={styles.input}
                  value={form.premium_paying_term}
                  onChangeText={(value) => updateForm('premium_paying_term', value.replace(/[^0-9]/g, ''))}
                  placeholder="Premium paying term (years)"
                  placeholderTextColor={COLORS.inkFaint}
                  keyboardType="numeric"
                />
              </View>
            )}

            <TouchableOpacity style={styles.inputShell} onPress={() => openDatePicker('renewal_date')} activeOpacity={0.85}>
              <Ionicons name="refresh-circle-outline" size={18} color={COLORS.inkDim} />
              <Text style={[styles.dateText, !form.renewal_date && styles.placeholder]}>{form.renewal_date || 'Select renewal date'}</Text>
              <Ionicons name={activeDateField === 'renewal_date' ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.inkFaint} />
            </TouchableOpacity>
            {activeDateField === 'renewal_date' && (
              <View style={styles.calendarBox}>
                <Calendar
                  current={form.renewal_date || new Date().toISOString().slice(0, 10)}
                  markedDates={form.renewal_date ? { [form.renewal_date]: { selected: true, selectedColor: COLORS.teal700, selectedTextColor: '#fff' } } : {}}
                  onDayPress={(day) => { updateForm('renewal_date', day.dateString); setActiveDateField(null); }}
                  theme={{ todayTextColor: COLORS.teal700, arrowColor: COLORS.teal700, selectedDayBackgroundColor: COLORS.teal700 }}
                />
              </View>
            )}

            {selectedCategory !== 'life' && (
              <>
                <TouchableOpacity style={styles.inputShell} onPress={() => openDatePicker('expiry_date')} activeOpacity={0.85}>
                  <Ionicons name="calendar-outline" size={18} color={COLORS.inkDim} />
                  <Text style={[styles.dateText, !form.expiry_date && styles.placeholder]}>{form.expiry_date || 'Select expiry date'}</Text>
                  <Ionicons name={activeDateField === 'expiry_date' ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.inkFaint} />
                </TouchableOpacity>
                {activeDateField === 'expiry_date' && (
                  <View style={styles.calendarBox}>
                    <Calendar
                      current={form.expiry_date || new Date().toISOString().slice(0, 10)}
                      markedDates={form.expiry_date ? { [form.expiry_date]: { selected: true, selectedColor: COLORS.teal700, selectedTextColor: '#fff' } } : {}}
                      onDayPress={(day) => { updateForm('expiry_date', day.dateString); setActiveDateField(null); }}
                      theme={{ todayTextColor: COLORS.teal700, arrowColor: COLORS.teal700, selectedDayBackgroundColor: COLORS.teal700 }}
                    />
                  </View>
                )}
              </>
            )}

            {selectedCategory === 'life' && (
              <>
                <TouchableOpacity style={styles.inputShell} onPress={() => openDatePicker('maturity_date')} activeOpacity={0.85}>
                  <MaterialCommunityIcons name="calendar-star" size={18} color={COLORS.teal700} />
                  <Text style={[styles.dateText, !form.maturity_date && styles.placeholder]}>{form.maturity_date || 'Select maturity date'}</Text>
                  <Ionicons name={activeDateField === 'maturity_date' ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.inkFaint} />
                </TouchableOpacity>
                {activeDateField === 'maturity_date' && (
                  <View style={styles.calendarBox}>
                    <Calendar
                      current={form.maturity_date || new Date().toISOString().slice(0, 10)}
                      markedDates={form.maturity_date ? { [form.maturity_date]: { selected: true, selectedColor: COLORS.teal700, selectedTextColor: '#fff' } } : {}}
                      onDayPress={(day) => { updateForm('maturity_date', day.dateString); setActiveDateField(null); }}
                      theme={{ todayTextColor: COLORS.teal700, arrowColor: COLORS.teal700, selectedDayBackgroundColor: COLORS.teal700 }}
                    />
                  </View>
                )}
              </>
            )}

            <TouchableOpacity style={[styles.uploadBox, documentFile && styles.uploadBoxActive]} onPress={pickDocument} activeOpacity={0.85}>
              <UploadArt hasFile={!!documentFile} />
              <Text style={styles.uploadTitle}>{documentFile ? documentFile.name : 'Upload policy document'}</Text>
              <Text style={styles.uploadSub}>{documentFile ? 'Tap to change file' : 'PDF, PNG or JPEG · up to 2 MB'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.primaryBtn} onPress={savePolicy} disabled={saving} activeOpacity={0.9}>
              {saving ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Text style={styles.primaryBtnText}>Save Policy</Text>
                  <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.sectionTitle}>Saved Policies</Text>
              <Text style={styles.sectionSub}>Download documents anytime.</Text>
            </View>
            <View style={styles.countBadge}>
              <Text style={styles.countText}>{policies.length}</Text>
            </View>
          </View>

          {policies.length === 0 ? (
            <View style={styles.emptyCard}>
              <EmptyArt />
              <Text style={styles.emptyTitle}>No policy added yet</Text>
              <Text style={styles.emptyText}>Add policy documents to keep your insurance records organised and safe.</Text>
            </View>
          ) : (
            policies.map((policy) => {
              const meta = categoryMeta[policy.category as InsuranceCategory] || categoryMeta.health;
              const member = policyMemberMap[String(policy.id)];
              return (
                <View key={policy.id} style={styles.savedCard}>
                  <View style={[styles.policyIcon, { backgroundColor: meta.color }]}>
                    <MaterialCommunityIcons name={meta.icon} size={20} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.savedTitleRow}>
                      <Text style={styles.policyTitle} numberOfLines={1}>{policy.provider_name}</Text>
                      {member ? (
                        <View style={styles.memberPill}>
                          <Ionicons name="person" size={10} color={COLORS.teal700} style={{ marginRight: 3 }} />
                          <Text style={styles.memberPillText}>{member.name}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.policySub}>{meta.title}{policy.policy_number ? ` · ${policy.policy_number}` : ''}</Text>
                    <Text style={styles.savedMeta}>Cover {money(policy.coverage_amount)}{policy.expiry_date ? ` · Exp ${policy.expiry_date}` : ''}</Text>
                    <Text style={styles.savedSubMeta}>
                      {(policy.payment_frequency || 'annually').replace('_', ' ').toUpperCase()}
                      {policy.renewal_date ? ` · Renewal ${policy.renewal_date}` : ''}
                      {policy.category === 'life' && policy.premium_paying_term ? ` · PPT ${policy.premium_paying_term} yrs` : ''}
                      {policy.category === 'life' && policy.maturity_date ? ` · Maturity ${policy.maturity_date}` : ''}
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.downloadBtn} onPress={() => downloadPolicy(policy)}>
                    <Ionicons name="download-outline" size={18} color="#fff" />
                  </TouchableOpacity>
                </View>
              );
            })
          )}

          <View style={{ height: 118 }} />
        </Animated.View>
        </>
        )}
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: COLORS.card, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  iconButton: { width: 40, height: 40, borderRadius: 12, backgroundColor: COLORS.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.line },
  headerTitle: { color: COLORS.teal900, fontSize: 17, fontWeight: '700' },
  headerSub: { color: COLORS.inkFaint, fontSize: 11, marginTop: 2 },
  content: { flex: 1, padding: 14 },

  hero: { borderRadius: 22, padding: 20, marginBottom: 18, overflow: 'hidden' },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 18 },
  heroLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, marginBottom: 6 },
  heroTitle: { color: '#fff', fontSize: 20, fontWeight: '700', lineHeight: 26 },
  heroSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 6 },
  heroStats: { flexDirection: 'row', gap: 8 },
  heroCell: { flex: 1, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 14, padding: 12 },
  heroCellLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '600' },
  heroCellValue: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 5 },

  corporateCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.mintLight, padding: 14, marginBottom: 16 },
  corporateIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: COLORS.mintLight, alignItems: 'center', justifyContent: 'center' },
  corporateTitle: { color: COLORS.teal900, fontSize: 14, fontWeight: '700', marginBottom: 3 },
  corporateSub: { color: COLORS.inkDim, fontSize: 11.5, lineHeight: 16 },

  sectionLbl: { color: COLORS.inkFaint, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, marginBottom: 10, marginLeft: 4 },

  categoryRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  categoryCard: { flex: 1, minHeight: 100, borderRadius: 16, borderWidth: 1.5, borderColor: COLORS.line, backgroundColor: COLORS.card, alignItems: 'center', justifyContent: 'center', padding: 10 },
  categoryArt: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  categoryText: { color: COLORS.inkDim, fontSize: 12, fontWeight: '600' },

  recommendCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, padding: 14, marginBottom: 14 },
  policyIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  policyTitle: { color: COLORS.teal900, fontSize: 14, fontWeight: '700', marginBottom: 2 },
  policySub: { color: COLORS.inkDim, fontSize: 11.5, lineHeight: 15 },
  recommendAmount: { color: COLORS.teal700, fontSize: 15, fontWeight: '700', marginTop: 5 },
  useBtn: { backgroundColor: COLORS.mint, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  useBtnText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },

  formCard: { backgroundColor: COLORS.card, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, padding: 16, marginBottom: 16 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 14 },
  sectionTitle: { color: COLORS.teal900, fontSize: 16, fontWeight: '700' },
  sectionSub: { color: COLORS.inkDim, fontSize: 11.5, marginTop: 3 },
  stepBadge: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  stepBadgeText: { fontSize: 11, fontWeight: '700' },

  inputShell: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, backgroundColor: COLORS.bg, paddingHorizontal: 14, marginBottom: 10 },
  input: { flex: 1, color: COLORS.ink, fontSize: 13.5, paddingVertical: 10 },
  prefix: { color: COLORS.inkDim, fontSize: 13.5, fontWeight: '600' },
  fieldLabel: { color: COLORS.inkDim, fontSize: 11.5, fontWeight: '600', marginBottom: 9 },
  frequencyBox: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, backgroundColor: COLORS.bg, padding: 12, marginBottom: 10 },
  frequencyRow: { flexDirection: 'row', gap: 8 },
  frequencyChip: { flex: 1, minHeight: 40, borderRadius: 12, borderWidth: 1, borderColor: COLORS.mintLight, backgroundColor: COLORS.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  frequencyChipActive: { backgroundColor: COLORS.mint, borderColor: COLORS.mint },
  frequencyText: { color: COLORS.teal700, fontSize: 10.5, fontWeight: '700', textAlign: 'center' },
  frequencyTextActive: { color: '#fff' },
  dateText: { flex: 1, color: COLORS.ink, fontSize: 13.5 },
  placeholder: { color: COLORS.inkFaint },
  calendarBox: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, overflow: 'hidden', marginBottom: 10 },

  uploadBox: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.mint, borderRadius: 16, backgroundColor: COLORS.mintSoft, padding: 22, alignItems: 'center', marginBottom: 12, marginTop: 4 },
  uploadBoxActive: { borderStyle: 'solid', backgroundColor: COLORS.mintLight },
  uploadTitle: { color: COLORS.teal900, fontSize: 13.5, fontWeight: '700', marginTop: 10, textAlign: 'center' },
  uploadSub: { color: COLORS.inkFaint, fontSize: 11, marginTop: 3 },

  primaryBtn: { minHeight: 52, borderRadius: 14, backgroundColor: COLORS.teal700, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', shadowColor: COLORS.teal900, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  primaryBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  countBadge: { minWidth: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.mintLight, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  countText: { color: COLORS.teal700, fontSize: 14, fontWeight: '700' },

  savedCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, padding: 14, marginBottom: 10 },
  savedMeta: { fontSize: 11.5, color: COLORS.ink, fontWeight: '600', marginTop: 5 },
  savedSubMeta: { fontSize: 10.5, color: COLORS.inkFaint, marginTop: 3, lineHeight: 15 },
  downloadBtn: { width: 40, height: 40, borderRadius: 12, backgroundColor: COLORS.teal700, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },

  emptyCard: { backgroundColor: COLORS.card, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, padding: 28, alignItems: 'center' },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: COLORS.teal900, marginTop: 14, marginBottom: 6 },
  emptyText: { fontSize: 12.5, color: COLORS.inkDim, textAlign: 'center', lineHeight: 18, maxWidth: 260 },

  // family member picker
  mascotRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10, marginTop: 2 },
  bubble: { flex: 1, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, borderTopLeftRadius: 4, paddingVertical: 9, paddingHorizontal: 13 },
  bubbleText: { fontSize: 12.5, color: COLORS.ink, fontWeight: '500', lineHeight: 17 },
  memberGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 10 },
  memberCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.card, borderWidth: 1.5, borderColor: COLORS.line, borderRadius: 16, padding: 10, minWidth: '47%', flexBasis: '47%', flexGrow: 1 },
  memberCardActive: { borderColor: COLORS.mint, backgroundColor: COLORS.mintLight },
  memberName: { color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  memberRel: { color: COLORS.inkFaint, fontSize: 10.5, marginTop: 1 },
  addMemberTile: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: COLORS.card, borderWidth: 1.5, borderColor: COLORS.inkFaint, borderStyle: 'dashed', borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
  plusIc: { width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.mintLight, alignItems: 'center', justifyContent: 'center' },
  plusText: { color: COLORS.teal700, fontSize: 16, fontWeight: '700', lineHeight: 18 },
  addMemberText: { color: COLORS.inkDim, fontSize: 13, fontWeight: '700' },
  relRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  relChip: { flexGrow: 1, minWidth: '22%', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.line, backgroundColor: COLORS.card, alignItems: 'center' },
  relChipActive: { borderColor: COLORS.mint, backgroundColor: COLORS.mintLight },
  relChipText: { color: COLORS.inkDim, fontSize: 12, fontWeight: '600' },
  relChipTextActive: { color: COLORS.teal900, fontWeight: '700' },

  // saved policy member pill
  savedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  memberPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.mintLight, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  memberPillText: { color: COLORS.teal700, fontSize: 10, fontWeight: '700' },

  // step-1 family view
  familyHero: {
    borderRadius: 24,
    overflow: 'hidden',
    marginBottom: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.mintLight,
  },
  stepDotsRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, marginTop: 2, gap: 6 },
  stepDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.line },
  stepDotActive: { backgroundColor: COLORS.mint, width: 22 },
  stepDotLine: { height: 2, width: 14, backgroundColor: COLORS.line, borderRadius: 1 },
  stepDotsLabel: { marginLeft: 8, fontSize: 10.5, color: COLORS.inkFaint, fontWeight: '700', letterSpacing: 0.4 },
  stepTitle: { fontSize: 20, fontWeight: '700', color: COLORS.teal900, marginTop: 4, marginBottom: 6 },
  stepSub: { fontSize: 12.5, color: COLORS.inkDim, lineHeight: 18, marginBottom: 16 },
  continueBtn: {
    minHeight: 52, borderRadius: 14,
    backgroundColor: COLORS.teal700,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row',
    shadowColor: COLORS.teal900, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  continueBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  // selected member bar (top of step-2)
  selectedMemberBar: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: COLORS.card, borderRadius: 16,
    borderWidth: 1, borderColor: COLORS.line,
    padding: 10, marginBottom: 16,
  },
  selectedMemberLbl: { color: COLORS.inkFaint, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.4 },
  selectedMemberName: { color: COLORS.teal900, fontSize: 14, fontWeight: '700', marginTop: 2 },
  selectedMemberRel: { color: COLORS.inkDim, fontSize: 12, fontWeight: '500' },
  changeBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: COLORS.mintLight, borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 7,
  },
  changeBtnText: { color: COLORS.teal700, fontSize: 11.5, fontWeight: '700' },
});
