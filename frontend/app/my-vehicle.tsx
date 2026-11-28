import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import VehicleCardsSection from '../components/VehicleDetailsCard';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { uiDelay } from '../lib/uiTiming';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { cycleAt, pingPong, useAnimationClock, useScreenActive } from '../lib/svgClock';
import LendingPartner from '../components/LendingPartner';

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
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  redSoft: '#FBE3E1',
  redInk: '#B94A40',
};


type Vehicle = {
  regNo: string;
  model: string;
  colour: string;
  owner: string;
  fuel: string;
  regDate: string;
  rcStatus: string;
  insuranceDate: string;
  insuranceStatus: 'Valid' | 'Expired';
  pucDate: string;
  pucStatus: 'Valid' | 'Expired';
  maker?: string;       // e.g. MARUTI SUZUKI INDIA LTD (from the RC)
  modelName?: string;   // e.g. FRONX DELTA CNG (from the RC)
  bodyType?: string;
  vehicleClass?: string;
  lastService?: string; // entered by the user (not in the RC)
};

const STORAGE_KEY = 'my_vehicle_data';      // first saved vehicle (kept for older app versions)
const LIST_KEY = 'my_vehicles_list';         // all saved vehicles

const REG_REGEX = /^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$/;
const normalizeReg = (v: string) => v.trim().toUpperCase().replace(/\s+/g, '');
const isValidReg = (v: string) => REG_REGEX.test(normalizeReg(v));
const formatReg = (regNo: string) => {
  const m = normalizeReg(regNo).match(/^([A-Z]{2})([0-9]{1,2})([A-Z]{1,3})([0-9]{4})$/);
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : regNo;
};

/* ============ Animated Car Scene (empty state hero) ============ */
// Drawn from a frame clock (lib/svgClock.ts) instead of Animated values on SVG props:
// animated `rotation` / `x` / `y` on SVG groups break in the installed app (the tyres
// jumped and fell apart). It also only runs while this screen is open.
function CarScene() {
  const active = useScreenActive();
  const ms = useAnimationClock(active, 30);
  const roadX = -40 * cycleAt(ms, 1000);
  const carY = -2 * pingPong(ms, 700);
  const wheelDeg = 360 * cycleAt(ms, 700);

  return (
    <Svg width="100%" height={150} viewBox="0 0 320 150">
      <G transform={`translate(${roadX.toFixed(2)} 0)`}>
        {[4, 44, 84, 124, 164, 204, 244, 284, 324, 364].map((x1) => (
          <Line key={x1} x1={x1} y1={128} x2={x1 + 16} y2={128} stroke={COLORS.line} strokeWidth={3} />
        ))}
      </G>

      <G transform={`translate(0 ${carY.toFixed(2)})`}>
        <Ellipse cx={160} cy={130} rx={88} ry={6} fill={COLORS.inkFaint} opacity={0.16} />

        <G transform={`rotate(${wheelDeg.toFixed(1)} 102 120)`}>
          <Circle cx={102} cy={120} r={14} fill="#2B2F33" />
          <Circle cx={102} cy={120} r={7} fill="#B7BDC3" />
          <G stroke="#2B2F33" strokeWidth={2}>
            <Line x1={102} y1={112} x2={102} y2={128} />
            <Line x1={94} y1={120} x2={110} y2={120} />
          </G>
        </G>

        <G transform={`rotate(${wheelDeg.toFixed(1)} 222 120)`}>
          <Circle cx={222} cy={120} r={14} fill="#2B2F33" />
          <Circle cx={222} cy={120} r={7} fill="#B7BDC3" />
          <G stroke="#2B2F33" strokeWidth={2}>
            <Line x1={222} y1={112} x2={222} y2={128} />
            <Line x1={214} y1={120} x2={230} y2={120} />
          </G>
        </G>

        <Path d="M64 121 C63 111 70 102 82 99 L100 98 C107 86 118 78 133 78 L207 78 C218 78 226 83 231 91 L239 99 C251 100 257 106 259 114 L259 121 Z" fill="#F7B826" />
        <Path d="M64 118 C64 113 69 110 78 109 L244 109 C251 110 257 113 259 118 L259 122 L64 122 Z" fill="#DE9E10" />

        <Path d="M104 98 L119 87 C124 82 129 79 135 79 L135 98 Z" fill={COLORS.teal900} opacity={0.85} />
        <Path d="M140 79 L203 79 C212 79 219 83 224 90 L229 98 L140 98 Z" fill={COLORS.teal900} opacity={0.85} />
        <Line x1={137} y1={79} x2={137} y2={98} stroke="#F7B826" strokeWidth={2.4} />
        <Line x1={172} y1={79} x2={172} y2={98} stroke="#F7B826" strokeWidth={1.6} />

        <Rect x={80} y={106} width={10} height={5} rx={1.5} fill="#E4534B" opacity={0.85} />
        <Ellipse cx={256} cy={110} rx={4.5} ry={3.2} fill="#FFF3C4" />
        <Rect x={65} y={112} width={5} height={5} rx={1.5} fill="#E4534B" />
      </G>
    </Svg>
  );
}

/* ============ Mascot ============ */
function Mascot({ mouth = 'smile' }: { mouth?: 'smile' | 'happy' | 'small' }) {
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
    // Stop when the screen closes (they used to keep running in the background).
    return () => running.forEach((animation) => animation.stop());
  }, []);
  const y = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  return (
    <Animated.View style={{ transform: [{ translateY: y }] }}>
      <Svg width={46} height={46} viewBox="0 0 60 60">
        <Path d="M8 54c0-10 5-16 22-16s22 6 22 16" fill="#BFE3F5" />
        <Path d="M22 40h16l-1 6-7 4-7-4z" fill="#1F3A5F" opacity={0.9} />
        <Circle cx={30} cy={22} r={14} fill="#F2C29B" />
        <Path d="M16 22a14 14 0 0 1 14-14c5 0 8 2 10 5-4-1-9-1-13 1-4 2-7 5-8 9-1 2-2 2-3-1z" fill="#3B2A20" />
        <Circle cx={25} cy={23} r={1.6} fill="#20302c" />
        <Circle cx={35} cy={23} r={1.6} fill="#20302c" />
        {mouth === 'happy' ? (
          <Path d="M23 28q7 6 14 0" stroke="#20302c" strokeWidth={1.8} fill="none" strokeLinecap="round" />
        ) : mouth === 'small' ? (
          <Path d="M25 30q5 -2 10 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />
        ) : (
          <Path d="M24 29q6 5 12 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />
        )}
      </Svg>
    </Animated.View>
  );
}

/* ============ Fetching Animation Scene ============ */
function FetchScene() {
  const cardX = useRef(new Animated.Value(0)).current;
  const spark = useRef(new Animated.Value(0)).current;
  const sat = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.timing(cardX, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    );
    running[running.length] = Animated.loop(
      Animated.timing(spark, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }),
    );
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(sat, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(sat, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    running.forEach((animation) => animation.start());
    // Stop when the screen closes (they used to keep running in the background).
    return () => running.forEach((animation) => animation.stop());
  }, []);

  const cardTX = cardX.interpolate({ inputRange: [0, 0.15, 0.5, 0.85, 1], outputRange: [-70, -60, 0, 60, 70] });
  const cardOp = cardX.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 1, 1, 0] });
  const cardRot = cardX.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-6deg', '0deg', '6deg'] });
  const sparkOp = spark.interpolate({ inputRange: [0, 0.4, 0.5, 0.6, 1], outputRange: [0, 0, 1, 0, 0] });
  const sparkScale = spark.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.4, 1.2, 0.6] });
  const satY = sat.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });

  return (
    <View style={{ height: 130, position: 'relative', alignItems: 'center', justifyContent: 'center', marginTop: 22 }}>
      {/* Satellite */}
      <Animated.View style={{ transform: [{ translateY: satY }] }}>
        <Svg width={80} height={72} viewBox="0 0 80 72">
          {/* body */}
          <Rect x={30} y={26} width={20} height={16} rx={3} fill={COLORS.teal700} />
          <Rect x={34} y={30} width={12} height={8} rx={1.5} fill={COLORS.mintLight} />
          {/* solar panels */}
          <Rect x={4} y={28} width={22} height={12} rx={2} fill={COLORS.teal900} />
          <Line x1={10} y1={28} x2={10} y2={40} stroke={COLORS.mint} strokeWidth={1} />
          <Line x1={16} y1={28} x2={16} y2={40} stroke={COLORS.mint} strokeWidth={1} />
          <Line x1={22} y1={28} x2={22} y2={40} stroke={COLORS.mint} strokeWidth={1} />
          <Rect x={54} y={28} width={22} height={12} rx={2} fill={COLORS.teal900} />
          <Line x1={60} y1={28} x2={60} y2={40} stroke={COLORS.mint} strokeWidth={1} />
          <Line x1={66} y1={28} x2={66} y2={40} stroke={COLORS.mint} strokeWidth={1} />
          <Line x1={72} y1={28} x2={72} y2={40} stroke={COLORS.mint} strokeWidth={1} />
          {/* dish */}
          <Path d="M40 26 L36 12 L44 12 Z" fill={COLORS.gold} />
          <Circle cx={40} cy={11} r={2} fill={COLORS.coral} />
          {/* signal waves */}
          <Path d="M50 14 Q56 10 60 4" fill="none" stroke={COLORS.mint} strokeWidth={1.5} strokeLinecap="round" opacity={0.7} />
          <Path d="M52 20 Q60 18 68 12" fill="none" stroke={COLORS.mint} strokeWidth={1.5} strokeLinecap="round" opacity={0.5} />
          <Path d="M30 14 Q24 10 20 4" fill="none" stroke={COLORS.mint} strokeWidth={1.5} strokeLinecap="round" opacity={0.7} />
        </Svg>
      </Animated.View>

      {/* Sweeping card */}
      <Animated.View
        style={{
          position: 'absolute', top: 46,
          transform: [{ translateX: cardTX }, { rotate: cardRot }],
          opacity: cardOp,
        }}
      >
        <Svg width={54} height={40} viewBox="0 0 54 40">
          <Rect x={0} y={0} width={54} height={40} rx={5} fill={COLORS.card} stroke={COLORS.line} strokeWidth={1.5} />
          <Rect x={0} y={6} width={54} height={7} fill={COLORS.teal700} />
          <Rect x={4} y={22} width={20} height={4} rx={2} fill={COLORS.mint} />
          <Rect x={4} y={30} width={30} height={3} rx={1.5} fill={COLORS.line} />
          <Circle cx={44} cy={28} r={5} fill={COLORS.gold} />
        </Svg>
      </Animated.View>

      {/* Sparkle */}
      <Animated.View
        style={{ position: 'absolute', top: 24, right: 60, opacity: sparkOp, transform: [{ scale: sparkScale }] }}
      >
        <Svg width={20} height={20} viewBox="0 0 20 20">
          <Path
            d="M10 0 L12 8 L20 10 L12 12 L10 20 L8 12 L0 10 L8 8 Z"
            fill={COLORS.gold}
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/* ============ Confetti (used on success) ============ */
function Confetti() {
  const pieces = useRef(
    Array.from({ length: 24 }, () => ({
      left: Math.random() * 100,
      color: ['#22B57E', '#E7A93C', '#12554F', '#F4CC7C'][Math.floor(Math.random() * 4)],
      duration: 1600 + Math.random() * 1200,
      delay: Math.random() * 400,
      anim: new Animated.Value(0),
      rot: Math.random() > 0.5 ? 540 : -540,
    })),
  ).current;

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    pieces.forEach((p) => {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(p.delay),
          Animated.timing(p.anim, { toValue: 1, duration: p.duration, easing: Easing.linear, useNativeDriver: true }),
          Animated.timing(p.anim, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      );
    });
    running.forEach((animation) => animation.start());
    // Stop when the screen closes (they used to keep running in the background).
    return () => running.forEach((animation) => animation.stop());
  }, []);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {pieces.map((p, i) => {
        const y = p.anim.interpolate({ inputRange: [0, 1], outputRange: [-10, 420] });
        const opacity = p.anim.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] });
        const rotate = p.anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.rot}deg`] });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute', top: 0, left: `${p.left}%`, width: 7, height: 12,
              backgroundColor: p.color, borderRadius: 2,
              transform: [{ translateY: y }, { rotate }],
              opacity,
            }}
          />
        );
      })}
    </View>
  );
}

/* ============ MAIN COMPONENT ============ */
export default function MyVehicle() {
  // Several vehicles can be saved; one is shown at a time (chips at the top switch between them).
  const params = useLocalSearchParams<{ reg?: string; add?: string }>();
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.max(260, Math.min(windowWidth, 900) - 40); // screen padding 16 + card section 4, each side
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selReg, setSelReg] = useState<string>('');
  const vehicle = vehicles.find((v) => normalizeReg(v.regNo) === selReg) || vehicles[0] || null;
  const [viewMode, setViewMode] = useState<'home' | 'wizard'>('home');
  const [wizStep, setWizStep] = useState<1 | 2 | 3 | 4>(1);
  const [wizData, setWizData] = useState<Vehicle | null>(null);
  const [regInput, setRegInput] = useState('');
  const [isRefresh, setIsRefresh] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [fetchCaption, setFetchCaption] = useState('Connecting to the RTO database…');

  const toastTimer = useRef<any>(null);
  const fetchTimers = useRef<any[]>([]);

  useEffect(() => {
    (async () => {
      try {
        let list: Vehicle[] = [];
        const rawList = await AsyncStorage.getItem(LIST_KEY);
        if (rawList) list = JSON.parse(rawList) || [];
        if (!list.length) {
          const stored = await AsyncStorage.getItem(STORAGE_KEY); // saved by the older version
          if (stored) list = [JSON.parse(stored)];
        }
        list = list.filter((v) => v && v.regNo);
        setVehicles(list);
        const want = normalizeReg(String(params.reg || ''));
        if (want && list.some((v) => normalizeReg(v.regNo) === want)) setSelReg(want);
        else if (list[0]) setSelReg(normalizeReg(list[0].regNo));
      } catch {}
      // Opened from the dashboard's "Add vehicle" button: go straight to entering the number.
      if (params.add === '1') openWizard(1);
    })();
  }, []);

  const saveList = async (list: Vehicle[]) => {
    try {
      await AsyncStorage.setItem(LIST_KEY, JSON.stringify(list));
      if (list[0]) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list[0]));
      else await AsyncStorage.removeItem(STORAGE_KEY);
    } catch {}
  };

  // Add or update one vehicle (matched by its number) and show it.
  const setVehicle = (v: Vehicle | null) => {
    if (!v) return;
    const key = normalizeReg(v.regNo);
    setVehicles((prev) => {
      const i = prev.findIndex((x) => normalizeReg(x.regNo) === key);
      const next = i >= 0 ? prev.map((x, j) => (j === i ? { ...x, ...v, lastService: v.lastService ?? x.lastService } : x)) : [...prev, v];
      saveList(next);
      return next;
    });
    setSelReg(key);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), msg.length > 40 ? 3500 : 1800);
  };

  const openWizard = (startStep: 1 | 2 | 3 | 4, opts: { refresh?: boolean; reg?: string } = {}) => {
    setIsRefresh(!!opts.refresh);
    if (opts.reg) setRegInput(opts.reg);
    if (!opts.refresh) {
      setRegInput('');
      setWizData(null);
    }
    setWizStep(startStep);
    setViewMode('wizard');
    if (startStep === 2) runFetch(opts.reg || regInput, !!opts.refresh);
  };

  const closeWizard = () => {
    fetchTimers.current.forEach(clearTimeout);
    fetchTimers.current = [];
    setViewMode('home');
    setWizStep(1);
    setIsRefresh(false);
  };

  const runFetch = (reg: string, refreshing = false) => {
    fetchTimers.current.forEach(clearTimeout);
    fetchTimers.current = [];
    const captions = [
      'Connecting to the RTO database…',
      'Reading your RC details…',
      'Checking insurance & PUC…',
    ];
    setFetchCaption(captions[0]);
    fetchTimers.current.push(setTimeout(() => setFetchCaption(captions[1]), uiDelay(750)));
    fetchTimers.current.push(setTimeout(() => setFetchCaption(captions[2]), uiDelay(1500)));
    (async () => {
      try {
        // Live RC lookup (VAHAN data through Surepass), done by the server.
        await configureAuthHeader();
        const res = await axios.post(`${BACKEND_URL}/api/vehicle/lookup`, { registration_number: normalizeReg(reg) }, { timeout: 60000 });
        const data: Vehicle = res.data?.vehicle;
        if (!data?.regNo) throw new Error('empty');
        setWizData(data);
        if (refreshing) {
          setVehicle(data);
          setViewMode('home');
          setIsRefresh(false);
          showToast('Updated from VAHAN');
        } else {
          setWizStep(3);
        }
      } catch (error: any) {
        const detail = error?.response?.data?.detail;
        let msg = typeof detail === 'string' ? detail : 'Could not fetch vehicle details. Please try again.';
        if (!error?.response) {
          // No reply. Ask the server if it is up, so the message says what really happened.
          let serverUp = false;
          try {
            await axios.get(`${BACKEND_URL}/api/otp/status`, { timeout: 6000, noCache: true } as any);
            serverUp = true;
          } catch {}
          if (error?.code === 'ECONNABORTED') msg = 'The vehicle lookup took too long. Please try again.';
          else if (serverUp) msg = 'Could not get the vehicle details right now. Please try again in a minute.';
          else msg = __DEV__
            ? `Cannot reach the server at ${BACKEND_URL}. Start the backend (uvicorn on port 8001) and try again.`
            : 'Could not reach the server. Check your internet and try again.';
        } else if (error.response.status === 401) {
          msg = 'Your session has expired. Please log in again.';
        }
        showToast(msg);
        if (refreshing) {
          setViewMode('home');
          setIsRefresh(false);
        } else {
          setWizStep(1);
        }
      } finally {
        fetchTimers.current.forEach(clearTimeout);
        fetchTimers.current = [];
      }
    })();
  };

  const submitReg = () => {
    if (!isValidReg(regInput)) return;
    setWizStep(2);
    runFetch(regInput);
  };

  const confirmVehicle = () => {
    if (!wizData) return;
    setVehicle(wizData);
    setWizStep(4);
  };

  const finishSuccess = () => {
    setViewMode('home');
    setWizStep(1);
    showToast('Vehicle added ✓');
  };

  const removeVehicle = () => {
    if (!vehicle) return;
    const key = normalizeReg(vehicle.regNo);
    const next = vehicles.filter((x) => normalizeReg(x.regNo) !== key);
    setVehicles(next);
    saveList(next);
    setSelReg(next[0] ? normalizeReg(next[0].regNo) : '');
    showToast('Vehicle removed');
  };

  const wizardHasBack = viewMode === 'wizard' && wizStep !== 2;
  const wizardHasClose = !(viewMode === 'wizard' && wizStep === 2);
  const wizardHasFooter = viewMode === 'wizard' && wizStep !== 2;

  const goBackFromWizard = () => {
    if (wizStep === 1) closeWizard();
    else if (wizStep === 2 && isRefresh) closeWizard();
    else setWizStep((s) => (Math.max(1, s - 1) as 1 | 2 | 3 | 4));
  };

  const nextBtnLabel = wizStep === 1 ? 'Continue' : wizStep === 3 ? 'Save vehicle' : 'Done';
  const nextBtnDisabled = wizStep === 1 && !isValidReg(regInput);
  const onNextBtn = () => {
    if (wizStep === 1) submitReg();
    else if (wizStep === 3) confirmVehicle();
    else if (wizStep === 4) finishSuccess();
  };

  return (
    <MobileSafeScreen style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={viewMode === 'home' ? () => router.back() : goBackFromWizard}
          style={styles.iconButton}
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.teal900} />
        </TouchableOpacity>

        {viewMode === 'wizard' ? (
          <View style={styles.progressWrap}>
            <View style={[styles.progressFill, { width: `${(wizStep / 4) * 100}%` }]} />
          </View>
        ) : (
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.headerTitle}>My Vehicle</Text>
            <Text style={styles.headerSub}>Tracked automatically</Text>
          </View>
        )}

        {wizardHasClose ? (
          <TouchableOpacity onPress={closeWizard} style={styles.iconButton}>
            <Ionicons name={viewMode === 'wizard' ? 'close' : 'refresh'} size={20} color={COLORS.teal900} />
          </TouchableOpacity>
        ) : (
          <View style={styles.iconButton} />
        )}
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {viewMode === 'home' && !vehicle && <EmptyHome onAdd={() => openWizard(1)} />}

        {/* The vehicle banner(s): car or bike look; several vehicles slide. "Add vehicle" is inside. */}
        {viewMode === 'home' && vehicle && (
          <View style={{ marginTop: -14 }}>
            <VehicleCardsSection
              vehicles={vehicles}
              width={cardWidth}
              selectedIndex={Math.max(0, vehicles.findIndex((v) => normalizeReg(v.regNo) === normalizeReg(vehicle.regNo)))}
              onIndexChange={(_, v) => setSelReg(normalizeReg(v.regNo))}
              hint={vehicles.length > 1 ? 'Swipe for your other vehicles' : ''}
            />
          </View>
        )}

        {viewMode === 'home' && vehicle && (
          <FilledHome
            key={vehicle.regNo}
            onAddAnother={() => openWizard(1)}
            vehicle={vehicle}
            onRefresh={() => openWizard(2, { refresh: true, reg: vehicle.regNo })}
            onRemove={removeVehicle}
            onUpdate={(v) => { setVehicle(v); showToast('Saved'); }}
          />
        )}

        {viewMode === 'wizard' && wizStep === 1 && (
          <WizardStep1 regInput={regInput} onChange={setRegInput} valid={isValidReg(regInput)} />
        )}
        {viewMode === 'wizard' && wizStep === 2 && (
          <WizardStep2 caption={fetchCaption} />
        )}
        {viewMode === 'wizard' && wizStep === 3 && wizData && (
          <WizardStep3 data={wizData} />
        )}
        {viewMode === 'wizard' && wizStep === 4 && wizData && (
          <WizardStep4 />
        )}

        <View style={{ height: 40 }} />
        <LendingPartner />
      </ScrollView>

      {wizardHasFooter && (
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.primaryBtn, nextBtnDisabled && styles.primaryBtnDisabled]}
            onPress={onNextBtn}
            disabled={nextBtnDisabled}
            activeOpacity={0.9}
          >
            <Text style={styles.primaryBtnText}>{nextBtnLabel}</Text>
            <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 8 }} />
          </TouchableOpacity>
        </View>
      )}

      {toast && (
        <View style={styles.toast}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}
    </MobileSafeScreen>
  );
}

/* ============ Home: Empty state ============ */
function EmptyHome({ onAdd }: { onAdd: () => void }) {
  return (
    <View style={{ paddingTop: 8 }}>
      <View style={styles.carSceneWrap}>
        <CarScene />
      </View>

      <View style={styles.mascotRow}>
        <Mascot mouth="happy" />
        <View style={styles.bubble}>
          <Text style={styles.bubbleText}>No vehicle added yet — let's fix that 🚗</Text>
        </View>
      </View>

      <Text style={styles.title}>Track your RC, insurance & PUC</Text>
      <Text style={styles.sub}>Add your vehicle number and we'll pull the rest straight from VAHAN — no paperwork to dig up.</Text>

      <TouchableOpacity style={styles.primaryBtnFull} onPress={onAdd} activeOpacity={0.9}>
        <Ionicons name="add" size={18} color="#fff" style={{ marginRight: 8 }} />
        <Text style={styles.primaryBtnText}>Add Vehicle</Text>
      </TouchableOpacity>
    </View>
  );
}

/* ============ Home: Filled state (vehicle details card) ============ */
const titleCase = (v: string) => (v || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
const prettyFuel = (v: string) => titleCase((v || '').replace(/\s*\/\s*/g, ' + '));
const fmtLong = (v: string) => {
  // "24-Dec-2027" / "2027-12-24" -> "24 Dec 2027"
  const t = (v || '').trim();
  if (!t) return '—';
  const d = new Date(t.replace(/-/g, ' '));
  if (!Number.isNaN(d.getTime())) return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return t.replace(/-/g, ' ');
};

function CarArt({ width = 170 }: { width?: number }) {
  // Our own simple car drawing (no brand marks).
  const h = width * 0.55;
  return (
    <Svg width={width} height={h} viewBox="0 0 200 110">
      <Defs>
        <SvgLinearGradient id="body" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#3B7BE8" />
          <Stop offset="1" stopColor="#1C4FB8" />
        </SvgLinearGradient>
      </Defs>
      <Ellipse cx={100} cy={98} rx={88} ry={7} fill="#1C4FB8" opacity={0.12} />
      <Path d="M18 74 Q20 58 40 54 L62 34 Q70 27 84 27 L132 27 Q146 27 156 36 L172 52 Q190 56 190 72 L190 82 Q190 88 184 88 L24 88 Q16 88 18 80 Z" fill="url(#body)" />
      <Path d="M70 36 Q74 32 84 32 L106 32 L106 52 L58 52 Z" fill="#CFE0FA" opacity={0.92} />
      <Path d="M112 32 L132 32 Q142 32 150 40 L160 52 L112 52 Z" fill="#CFE0FA" opacity={0.92} />
      <Rect x={22} y={66} width={16} height={6} rx={3} fill="#F4CC7C" />
      <Rect x={174} y={64} width={12} height={6} rx={3} fill="#F26B5B" />
      <Circle cx={56} cy={88} r={15} fill="#1E2A33" />
      <Circle cx={56} cy={88} r={7} fill="#C9D3DC" />
      <Circle cx={150} cy={88} r={15} fill="#1E2A33" />
      <Circle cx={150} cy={88} r={7} fill="#C9D3DC" />
    </Svg>
  );
}

function FilledHome({ vehicle, onRefresh, onRemove, onUpdate, onAddAnother }: {
  vehicle: Vehicle; onRefresh: () => void; onRemove: () => void; onUpdate: (v: Vehicle) => void; onAddAnother: () => void;
}) {
  const [editService, setEditService] = useState(false);
  const [serviceText, setServiceText] = useState(vehicle.lastService || '');

  return (
    <View style={{ paddingTop: 8 }}>
      {/* Last service (the main details are on the banner card above) */}
      <TouchableOpacity style={vs.serviceRow} onPress={() => setEditService((v) => !v)} activeOpacity={0.85}>
        <Ionicons name="construct-outline" size={20} color="#1C4FB8" />
        <Text style={vs.serviceRowLabel}>Last service</Text>
        <Text style={vs.serviceRowValue}>{vehicle.lastService || 'Add date'}</Text>
        <Ionicons name={editService ? 'chevron-up' : 'create-outline'} size={18} color="#5B6873" />
      </TouchableOpacity>
      {editService ? (
        <View style={vs.serviceEdit}>
          <TextInput
            style={vs.serviceInput}
            value={serviceText}
            onChangeText={setServiceText}
            placeholder="e.g. 12 Oct 2026"
            placeholderTextColor="#8A9A97"
            maxLength={20}
          />
          <TouchableOpacity
            style={vs.serviceSave}
            onPress={() => { onUpdate({ ...vehicle, lastService: serviceText.trim() }); setEditService(false); }}
          >
            <Text style={{ color: '#fff', fontWeight: '800' }}>Save</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Everything we got from the RC */}
      <Text style={styles.allDetailsTitle}>All details</Text>
      <View style={styles.detailsCard}>
        {[
          { label: 'Reg. number', value: formatReg(vehicle.regNo) },
          { label: 'Maker', value: vehicle.maker || '' },
          { label: 'Model', value: vehicle.modelName || vehicle.model || '' },
          { label: 'Body type', value: vehicle.bodyType || '' },
          { label: 'Fuel', value: prettyFuel(vehicle.fuel) },
          { label: 'Colour', value: titleCase(vehicle.colour) },
          { label: 'Owner', value: titleCase(vehicle.owner) },
          { label: 'Registered on', value: vehicle.regDate ? fmtLong(vehicle.regDate) : '' },
          { label: 'RC status', value: titleCase(vehicle.rcStatus) },
        ]
          .filter((r) => r.value)
          .map((r) => <DetailRow key={r.label} label={r.label} value={r.value} />)}
        <DetailRow label="Insurance" value={fmtLong(vehicle.insuranceDate)} pill={vehicle.insuranceStatus} />
        <DetailRow label="PUC" value={fmtLong(vehicle.pucDate)} pill={vehicle.pucStatus} last />
      </View>

      <TouchableOpacity style={styles.primaryBtnFull} onPress={onRefresh} activeOpacity={0.9}>
        <Ionicons name="refresh" size={18} color="#fff" style={{ marginRight: 8 }} />
        <Text style={styles.primaryBtnText}>Refresh details</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.addAnother} onPress={onAddAnother} activeOpacity={0.85}>
        <Ionicons name="add-circle-outline" size={18} color={COLORS.teal700} style={{ marginRight: 6 }} />
        <Text style={styles.addAnotherText}>Add another vehicle</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.removeLink} onPress={onRemove}>
        <Text style={styles.removeLinkText}>Remove this vehicle</Text>
      </TouchableOpacity>
    </View>
  );
}

const vs = StyleSheet.create({
  card: {
    backgroundColor: '#F7FAFE', borderRadius: 26, padding: 18, borderWidth: 1, borderColor: '#E3ECF8',
    shadowColor: '#1C4FB8', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3,
  },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  makerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  makerBadge: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#E6EEFB', alignItems: 'center', justifyContent: 'center' },
  makerBadgeText: { color: '#1C4FB8', fontWeight: '900', fontSize: 20 },
  makerDivider: { width: 1.5, height: 38, backgroundColor: '#2A3440', opacity: 0.6 },
  maker: { color: '#3A4652', fontWeight: '700', fontSize: 12.5, letterSpacing: 0.3 },
  model: { color: '#1C4FB8', fontWeight: '900', fontSize: 22, letterSpacing: 0.2 },
  plate: {
    alignSelf: 'flex-start', marginTop: 14, backgroundColor: '#FFD84D', borderRadius: 12, borderWidth: 2, borderColor: '#E7B21C',
    paddingHorizontal: 16, paddingVertical: 8,
  },
  plateText: { color: '#111', fontWeight: '900', fontSize: 24, letterSpacing: 1.5 },
  carWrap: { flexGrow: 1, alignItems: 'flex-end' },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 18, rowGap: 12 },
  infoItem: { flexGrow: 1, flexBasis: 150, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6 },
  infoDivider: { borderLeftWidth: 1, borderLeftColor: '#DCE5F2' },
  infoLabel: { color: '#5B6873', fontSize: 12.5 },
  infoValue: { color: '#111A22', fontWeight: '800', fontSize: 15.5 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  tile: {
    flexGrow: 1, flexBasis: 140, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
    backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#DCE5F2',
  },
  tileLabel: { color: '#1E2A33', fontWeight: '700', fontSize: 13 },
  tileValue: { color: '#2B3640', fontSize: 12.5, marginTop: 3 },
  tileValueBig: { color: '#111A22', fontWeight: '800', fontSize: 14, marginTop: 3 },
  pill: { alignSelf: 'flex-start', marginTop: 4, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 3 },
  pillText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },
  serviceEdit: { flexDirection: 'row', gap: 8, marginTop: 12 },
  serviceInput: {
    flex: 1, borderWidth: 1, borderColor: '#DCE5F2', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: '#fff', color: '#111A22', fontSize: 15,
  },
  serviceRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, padding: 14, borderRadius: 14,
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#DCE5F2',
  },
  serviceRowLabel: { flex: 1, color: '#1E2A33', fontWeight: '700', fontSize: 14 },
  serviceRowValue: { color: '#111A22', fontWeight: '800', fontSize: 14 },
  serviceSave: { backgroundColor: '#1C4FB8', borderRadius: 12, paddingHorizontal: 18, justifyContent: 'center' },
});

function DetailRow({ label, value, pill, last }: { label: string; value: string; pill?: 'Valid' | 'Expired'; last?: boolean }) {
  return (
    <View style={[styles.detailRow, !last && styles.detailRowBorder]}>
      <Text style={styles.detailLbl}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={styles.detailVal}>{value}</Text>
        {pill && (
          <View style={[styles.pill, pill === 'Valid' ? styles.pillValid : styles.pillExpired]}>
            <Text style={[styles.pillText, pill === 'Valid' ? styles.pillTextValid : styles.pillTextExpired]}>{pill}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

/* ============ Wizard Steps ============ */
function WizardStep1({ regInput, onChange, valid }: { regInput: string; onChange: (v: string) => void; valid: boolean }) {
  return (
    <View style={{ paddingTop: 8 }}>
      <View style={styles.mascotRow}>
        <Mascot mouth="happy" />
        <View style={styles.bubble}>
          <Text style={styles.bubbleText}>Let's find your ride 🚗</Text>
        </View>
      </View>

      <Text style={styles.title}>Enter your registration number</Text>
      <Text style={styles.fieldLabel}>Vehicle number</Text>
      <View style={styles.inputShell}>
        <TextInput
          value={regInput}
          onChangeText={(v) => onChange(v.toUpperCase())}
          placeholder="e.g. GJ01AB1234"
          placeholderTextColor={COLORS.inkFaint}
          maxLength={13}
          autoCapitalize="characters"
          style={styles.input}
        />
      </View>
      <Text style={styles.hint}>
        {valid
          ? "Looks good — we'll pull your RC, insurance & PUC next."
          : "We'll pull your RC, insurance & PUC straight from VAHAN."}
      </Text>
    </View>
  );
}

function WizardStep2({ caption }: { caption: string }) {
  return (
    <View style={{ paddingTop: 20 }}>
      <Text style={[styles.title, { textAlign: 'center' }]}>Talking to VAHAN…</Text>
      <FetchScene />
      <Text style={styles.fetchCaption}>{caption}</Text>
    </View>
  );
}

function WizardStep3({ data }: { data: Vehicle }) {
  return (
    <View style={{ paddingTop: 8 }}>
      <View style={styles.mascotRow}>
        <Mascot mouth="small" />
        <View style={styles.bubble}>
          <Text style={styles.bubbleText}>Found it! Here's what VAHAN says 👇</Text>
        </View>
      </View>

      <Text style={styles.title}>Confirm your vehicle</Text>
      <View style={styles.detailsCard}>
        <DetailRow label="Reg. number" value={formatReg(data.regNo)} />
        <DetailRow label="Model" value={data.model} />
        <DetailRow label="Colour" value={data.colour} />
        <DetailRow label="Owner" value={data.owner} />
        <DetailRow label="Insurance" value={data.insuranceDate} pill={data.insuranceStatus} />
        <DetailRow label="PUC" value={data.pucDate} pill={data.pucStatus} last />
      </View>
    </View>
  );
}

function WizardStep4() {
  const scale = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(scale, { toValue: 1, tension: 90, friction: 6, useNativeDriver: true }).start();
  }, []);
  return (
    <View style={{ paddingTop: 20, position: 'relative', overflow: 'hidden' }}>
      <Confetti />
      <View style={{ alignItems: 'center' }}>
        <Animated.View style={{ transform: [{ scale }] }}>
          <LinearGradient colors={[COLORS.mint, COLORS.teal700]} style={styles.successBadge}>
            <Ionicons name="checkmark" size={36} color="#fff" />
          </LinearGradient>
        </Animated.View>
      </View>
      <Text style={[styles.title, { textAlign: 'center', marginTop: 8 }]}>Vehicle added!</Text>
      <View style={[styles.mascotRow, { justifyContent: 'center', marginTop: 6 }]}>
        <Mascot mouth="happy" />
        <View style={styles.bubble}>
          <Text style={styles.bubbleText}>Parked and tracked 🛻</Text>
        </View>
      </View>
      <Text style={styles.successSub}>You'll get a nudge before your PUC or insurance expires.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, backgroundColor: COLORS.card, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  iconButton: { width: 38, height: 38, borderRadius: 12, backgroundColor: COLORS.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.line },
  headerTitle: { color: COLORS.teal900, fontSize: 17, fontWeight: '700' },
  headerSub: { color: COLORS.inkFaint, fontSize: 11, marginTop: 2 },
  progressWrap: { flex: 1, height: 6, borderRadius: 100, backgroundColor: COLORS.line, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: COLORS.mint, borderRadius: 100 },

  content: { flex: 1, padding: 16 },

  carSceneWrap: { backgroundColor: COLORS.mintSoft, borderRadius: 20, paddingVertical: 6, borderWidth: 1, borderColor: COLORS.mintLight, marginBottom: 4 },

  mascotRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 16 },
  bubble: { flex: 1, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, borderTopLeftRadius: 4, paddingVertical: 10, paddingHorizontal: 13 },
  bubbleText: { fontSize: 13, color: COLORS.ink, fontWeight: '500', lineHeight: 18 },

  title: { fontSize: 20, fontWeight: '700', color: COLORS.teal900, marginTop: 16, marginBottom: 6 },
  sub: { fontSize: 13, color: COLORS.inkDim, lineHeight: 19, marginBottom: 18 },

  primaryBtnFull: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: 14, backgroundColor: COLORS.teal700, marginTop: 18, shadowColor: COLORS.teal900, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: 14, backgroundColor: COLORS.teal700, shadowColor: COLORS.teal900, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  primaryBtnDisabled: { opacity: 0.4 },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  // Vehicle ID card
  vehicleCard: { borderRadius: 20, padding: 20, overflow: 'hidden', shadowColor: COLORS.teal900, shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  vehicleCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  vehicleBrand: { color: '#fff', fontSize: 13, fontWeight: '700', letterSpacing: 0.5 },
  plateWrap: { alignSelf: 'flex-start', marginTop: 18, backgroundColor: '#F4C430', borderRadius: 6, borderWidth: 2, borderColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 12, paddingVertical: 4 },
  plateText: { color: '#111', fontSize: 15, fontWeight: '700', letterSpacing: 1.5 },
  vehicleCardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 18 },
  vcLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 9.5, fontWeight: '700', letterSpacing: 0.4 },
  vcValue: { color: '#fff', fontSize: 12.5, fontWeight: '700', marginTop: 3 },
  vcBadge: { alignSelf: 'flex-start', marginTop: 14, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  vcBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '700', letterSpacing: 0.3 },

  detailsCard: { backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 16, marginTop: 14 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13 },
  detailRowBorder: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  detailLbl: { color: COLORS.inkDim, fontSize: 12.5 },
  detailVal: { color: COLORS.ink, fontSize: 13.5, fontWeight: '700' },
  pill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 100 },
  pillValid: { backgroundColor: COLORS.mintLight },
  pillExpired: { backgroundColor: COLORS.redSoft },
  pillText: { fontSize: 10.5, fontWeight: '700' },
  pillTextValid: { color: COLORS.teal700 },
  pillTextExpired: { color: COLORS.redInk },

  removeLink: { alignItems: 'center', marginTop: 12, paddingVertical: 10 },
  addAnother: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 14, marginTop: 10,
    borderWidth: 1.5, borderColor: COLORS.teal700, backgroundColor: '#fff',
  },
  addAnotherText: { color: COLORS.teal700, fontSize: 15, fontWeight: '700' },
  allDetailsTitle: { color: COLORS.ink, fontSize: 15, fontWeight: '800', marginTop: 22 },
  chipRow: { gap: 8, paddingTop: 6, paddingBottom: 4 },
  vChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: COLORS.line, backgroundColor: '#fff',
  },
  vChipOn: { backgroundColor: COLORS.teal700, borderColor: COLORS.teal700 },
  vChipText: { color: COLORS.teal900, fontWeight: '800', fontSize: 12.5, letterSpacing: 0.5 },
  removeLinkText: { color: COLORS.inkFaint, fontSize: 12.5, textDecorationLine: 'underline' },

  // Wizard step 1
  fieldLabel: { color: COLORS.inkDim, fontSize: 11.5, fontWeight: '600', marginBottom: 8, marginLeft: 2 },
  inputShell: { minHeight: 54, borderWidth: 1.5, borderColor: COLORS.line, borderRadius: 14, backgroundColor: COLORS.card, paddingHorizontal: 14, justifyContent: 'center' },
  input: { color: COLORS.ink, fontSize: 16, fontWeight: '700', letterSpacing: 1.2 },
  hint: { color: COLORS.inkDim, fontSize: 12.5, marginTop: 12, textAlign: 'center', lineHeight: 18 },

  // Wizard step 2
  fetchCaption: { textAlign: 'center', color: COLORS.inkDim, fontSize: 13.5, marginTop: 20, fontWeight: '500' },

  // Wizard step 4
  successBadge: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', shadowColor: COLORS.teal900, shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  successSub: { textAlign: 'center', color: COLORS.inkFaint, fontSize: 12.5, marginTop: 14, paddingHorizontal: 20, lineHeight: 18 },

  // Footer & toast
  footer: { padding: 16, paddingBottom: 22, backgroundColor: COLORS.bg, borderTopWidth: 1, borderTopColor: COLORS.line },
  toast: { position: 'absolute', bottom: 90, alignSelf: 'center', backgroundColor: COLORS.teal900, borderRadius: 100, paddingHorizontal: 18, paddingVertical: 10 },
  toastText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
});
