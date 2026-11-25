import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, ImageBackground,
  Dimensions, RefreshControl, useWindowDimensions, Pressable,
  Alert, Platform, Animated, Easing, NativeScrollEvent, NativeSyntheticEvent,
} from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { scrollEnded, scrollStarted, setDashboardAnimationsActive, useDashboardAnimationsActive } from '../lib/screenAnimations';
import { requestStarterPermissions, takeKycPrompt } from '../lib/onboarding';
import { cycleAt, lerp, pingPong, svgT, useAnimationClock } from '../lib/svgClock';
import { useApiRevalidate } from '../lib/apiCache';
import { preloadEmployeeData } from '../lib/warmup';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, {
  Rect, Circle, Path, Line, G, Ellipse, Text as SvgText,
  ClipPath, Defs, LinearGradient as SvgLinearGradient, Stop,
} from 'react-native-svg';
import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';
import { getBankTheme, getDisplayBankName } from '../lib/bankThemes';
import { useLiveDataRefresh } from '../lib/liveRefresh';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { perfLog, perfNow } from '../lib/performance';
import { useAuth } from '../lib/session';
import VehicleBanner from '../components/VehicleBanner';
import PromoBanner, { PromoBannerSpec } from '../components/PromoBanner';
import { shareText } from '../lib/shareFile';
import EarlySalaryHeroCard, { HeroStep } from '../components/EarlySalaryHeroCard';
import { appConfirm } from '../lib/appDialog';

const wholeFee = (n: any) => Math.round(Number(n || 0)).toLocaleString('en-IN');

const { width } = Dimensions.get('window');
const HOME_SIDE_PADDING = 20;
const HOME_NARROW_SIDE_PADDING = 14;
const SLIDER_CARD_WIDTH = width - HOME_SIDE_PADDING * 2;
const SLIDER_CARD_MARGIN = 12;
const CARD_STORAGE_KEY = 'credit_cards';
const DASHBOARD_CACHE_KEY = 'dashboard_summary_cache_v1';
const SECURITY_PREF_KEY = 'security_privacy_preferences';
const IS_NARROW_HOME = width < 390;
const roundDownToHundred = (value: number) => Math.floor(Number(value || 0) / 100) * 100;
const UTILITY_TILE_WIDTH = (width - (IS_NARROW_HOME ? HOME_NARROW_SIDE_PADDING : HOME_SIDE_PADDING) * 2 - 24) / 4;
const earlySalaryWallet = require('../assets/images/early-salary-wallet.png');

// ─── Palette (matches the new home mockup) ─────────────────
const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  trouser: '#2B3A4A',
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
  shoe: '#181C22',
};
const HERO_GRADIENT: [string, string] = [C.teal900, C.teal700];
const MINT_GRADIENT: [string, string] = [C.mint, C.teal700];
const SLIDE_GRADIENTS: [string, string][] = [
  [C.teal900, C.mint],
  ['#c9852a', C.gold],
  [C.teal900, C.teal700],
  [C.teal700, '#2FD989'],
];

// Animated wrappers for SVG primitives
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

const showDashboardAlert = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n${message}`);
    return;
  }
  Alert.alert(title, message);
};

const getErrorMessage = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail ?? error?.message;
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === 'string') return item;
        const location = Array.isArray(item?.loc) ? item.loc.join('.') : '';
        const message = item?.msg || JSON.stringify(item);
        return location ? `${location}: ${message}` : message;
      })
      .join('\n');
  }
  return detail?.message || JSON.stringify(detail);
};

interface User {
  id: string;
  name: string;
  email: string;
  mobile: string;
  employee_id: string;
  role?: string;
  company_logo_name?: string;
  company_logo_type?: string;
  company_logo_base64?: string;
}
interface Voucher { id: string; name: string; icon: string; balance: number; total: number; expiry: string; category: string; color: string; transactions: number; }
interface CreditCard { id: string; employee_id: string; cardholder_name: string; bank_name?: string; brand: string; last4: string; expiry: string; due_date: string; nickname: string; amount_due: number; }
interface EligibilityData {
  eligible: boolean;
  max_advance_amount?: number;
  max_total_advance?: number;
  total_amount_requested?: number;
  monthly_salary?: number;
  next_salary_date?: string;
  reason?: string;
  salary_missing?: boolean;
}
interface DashboardSummary {
  success: boolean;
  employee?: User;
  access?: Record<string, boolean>;
  early_salary?: EligibilityData;
  latest_expenses?: any[];
  vouchers?: Voucher[];
  cards?: CreditCard[];
  group_health_enabled?: boolean;
}
interface DashboardCache {
  employeeId: string;
  savedAt: number;
  summary: DashboardSummary;
}

const getNextSalaryLabel = (nextSalaryDate?: string) => {
  if (nextSalaryDate) {
    const parsedDate = new Date(nextSalaryDate);
    if (!Number.isNaN(parsedDate.getTime())) {
      return parsedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    }
  }
  const nextDate = new Date();
  const salaryDay = 28;
  if (nextDate.getDate() > salaryDay) {
    nextDate.setMonth(nextDate.getMonth() + 1);
  }
  nextDate.setDate(salaryDay);
  return nextDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const renderBankPattern = (pattern: string, accent: string) => (
  <View pointerEvents="none" style={s.bankPatternLayer}>
    {pattern === 'wave' && [0, 1, 2, 3].map((item) => (
      <View
        key={`wave-${item}`}
        style={[
          s.bankWaveLine,
          { borderColor: accent, bottom: 18 + item * 9, opacity: 0.1 + item * 0.04 },
        ]}
      />
    ))}
    {pattern === 'diagonal' && [0, 1, 2].map((item) => (
      <View
        key={`diagonal-${item}`}
        style={[
          s.bankDiagonalLine,
          { backgroundColor: accent, right: 22 + item * 54, opacity: 0.08 + item * 0.03 },
        ]}
      />
    ))}
    {pattern === 'grid' && [0, 1, 2, 3].map((item) => (
      <View
        key={`grid-${item}`}
        style={[
          s.bankGridLine,
          { borderColor: accent, right: 18 + item * 28, bottom: 8 + item * 9, opacity: 0.12 },
        ]}
      />
    ))}
    {pattern === 'dots' && [0, 1, 2, 3, 4].map((item) => (
      <View
        key={`dots-${item}`}
        style={[
          s.bankDot,
          { backgroundColor: accent, right: 24 + item * 18, bottom: 18 + (item % 2) * 18, opacity: 0.12 },
        ]}
      />
    ))}
    {pattern === 'rings' && [0, 1, 2].map((item) => (
      <View
        key={`rings-${item}`}
        style={[
          s.bankRing,
          { borderColor: accent, right: 20 + item * 12, bottom: 18 + item * 10, opacity: 0.08 + item * 0.03 },
        ]}
      />
    ))}
  </View>
);

/* ══════════════════════ Reusable animation hooks ══════════════════════ */

/** Repeats a value between two states forever. */
const useLoop = (
  from: number,
  to: number,
  duration: number,
  delay = 0,
  easing: (v: number) => number = Easing.inOut(Easing.quad),
) => {
  const ref = useRef(new Animated.Value(from)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const run = () => {
      if (!mounted) return;
      current = Animated.sequence([
        Animated.delay(delay),
        Animated.timing(ref, { toValue: to, duration, easing, useNativeDriver: true }),
        Animated.timing(ref, { toValue: from, duration, easing, useNativeDriver: true }),
      ]);
      current.start(({ finished }) => finished && run());
    };
    run();
    return () => { mounted = false; current?.stop(); };
  }, [from, to, duration, delay, easing, ref, active]);
  return ref;
};

/** Spins a driver value 0→1 continuously (interpolate to '0deg'→'360deg' for rotation). */
const useSpin = (duration: number) => {
  const ref = useRef(new Animated.Value(0)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.timing(ref, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [duration, ref, active]);
  return ref;
};

/* ══════════════════════ Illustrated animated scenes ══════════════════════ */

/** Hero mascot: a small worker with a spinning gold coin in hand */
const HeroMascot: React.FC<{ size?: number }> = ({ size = 56 }) => {
  const bob = useLoop(0, 1, 1100);
  // Coin pulse from the frame clock (animated transforms on SVG groups break in the installed app).
  const coinMs = useAnimationClock(useDashboardAnimationsActive(), 20);
  const coinScale = 1 + 0.12 * pingPong(coinMs, 1100);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  return (
    <Animated.View style={{ width: size, height: size * 1.06, transform: [{ translateY }] }}>
      <Svg viewBox="0 0 60 64" width={size} height={size * 1.06}>
        {/* raised arm holding coin */}
        <Line x1="38" y1="46" x2="47" y2="26" stroke="#fff" strokeWidth={7} strokeLinecap="round" />
        <Circle cx="48" cy="23" r={3.6} fill={C.skin} />
        <G transform={`translate(48 12) scale(${coinScale.toFixed(3)}) translate(-48 -12)`}>
          <Circle cx="48" cy="12" r={9} fill={C.gold} />
          <SvgText x="48" y="15.5" textAnchor="middle" fontSize={9} fontWeight="700" fill="#7A5416">₹</SvgText>
        </G>
        {/* body */}
        <Path d="M6 62c0-13 7-20 24-20s24 7 24 20" fill="#fff" />
        <Path d="M18 46h16l-1 6-7 4-7-4z" fill={C.gold} opacity={0.9} />
        {/* head */}
        <Circle cx="30" cy="26" r={15} fill={C.skin} />
        <Path d="M15 26a15 15 0 0 1 15-15c5.4 0 9 2 11 5-4-1-9-1-14 1-4 2-7 5-8 9-1 2-2 2-3-1z" fill={C.hair} />
        <Path d="M22 26q2.6 -2 5.2 0M32.8 26q2.6 -2 5.2 0" stroke="#20302c" strokeWidth={1.7} fill="none" strokeLinecap="round" />
        <Path d="M23 33q7 6 14 0" stroke="#20302c" strokeWidth={1.9} fill="none" strokeLinecap="round" />
        <Line x1="18" y1="47" x2="10" y2="34" stroke="#fff" strokeWidth={7} strokeLinecap="round" />
        <Circle cx="9" cy="32" r={3.6} fill={C.skin} />
      </Svg>
    </Animated.View>
  );
};

/** A single coin floating up in the hero header */
const RisingCoin: React.FC<{ right: number; size: number; delay: number; duration: number }> = ({
  right, size, delay, duration,
}) => {
  const t = useRef(new Animated.Value(0)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(t, { toValue: 1, duration, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [delay, duration, t, active]);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -140] });
  const opacity = t.interpolate({ inputRange: [0, 0.12, 0.75, 1], outputRange: [0, 0.9, 0.55, 0] });
  const scale = t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        right,
        bottom: 14,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: C.gold,
        transform: [{ translateY }, { scale }],
        opacity,
      }}
    />
  );
};

/** Tax scene: waving mascot, calculator, coins, stamp */
const TaxScene: React.FC<{ width: number }> = ({ width: sceneWidth }) => {
  // Rendered from a frame clock (see lib/svgClock.ts) so it draws correctly on Android/iOS.
  const active = useDashboardAnimationsActive();
  const ms = useAnimationClock(active);

  // stamp: down 250 ms (ease-in), up 350 ms (ease-out), rest 1200 ms
  const st = ms % 1800;
  const stampY = st < 250 ? (st / 250) ** 2 : st < 600 ? (1 - (st - 250) / 350) ** 2 : 0;
  const stampTy = lerp(stampY, [0, 1], [0, 9]);
  const inkOpacity = lerp(stampY, [0, 0.4, 1], [0.55, 1, 0.85]);
  const inkScale = lerp(stampY, [0, 0.4, 1], [0.94, 1.08, 1]);

  const waveRot = lerp(pingPong(ms, 700), [0, 1], [0, -18]);

  // three coins bounce with a staggered start (0 / 300 / 600 ms)
  const coinBounce = (delay: number) => {
    const t = (ms % (delay + 1600)) - delay;
    return t < 0 ? 0 : pingPong(t, 800);
  };
  const c1Ty = lerp(coinBounce(0), [0, 1], [0, -8]);
  const c2Ty = lerp(coinBounce(300), [0, 1], [0, -8]);
  const c3Ty = lerp(coinBounce(600), [0, 1], [0, -8]);

  const screenOpacity = lerp(pingPong(ms, 1200), [0, 1], [1, 0.6]);
  const height = (sceneWidth * 150) / 320;

  return (
    <Svg viewBox="0 0 320 150" width={sceneWidth} height={height}>
      <Ellipse cx="165" cy="130" rx={98} ry={6} fill={C.inkFaint} opacity={0.14} />

      {/* mascot bust cheering */}
      <G transform={svgT({ x: 40, y: 74 })}>
        <Path d="M-16 46c0-15 8-24 16-24s16 9 16 24" fill={C.shirt} />
        <Circle cx="0" cy="0" r={15} fill={C.skin} />
        <Path d="M-15 0a15 15 0 0 1 15-15c5 0 9 2 11 6-5-1-10-1-14 1-4 2-8 6-9 10-1 2-2 1-3-2z" fill={C.hair} />
        <Path d="M-6 -1q2.5 -2 5 0M4 -1q2.5 -2 5 0" stroke="#20302c" strokeWidth={1.5} fill="none" strokeLinecap="round" />
        <Path d="M-5 6q5 4 10 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />
        <G transform={svgT({ rotation: waveRot, originX: -14, originY: 30 })}>
          <Line x1={-14} y1={30} x2={-24} y2={14} stroke={C.shirt} strokeWidth={6.5} strokeLinecap="round" />
          <Circle cx={-25} cy={12} r={3.2} fill={C.skin} />
        </G>
      </G>

      {/* calculator */}
      <Rect x="112" y="58" width={100} height={82} rx={12} fill={C.teal900} />
      <Rect x="122" y="68" width={80} height={24} rx={5} fill={C.mintLight} />
      <SvgText x="128" y="77" fontSize={6.5} fontWeight="700" fill={C.teal700} opacity={0.8}>SAVED THIS YEAR</SvgText>
      <Rect x="122" y="68" width={80} height={24} rx={5} fill="transparent" opacity={screenOpacity} />
      <SvgText x="196" y="88.5" textAnchor="end" fontSize={12.5} fontWeight="700" fill={C.teal900}>₹46,800</SvgText>
      <G fill="rgba(255,255,255,0.14)">
        <Rect x="122" y="99" width={22} height={11} rx={3} />
        <Rect x="150" y="99" width={22} height={11} rx={3} />
        <Rect x="178" y="99" width={24} height={11} rx={3} />
        <Rect x="122" y="114" width={22} height={11} rx={3} />
        <Rect x="150" y="114" width={22} height={11} rx={3} />
        <Rect x="178" y="114" width={24} height={11} rx={3} />
      </G>
      <Rect x="122" y="129" width={80} height={9} rx={4} fill={C.gold} />

      {/* "FILED" tag being stamped */}
      <Rect x="208" y="88" width={46} height={30} rx={4} fill="#fff" stroke={C.line} strokeWidth={1.5} />
      <G opacity={inkOpacity} transform={svgT({ scale: inkScale, originX: 231, originY: 103 })}>
        <SvgText x="231" y="107" textAnchor="middle" fontSize={11} fontWeight="700" fill={C.mint} transform="rotate(-11 231 103)">FILED</SvgText>
      </G>
      <G transform={svgT({ y: stampTy })}>
        <Rect x="221" y="42" width={10} height={24} rx={3} fill="#5B6E6B" />
        <Rect x="209" y="62" width={34} height={15} rx={5} fill="#37464A" />
      </G>

      {/* bouncing coins */}
      <G transform={svgT({ y: c1Ty })}>
        <Circle cx="78" cy="52" r={10} fill={C.gold} />
        <SvgText x="78" y="56" textAnchor="middle" fontSize={10} fontWeight="700" fill="#7A5416">₹</SvgText>
      </G>
      <G transform={svgT({ y: c2Ty })}>
        <Circle cx="266" cy="66" r={9} fill={C.gold} />
        <SvgText x="266" y="70" textAnchor="middle" fontSize={9} fontWeight="700" fill="#7A5416">₹</SvgText>
      </G>
      <G transform={svgT({ y: c3Ty })}>
        <Circle cx="94" cy="118" r={8} fill={C.gold} />
        <SvgText x="94" y="121.5" textAnchor="middle" fontSize={8} fontWeight="700" fill="#7A5416">₹</SvgText>
      </G>
    </Svg>
  );
};

/**
 * Loop helper for SVG animations. Must use `useNativeDriver: false` because
 * the native driver only supports style transforms / opacity — not SVG props
 * like `x`, `y`, `rotation` which is what react-native-svg needs.
 */
const useSvgLoop = (from: number, to: number, duration: number) => {
  const ref = useRef(new Animated.Value(from)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const run = () => {
      if (!mounted) return;
      current = Animated.sequence([
        Animated.timing(ref, { toValue: to, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(ref, { toValue: from, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]);
      current.start(({ finished }) => finished && run());
    };
    run();
    return () => { mounted = false; current?.stop(); };
  }, [from, to, duration, ref, active]);
  return ref;
};

/** Chase scene: employee chases a fleeing rupee note, catches it, and celebrates with it in hand */
const ChaseScene: React.FC<{ width: number }> = ({ width: sceneWidth }) => {
  // Rendered from a frame clock (see lib/svgClock.ts) so it draws correctly on Android/iOS.
  const active = useDashboardAnimationsActive();
  const ms = useAnimationClock(active);
  const cycle = cycleAt(ms, 4500);

  // Runner sprints from off-screen left → grab position at t=0.72 (chase = 72% of the loop)
  const runnerX = lerp(cycle, [0, 0.68, 0.72, 1], [-30, 224, 244, 244]);
  const bodyBob = pingPong(ms, 220);
  const bodyTy = lerp(bodyBob, [0, 1], [0, -5]);

  // Legs and arms swing fast while running, freeze after catch (numeric degrees for `rotation` prop)
  const runFrame = pingPong(ms, 180);
  const backLegRot = lerp(runFrame, [0, 0.5, 1], [-34, 34, -34]);
  const frontLegRot = lerp(runFrame, [0, 0.5, 1], [34, -34, 34]);

  // Money FLEES from just ahead of the runner, gets caught at t=0.72
  const moneyX = lerp(cycle, [0, 0.02, 0.6, 0.68, 0.72, 1], [30, 60, 240, 252, 244, 244]);
  const moneyOpacity = lerp(cycle, [0, 0.02, 0.7, 0.72, 1], [0, 1, 1, 0, 0]);
  const moneyWobble = pingPong(ms, 220);
  const moneyRot = lerp(moneyWobble, [0, 0.5, 1], [-8, 8, -8]);
  const moneyBob = pingPong(ms, 400);
  const moneyTy = lerp(moneyBob, [0, 1], [-3, -10]);

  // Held money in the celebrating runner's raised hand
  const heldMoneyOpacity = lerp(cycle, [0, 0.72, 0.75, 1], [0, 0, 1, 1]);
  const heldMoneyShake = pingPong(ms, 220);
  const heldMoneyRot = lerp(heldMoneyShake, [0, 0.5, 1], [-16, 16, -16]);

  // Motion trail dashes trailing the money as it flees
  const trailOpacity = lerp(cycle, [0, 0.05, 0.65, 0.7, 1], [0, 0.7, 0.7, 0, 0]);

  // Burst on catch
  const burstOpacity = lerp(cycle, [0, 0.7, 0.74, 0.82, 1], [0, 0, 1, 0, 0]);
  const burstScale = lerp(cycle, [0, 0.7, 0.74, 0.82, 1], [0.3, 0.3, 1.15, 1.7, 0.3]);

  // Running vs celebrate visibility — running dominates the loop, celebrate is a short victory beat
  const runOpacity = lerp(cycle, [0, 0.7, 0.72, 1], [1, 1, 0, 0]);
  const cheerOpacity = lerp(cycle, [0, 0.7, 0.72, 1], [0, 0, 1, 1]);

  const height = (sceneWidth * 170) / 320;

  return (
    <Svg viewBox="0 0 320 170" width={sceneWidth} height={height}>
      <Line x1="10" y1="140" x2="310" y2="140" stroke={C.line} strokeWidth={2} />

      {/* motion trail (dashes behind fleeing money) */}
      <G opacity={trailOpacity} transform={svgT({ x: moneyX, y: 90 })}>
        <Line x1={-38} y1={-4} x2={-24} y2={-4} stroke={C.gold} strokeWidth={2.5} strokeLinecap="round" opacity={0.9} />
        <Line x1={-46} y1={4} x2={-30} y2={4} stroke={C.gold} strokeWidth={2.5} strokeLinecap="round" opacity={0.6} />
        <Line x1={-34} y1={0} x2={-22} y2={0} stroke={C.gold} strokeWidth={2} strokeLinecap="round" opacity={0.5} />
      </G>

      {/* money — running away from the chaser */}
      <G opacity={moneyOpacity} transform={svgT({ x: moneyX, y: 90 })}>
        <G transform={svgT({ y: moneyTy, rotation: moneyRot })}>
          <Rect x={-19} y={-13} width={38} height={26} rx={5} fill={C.gold} />
          <Rect x={-15} y={-9} width={30} height={18} rx={2} fill="none" stroke="#7A5416" strokeWidth={0.6} opacity={0.6} />
          <SvgText x={0} y={6} textAnchor="middle" fontSize={15} fontWeight="700" fill="#7A5416">₹</SvgText>
          {/* tiny "legs" so it looks like the note is scampering away */}
          <Line x1={-6} y1={13} x2={-9} y2={17} stroke="#7A5416" strokeWidth={1.5} strokeLinecap="round" />
          <Line x1={6} y1={13} x2={9} y2={17} stroke="#7A5416" strokeWidth={1.5} strokeLinecap="round" />
        </G>
      </G>

      {/* burst on catch */}
      <G opacity={burstOpacity} transform={svgT({ x: 246, y: 82, scale: burstScale })}>
        <Path d="M0 -20 L4 -6 L0 0 L-4 -6 Z" fill={C.gold} />
        <Path d="M0 20 L4 6 L0 0 L-4 6 Z" fill={C.gold} />
        <Path d="M-20 0 L-6 4 L0 0 L-6 -4 Z" fill={C.mint} />
        <Path d="M20 0 L6 4 L0 0 L6 -4 Z" fill={C.mint} />
      </G>

      {/* runner — outer AnimatedG uses `x` prop so it actually moves */}
      <G transform={svgT({ x: runnerX })}>
        <Ellipse cx={0} cy={141} rx={13} ry={4} fill={C.inkFaint} opacity={0.22} />
        <G transform={svgT({ y: bodyTy })}>
          {/* running legs */}
          <G opacity={runOpacity}>
            <G transform={svgT({ rotation: backLegRot, originX: 0, originY: 118 })}>
              <Line x1={0} y1={118} x2={0} y2={150} stroke={C.trouser} strokeWidth={8} strokeLinecap="round" />
              <Rect x={-3} y={148} width={15} height={6} rx={3} fill={C.shoe} />
            </G>
            <G transform={svgT({ rotation: frontLegRot, originX: 0, originY: 118 })}>
              <Line x1={0} y1={118} x2={0} y2={150} stroke={C.trouser} strokeWidth={8} strokeLinecap="round" />
              <Rect x={-3} y={148} width={15} height={6} rx={3} fill={C.shoe} />
            </G>
          </G>
          {/* standing / cheering legs */}
          <G opacity={cheerOpacity}>
            <Line x1={-5} y1={118} x2={-5} y2={140} stroke={C.trouser} strokeWidth={8} strokeLinecap="round" />
            <Rect x={-8.5} y={138} width={14} height={6} rx={3} fill={C.shoe} />
            <Line x1={5} y1={118} x2={5} y2={140} stroke={C.trouser} strokeWidth={8} strokeLinecap="round" />
            <Rect x={1.5} y={138} width={14} height={6} rx={3} fill={C.shoe} />
          </G>
          {/* body */}
          <Rect x={-9} y={110} width={18} height={10} rx={4} fill={C.trouser} />
          <Rect x={-10} y={86} width={20} height={29} rx={9} fill={C.shirt} />
          <Path d="M -5 87 L 0 93 L -1.5 87 Z" fill="#fff" />
          <Path d="M 5 87 L 0 93 L 1.5 87 Z" fill="#fff" />
          <Path d="M -1.6 89 L 1.6 89 L 1 103 L 0 106 L -1 103 Z" fill={C.tie} />
          <Rect x={-3} y={80} width={6} height={7} fill={C.skin} />
          <Circle cx={0} cy={73} r={10} fill={C.skin} />
          <Path d="M -10 73 A10 10 0 0 1 8 65 L 3 63 Q -5 62 -10 68 Z" fill={C.hair} />
          {/* run face */}
          <G opacity={runOpacity}>
            <Circle cx={5} cy={72} r={1.3} fill="#20302c" />
            <Line x1={3} y1={68} x2={7} y2={67} stroke="#20302c" strokeWidth={1.2} strokeLinecap="round" />
          </G>
          {/* cheer face */}
          <G opacity={cheerOpacity}>
            <Path d="M2.5 71 Q5 69 7.5 71" stroke="#20302c" strokeWidth={1.3} fill="none" strokeLinecap="round" />
            <Path d="M2 78 Q6 82.5 9 77.3" stroke="#20302c" strokeWidth={1.3} fill="none" strokeLinecap="round" />
          </G>
          {/* running arm reaching forward */}
          <G opacity={runOpacity}>
            <G transform={svgT({ rotation: frontLegRot, originX: 0, originY: 90 })}>
              <Line x1={0} y1={90} x2={4} y2={110} stroke={C.shirt} strokeWidth={7} strokeLinecap="round" />
              <Circle cx={4} cy={112} r={3.4} fill={C.skin} />
            </G>
          </G>
          {/* cheering arms up */}
          <G opacity={cheerOpacity}>
            <Line x1={-4} y1={94} x2={-15} y2={75} stroke={C.shirt} strokeWidth={7} strokeLinecap="round" />
            <Circle cx={-16} cy={73} r={3.4} fill={C.skin} />
            <Line x1={4} y1={94} x2={15} y2={75} stroke={C.shirt} strokeWidth={7} strokeLinecap="round" />
            <Circle cx={16} cy={73} r={3.4} fill={C.skin} />
          </G>

          {/* rupee note held in raised right hand (shakes with victory) */}
          <G opacity={heldMoneyOpacity} transform={svgT({ x: 16, y: 67, rotation: heldMoneyRot })}>
            <Rect x={-13} y={-9} width={26} height={18} rx={3.5} fill={C.gold} />
            <Rect x={-10} y={-6} width={20} height={12} rx={1.5} fill="none" stroke="#7A5416" strokeWidth={0.5} opacity={0.6} />
            <SvgText x={0} y={4} textAnchor="middle" fontSize={11} fontWeight="700" fill="#7A5416">₹</SvgText>
          </G>
        </G>
      </G>
    </Svg>
  );
};

/* ══════════════════════ Main Dashboard component ══════════════════════ */

// The monthly "check your eligibility" popup shows once per app open.
let eligibilityPromptShown = false;

export default function Dashboard() {
  const { colors } = useAppTheme();
  const { user: sessionUser, token, updateUser } = useAuth();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isNarrowHome = windowWidth < 390;
  const isTinyHome = windowWidth < 340;
  const footerReserve = Math.max(insets.bottom + 104, 116);
  const sidePad = isNarrowHome ? HOME_NARROW_SIDE_PADDING : HOME_SIDE_PADDING;
  const sliderCardWidth = windowWidth - sidePad * 2;
  const [user, setUser] = useState<User | null>(null);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [initializingUser, setInitializingUser] = useState(true);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const lastAppliedSummaryRef = useRef('');
  const [refreshing, setRefreshing] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [productAccess, setProductAccess] = useState({ reimbursement: true, early_salary: true, credit_card: true, group_health: true });
  const [supervisorExpenses, setSupervisorExpenses] = useState<any[]>([]);
  const [processingSupervisorExpenseId, setProcessingSupervisorExpenseId] = useState<string | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [groupHealthEnabled, setGroupHealthEnabled] = useState(false);
  const [bannerIndex, setBannerIndex] = useState(0);
  const lastDashboardFetchRef = useRef(0);
  const dashboardRequestInFlightRef = useRef<Promise<void> | null>(null);
  const dashboardMountedAtRef = useRef(perfNow());
  const firstUsableLoggedRef = useRef(false);
  const hasDashboardDataRef = useRef(false);
  const cachedCardsRef = useRef<CreditCard[]>([]);
  const firstFocusHandledRef = useRef(false);
  const supervisorLoadedForRef = useRef<string | null>(null);
  const bannerScrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    perfLog('DASHBOARD_MOUNT', 0);
    perfLog('DASHBOARD_FIRST_RENDER', perfNow() - dashboardMountedAtRef.current);
  }, []);

  useEffect(() => {
    if (sessionUser && token) void loadUserAndData();
    else if (!sessionUser) setInitializingUser(false);
  }, [sessionUser?.employee_id, sessionUser?.id, token]);

  // Pause every decorative animation while another screen is on top of the dashboard.
  useFocusEffect(
    useCallback(() => {
      setDashboardAnimationsActive(true);
      return () => setDashboardAnimationsActive(false);
    }, [])
  );

  useFocusEffect(
    useCallback(() => {
      if (!firstFocusHandledRef.current) {
        firstFocusHandledRef.current = true;
        return;
      }
      loadPrivacyPrefs();
    }, [])
  );

  useLiveDataRefresh(
    useCallback(() => {
      if (user?.employee_id) {
        return fetchDashboardSummary(user.employee_id, { silent: true });
      }
    }, [user?.employee_id]),
    [user?.employee_id, user?.id],
    {
      enabled: summaryLoaded && !summaryLoading,
      intervalMs: 60000,
      resource: 'dashboard-summary',
      staleTimeMs: 60_000,
      getLastFetched: () => lastDashboardFetchRef.current,
    },
  );

  const applyPrivacyPrefs = (rawPrefs: string | null) => {
    try {
      const prefs = JSON.parse(rawPrefs || '{}');
      setHideBalance(prefs.hideBalance === true);
    } catch {
      setHideBalance(false);
    }
  };

  const loadPrivacyPrefs = async () => {
    const prefs = await AsyncStorage.getItem(SECURITY_PREF_KEY);
    applyPrivacyPrefs(prefs);
  };

  const readDashboardCache = (rawCache: string | null, employeeId: string) => {
    if (!rawCache) return null;
    try {
      const parsed = JSON.parse(rawCache) as DashboardCache;
      if (parsed?.employeeId !== employeeId || !parsed?.summary) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const readCardCache = (rawCards: string | null, employeeId: string) => {
    try {
      const parsed = JSON.parse(rawCards || '[]');
      return Array.isArray(parsed) ? parsed.filter((card: CreditCard) => card.employee_id === employeeId) : [];
    } catch {
      return [];
    }
  };

  const loadUserAndData = async () => {
    const start = perfNow();
    try {
      if (sessionUser) {
        const parsed = sessionUser;
        setUser(parsed);
        setInitializingUser(false);
        if (!firstUsableLoggedRef.current) {
          firstUsableLoggedRef.current = true;
          perfLog('Dashboard navigation', perfNow() - dashboardMountedAtRef.current);
          perfLog('Dashboard first usable UI', perfNow() - dashboardMountedAtRef.current);
        }
        const cacheStart = perfNow();
        perfLog('DASHBOARD_CACHE_START', 0);
        try {
          const [privacyPrefs, cachedDashboard, cachedCards] = await Promise.all([
            AsyncStorage.getItem(SECURITY_PREF_KEY),
            AsyncStorage.getItem(DASHBOARD_CACHE_KEY),
            AsyncStorage.getItem(CARD_STORAGE_KEY),
          ]);
          applyPrivacyPrefs(privacyPrefs);
          cachedCardsRef.current = readCardCache(cachedCards, parsed.employee_id);
          const dashboardCache = readDashboardCache(cachedDashboard, parsed.employee_id);
          if (dashboardCache) {
            await applyDashboardSummary(dashboardCache.summary, parsed.employee_id, {
              allowCardFallback: true,
              persistCache: false,
              persistUser: false,
              source: 'cache',
            });
          } else if (cachedCardsRef.current.length > 0) {
            setCards(cachedCardsRef.current);
          }
        } catch (cacheError) {
          console.warn('Unable to read dashboard cache.', cacheError);
          applyPrivacyPrefs(null);
          cachedCardsRef.current = [];
        } finally {
          perfLog('DASHBOARD_CACHE_READY', perfNow() - cacheStart);
        }
        await fetchDashboardSummary(parsed.employee_id);
        void fetchSupervisorExpenses(parsed.id, parsed.employee_id);
      } else {
        setInitializingUser(false);
      }
    } catch {
      // Root auth guard owns redirect behavior; dashboard keeps the shell non-blocking.
    } finally {
      perfLog('Dashboard local session load', perfNow() - start);
    }
  };

  const applyDashboardSummary = async (
    summary: DashboardSummary,
    employeeId: string,
    options: { allowCardFallback?: boolean; persistCache?: boolean; persistUser?: boolean; source?: 'api' | 'cache' } = {},
  ) => {
    const dataReadyStart = perfNow();
    // The same data can arrive more than once (phone copy, speed cache, server). If nothing
    // changed, don't redraw the screen again (that caused a visible blink on opening).
    let summaryText = '';
    try { summaryText = JSON.stringify(summary); } catch { summaryText = ''; }
    if (summaryText && summaryText === lastAppliedSummaryRef.current) {
      setSummaryLoaded(true);
      hasDashboardDataRef.current = true;
      return;
    }
    lastAppliedSummaryRef.current = summaryText;
    const persistCache = options.persistCache !== false;
    const persistUser = options.persistUser !== false;
    const access = {
      reimbursement: summary.access?.reimbursement !== false,
      early_salary: summary.access?.early_salary !== false,
      credit_card: summary.access?.credit_card !== false,
      group_health: summary.access?.group_health !== false,
    };
    setProductAccess(access);
    if (summary.employee) {
      const mergedUser = user ? { ...user, ...summary.employee } : (summary.employee as User);
      setUser(mergedUser);
      if (persistUser) {
        await updateUser(mergedUser);
      }
    }
    setEligibility(summary.early_salary || null);
    setExpenses(summary.latest_expenses || []);
    setVouchers(summary.vouchers || []);
    const fetchedCards = summary.cards || [];
    setCards(fetchedCards.length > 0 || !options.allowCardFallback ? fetchedCards : cachedCardsRef.current);
    setGroupHealthEnabled(access.group_health !== false && summary.group_health_enabled === true);
    if (persistCache) {
      const writes = [
        AsyncStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify({ employeeId, savedAt: Date.now(), summary })),
      ];
      if (access.credit_card !== false) {
        writes.push(AsyncStorage.setItem(CARD_STORAGE_KEY, JSON.stringify(fetchedCards)));
      }
      await Promise.all(writes);
    }
    setSummaryLoaded(true);
    hasDashboardDataRef.current = true;
    perfLog('DASHBOARD_DATA_READY', perfNow() - dataReadyStart, options.source || 'api');
  };

  // Re-draw when a background refresh brings a newer dashboard summary.
  useApiRevalidate(['/api/mobile/dashboard-summary'], () => {
    if (user?.employee_id) fetchDashboardSummary(user.employee_id, { force: true, silent: true });
  });

  // Pre-load what the Wallet, History and Menu tabs need (also started at login;
  // repeated calls share the same network requests, so this is only a safety net).
  useEffect(() => {
    if (!user?.employee_id || (user?.role && user.role !== 'employee')) return;
    preloadEmployeeData(user.employee_id);
  }, [user?.employee_id, user?.role]);

  const fetchDashboardSummary = async (empId?: string, options: { force?: boolean; silent?: boolean } = {}) => {
    const employeeId = empId || user?.employee_id;
    if (!employeeId) return;
    if (dashboardRequestInFlightRef.current) return dashboardRequestInFlightRef.current;
    const now = Date.now();
    if (!options.force && now - lastDashboardFetchRef.current < 1500) return;
    lastDashboardFetchRef.current = now;
    const request = (async () => {
      const totalStart = perfNow();
      if (!options.silent) setSummaryLoading(true);
      try {
        const apiStart = perfNow();
        perfLog('DASHBOARD_API_START', 0);
        const response = await axios.get(`${BACKEND_URL}/api/mobile/dashboard-summary?fast=true`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        perfLog('DASHBOARD_API_COMPLETE', perfNow() - apiStart);
        perfLog('Dashboard API', perfNow() - apiStart);
        await applyDashboardSummary(response.data, employeeId, {
          allowCardFallback: true,
          persistCache: true,
          persistUser: true,
          source: 'api',
        });
      } catch (error) {
        console.warn('Dashboard unable to fetch data, using cached dashboard data if available.', error);
        if (!hasDashboardDataRef.current && cachedCardsRef.current.length > 0 && productAccess.credit_card !== false) {
          setCards(cachedCardsRef.current);
        }
        if (!options.silent && !hasDashboardDataRef.current) {
          showDashboardAlert('Unable to Load Dashboard Data', getErrorMessage(error, 'Dashboard data could not be loaded. Please check backend configuration.'));
        }
      } finally {
        setSummaryLoading(false);
        setRefreshing(false);
        perfLog('Dashboard total', perfNow() - totalStart);
        dashboardRequestInFlightRef.current = null;
      }
    })();
    dashboardRequestInFlightRef.current = request;
    return request;
  };

  const onRefresh = () => { setRefreshing(true); fetchDashboardSummary(undefined, { force: true }); };

  const fetchSupervisorExpenses = async (supervisorId?: string, supervisorEmployeeId?: string) => {
    if (!supervisorId) return;
    if (supervisorLoadedForRef.current === supervisorId) return;
    supervisorLoadedForRef.current = supervisorId;
    const supervisorStart = perfNow();
    perfLog('SUPERVISOR_DATA_START', 0);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/supervisor/expenses?supervisor_id=${supervisorId}&supervisor_employee_id=${supervisorEmployeeId || user?.employee_id || ''}`);
      setSupervisorExpenses(res.data.expenses || []);
    } catch (error) {
      console.warn('Unable to fetch supervisor approvals.', error);
      setSupervisorExpenses([]);
      supervisorLoadedForRef.current = null;
    } finally {
      perfLog('SUPERVISOR_DATA_COMPLETE', perfNow() - supervisorStart);
    }
  };

  const handleSupervisorExpense = async (expense: any, action: 'approved' | 'rejected') => {
    if (!expense?.id || processingSupervisorExpenseId) return;
    const supervisorId = expense?.details?.supervisor_id || user?.id || '';
    const supervisorEmployeeId = user?.employee_id || '';
    const params = new URLSearchParams({
      supervisor_id: String(supervisorId),
      supervisor_employee_id: String(supervisorEmployeeId),
      action,
      remarks: '',
    });
    try {
      setProcessingSupervisorExpenseId(expense.id);
      await axios.put(
        `${BACKEND_URL}/api/supervisor/expenses/${expense.id}/approve?${params.toString()}`,
        { action, remarks: '', supervisor_id: supervisorId, supervisor_employee_id: supervisorEmployeeId }
      );
      setSupervisorExpenses(prev => prev.filter(item => item.id !== expense.id));
      showDashboardAlert('Success', `Claim ${action === 'approved' ? 'approved' : 'rejected'} successfully`);
      await fetchDashboardSummary(user?.employee_id, { force: true });
    } catch (error: any) {
      showDashboardAlert('Error', error.response?.data?.detail || 'Failed to update expense');
    } finally {
      setProcessingSupervisorExpenseId(null);
    }
  };

  const getIconComponent = (n: string): any =>
    ({ coffee: 'coffee', car: 'car', zap: 'flash', home: 'home', 'shopping-bag': 'shopping', gift: 'gift' }[n] || 'tag');

  const getDaysLeft = (d: string) =>
    Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);

  const getInitials = (n: string) =>
    n?.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2) || 'U';

  const renderCreditCard = (card: CreditCard, index: number) => {
    const dueDays = getDaysLeft(card.due_date);
    const dueLabel = dueDays === null ? 'Due date unknown' : dueDays < 0 ? `Past due ${Math.abs(dueDays)}d` : `${dueDays}d left`;
    const bankTheme = getBankTheme(card.bank_name);
    const displayBank = getDisplayBankName(card.bank_name);
    const cardStyle = [
      s.creditCardBox,
      s.creditCardSliderItem,
      {
        width: sliderCardWidth,
        marginRight: index < cards.length - 1 ? SLIDER_CARD_MARGIN : 0,
        backgroundColor: bankTheme.background,
        borderColor: bankTheme.border,
      },
    ];
    const cardContent = (
      <View style={s.creditCardArtworkContent}>
        <View style={s.creditCardHeader}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.creditCardLabel, { color: bankTheme.text }]} numberOfLines={1}>{card.nickname || card.brand}</Text>
            {!bankTheme.cardImage && displayBank ? <Text style={[s.creditCardBank, { color: bankTheme.accent }]} numberOfLines={1}>{displayBank}</Text> : null}
          </View>
          <MaterialCommunityIcons name="credit-card" size={24} color={bankTheme.text} />
        </View>
        <Text style={s.creditCardNumber}>•••• {card.last4}</Text>
        <View style={s.creditCardDetailsRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.creditCardDetailTitle}>Holder</Text>
            <Text style={s.creditCardDetailText} numberOfLines={1}>{card.cardholder_name}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', marginLeft: 12 }}>
            <Text style={s.creditCardDetailTitle}>Expires</Text>
            <Text style={s.creditCardDetailText}>{card.expiry}</Text>
          </View>
        </View>
        <View style={s.creditCardDetailsRow}>
          <View>
            <Text style={s.creditCardDetailTitle}>Due</Text>
            <Text style={s.creditCardDetailText}>{dueLabel}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.creditCardDetailTitle}>Amount</Text>
            <Text style={s.creditCardDetailText}>{'₹'}{card.amount_due?.toLocaleString('en-IN') || '0'}</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[s.creditCardButton, { backgroundColor: bankTheme.button }]}
          onPress={() => router.push({ pathname: '/credit-card-detail', params: { id: card.id } })}
          activeOpacity={0.8}
        >
          <Text style={[s.creditCardButtonText, { color: bankTheme.buttonText }]}>Pay Card</Text>
        </TouchableOpacity>
      </View>
    );

    if (bankTheme.cardImage) {
      return (
        <ImageBackground
          key={card.id}
          source={bankTheme.cardImage}
          resizeMode="stretch"
          imageStyle={s.creditCardBackgroundImage}
          style={cardStyle}
        >
          {cardContent}
        </ImageBackground>
      );
    }

    return (
      <LinearGradient
        colors={bankTheme.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        key={card.id}
        style={cardStyle}
      >
        {renderBankPattern(bankTheme.pattern, bankTheme.accent)}
        {cardContent}
      </LinearGradient>
    );
  };

  /* ── Salary math (identical to previous behavior) ── */
  const pendingExpenses = expenses.filter(e => ['pending', 'pending_supervisor', 'pending_employer'].includes(e.status)).length;
  const expenseStatusMap: any = {
    approved: { bg: C.mintLight, color: C.teal700, icon: 'check-circle' },
    rejected: { bg: '#FBE3E1', color: '#B94A40', icon: 'close-circle' },
    pending:  { bg: C.goldLight, color: '#a6741f', icon: 'clock-outline' },
    pending_supervisor:  { bg: C.goldLight, color: '#a6741f', icon: 'person-outline' },
    pending_employer:  { bg: C.goldLight, color: '#a6741f', icon: 'business-outline' },
  };
  const salaryDataUnavailable = !eligibility;
  const salaryMissing = eligibility?.salary_missing === true
    || (Boolean(eligibility) && Number(eligibility?.monthly_salary || 0) <= 0);
  const availableSalary = salaryMissing ? 0 : roundDownToHundred(Number(eligibility?.max_advance_amount || 0));
  const totalSalary = salaryMissing ? 0 : Number(eligibility?.monthly_salary || 0);
  const availablePercent = totalSalary > 0 ? Math.min(100, Math.round((availableSalary / totalSalary) * 100)) : 0;
  const withdrawnSalary = salaryMissing ? 0 : Number(eligibility?.total_amount_requested ?? Math.max(0, totalSalary - availableSalary));
  const nextSalaryLabel = getNextSalaryLabel(eligibility?.next_salary_date);
  const openEarlySalaryRequest = () => {
    if (salaryDataUnavailable) {
      void fetchDashboardSummary(user?.employee_id, { force: true });
      showDashboardAlert('Dashboard data unavailable', 'Please check your connection and try again.');
      return;
    }
    if (salaryMissing) {
      showDashboardAlert('Salary not configured', eligibility?.reason || 'Please ask your employer or admin to update your monthly salary.');
      return;
    }
    router.push('/early-salary-request');
  };
  // Dashboard card: one button that goes 1. eligibility -> 2. KYC -> 3. early salary.
  const heroData: any = eligibility || {};
  const heroRecheckDays = Number(heroData.recheck_days || 30);
  const heroKycDays = Number(heroData.kyc_recheck_days || 45);
  // Order: 1. KYC (PAN, Aadhaar, selfie) -> 2. eligibility (CIBIL) -> 3. apply (bank details are asked while applying)
  const heroStep: HeroStep = salaryDataUnavailable
    ? 'retry'
    : heroData.facility_disabled || heroData.blocked
      ? 'blocked'
      : !heroData.kyc_complete || !heroData.credit_check_passed
        ? 'eligibility'  // the card shows only CHECK ELIGIBILITY; if KYC is missing, a popup sends them to KYC
        : 'apply';
  const heroShortDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
  const heroKycExpired = Array.isArray(heroData.kyc_missing) && heroData.kyc_missing.some((m: string) => String(m).includes('expired'));
  const heroStatusText = heroStep === 'retry'
    ? 'Could not load. Tap retry.'
    : heroStep === 'blocked'
      ? (heroData.reason || '')
      : (heroStep as HeroStep) === 'kyc'
        ? heroKycExpired ? `It's been ${heroKycDays} days. Please verify your KYC again.` : 'Step 1 · Verify PAN, Aadhaar and a selfie'
        : heroStep === 'eligibility' && !heroData.kyc_complete
          ? heroKycExpired ? `It's been ${heroKycDays} days. Please verify your KYC again.` : 'Check your eligibility · KYC needed first'
        : heroStep === 'eligibility'
          ? heroData.credit_check_expired
            ? `Your eligibility check is over ${heroRecheckDays} days old. Please check again.`
            : heroData.credit_check_done
              ? (heroData.reason || 'Not eligible right now.')
              : 'KYC saved ✓ · Check your eligibility'
          : salaryMissing
              ? (heroData.reason || 'Salary not configured')
              : heroData.credit_valid_until
                ? `Eligible till ${heroShortDate(heroData.credit_valid_until)}`
                : 'You are eligible';
  const heroFee = heroData.fee_range;
  const heroFeeText = heroFee?.type === 'percentage'
    ? `fee ${Number(heroFee.percentage || 0)}%`
    : heroFee && Number(heroFee.max) > 0
      ? Number(heroFee.min) === Number(heroFee.max)
        ? `fee ₹${wholeFee(heroFee.max)}`
        : `fee ₹${wholeFee(heroFee.min)}–₹${wholeFee(heroFee.max)}`
      : 'fee ₹499–₹999';
  const onHeroPress = () => {
    if (heroStep === 'retry') {
      void fetchDashboardSummary(user?.employee_id, { force: true });
      return;
    }
    if (heroStep === 'blocked') {
      showDashboardAlert('Early salary', heroData.reason || 'Early salary is not available for your account right now.');
      return;
    }
    if ((heroStep as HeroStep) === 'kyc') {
      router.push('/kyc');
      return;
    }
    if ((heroStep as HeroStep) === 'eligibility' || !heroData.credit_check_passed) {
      openEligibility();
      return;
    }
    openEarlySalaryRequest();
  };
  // CHECK ELIGIBILITY: can be checked any time, but only once the KYC is saved (else a popup -> KYC).
  const openEligibility = () => {
    if (!heroData.kyc_complete) {
      if (Platform.OS === 'web') {
        appConfirm('Complete your KYC first', 'Your eligibility can be checked once your KYC (PAN, Aadhaar, selfie) is saved.', 'Complete KYC', 'Later')
          .then((ok) => { if (ok) router.push('/kyc'); });
      } else {
        Alert.alert('Complete your KYC first', 'Your eligibility can be checked once your KYC (PAN, Aadhaar, selfie) is saved.', [
          { text: 'Later', style: 'cancel' },
          { text: 'Complete KYC', onPress: () => router.push('/kyc') },
        ]);
      }
      return;
    }
    router.push('/eligibility' as any);
  };
  // Just logged in with OTP / signed up: ask app permissions once, then open KYC if it is not done.
  const dashLoaded = Boolean(eligibility);
  useEffect(() => {
    if (!dashLoaded) return;
    let cancelled = false;
    (async () => {
      if (!(await takeKycPrompt()) || cancelled) return;
      eligibilityPromptShown = true; // don't show the eligibility popup on top of this
      await requestStarterPermissions();
      if (!cancelled && !heroData.kyc_complete) router.push('/kyc?onboarding=1' as any);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashLoaded]);

  // Every month: once the KYC is saved and the eligibility check is missing or older than the
  // admin's days (default 30), ask once per app open to check it again.
  const eligibilityDue = Boolean(eligibility) && Boolean(heroData.kyc_complete) && !heroData.credit_check_passed
    && !heroData.facility_disabled && !heroData.blocked;
  useEffect(() => {
    if (!eligibilityDue || eligibilityPromptShown) return undefined;
    const t = setTimeout(() => {
      if (eligibilityPromptShown) return;
      eligibilityPromptShown = true;
      const title = heroData.credit_check_expired ? 'Monthly eligibility check' : 'Check your eligibility';
      const message = heroData.credit_check_expired
        ? `Your eligibility check is older than ${heroRecheckDays} days. Please check again to keep getting early salary.`
        : 'Your KYC is saved. Check your eligibility to see how much early salary you can get.';
      if (Platform.OS === 'web') {
        appConfirm(title, message, 'Check now', 'Later').then((ok) => { if (ok) router.push('/eligibility' as any); });
      } else {
        Alert.alert(title, message, [
          { text: 'Later', style: 'cancel' },
          { text: 'Check now', onPress: () => router.push('/eligibility' as any) },
        ]);
      }
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibilityDue]);
  const companyLogoUri = user?.company_logo_base64
    ? `data:${user.company_logo_type || 'image/png'};base64,${user.company_logo_base64}`
    : '';
  const wholeMoneyText = (value: number) => Math.round(Number(value || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const moneyText = (value: number) => hideBalance ? '••••' : `₹${wholeMoneyText(value)}`;
  const heroMoneyText = (value: number) => hideBalance ? '••••' : wholeMoneyText(value);
  const salaryValueText = salaryDataUnavailable ? 'Unavailable' : salaryMissing ? 'Not configured' : moneyText(totalSalary);

  /* ── Hero animations ── */
  const heroRise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(heroRise, {
      toValue: 1, duration: 550, delay: 50,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true,
    }).start();
  }, [heroRise]);
  const heroTranslate = heroRise.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });

  const progressFill = useRef(new Animated.Value(0)).current;
  const animationsActive = useDashboardAnimationsActive();
  useEffect(() => {
    if (!animationsActive) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const target = availablePercent / 100;
    // Fills once to the real value and stops. (It used to "breathe" up and down forever: that
    // re-measured the green card on every frame, made scrolling stutter, and showed wrong amounts.)
    current = Animated.timing(progressFill, {
      toValue: target,
      duration: 1100, delay: 300, easing: Easing.bezier(0.2, 0.7, 0.2, 1), useNativeDriver: false,
    });
    current.start();
    return () => { mounted = false; current?.stop(); };
  }, [progressFill, availablePercent, animationsActive]);
  const progressWidth = progressFill.interpolate({
    inputRange: [0, 1], outputRange: ['0%', '100%'],
  });

  /* ── Salary amount blink (opacity 1 ↔ 0 every 500ms, step-end style) ── */
  const amountBlink = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!animationsActive) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const tick = () => {
      if (!mounted) return;
      current = Animated.sequence([
        Animated.timing(amountBlink, { toValue: 1, duration: 0, useNativeDriver: true }),
        Animated.delay(1400),
        Animated.timing(amountBlink, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(700),
      ]);
      current.start(({ finished }) => finished && tick());
    };
    tick();
    return () => { mounted = false; current?.stop(); amountBlink.setValue(1); };
  }, [amountBlink, animationsActive]);

  const ctaPulse = useLoop(0, 1, 850);
  const ctaShadowRadius = ctaPulse.interpolate({ inputRange: [0, 1], outputRange: [0, 9] });
  const ctaShadowOpacity = ctaPulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  /* ── Animated count-up for hero amount ── */
  // Counts up from 0 only the first time. When fresher data changes the amount, it moves
  // smoothly from the old value to the new one instead of jumping back to 0 (no blinking).
  const [countedAmount, setCountedAmount] = useState(0);
  const countProgress = useRef(new Animated.Value(0)).current;
  const shownAmountRef = useRef(0);
  useEffect(() => {
    const from = shownAmountRef.current;
    const to = availableSalary;
    if (from === to) {
      setCountedAmount(to);
      return undefined;
    }
    countProgress.setValue(0);
    // Re-rendering this whole screen on every animation frame made Android stutter;
    // update the number in ~20 steps instead.
    let lastStep = -1;
    const listener = countProgress.addListener(({ value }) => {
      const step = value >= 1 ? 20 : Math.floor(value * 20);
      if (step === lastStep) return;
      lastStep = step;
      const current = Math.round(from + (step / 20) * (to - from));
      shownAmountRef.current = current;
      setCountedAmount(current);
    });
    Animated.timing(countProgress, {
      toValue: 1, duration: from === 0 ? 1300 : 600, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    }).start(() => { shownAmountRef.current = to; setCountedAmount(to); });
    return () => countProgress.removeListener(listener);
  }, [availableSalary, countProgress]);

  /* ── Banner autoplay ── */
  // Sliding promo banners (designed images in assets/images/banners, cropped to the card, no white border).
  // button = the CTA rectangle and illusX = where the illustration starts, in image pixels.
  const banners = useMemo<PromoBannerSpec[]>(() => ([
    { key: 'locker', image: require('../assets/images/banners/document-locker.jpg'), w: 1544, h: 414, button: [183, 270, 648, 362], illusX: 880, left: '#f3f7f8', right: '#e9f5f1', route: '/document-locker', label: 'Save Documents' },
    { key: 'insurance', image: require('../assets/images/banners/insurance.jpg'), w: 1554, h: 391, button: [211, 258, 511, 338], illusX: 1000, left: '#01493a', right: '#013f32', route: '/my-insurance', label: 'Add Policy' },
    { key: 'goals', image: require('../assets/images/banners/goal-tracking.jpg'), w: 1552, h: 406, button: [242, 265, 570, 353], illusX: 856, left: '#023c2f', right: '#013c2f', route: '/goal-tracker', label: 'Set a Goal' },
    { key: 'card', image: require('../assets/images/banners/add-card.jpg'), w: 1808, h: 490, button: [213, 322, 679, 435], illusX: 1091, left: '#f1faf7', right: '#d5f3e8', route: '/credit-card', label: 'Add card' },
    { key: 'refer', image: require('../assets/images/banners/refer.jpg'), w: 1163, h: 414, button: [155, 258, 443, 352], illusX: 745, left: '#f1f9f7', right: '#d9f5e8', route: '', label: 'Invite' },
  ]), []);

  // Each banner takes the full width (one at a time, like before). Height: the widest image fits the
  // width on phones; on big screens it is capped so the banner is not too tall.
  const bannerGap = 12;
  const bannerWidth = sliderCardWidth;
  // Phones: taller banners (bigger text and button); the picture fills the height and only a little
  // of its far right edge may be trimmed. Tablets / desktop: unchanged.
  const bannerIsPhone = windowWidth < 600;
  const bannerHeight = bannerIsPhone
    ? Math.round(bannerWidth / 3.3)
    : Math.round(Math.min(bannerWidth / 3.97, windowWidth >= 900 ? 220 : 190));
  const bannerOffsets = useMemo(() => banners.map((_, i) => i * (bannerWidth + bannerGap)), [banners, bannerWidth]);

  const openBanner = (b: PromoBannerSpec) => {
    if (b.key === 'refer') {
      shareText(
        'Join me on Advance Pay',
        'I use Advance Pay to get my salary early when I need it. Join here: https://early-salary.vercel.app',
      ).catch(() => {});
      return;
    }
    router.push(b.route as any);
  };

  // Autoplay: one banner every 4.2 s. It pauses while the person touches / swipes the slider and
  // starts again 4.2 s after they let go, so the two never fight (that was the "shaky" feeling).
  const bannerTouching = useRef(false);
  const bannerResumeAt = useRef(0);
  const bannerIndexRef = useRef(0);
  const bannerAutoUntil = useRef(0); // the autoplay's own scroll: not a person swiping
  useEffect(() => {
    const t = setInterval(() => {
      if (bannerTouching.current || Date.now() < bannerResumeAt.current) return;
      const next = (bannerIndexRef.current + 1) % banners.length;
      bannerIndexRef.current = next;
      setBannerIndex(next);
      bannerAutoUntil.current = Date.now() + 900;
      bannerScrollRef.current?.scrollTo({ x: bannerOffsets[next] || 0, animated: true });
    }, 4200);
    return () => clearInterval(t);
  }, [banners.length, bannerOffsets]);

  // When the finger / trackpad lets go, glide straight to the nearest whole banner (never stop half-way).
  const settleBanner = (x: number) => {
    const step = bannerWidth + bannerGap;
    const idx = Math.max(0, Math.min(banners.length - 1, Math.round(x / step)));
    bannerIndexRef.current = idx;
    if (idx !== bannerIndex) setBannerIndex(idx);
    bannerTouching.current = false;
    bannerResumeAt.current = Date.now() + 4200;
    const target = bannerOffsets[idx] || 0;
    if (Math.abs(target - x) > 1) {
      bannerAutoUntil.current = Date.now() + 700;
      bannerScrollRef.current?.scrollTo({ x: target, animated: true });
    }
  };
  const bannerSettleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onBannerDragStart = () => {
    bannerTouching.current = true;
  };
  const onBannerDragEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    const vx = Math.abs(Number((e.nativeEvent as any).velocity?.x || 0));
    // web has no momentum: settle now. Phone: a slow release has no momentum either, settle now too.
    if (Platform.OS === 'web' || vx < 0.05) settleBanner(x);
  };
  const onBannerMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => settleBanner(e.nativeEvent.contentOffset.x);
  // web (mouse wheel / trackpad / phone browser swipe): keep the dots right and pause autoplay a moment
  const onBannerScrollWeb = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (Platform.OS !== 'web' || Date.now() < bannerAutoUntil.current) return;
    const x = e.nativeEvent.contentOffset.x;
    const step = bannerWidth + bannerGap;
    const idx = Math.max(0, Math.min(banners.length - 1, Math.round(x / step)));
    if (idx !== bannerIndexRef.current) {
      bannerIndexRef.current = idx;
      setBannerIndex(idx);
    }
    bannerResumeAt.current = Date.now() + 4200;
    // trackpad / wheel / phone-browser swipe: as soon as the movement stops, glide to the nearest banner
    if (bannerSettleTimer.current) clearTimeout(bannerSettleTimer.current);
    bannerSettleTimer.current = setTimeout(() => settleBanner(x), 110);
  };

  /* ── Quick / utility actions data ── */
  const quickActions = useMemo(() => [
    ...(productAccess.reimbursement !== false ? [{ icon: 'upload' as const, label: 'Submit', route: '/submit-expense' }] : []),
    { icon: 'wallet-outline' as const, label: 'Wallet', route: '/wallet' },
    ...(productAccess.credit_card !== false ? [{ icon: 'credit-card-outline' as const, label: 'Credit card', route: '/credit-card' }] : []),
    { icon: 'receipt-text' as const, label: 'Bill pay', route: '/pay' },
  ], [productAccess.reimbursement, productAccess.credit_card]);

  const utilityActions = useMemo(() => [
    { icon: 'bullseye-arrow', label: 'Goal Tracker', tone: 'mint', route: '/goal-tracker' },
    { icon: 'scale-balance', label: 'Net Worth', tone: 'gold', route: '/networth-calculator' },
    { icon: 'shield-check', label: 'My Insurance', tone: 'mintDark', route: '/my-insurance' },
    { icon: 'folder-lock', label: 'Locker', tone: 'ink', route: '/document-locker' },
  ], []);
  const tileToneBg = (tone: string) => ({
    mint: C.mintLight, gold: C.goldLight, mintDark: '#E4F0EE', ink: '#EEF2F1', blue: '#EAF0FB',
  } as any)[tone] || C.mintLight;
  const tileToneFg = (tone: string) => ({
    mint: C.teal700, gold: '#a6741f', mintDark: C.mint, ink: C.inkDim, blue: '#3E6FB0',
  } as any)[tone] || C.teal700;

  return (
    <View style={[s.safeArea, { backgroundColor: C.bg }]}>

      {/* ── Top Bar ── */}
      <View style={[s.topBar, { paddingTop: Math.max(insets.top, 20) + 8, paddingHorizontal: sidePad }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.greeting}>Welcome back</Text>
          <Text style={s.userName}>{user?.name || 'Employee'}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {(user?.role === 'admin' || user?.role === 'employer') && (
            <TouchableOpacity style={s.iconBtn}
              onPress={() => router.push(user?.role === 'admin' ? '/admin-panel' : '/employer-panel')}>
              <Ionicons name="settings-outline" size={18} color={C.inkDim} />
            </TouchableOpacity>
          )}
          {companyLogoUri ? (
            <View style={s.companyLogoAvatar}>
              <Image source={{ uri: companyLogoUri }} style={s.companyLogoAvatarImage} resizeMode="contain" />
            </View>
          ) : (
            <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatar}>
              <Text style={s.avatarText}>{getInitials(user?.name || 'U')}</Text>
            </LinearGradient>
          )}
        </View>
      </View>

      <Animated.ScrollView
        style={s.scroll}
        contentContainerStyle={[s.scrollContent, { paddingBottom: footerReserve, minHeight: '150%' }]}
        showsVerticalScrollIndicator={false}
        // Animations pause while the page moves, so scrolling stays smooth (phone only:
        // the web browser does not report when scrolling stops, so they could stay paused).
        {...(Platform.OS !== 'web'
          ? {
              onScrollBeginDrag: scrollStarted,
              onScrollEndDrag: () => scrollEnded(400),
              onMomentumScrollBegin: scrollStarted,
              onMomentumScrollEnd: () => scrollEnded(),
            }
          : {})}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.mint} />}
      >
        {(initializingUser || summaryLoading) && !summaryLoaded ? (
          <View style={s.inlineLoadingCard}>
            <Text style={s.inlineLoadingText}>Loading dashboard...</Text>
          </View>
        ) : null}

        {/* ── Hero card: scrolls with the page. (It used to be "pinned" by moving it down by the
             scroll distance on every scroll event; on Android that lags a frame and the card shook.) ── */}
        {productAccess.early_salary !== false && (
          <Animated.View style={{ opacity: heroRise, transform: [{ translateY: heroTranslate }] }}>
            <LinearGradient colors={HERO_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.hero, { paddingHorizontal: sidePad }]}>
              <EarlySalaryHeroCard
                step={heroStep}
                availableText={heroStep === 'apply' && !salaryMissing ? moneyText(availableSalary) : undefined}
                statusText={heroStatusText}
                feeText={heroFeeText}
                onPress={onHeroPress}
                onInfo={() => showDashboardAlert('How it works', `1. Tap CHECK ELIGIBILITY. If your KYC (PAN, Aadhaar, selfie) is not done yet, you will do it first (renewed every ${heroKycDays} days).\n2. Check your eligibility (every ${heroRecheckDays} days).\n3. Apply and add your bank account.\n4. Get your early salary.`)}
              />

            </LinearGradient>
          </Animated.View>
        )}

        <View style={[s.contentSheet, { paddingHorizontal: sidePad }]}>

          {/* ── Stat strip ── */}
          {productAccess.early_salary !== false && (
            <View style={s.stats}>
              {[
                { label: 'Salary', value: salaryValueText, mode: 'default' as const },
                { label: 'Withdrawn', value: moneyText(withdrawnSalary), mode: 'default' as const, arrow: true },
                { label: 'Remaining', value: moneyText(availableSalary), mode: 'pos' as const },
                { label: 'Next salary', value: nextSalaryLabel, mode: 'small' as const },
              ].map((item, index, list) => (
                <React.Fragment key={item.label}>
                  <View style={s.stat}>
                    <View style={s.statLabelRow}>
                      {item.arrow ? <MaterialCommunityIcons name="arrow-down-bold" size={10} color={C.inkFaint} /> : null}
                      <Text style={s.statLabel} numberOfLines={1}>{item.label}</Text>
                    </View>
                    <Text
                      style={[
                        s.statValue,
                        item.mode === 'pos' && { color: C.mint },
                        item.mode === 'small' && { fontSize: 13 },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}
                    >
                      {item.value}
                    </Text>
                  </View>
                  {index < list.length - 1 ? <View style={s.statDivider} /> : null}
                </React.Fragment>
              ))}
            </View>
          )}

          {/* ── Quick actions ── */}
          <Text style={s.sectionTitle}>Quick actions</Text>
          <View style={s.grid4}>
            {quickActions.map(item => (
              <TouchableOpacity
                key={item.label}
                style={s.action}
                onPress={() => router.push(item.route as any)}
                activeOpacity={0.75}
              >
                <View style={s.actionIcon}>
                  <MaterialCommunityIcons name={item.icon as any} size={18} color={C.teal700} />
                </View>
                <Text style={s.actionLabel} numberOfLines={1}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* ── Utility ── */}
          <Text style={s.sectionTitle}>Utility</Text>
          <View style={[s.grid4, { flexWrap: 'wrap', rowGap: 12 }]}>
            {utilityActions.map(item => (
              <TouchableOpacity
                key={item.label}
                style={s.action}
                onPress={() => router.push(item.route as any)}
                activeOpacity={0.75}
              >
                <View style={[s.actionIcon, { backgroundColor: tileToneBg(item.tone) }]}>
                  <MaterialCommunityIcons name={item.icon as any} size={18} color={tileToneFg(item.tone)} />
                </View>
                <Text style={s.actionLabel} numberOfLines={2}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* ── Vehicle running-car banner (Advance Pay design) ── */}
          <VehicleBanner onAdd={() => router.push('/my-vehicle')} />

          {/* ── Banner slider ── */}
          <View style={s.bannerSlider}>
            <ScrollView
              ref={bannerScrollRef}
              horizontal
              snapToInterval={bannerWidth + bannerGap}
              snapToAlignment="start"
              disableIntervalMomentum
              showsHorizontalScrollIndicator={false}
              onScrollBeginDrag={onBannerDragStart}
              onScrollEndDrag={onBannerDragEnd}
              onMomentumScrollEnd={onBannerMomentumEnd}
              onScroll={Platform.OS === 'web' ? onBannerScrollWeb : undefined}
              scrollEventThrottle={32}
              decelerationRate="fast"
              contentContainerStyle={{ paddingVertical: 8 }}
            >
              {banners.map((b, i) => (
                <View key={b.key} style={{ marginRight: i < banners.length - 1 ? bannerGap : 0 }}>
                  <PromoBanner spec={b} width={bannerWidth} height={bannerHeight} fillHeight={bannerIsPhone} index={i} active={animationsActive} onPress={() => openBanner(b)} />
                </View>
              ))}
            </ScrollView>
            <View style={s.bannerDots}>
              {banners.map((_, i) => (
                <View
                  key={i}
                  style={[
                    s.bannerDot,
                    bannerIndex === i && { backgroundColor: C.mint, width: 16, borderRadius: 100 },
                  ]}
                />
              ))}
            </View>
          </View>

          {/* ── Tax calculator ── */}
          <Text style={s.sectionTitle}>Tax calculator</Text>
          <View style={s.taxCard}>
            <TaxScene width={sliderCardWidth} />
            <View style={s.vehicleCaption}>
              <View style={s.captionDot} />
              <Text style={s.vehicleCaptionText}>Old vs new regime, sorted in seconds</Text>
            </View>
            <TouchableOpacity onPress={() => router.push('/tax-calculator')} activeOpacity={0.85} style={{ marginTop: 10 }}>
              <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.taxCta}>
                <Text style={s.taxCtaText}>Calculate your Tax</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          {/* ── Group health (conditional) ── */}
          {groupHealthEnabled ? (
            <>
              <Text style={s.sectionTitle}>Group Health Insurance</Text>
              <View style={s.emptyCard}>
                <View style={s.emptyIcon}>
                  <MaterialCommunityIcons name="hospital-building" size={22} color={C.teal700} />
                </View>
                <Text style={s.emptyTitle}>Manage family health cover</Text>
                <Text style={s.emptySub}>Add family members and open your health card from one full-screen view.</Text>
                <TouchableOpacity onPress={() => router.push('/group-health')} activeOpacity={0.9}>
                  <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.emptyCta}>
                    <Text style={s.emptyCtaText}>Open now</Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </>
          ) : null}

          {/* ── My card ── */}
          <Text style={s.sectionTitle}>My card</Text>
          {cards.length === 0 ? (
            <View style={s.emptyCard}>
              <View style={s.emptyIcon}>
                <MaterialCommunityIcons name="credit-card-plus" size={22} color={C.teal700} />
              </View>
              <Text style={s.emptyTitle}>No saved cards</Text>
              <Text style={s.emptySub}>Add your first credit card to manage payments and due dates.</Text>
              <TouchableOpacity onPress={() => router.push('/credit-card')} activeOpacity={0.9}>
                <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.emptyCta}>
                  <Text style={s.emptyCtaText}>Add Card</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          ) : cards.length === 1 ? (
            renderCreditCard(cards[0], 0)
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingVertical: 4 }}
              snapToInterval={sliderCardWidth + SLIDER_CARD_MARGIN}
              decelerationRate="fast"
            >
              {cards.map((card, i) => renderCreditCard(card, i))}
            </ScrollView>
          )}

          {/* ── Every rupee earned ── */}
          <Text style={s.sectionTitle}>Every rupee earned</Text>
          <View style={s.chaseCard}>
            <ChaseScene width={sliderCardWidth} />
            <View style={s.vehicleCaption}>
              <View style={s.captionDot} />
              <Text style={s.vehicleCaptionText}>Money you earn keeps getting closer — grab it whenever you need it</Text>
            </View>
          </View>

          {/* ── Vouchers ── */}
          {vouchers.length > 0 && (
            <View style={{ marginTop: 24 }}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>My Vouchers</Text>
                <TouchableOpacity onPress={() => router.push('/vouchers')}>
                  <Text style={s.viewAll}>View All →</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingRight: 8, paddingVertical: 4 }}
                snapToInterval={sliderCardWidth + SLIDER_CARD_MARGIN}
                decelerationRate="fast"
              >
                {vouchers.map((v, i) => {
                  const days = getDaysLeft(v.expiry); const urgent = days <= 7;
                  return (
                    <TouchableOpacity
                      key={v.id}
                      style={[s.voucherCard, { width: sliderCardWidth, marginRight: i < vouchers.length - 1 ? SLIDER_CARD_MARGIN : 0 }]}
                      onPress={() => router.push({ pathname: '/voucher-detail', params: { id: v.id } })}
                      activeOpacity={0.85}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                        <View style={[s.voucherIcon, { backgroundColor: urgent ? '#FBE3E1' : C.mintLight }]}>
                          <MaterialCommunityIcons name={getIconComponent(v.icon)} size={20} color={urgent ? '#B94A40' : C.teal700} />
                        </View>
                        <View style={{ flex: 1, marginLeft: 12 }}>
                          <Text style={s.voucherTitle}>{v.name}</Text>
                          <Text style={s.voucherSub}>{v.category}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={s.voucherAmt}>{'₹'}{v.balance.toLocaleString('en-IN')}</Text>
                          <View style={[s.badge, { backgroundColor: urgent ? '#FBE3E1' : C.mintLight }]}>
                            <Text style={[s.badgeText, { color: urgent ? '#B94A40' : C.teal700 }]}>{days}d left</Text>
                          </View>
                        </View>
                      </View>
                      <View style={s.voucherFooter}>
                        <Text style={s.voucherFooterText}>Total: {'₹'}{v.total.toLocaleString('en-IN')}</Text>
                        <Text style={s.voucherFooterText}>Exp: {v.expiry}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* ── Supervisor approvals ── */}
          {supervisorExpenses.length > 0 && (
            <View style={{ marginTop: 24 }}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>Supervisor Approvals</Text>
                <Text style={s.viewAll}>{supervisorExpenses.length} pending</Text>
              </View>
              {supervisorExpenses.slice(0, 4).map((exp, i) => {
                const busy = processingSupervisorExpenseId === exp.id;
                return (
                <View key={exp.id || i} style={s.txCard}>
                  <View style={[s.txIcon, { backgroundColor: C.mintLight }]}>
                    <Ionicons name="person-outline" size={20} color={C.teal700} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.txName}>{exp.employee_name || exp.employee_id || 'Employee'}</Text>
                    <Text style={s.txDate}>{exp.category || 'Expense'} • {exp.claim_number || 'No claim'}</Text>
                    <Text style={s.txMeta}>{exp.description || 'No description provided'}</Text>
                    <Text style={s.txMeta}>{exp.details?.branch_location || 'No branch'} • {exp.details?.purpose || 'No purpose'}</Text>
                    {exp.expense_date ? <Text style={s.txMeta}>Expense date: {exp.expense_date}</Text> : null}
                    {Object.entries(exp.details || {})
                      .filter(([key, value]) => value && !['supervisor_id', 'supervisor_name', 'supervisor_status', 'supervisor_remarks', 'supervisor_reviewed_at', 'branch_location', 'purpose'].includes(key))
                      .slice(0, 4)
                      .map(([key, value]) => (
                        <Text key={key} style={s.txMeta}>{key.replace(/_/g, ' ')}: {String(value)}</Text>
                      ))}
                    <Text style={s.txMeta}>Receipt: {exp.receipt?.name || exp.receipt?.url || exp.receipt?.uri ? 'Attached' : 'Not attached'}</Text>
                    <Text style={s.txMeta}>Submitted {exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN') : '—'}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={s.txAmt}>{'₹'}{(exp.amount || 0).toLocaleString('en-IN')}</Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity disabled={busy} style={[s.badge, { backgroundColor: busy ? '#E7EEEB' : C.mintLight }]} onPress={() => handleSupervisorExpense(exp, 'approved')}>
                        <Text style={[s.badgeText, { color: busy ? C.inkFaint : C.teal700 }]}>{busy ? '...' : 'APPROVE'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity disabled={busy} style={[s.badge, { backgroundColor: busy ? '#E7EEEB' : '#FBE3E1' }]} onPress={() => handleSupervisorExpense(exp, 'rejected')}>
                        <Text style={[s.badgeText, { color: busy ? C.inkFaint : '#B94A40' }]}>{busy ? '...' : 'REJECT'}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
                );
              })}
            </View>
          )}

          {/* ── Recent expenses ── */}
          {expenses.length > 0 && (
            <View style={{ marginTop: 24 }}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>Recent Expenses</Text>
                <TouchableOpacity onPress={() => router.push('/expense-history')}>
                  <Text style={s.viewAll}>View All →</Text>
                </TouchableOpacity>
              </View>
              {expenses.slice(0, 5).map((exp, i) => {
                const st = expenseStatusMap[exp.status] || expenseStatusMap.pending;
                return (
                  <TouchableOpacity key={exp.id || i} style={s.txCard}
                    onPress={() => router.push('/expense-history')} activeOpacity={0.75}>
                    <View style={[s.txIcon, { backgroundColor: st.bg }]}>
                      <Ionicons name={st.icon} size={20} color={st.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.txName}>{exp.category ? exp.category.charAt(0).toUpperCase() + exp.category.slice(1) : 'Expense'}</Text>
                      <Text style={s.txDate}>{exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN') : '—'}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={s.txAmt}>{'₹'}{(exp.amount || 0).toLocaleString('en-IN')}</Text>
                      <View style={[s.badge, { backgroundColor: st.bg }]}>
                        <Text style={[s.badgeText, { color: st.color }]}>{(exp.status || 'pending').toUpperCase()}</Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <View style={{ height: Math.max(insets.bottom + 20, 28) }} />
        </View>
      </Animated.ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: C.bg },
  inlineLoadingCard: {
    marginHorizontal: IS_NARROW_HOME ? 14 : 20,
    marginTop: 12,
    backgroundColor: C.mintLight,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  inlineLoadingText: { color: C.teal700, fontSize: 12, fontWeight: '600' },

  /* Top bar */
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingBottom: 14,
    backgroundColor: C.bg,
  },
  greeting: { fontSize: 12.5, color: C.teal900, marginBottom: 3 },
  userName: { fontSize: 20, fontWeight: '600', color: C.teal900 },
  iconBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
    alignItems: 'center', justifyContent: 'center',
  },
  avatar: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  companyLogoAvatar: {
    width: IS_NARROW_HOME ? 48 : 60, height: 38, borderRadius: 12,
    backgroundColor: C.card, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 6, paddingVertical: 4, borderWidth: 1, borderColor: C.line,
  },
  companyLogoAvatarImage: { width: '100%', height: '100%' },

  scroll: { flex: 1, backgroundColor: C.bg },
  scrollContent: { paddingBottom: IS_NARROW_HOME ? 18 : 8 },

  /* ── Hero ── */
  hero: {
    paddingTop: 24, paddingBottom: 40,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    overflow: 'hidden', position: 'relative',
    shadowColor: C.teal900, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 6,
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  heroLabelRow: { flexDirection: 'row', alignItems: 'center' },
  heroLabel: { fontSize: 12.5, color: 'rgba(255,255,255,0.72)' },
  nextPill: { backgroundColor: 'rgba(255,255,255,0.9)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100 },
  nextPillText: { fontSize: 11.5, fontWeight: '600', color: C.teal900 },
  heroAmountRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 14 },
  heroRupee: { fontSize: 24, color: 'rgba(255,255,255,0.75)', fontWeight: '600', marginRight: 4 },
  heroAmount: { fontSize: 42, fontWeight: '700', color: '#fff', letterSpacing: -0.8, lineHeight: 46 },
  heroOfTotal: { fontSize: 13.5, color: 'rgba(255,255,255,0.65)', marginTop: 6 },
  progressTrack: { height: 8, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 18, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 100, backgroundColor: C.gold },
  progressCaption: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 9 },
  progressAvail: { fontSize: 12, color: C.gold, fontWeight: '600' },
  progressWithdrawn: { fontSize: 12, color: 'rgba(255,255,255,0.65)' },
  heroMascotWrap: { position: 'absolute', right: 22, bottom: 100 },
  heroCta: {
    marginTop: 20, borderRadius: 18, backgroundColor: '#fff',
    elevation: 4,
  },
  heroCtaInner: {
    flexDirection: 'row', alignItems: 'center', padding: 15,
    gap: 12, borderRadius: 18,
  },
  heroCtaTitle: { fontWeight: '700', fontSize: 15, color: C.teal900 },
  heroCtaSub: { fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  boltWrap: {
    width: 34, height: 34, borderRadius: 10, backgroundColor: C.goldLight,
    alignItems: 'center', justifyContent: 'center',
  },

  /* ── Content sheet (rides over hero curve) ── */
  contentSheet: {
    backgroundColor: C.bg,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    marginTop: -18, paddingTop: 14, paddingBottom: 8,
  },

  /* ── Stats ── */
  stats: {
    flexDirection: 'row',
    backgroundColor: C.card, borderColor: C.line, borderWidth: 1,
    borderRadius: 18, paddingVertical: 14, marginTop: 4,
    shadowColor: C.teal900, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.03, shadowRadius: 2,
  },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginBottom: 6 },
  statLabel: { fontSize: 11, color: C.inkFaint },
  statValue: { fontSize: 14.5, fontWeight: '600', color: C.ink },
  statDivider: { width: 1, backgroundColor: C.line, marginVertical: 6 },

  /* ── Section titles ── */
  sectionTitle: { fontSize: 16, fontWeight: '600', color: C.teal900, marginTop: 28, marginBottom: 14 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewAll: { fontSize: 12, fontWeight: '600', color: C.teal700 },

  /* ── Grid of actions ── */
  grid4: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, alignItems: 'center', gap: 9, paddingVertical: 6, minWidth: '18%' },
  actionIcon: {
    width: 40, height: 40, borderRadius: 11,
    backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center',
  },
  actionLabel: { fontSize: 11.5, color: C.inkDim, textAlign: 'center', lineHeight: 14 },

  /* ── Vehicle card ── */
  vehicleCard: { backgroundColor: 'transparent' },
  vehicleCaption: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, paddingHorizontal: 6 },
  captionDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.mint },
  vehicleCaptionText: { fontSize: 12, color: C.inkDim, flex: 1 },
  vehicleCtaRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10, paddingHorizontal: 2 },
  vehicleCtaBtn: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 100 },
  vehicleCtaText: { color: '#fff', fontWeight: '700', fontSize: 12.5 },

  /* ── Banner slider ── */
  bannerSlider: { marginTop: 26 },
  bannerSlide: {
    borderRadius: 20, padding: 20, minHeight: 130,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  bannerCopy: { flex: 1, paddingRight: 8 },
  bannerTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  bannerSub: { color: 'rgba(255,255,255,0.85)', fontSize: 11.5, marginTop: 6 },
  bannerCta: { marginTop: 12, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 100, alignSelf: 'flex-start' },
  bannerCtaText: { color: C.teal900, fontWeight: '700', fontSize: 11.5 },
  bannerArt: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center' },
  bannerEmoji: { fontSize: 44 },
  bannerDots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 },
  bannerDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.line },

  /* ── Tax card ── */
  taxCard: { backgroundColor: 'transparent' },
  taxCta: { paddingVertical: 13, borderRadius: 14, alignItems: 'center' },
  taxCtaText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

  /* ── Chase card ── */
  chaseCard: { backgroundColor: 'transparent' },

  /* ── Empty state cards ── */
  emptyCard: {
    backgroundColor: C.card, borderColor: C.line, borderWidth: 1,
    borderRadius: 18, paddingVertical: 30, paddingHorizontal: 24, alignItems: 'center',
  },
  emptyIcon: {
    width: 56, height: 56, borderRadius: 16, backgroundColor: C.mintLight,
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '600', color: C.ink },
  emptySub: { fontSize: 12.5, color: C.inkFaint, marginTop: 6, textAlign: 'center', lineHeight: 18 },
  emptyCta: { marginTop: 18, paddingHorizontal: 26, paddingVertical: 12, borderRadius: 100 },
  emptyCtaText: { color: '#fff', fontSize: 13.5, fontWeight: '600' },

  /* ── Credit card box (preserved from previous design) ── */
  creditCardBox: { borderRadius: 22, marginTop: 8, paddingVertical: 20, paddingHorizontal: 22, borderWidth: 1, overflow: 'hidden' },
  creditCardSliderItem: { minHeight: 200 },
  creditCardBackgroundImage: { borderRadius: 22 },
  creditCardArtworkContent: { flex: 1, justifyContent: 'space-between' },
  creditCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  creditCardLabel: { fontSize: 13, fontWeight: '700', letterSpacing: 0.4 },
  creditCardBank: { fontSize: 11, fontWeight: '600', marginTop: 2, letterSpacing: 0.4 },
  creditCardNumber: { color: '#fff', fontSize: 18, letterSpacing: 3, marginTop: 22 },
  creditCardDetailsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  creditCardDetailTitle: { color: 'rgba(255,255,255,0.7)', fontSize: 9, letterSpacing: 0.6, textTransform: 'uppercase' },
  creditCardDetailText: { color: '#fff', fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  creditCardButton: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 100 },
  creditCardButtonText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },

  bankPatternLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 22, overflow: 'hidden' },
  bankWaveLine: { position: 'absolute', left: 0, right: 0, height: 8, borderTopWidth: 2, borderRadius: 100 },
  bankDiagonalLine: { position: 'absolute', top: -40, width: 6, height: 220, transform: [{ rotate: '20deg' }] },
  bankGridLine: { position: 'absolute', width: 28, height: 28, borderRightWidth: 1, borderBottomWidth: 1 },
  bankDot: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  bankRing: { position: 'absolute', width: 60, height: 60, borderRadius: 30, borderWidth: 2 },

  /* ── Voucher card ── */
  voucherCard: { backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 16 },
  voucherIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  voucherTitle: { fontSize: 14, fontWeight: '600', color: C.ink },
  voucherSub: { fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  voucherAmt: { fontSize: 15, fontWeight: '700', color: C.teal900 },
  voucherFooter: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  voucherFooterText: { fontSize: 11.5, color: C.inkFaint },

  /* ── Tx card (supervisor/recent) ── */
  txCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line,
    padding: 12, marginTop: 10,
  },
  txIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  txName: { fontSize: 13, fontWeight: '600', color: C.ink },
  txDate: { fontSize: 11, color: C.inkFaint, marginTop: 2 },
  txMeta: { fontSize: 10.5, color: C.inkFaint, marginTop: 2 },
  txAmt: { fontSize: 13.5, fontWeight: '700', color: C.ink },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 100, marginTop: 4 },
  badgeText: { fontSize: 10, fontWeight: '700' },
});