/**
 * "Your Financial Universe." launch splash (V2), ported from the Claude prototype's galaxy intro
 * and recoloured emerald green. No invitation code or login changes: this is only the intro.
 *
 *  - obsidian sky, two drifting emerald auroras, two twinkling star layers
 *  - a glowing emerald sphere with "you" at the centre and a breathing halo
 *  - three tilted orbits carrying Salary, Insurance, Savings, Cards, Expenses and Goals
 *  - starts with the Advance Money logo (about 1.3 s), then the universe keeps turning until the person
 *    taps ("Tap to continue"); it then ends with a soft emerald flash
 *  - shown once per app launch; "Reduce motion" shows a still frame for 0.9 s instead
 *
 * Mounted on top of everything in app/_layout.tsx. It never blocks sign-in or any route logic:
 * it is an overlay that removes itself.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';
import { useReducedMotion } from '../lib/reducedMotion';
import { EM } from '../lib/emerald';
import { FONT } from '../lib/fonts';

let shownThisLaunch = false;
const native = Platform.OS !== 'web';
const LOGO_MS = 1300;
const AUTO_MS = 3200; // universe time before the app opens by itself
const WEB_LOGO_MS = 700; // website: logo only, then the app
const LOGO = require('../assets/images/icon.png');

type IconName = React.ComponentProps<typeof Ionicons>['name'];
type OrbitNode = { label: string; icon: IconName; color: string; start: number };
type Orbit = { r: number; tilt: number; period: number; dir: 1 | -1; nodes: OrbitNode[] };

const ORBITS: Orbit[] = [
  { r: 0.34, tilt: -22, period: 11000, dir: 1, nodes: [{ label: 'Salary', icon: 'cash-outline', color: EM[300], start: 300 }, { label: 'Insurance', icon: 'shield-checkmark-outline', color: '#56C7EE', start: 95 }] },
  { r: 0.40, tilt: 14, period: 14000, dir: -1, nodes: [{ label: 'Savings', icon: 'trending-up-outline', color: '#D4AF77', start: 60 }, { label: 'Cards', icon: 'card-outline', color: '#B48CF2', start: 240 }] },
  { r: 0.37, tilt: -36, period: 12500, dir: 1, nodes: [{ label: 'Expenses', icon: 'receipt-outline', color: '#7FA6FF', start: 180 }, { label: 'Goals', icon: 'flag-outline', color: '#F28CC0', start: 0 }] },
];

function seededStars(count: number, seed: number, w: number, h: number) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  return Array.from({ length: count }, () => ({ x: rnd() * w, y: rnd() * h, r: 0.4 + rnd() * 1.1, o: 0.35 + rnd() * 0.6 }));
}

export default function UniverseSplash() {
  const [visible, setVisible] = useState(!shownThisLaunch);
  const reduced = useReducedMotion();
  const { width: W, height: H } = useWindowDimensions();
  const S = Math.min(W, 440);
  const cx = W / 2;
  const cy = H * 0.4;

  const intro = useRef(new Animated.Value(0)).current;
  const spins = useRef(ORBITS.map(() => new Animated.Value(0))).current;
  const twinkle = useRef(new Animated.Value(0)).current;
  const aurora = useRef(new Animated.Value(0)).current;
  const halo = useRef(new Animated.Value(0)).current;
  const flash = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const logoFade = useRef(new Animated.Value(1)).current;
  const logoIn = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);
  const onLogo = useRef(true);
  const startUniverse = useRef<() => void>(() => undefined);

  const starsA = useMemo(() => seededStars(46, 7, W, H), [W, H]);
  const starsB = useMemo(() => seededStars(34, 91, W, H), [W, H]);

  const finish = () => {
    if (leaving.current) return;
    leaving.current = true;
    Animated.sequence([
      Animated.timing(flash, { toValue: 1, duration: reduced ? 1 : 320, easing: Easing.out(Easing.quad), useNativeDriver: native }),
      Animated.timing(fade, { toValue: 0, duration: reduced ? 220 : 380, easing: Easing.out(Easing.quad), useNativeDriver: native }),
    ]).start(() => setVisible(false));
  };

  useEffect(() => {
    if (!visible) return undefined;
    shownThisLaunch = true;
    let t: ReturnType<typeof setTimeout> | null = null;
    // 1) the Advance Money logo, 2) the universe
    Animated.timing(logoIn, { toValue: 1, duration: reduced ? 1 : 600, easing: Easing.out(Easing.back(1.4)), useNativeDriver: native }).start();
    let started = false;
    startUniverse.current = () => {
      if (started) return;
      started = true;
      // Website: the logo only. The orbit animation runs on the main thread in a browser and would make the
      // first seconds feel slow while the app loads, so the app opens straight after the logo.
      if (!native) { finish(); return; }
      onLogo.current = false;
      if (t) clearTimeout(t);
      Animated.timing(logoFade, { toValue: 0, duration: reduced ? 1 : 380, easing: Easing.out(Easing.quad), useNativeDriver: native }).start();
      // the universe shows for a few seconds (tap to skip), then the app opens by itself, so its
      // animation never keeps running in the background
      if (reduced) { intro.setValue(1); halo.setValue(0.5); t = setTimeout(() => finish(), 900); return; }
      Animated.timing(intro, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
      t = setTimeout(() => finish(), AUTO_MS);
    };
    t = setTimeout(() => startUniverse.current(), reduced ? 900 : native ? LOGO_MS : WEB_LOGO_MS);
    if (reduced || !native) return () => { if (t) clearTimeout(t); };
    const loops = [
      ...ORBITS.map((o, i) => Animated.loop(Animated.timing(spins[i], { toValue: 1, duration: o.period, easing: Easing.linear, useNativeDriver: native }))),
      Animated.loop(Animated.sequence([
        Animated.timing(twinkle, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
        Animated.timing(twinkle, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      ])),
      Animated.loop(Animated.sequence([
        Animated.timing(aurora, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
        Animated.timing(aurora, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      ])),
      Animated.loop(Animated.sequence([
        Animated.timing(halo, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
        Animated.timing(halo, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      ])),
    ];
    loops.forEach((l) => l.start());
    return () => { if (t) clearTimeout(t); loops.forEach((l) => l.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduced]);

  if (!visible) return null;

  const sphere = Math.round(S * 0.27);
  const nodeSize = 38;
  const nodeW = 86; // wide enough for the label under the dot

  const nodeTransforms = (orbit: Orbit, node: OrbitNode, spin: Animated.Value) => {
    const rx = orbit.r * S;
    const ry = rx * 0.36;
    const th = (orbit.tilt * Math.PI) / 180;
    const steps = 24;
    const input: number[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    const sc: number[] = [];
    const op: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const a = (node.start * Math.PI) / 180 + orbit.dir * 2 * Math.PI * t;
      const x = rx * Math.cos(a) * Math.cos(th) - ry * Math.sin(a) * Math.sin(th);
      const y = rx * Math.cos(a) * Math.sin(th) + ry * Math.sin(a) * Math.cos(th);
      const depth = Math.sin(a); // > 0 = in front of the sphere
      input.push(t);
      xs.push(cx + x - nodeW / 2);
      ys.push(cy + y - nodeSize / 2);
      sc.push(0.8 + 0.28 * (depth + 1) / 2);
      op.push(0.55 + 0.45 * (depth + 1) / 2);
    }
    return {
      opacity: Animated.multiply(intro, spin.interpolate({ inputRange: input, outputRange: op })),
      transform: [
        { translateX: spin.interpolate({ inputRange: input, outputRange: xs }) },
        { translateY: spin.interpolate({ inputRange: input, outputRange: ys }) },
        { scale: spin.interpolate({ inputRange: input, outputRange: sc }) },
      ],
    };
  };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: fade }]} accessibilityLabel="Your Financial Universe. Everything revolves around you." accessible>
      <StatusBar style="light" />
      <Pressable style={StyleSheet.absoluteFill} onPress={() => (onLogo.current ? startUniverse.current() : finish())} accessibilityRole="button" accessibilityLabel="Continue">
        {/* auroras */}
        <Animated.View style={[styles.aurora, { width: S * 1.3, height: S * 1.3, left: cx - S * 0.95, top: cy - S * 0.9, transform: [{ translateX: aurora.interpolate({ inputRange: [0, 1], outputRange: [0, S * 0.08] }) }, { scale: aurora.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] }]}>
          <Blob id="a1" color={EM[600]} opacity={0.34} />
        </Animated.View>
        <Animated.View style={[styles.aurora, { width: S * 1.2, height: S * 1.2, left: cx - S * 0.2, top: cy - S * 0.25, transform: [{ translateX: aurora.interpolate({ inputRange: [0, 1], outputRange: [0, -S * 0.1] }) }, { scale: aurora.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1] }) }] }]}>
          <Blob id="a2" color={EM[400]} opacity={0.22} />
        </Animated.View>

        {/* stars */}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: twinkle.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }]} pointerEvents="none">
          <Svg width={W} height={H}>{starsA.map((st, i) => <Circle key={i} cx={st.x} cy={st.y} r={st.r} fill="#E4F4EE" opacity={st.o} />)}</Svg>
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: twinkle.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] }) }]} pointerEvents="none">
          <Svg width={W} height={H}>{starsB.map((st, i) => <Circle key={i} cx={st.x} cy={st.y} r={st.r} fill={EM[200]} opacity={st.o} />)}</Svg>
        </Animated.View>

        {/* orbit rings */}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: intro }]} pointerEvents="none">
          <Svg width={W} height={H}>
            {ORBITS.map((o, i) => (
              <Ellipse key={i} cx={cx} cy={cy} rx={o.r * S} ry={o.r * S * 0.36} stroke={i === 1 ? EM[300] : EM[500]} strokeOpacity={0.55} strokeWidth={1.1} fill="none" transform={`rotate(${o.tilt} ${cx} ${cy})`} />
            ))}
          </Svg>
        </Animated.View>

        {/* halo + sphere */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: cx - sphere, top: cy - sphere, width: sphere * 2, height: sphere * 2, opacity: Animated.multiply(intro, halo.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.85] })), transform: [{ scale: halo.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] }) }] }}>
          <Blob id="halo" color={EM[400]} opacity={0.5} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: cx - sphere / 2, top: cy - sphere / 2, opacity: intro, transform: [{ scale: intro.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }}>
          <Svg width={sphere} height={sphere} viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id="sph" cx="38%" cy="32%" r="70%">
                <Stop offset="0" stopColor={EM[200]} />
                <Stop offset="0.45" stopColor={EM[500]} />
                <Stop offset="1" stopColor={EM[900]} />
              </RadialGradient>
            </Defs>
            <Circle cx="50" cy="50" r="48" fill="url(#sph)" />
            <Ellipse cx="38" cy="28" rx="16" ry="9" fill="#FFFFFF" opacity={0.22} />
            <Circle cx="50" cy="40" r="11" fill="#EAF7F1" opacity={0.95} />
            <Path d="M28 76c2-13 10-19 22-19s20 6 22 19z" fill="#EAF7F1" opacity={0.9} />
          </Svg>
        </Animated.View>

        {/* orbiting nodes */}
        {ORBITS.map((o, oi) => o.nodes.map((n) => (
          <Animated.View key={n.label} pointerEvents="none" style={[styles.node, { width: nodeW }, nodeTransforms(o, n, spins[oi])]}>
            <View style={[styles.nodeDot, { width: nodeSize, height: nodeSize, borderColor: `${n.color}AA` }]}>
              <Ionicons name={n.icon} size={17} color={n.color} />
            </View>
            <Text style={styles.nodeLabel} numberOfLines={1}>{n.label}</Text>
          </Animated.View>
        )))}

        {/* words */}
        <Animated.View pointerEvents="none" style={[styles.words, { top: cy + S * 0.36, opacity: intro, transform: [{ translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
          <Text style={styles.title}>Your Financial Universe.</Text>
          <Text style={styles.tag}>Everything revolves around you.</Text>
          <Text style={styles.sub}>Salary. Spending. Savings. Financial freedom.</Text>
        </Animated.View>

        {/* closing flash */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: cx - 30, top: cy - 30, width: 60, height: 60, borderRadius: 30, backgroundColor: EM[300], opacity: flash.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.7, 0.85] }), transform: [{ scale: flash.interpolate({ inputRange: [0, 1], outputRange: [0.2, Math.max(W, H) / 22] }) }] }} />
        <Text style={styles.skip}>Tap to skip</Text>

        {/* first: the Advance Money logo */}
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.logoWrap, { opacity: logoFade }]}>
          <Animated.Image source={LOGO} style={[styles.logo, { opacity: logoIn, transform: [{ scale: logoIn.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }]} />
          <Animated.View style={{ opacity: logoIn, alignItems: 'center' }}>
            <Text style={styles.logoName}>ADVANCE MONEY</Text>
            <Text style={styles.logoTag}>Your salary, before payday</Text>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

function Blob({ id, color, opacity }: { id: string; color: string; opacity: number }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx="50" cy="50" r="50" fill={`url(#${id})`} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: EM.obsidian, zIndex: 9999, elevation: 9999 },
  logoWrap: { backgroundColor: EM.obsidian, alignItems: 'center', justifyContent: 'center', gap: 18 },
  logo: { width: 104, height: 104, borderRadius: 28 },
  logoName: { fontFamily: FONT.semibold, fontSize: 22, letterSpacing: 1.2, color: '#F5F7F6' },
  logoTag: { fontFamily: FONT.regular, fontSize: 12.5, color: 'rgba(245,247,246,0.6)', marginTop: 6 },
  aurora: { position: 'absolute' },
  node: { position: 'absolute', left: 0, top: 0, alignItems: 'center' },
  nodeDot: { borderRadius: 999, borderWidth: 1, backgroundColor: 'rgba(8,18,14,0.82)', alignItems: 'center', justifyContent: 'center' },
  nodeLabel: { fontFamily: FONT.bold, marginTop: 4, fontSize: 10, fontWeight: 'normal', color: '#E6F3D8', width: '100%', textAlign: 'center' },
  words: { position: 'absolute', left: 24, right: 24, alignItems: 'center' },
  title: { fontFamily: FONT.headBold, fontSize: 27, fontWeight: 'normal', color: '#FFFFFF', textAlign: 'center', letterSpacing: 0.2 },
  tag: { fontFamily: FONT.semibold, fontSize: 15, fontWeight: 'normal', color: EM[200], marginTop: 8, textAlign: 'center' },
  sub: { fontFamily: FONT.regular, fontSize: 12, color: 'rgba(214,240,229,0.7)', marginTop: 6, textAlign: 'center' },
  skip: { fontFamily: FONT.regular, position: 'absolute', bottom: 34, alignSelf: 'center', left: 0, right: 0, textAlign: 'center', fontSize: 11, color: 'rgba(214,240,229,0.45)' },
});
