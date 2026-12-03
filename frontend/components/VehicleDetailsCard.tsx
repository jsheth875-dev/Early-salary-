import React, { useEffect, useRef, useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import PopButton from './PopButton';
import Svg, { Circle, Defs, Ellipse, LinearGradient as SvgLinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { FONT } from '../lib/fonts';

/**
 * Saved-vehicle banner cards, shown inside My Vehicle. One vehicle: one card. Several: a slider of
 * cards with dots. Each card shows the main details (maker + model, number plate, owner / fuel /
 * colour, RC / Insurance / PUC / Last service). A car and a bike each get their own look.
 */
export type SavedVehicle = {
  regNo: string;
  model?: string;
  colour?: string;
  owner?: string;
  fuel?: string;
  rcStatus?: string;
  insuranceDate?: string;
  insuranceStatus?: 'Valid' | 'Expired' | string;
  pucDate?: string;
  pucStatus?: 'Valid' | 'Expired' | string;
  maker?: string;
  modelName?: string;
  bodyType?: string;
  vehicleClass?: string; // e.g. "M-Cycle/Scooter(2WN)" or "Motor Car(LMV)"
  lastService?: string;
};

/** Two-wheeler (bike / scooter) or car, from what the RC says. */
export const isBike = (v: SavedVehicle) =>
  /(2\s*W|TWO[\s-]*WHEEL|MOTOR\s*CYCLE|M[\s-]*CYCLE|SCOOTER|SCOOTY|MOPED|\bBIKE\b)/i
    .test(`${v.vehicleClass || ''} ${v.bodyType || ''} ${v.model || ''} ${v.modelName || ''}`);

type Theme = { accent: string; light: string; line: string; grad: [string, string]; label: string };
const CAR_THEME: Theme = { accent: '#003D2B', light: '#E6EEFB', line: '#E5ECE8', grad: ['#3B7BE8', '#003D2B'], label: 'Car' };
const BIKE_THEME: Theme = { accent: '#8A4F1F', light: '#FDEBDD', line: '#F5DCCB', grad: ['#B87333', '#8A4F1F'], label: 'Bike' };
export const themeFor = (v: SavedVehicle) => (isBike(v) ? BIKE_THEME : CAR_THEME);

export const VEHICLE_STORAGE_KEY = 'my_vehicle_data'; // same keys as app/my-vehicle.tsx
export const VEHICLE_LIST_KEY = 'my_vehicles_list';

const BLUE = '#003D2B';
const RED = '#B4232F';

const normalizeReg = (v: string) => (v || '').trim().toUpperCase().replace(/\s+/g, '');
const formatReg = (regNo: string) => {
  const m = normalizeReg(regNo).match(/^([A-Z]{2})([0-9]{1,2})([A-Z]{1,3})([0-9]{4})$/);
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : regNo;
};
const titleCase = (v?: string) => (v || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
const prettyFuel = (v?: string) => titleCase((v || '').replace(/\s*\/\s*/g, ' + '));
const fmtLong = (v?: string) => {
  const t = (v || '').trim();
  if (!t) return '—';
  const d = new Date(t.replace(/-/g, ' '));
  if (!Number.isNaN(d.getTime())) return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return t.replace(/-/g, ' ');
};

function CarArt({ width = 150 }: { width?: number }) {
  // Our own simple car drawing (no brand marks), same as on My Vehicle.
  const h = width * 0.55;
  return (
    <Svg width={width} height={h} viewBox="0 0 200 110">
      <Defs>
        <SvgLinearGradient id="dashCarBody" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#3B7BE8" />
          <Stop offset="1" stopColor={BLUE} />
        </SvgLinearGradient>
      </Defs>
      <Ellipse cx={100} cy={98} rx={88} ry={7} fill={BLUE} opacity={0.12} />
      <Path d="M18 74 Q20 58 40 54 L62 34 Q70 27 84 27 L132 27 Q146 27 156 36 L172 52 Q190 56 190 72 L190 82 Q190 88 184 88 L24 88 Q16 88 18 80 Z" fill="url(#dashCarBody)" />
      <Path d="M70 36 Q74 32 84 32 L106 32 L106 52 L58 52 Z" fill="#D6EEE3" opacity={0.92} />
      <Path d="M112 32 L132 32 Q142 32 150 40 L160 52 L112 52 Z" fill="#D6EEE3" opacity={0.92} />
      <Rect x={22} y={66} width={16} height={6} rx={3} fill="#D4AF77" />
      <Rect x={174} y={64} width={12} height={6} rx={3} fill="#F26B5B" />
      <Circle cx={56} cy={88} r={15} fill="#1E2A33" />
      <Circle cx={56} cy={88} r={7} fill="#C9D3DC" />
      <Circle cx={150} cy={88} r={15} fill="#1E2A33" />
      <Circle cx={150} cy={88} r={7} fill="#C9D3DC" />
    </Svg>
  );
}

function BikeArt({ width = 150 }: { width?: number }) {
  // Our own simple motorbike drawing (no brand marks).
  const h = width * 0.55;
  return (
    <Svg width={width} height={h} viewBox="0 0 200 110">
      <Defs>
        <SvgLinearGradient id="bikeBody" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FB923C" />
          <Stop offset="1" stopColor="#8A4F1F" />
        </SvgLinearGradient>
      </Defs>
      <Ellipse cx={100} cy={100} rx={86} ry={6} fill="#8A4F1F" opacity={0.12} />
      {/* wheels */}
      <Circle cx={46} cy={78} r={22} fill="#1E2A33" />
      <Circle cx={46} cy={78} r={12} fill="#C9D3DC" />
      <Circle cx={46} cy={78} r={4} fill="#1E2A33" />
      <Circle cx={156} cy={78} r={22} fill="#1E2A33" />
      <Circle cx={156} cy={78} r={12} fill="#C9D3DC" />
      <Circle cx={156} cy={78} r={4} fill="#1E2A33" />
      {/* frame + engine */}
      <Path d="M46 78 L84 74 L112 76 L156 78" stroke="#37464A" strokeWidth={5} fill="none" strokeLinecap="round" />
      <Rect x={84} y={62} width={32} height={20} rx={6} fill="#4B5A60" />
      {/* tank and seat */}
      <Path d="M70 50 Q78 36 104 38 L122 42 Q128 52 118 58 L80 60 Q68 60 70 50 Z" fill="url(#bikeBody)" />
      <Path d="M56 52 Q60 46 72 46 L80 46 L78 56 L58 58 Q52 58 56 52 Z" fill="#1E2A33" />
      {/* fork, handle, light */}
      <Path d="M156 78 L136 36" stroke="#37464A" strokeWidth={5} strokeLinecap="round" />
      <Path d="M126 32 L146 30" stroke="#1E2A33" strokeWidth={5} strokeLinecap="round" />
      <Circle cx={146} cy={44} r={6} fill="#D4AF77" />
      {/* rear mudguard + tail light */}
      <Path d="M24 70 Q30 52 52 54" stroke="url(#bikeBody)" strokeWidth={6} fill="none" strokeLinecap="round" />
      <Rect x={22} y={58} width={8} height={5} rx={2.5} fill="#F26B5B" />
    </Svg>
  );
}

export default function VehicleCardsSection({ vehicles, width, onOpen, onAdd, selectedIndex = 0, onIndexChange, hint }: {
  vehicles: SavedVehicle[]; width: number; onOpen?: (v: SavedVehicle) => void; onAdd?: () => void;
  selectedIndex?: number; onIndexChange?: (i: number, v: SavedVehicle) => void; hint?: string;
}) {
  const [index, setIndex] = useState(selectedIndex);
  const scrollRef = useRef<ScrollView>(null);
  const gap = 12;
  const many = vehicles.length > 1;
  // show the selected vehicle (e.g. opened for one vehicle, or a vehicle was just added)
  useEffect(() => {
    if (!many) return;
    const i = Math.max(0, Math.min(vehicles.length - 1, selectedIndex));
    setIndex(i);
    const t = setTimeout(() => scrollRef.current?.scrollTo({ x: i * (width + gap), animated: false }), 0);
    return () => clearTimeout(t);
  }, [selectedIndex, many, vehicles.length, width]);
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.max(0, Math.min(vehicles.length - 1, Math.round(e.nativeEvent.contentOffset.x / (width + gap))));
    if (i !== index) {
      setIndex(i);
      onIndexChange?.(i, vehicles[i]);
    }
  };
  const bikes = vehicles.filter(isBike).length;
  const title = !many
    ? (vehicles[0] && isBike(vehicles[0]) ? 'My bike' : 'My car')
    : `My vehicles (${vehicles.length})${bikes && bikes < vehicles.length ? ` · ${vehicles.length - bikes} car, ${bikes} bike` : ''}`;
  return (
    <View style={s.wrap}>
      <Text style={s.sectionTitle}>{title}</Text>
      {many ? (
        <>
          <ScrollView
            ref={scrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={width + gap}
            snapToAlignment="start"
            disableIntervalMomentum
            onMomentumScrollEnd={onEnd}
            onScrollEndDrag={onEnd}
            scrollEventThrottle={32}
          >
            {vehicles.map((v, i) => (
              <View key={v.regNo} style={{ width, marginRight: i < vehicles.length - 1 ? gap : 0 }}>
                <VehicleDetailsCard vehicle={v} width={width} onPress={onOpen ? () => onOpen(v) : undefined} onAdd={onAdd} hint={hint} />
              </View>
            ))}
          </ScrollView>
          <View style={s.dots}>
            {vehicles.map((v, i) => (
              <View key={v.regNo} style={[s.dot, i === index && [s.dotOn, { backgroundColor: themeFor(v).accent }]]} />
            ))}
          </View>
        </>
      ) : vehicles[0] ? (
        <VehicleDetailsCard vehicle={vehicles[0]} width={width} onPress={onOpen ? () => onOpen(vehicles[0]) : undefined} onAdd={onAdd} hint={hint} />
      ) : null}
    </View>
  );
}

export function VehicleDetailsCard({ vehicle, width, onPress, onAdd, hint }: { vehicle: SavedVehicle; width: number; onPress?: () => void; onAdd?: () => void; hint?: string }) {
  const narrow = width < 380;
  const th = themeFor(vehicle);
  const bike = isBike(vehicle);
  const BLUE = th.accent; // colour of this card (blue for a car, orange for a bike)
  const maker = (vehicle.maker || '').toUpperCase();
  const modelName = (vehicle.modelName || vehicle.model || '').toUpperCase();
  const rcActive = /active/i.test(vehicle.rcStatus || 'Active');
  const insValid = vehicle.insuranceStatus !== 'Expired';
  const pucValid = vehicle.pucStatus !== 'Expired';

  return (
    <View style={{ paddingVertical: 4 }}>
     <View style={[s.card, narrow && { padding: 14 }, { shadowColor: th.accent }]}>
      <View style={[s.typeTag, { backgroundColor: th.light }]}>
        <Ionicons name={bike ? 'bicycle' : 'car-sport'} size={13} color={th.accent} />
        <Text style={[s.typeTagText, { color: th.accent }]}>{th.label}</Text>
      </View>
      {/* tapping the details opens My Vehicle with everything about this vehicle */}
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityLabel={`${th.label} ${formatReg(vehicle.regNo)}`}
        style={({ pressed }) => [pressed && onPress ? { opacity: 0.94 } : null]}
      >
        <View style={s.topRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={s.makerRow}>
              <View style={[s.makerBadge, { backgroundColor: th.light }]}><Text style={[s.makerBadgeText, { color: th.accent }]}>{(maker || modelName || 'V').charAt(0)}</Text></View>
              <View style={s.makerDivider} />
              <View style={{ flex: 1, minWidth: 0 }}>
                {maker ? <Text style={s.maker} numberOfLines={1}>{maker}</Text> : null}
                <Text style={[s.model, { color: th.accent }, narrow && { fontFamily: FONT.regular, fontSize: 18 }]} numberOfLines={2}>{modelName || 'MY VEHICLE'}</Text>
              </View>
            </View>
            <View style={s.plate}>
              <Text style={[s.plateText, narrow && { fontFamily: FONT.regular, fontSize: 19 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {formatReg(vehicle.regNo)}
              </Text>
            </View>
          </View>
          <View style={s.carWrap}>
            {bike
              ? <BikeArt width={narrow ? Math.round(width * 0.36) : Math.min(170, Math.round(width * 0.34))} />
              : <CarArt width={narrow ? Math.round(width * 0.36) : Math.min(170, Math.round(width * 0.34))} />}
          </View>
        </View>

        <View style={s.infoRow}>
          {[
            { icon: 'person-outline', label: 'Owner', value: titleCase(vehicle.owner) },
            { icon: 'speedometer-outline', label: 'Fuel', value: prettyFuel(vehicle.fuel) },
            { icon: 'color-palette-outline', label: 'Colour', value: titleCase(vehicle.colour) },
          ].map((it, i) => (
            <View key={it.label} style={[s.infoItem, narrow && s.infoItemNarrow, i > 0 && !narrow && s.infoDivider]}>
              <Ionicons name={it.icon as any} size={narrow ? 20 : 24} color={BLUE} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.infoLabel}>{it.label}</Text>
                <Text style={[s.infoValue, narrow && { fontFamily: FONT.regular, fontSize: 13.5 }]} numberOfLines={2}>{it.value || '—'}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={s.tiles}>
          <View style={[s.tile, narrow && s.tileNarrow]}>
            <Ionicons name="document-text-outline" size={22} color={BLUE} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.tileLabel}>RC Status</Text>
              <View style={[s.pill, { backgroundColor: rcActive ? '#1FA34A' : RED }]}>
                <Text style={s.pillText}>{titleCase(vehicle.rcStatus || 'Active')}</Text>
              </View>
            </View>
          </View>
          <View style={[s.tile, narrow && s.tileNarrow]}>
            <Ionicons name="shield-checkmark-outline" size={22} color={insValid ? BLUE : RED} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.tileLabel}>Insurance</Text>
              <Text style={[s.tileValue, !insValid && { color: RED }]} numberOfLines={2}>
                {insValid ? `Till ${fmtLong(vehicle.insuranceDate)}` : `Expired ${fmtLong(vehicle.insuranceDate)}`}
              </Text>
            </View>
          </View>
          <View style={[s.tile, narrow && s.tileNarrow]}>
            <Ionicons name="calendar-outline" size={22} color={pucValid ? BLUE : RED} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.tileLabel}>PUC</Text>
              <Text style={[s.tileValue, !pucValid && { color: RED }]} numberOfLines={2}>
                {pucValid ? `Till ${fmtLong(vehicle.pucDate)}` : `Expired ${fmtLong(vehicle.pucDate)}`}
              </Text>
            </View>
          </View>
          <View style={[s.tile, narrow && s.tileNarrow]}>
            <Ionicons name="construct-outline" size={22} color={BLUE} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.tileLabel}>Last Service</Text>
              <Text style={s.tileValueBig} numberOfLines={1}>{vehicle.lastService || 'Add date'}</Text>
            </View>
          </View>
        </View>
      </Pressable>

      {/* optional hint / "Add vehicle" (left out when there is nothing to show) */}
      {(hint ?? (onPress ? 'x' : '')) || onAdd ? (
      <View style={s.footer}>
        <Text style={s.footerHint} numberOfLines={1}>{hint ?? (onPress ? 'Tap the card for all details' : '')}</Text>
        {onAdd ? (
          <PopButton onPress={onAdd} radius={100} accessibilityLabel="Add vehicle" shadowColor={th.accent}>
            <View style={{ borderRadius: 100, overflow: 'hidden' }}>
              <LinearGradient colors={th.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.addBtn}>
                <Ionicons name="add" size={16} color="#fff" />
                <Text style={s.addText}>Add vehicle</Text>
              </LinearGradient>
            </View>
          </PopButton>
        ) : null}
      </View>
      ) : null}
     </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 22, paddingHorizontal: 4 },
  sectionTitle: { fontFamily: FONT.bold, fontSize: 16, fontWeight: 'normal', color: '#003D2B', marginBottom: 12 },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 24, padding: 18, borderWidth: 1, borderColor: '#E5ECE8',
    shadowColor: BLUE, shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  makerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  makerBadge: { width: 36, height: 36, borderRadius: 11, backgroundColor: '#E6EEFB', alignItems: 'center', justifyContent: 'center' },
  makerBadgeText: { fontFamily: FONT.headBold, color: BLUE, fontWeight: 'normal', fontSize: 18 },
  makerDivider: { width: 1.5, height: 34, backgroundColor: '#2A3440', opacity: 0.6 },
  maker: { fontFamily: FONT.bold, color: '#3A4652', fontWeight: 'normal', fontSize: 11.5, letterSpacing: 0.3 },
  model: { fontFamily: FONT.headBold, color: BLUE, fontWeight: 'normal', fontSize: 21, letterSpacing: 0.2 },
  plate: {
    alignSelf: 'flex-start', maxWidth: '100%', marginTop: 12, backgroundColor: '#FFD84D', borderRadius: 12, borderWidth: 2, borderColor: '#E7B21C',
    paddingHorizontal: 14, paddingVertical: 7,
  },
  plateText: { fontFamily: FONT.headBold, color: '#111', fontWeight: 'normal', fontSize: 22, letterSpacing: 1.4 },
  carWrap: { alignItems: 'flex-end' },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 16, rowGap: 10 },
  infoItem: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 },
  infoItemNarrow: { flex: 0, flexBasis: '100%', paddingHorizontal: 2 },
  infoDivider: { borderLeftWidth: 1, borderLeftColor: '#E5ECE8' },
  infoLabel: { fontFamily: FONT.regular, color: '#5B6873', fontSize: 12 },
  infoValue: { fontFamily: FONT.extrabold, color: '#111A22', fontWeight: 'normal', fontSize: 15 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  tile: {
    flexGrow: 1, flexBasis: 140, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10,
    backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#E5ECE8',
  },
  tileNarrow: { flexBasis: '46%' },
  tileLabel: { fontFamily: FONT.bold, color: '#1E2A33', fontWeight: 'normal', fontSize: 12.5 },
  tileValue: { fontFamily: FONT.regular, color: '#2B3640', fontSize: 12, marginTop: 2 },
  tileValueBig: { fontFamily: FONT.extrabold, color: '#111A22', fontWeight: 'normal', fontSize: 13, marginTop: 2 },
  pill: { alignSelf: 'flex-start', marginTop: 3, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  pillText: { fontFamily: FONT.extrabold, color: '#fff', fontWeight: 'normal', fontSize: 12 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 14 },
  footerHint: { fontFamily: FONT.regular, flex: 1, color: '#5B6873', fontSize: 12 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 9, paddingHorizontal: 18, borderRadius: 100 },
  addText: { fontFamily: FONT.bold, color: '#fff', fontSize: 12.5, fontWeight: 'normal' },
  typeTag: { position: 'absolute', top: 10, right: 12, zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  typeTagText: { fontFamily: FONT.extrabold, fontSize: 11, fontWeight: 'normal' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#C9D6E8' },
  dotOn: { width: 18, backgroundColor: BLUE },
});