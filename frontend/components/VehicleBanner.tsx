import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  Line,
  Path,
  Rect,
} from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import PopButton from './PopButton';
import { useDashboardAnimationsActive } from '../lib/screenAnimations';
import { cycleAt, lerp, pingPong, svgT, useAnimationClock } from '../lib/svgClock';
import { FONT } from '../lib/fonts';

// Same colours as the dashboard: black / grey text, emerald green buttons
const C = {
  card: '#FFFFFF',
  teal900: '#101C17', // title text (the dashboard's black)
  teal700: '#046A4D', // emerald (buttons, outline)
  mint: '#00B97B',    // light emerald
  mintLight: '#F1F7F4',
  ink: '#101C17',
  inkDim: '#566A5F',
  inkFaint: '#8FA39A',
  line: '#E5ECE8',
};


export default function VehicleBanner({ onAdd, onOpen, vehicleCount = 0, label }: {
  onAdd?: () => void;          // "Add vehicle"
  onOpen?: () => void;         // "My vehicles" (shown once at least one vehicle is saved)
  vehicleCount?: number;
  label?: string;
}) {
  // Rendered from a frame clock (see lib/svgClock.ts) so it draws correctly on Android/iOS.
  const active = useDashboardAnimationsActive();
  const ms = useAnimationClock(active);
  const road = cycleAt(ms, 380);   // road dashes scroll
  const bob = pingPong(ms, 320);   // car bounce
  const wheel = cycleAt(ms, 260);  // wheel spin

  const roadX = lerp(road, [0, 1], [0, -40]);
  const carY = lerp(bob, [0, 1], [0, -2.4]);
  // wheels sit inside a horizontally-flipped <G>, so the visual rotation direction inverts.
  // spin 0 → -360 in local space so the wheel visually rolls forward (CW) with the car's motion.
  const wheelDeg = lerp(wheel, [0, 1], [0, -360]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.sectionTitle}>Your ride, tracked automatically</Text>
      <View style={styles.card}>
        <Svg width="100%" height={150} viewBox="0 0 320 150">
          <Defs>
            <ClipPath id="vehicleClip">
              <Rect x="0" y="0" width="320" height="150" />
            </ClipPath>
          </Defs>
          <G clipPath="url(#vehicleClip)">
            {/* road lines scrolling */}
            <G transform={svgT({ x: roadX })}>
              <G>
                {[4, 44, 84, 124, 164, 204, 244, 284, 324, 364].map((x1) => (
                  <Line
                    key={x1}
                    x1={x1}
                    y1={128}
                    x2={x1 + 16}
                    y2={128}
                    stroke={C.line}
                    strokeWidth={3}
                    fill="none"
                  />
                ))}
              </G>
            </G>

            {/* car bounces */}
            <G transform={svgT({ y: carY })}>
              {/* shadow (symmetric — no need to flip) */}
              <Ellipse cx={160} cy={130} rx={92} ry={6} fill={C.inkFaint} opacity={0.2} />
              {/*
                Horizontally flip everything inside so the car faces right
                (direction of travel matches the leftward-scrolling road).
                matrix(-1 0 0 1 320 0) mirrors around x=160 inside the 320-wide viewBox.
              */}
              <G transform="matrix(-1 0 0 1 320 0)">

              {/* rear spoiler (sits above rear body) */}
              <Path d="M226 78 L246 76 L246 82 L228 84 Z" fill="#111318" />

              {/* main body — deep blue sedan */}
              <Path
                d="M60 122 C58 110 66 100 78 97 L102 96
                   L124 80 C130 76 138 74 148 74
                   L198 74 C210 74 220 78 226 86
                   L236 100 L250 102
                   C258 105 262 111 262 118 L262 122 Z"
                fill="#2A46C4"
              />

              {/* black hood section */}
              <Path
                d="M102 96 L124 80 C130 76 138 74 148 74 L156 74 L156 96 Z"
                fill="#141519"
              />

              {/* windshield (dark tinted) */}
              <Path
                d="M128 82 L154 78 L154 96 L132 96 Z"
                fill="#0E1626"
              />
              {/* rear window (dark tinted) */}
              <Path
                d="M160 78 L198 78 C207 78 214 81 219 87 L226 96 L160 96 Z"
                fill="#0E1626"
              />
              {/* B-pillar between windows */}
              <Line x1={157} y1={78} x2={157} y2={96} stroke="#2A46C4" strokeWidth={3} />
              {/* subtle mullion in rear window */}
              <Line x1={188} y1={78} x2={190} y2={96} stroke="#141519" strokeWidth={1} opacity={0.6} />

              {/* window shine highlight */}
              <Path d="M132 82 L150 79 L152 84 L134 88 Z" fill="#3A6DE0" opacity={0.35} />

              {/* body character line */}
              <Line x1={100} y1={108} x2={244} y2={108} stroke="#1B2F8F" strokeWidth={1.4} />

              {/* black rocker / side skirt below doors */}
              <Path
                d="M78 116 L244 116 C252 116 258 118 260 121 L260 122 L64 122 L64 121 C64 118 70 116 78 116 Z"
                fill="#111318"
              />

              {/* front bumper black insert */}
              <Path
                d="M62 118 L92 118 L92 122 L62 122 Z"
                fill="#141519"
              />
              {/* front bumper accent air-dam */}
              <Rect x={70} y={114} width={22} height={3} rx={1} fill="#141519" />

              {/* headlight — angular projector */}
              <Path d="M62 108 L82 106 L82 112 L64 114 Z" fill="#EAF6FF" />
              <Circle cx={72} cy={109} r={1.5} fill="#B7DDF5" />
              <Circle cx={77} cy={110} r={1.2} fill="#B7DDF5" />

              {/* side mirror */}
              <Path d="M122 82 L118 79 L114 82 L120 85 Z" fill="#141519" />

              {/* door handles */}
              <Rect x={148} y={104} width={9} height={2} rx={1} fill="#0F1A3E" />
              <Rect x={198} y={104} width={9} height={2} rx={1} fill="#0F1A3E" />

              {/* rear taillight */}
              <Rect x={248} y={104} width={11} height={4.5} rx={1.5} fill="#C62B3A" />
              <Rect x={250} y={110} width={9} height={2} rx={1} fill="#7A1B14" />

              {/* wheel arches (black semi-circles behind wheels for lifted look) */}
              <Path d="M85 118 A17 17 0 0 1 119 118 Z" fill="#111318" />
              <Path d="M205 118 A17 17 0 0 1 239 118 Z" fill="#111318" />

              {/* left wheel */}
              <G transform={svgT({ rotation: wheelDeg, originX: 102, originY: 120 })}>
                <Circle cx={102} cy={120} r={13.5} fill="#141519" />
                <Circle cx={102} cy={120} r={11} fill="#2B2F33" />
                <Circle cx={102} cy={120} r={9} fill="#C8CDD4" />
                <Circle cx={102} cy={120} r={3.6} fill="#4A4E52" />
                <G stroke="#4A4E52" strokeWidth={2} strokeLinecap="round">
                  {/* five spokes */}
                  <Line x1={102} y1={112} x2={102} y2={128} />
                  <Line x1={94.4} y1={116.4} x2={109.6} y2={123.6} />
                  <Line x1={94.4} y1={123.6} x2={109.6} y2={116.4} />
                  <Line x1={97.5} y1={112.6} x2={106.5} y2={127.4} />
                  <Line x1={106.5} y1={112.6} x2={97.5} y2={127.4} />
                </G>
              </G>

              {/* right wheel */}
              <G transform={svgT({ rotation: wheelDeg, originX: 222, originY: 120 })}>
                <Circle cx={222} cy={120} r={13.5} fill="#141519" />
                <Circle cx={222} cy={120} r={11} fill="#2B2F33" />
                <Circle cx={222} cy={120} r={9} fill="#C8CDD4" />
                <Circle cx={222} cy={120} r={3.6} fill="#4A4E52" />
                <G stroke="#4A4E52" strokeWidth={2} strokeLinecap="round">
                  <Line x1={222} y1={112} x2={222} y2={128} />
                  <Line x1={214.4} y1={116.4} x2={229.6} y2={123.6} />
                  <Line x1={214.4} y1={123.6} x2={229.6} y2={116.4} />
                  <Line x1={217.5} y1={112.6} x2={226.5} y2={127.4} />
                  <Line x1={226.5} y1={112.6} x2={217.5} y2={127.4} />
                </G>
              </G>
              </G>{/* /flip */}
            </G>
          </G>
        </Svg>

        <View style={styles.captionRow}>
          <View style={styles.captionDot} />
          <Text style={styles.captionText}>Your vehicle's RC, insurance & PUC — all in one place</Text>
        </View>

        <View style={styles.ctaRow}>
          {/* pops on hover (desktop), presses down on tap */}
          {vehicleCount > 0 ? (
            <PopButton onPress={() => (onOpen || onAdd)?.()} radius={100} accessibilityLabel="My vehicles" shadowColor={C.teal700}>
              <View style={styles.ctaOutline}>
                <Text style={styles.ctaOutlineText}>{vehicleCount > 1 ? `My vehicles (${vehicleCount})` : 'My vehicle'}</Text>
              </View>
            </PopButton>
          ) : null}
          <PopButton onPress={() => onAdd?.()} radius={100} accessibilityLabel={label || 'Add vehicle'} shadowColor={C.teal700}>
            <View style={{ borderRadius: 100, overflow: 'hidden' }}>
              <LinearGradient
                colors={[C.mint, C.teal700]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.ctaGrad}
              >
                <Text style={styles.ctaText}>{label || '+ Add vehicle'}</Text>
              </LinearGradient>
            </View>
          </PopButton>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 22,
    paddingHorizontal: 4,
  },
  sectionTitle: { fontFamily: FONT.bold,
    fontSize: 16,
    fontWeight: 'normal',
    color: C.teal900,
    marginBottom: 12,
    marginLeft: -4, // line up with the other dashboard section titles
  },
  card: {
    backgroundColor: 'transparent',
    paddingVertical: 4,
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 6,
  },
  captionDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.mint,
  },
  captionText: { fontFamily: FONT.regular,
    fontSize: 12,
    color: C.inkDim,
    flex: 1,
  },
  ctaRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    paddingHorizontal: 2,
  },
  ctaBtn: {
    borderRadius: 100,
    overflow: 'hidden',
    shadowColor: C.teal700,
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  ctaGrad: {
    paddingVertical: 9,
    paddingHorizontal: 20,
    borderRadius: 100,
  },
  ctaOutline: {
    borderRadius: 100, borderWidth: 1.5, borderColor: C.teal700, backgroundColor: '#fff',
    paddingVertical: 8, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center',
  },
  ctaOutlineText: { fontFamily: FONT.bold, color: C.ink, fontSize: 13, fontWeight: 'normal' },
  ctaText: { fontFamily: FONT.bold,
    color: '#fff',
    fontSize: 12.5,
    fontWeight: 'normal',
  },
});
