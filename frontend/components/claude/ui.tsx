/**
 * Claude UI kit (V2): the building blocks every new screen uses, so they share one look.
 * New components only; nothing in components/ is changed.
 */
import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator, Animated, Easing, KeyboardTypeOptions, Platform, RefreshControl, ScrollView,
  StyleProp, StyleSheet, Text, TextInput, TouchableOpacity, View, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import MobileSafeScreen from '../MobileSafeScreen';
import { useReducedMotion } from '../../lib/reducedMotion';
import { P, EM, statusTone } from '../../lib/emerald';
import { ShineSweep, PressScale, Reveal } from './motion';
import { Glyph, LineIcon, TileIcon, Tone } from './icons';
import { FONT } from '../../lib/fonts';

/** Ionicons names used by the screens -> the Claude line icon with the same meaning. */
const ION2GLYPH: Record<string, Glyph> = {
  'person-outline': 'user', 'person-circle-outline': 'user', 'finger-print-outline': 'shield', 'business-outline': 'bank',
  'lock-closed-outline': 'lock', 'pulse-outline': 'swap', 'checkmark-done-outline': 'check', 'checkmark': 'check', 'checkmark-circle-outline': 'check',
  'paper-plane-outline': 'upload', 'calculator-outline': 'calc', 'trending-up-outline': 'trend', 'notifications-outline': 'bell',
  'options-outline': 'settings', 'settings-outline': 'settings', 'shield-half-outline': 'shield', 'shield-checkmark-outline': 'shield',
  'chatbubbles-outline': 'chat', 'chatbubble-ellipses-outline': 'chat', 'help-circle-outline': 'help', 'help-buoy-outline': 'help',
  'gift-outline': 'gift', 'apps-outline': 'grid', 'color-palette-outline': 'sparkle', 'document-text-outline': 'doc',
  'add': 'plus', 'send': 'upload', 'arrow-forward': 'chev', 'receipt-outline': 'receipt', 'card-outline': 'card',
  'file-tray-outline': 'folder', 'git-branch-outline': 'clock', 'time-outline': 'clock', 'people-outline': 'people',
  'share-social-outline': 'swap', 'download-outline': 'upload', 'create-outline': 'doc', 'information-circle-outline': 'help',
  'search': 'search', 'arrow-back': 'back', 'chevron-forward': 'chev', 'open-outline': 'globe', 'wallet-outline': 'wallet',
};

/** Claude line icon when one exists, otherwise the Ionicons glyph (same size and colour). */
export function Icon({ name, size = 18, color = P.ink }: { name: IconName; size?: number; color?: string }) {
  const g = ION2GLYPH[name as string];
  return g ? <LineIcon glyph={g} size={size} color={color} /> : <Ionicons name={name} size={size} color={color} />;
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function ClaudeScreen({ title, subtitle, right, children, refreshing, onRefresh, scroll = true, onBack }: {
  title: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode;
  refreshing?: boolean; onRefresh?: () => void; scroll?: boolean; onBack?: () => void;
}) {
  const back = onBack || (() => (router.canGoBack() ? router.back() : router.replace('/dashboard')));
  return (
    <MobileSafeScreen style={s.screen}>
      <View style={s.header}>
        <TouchableOpacity onPress={back} style={s.iconBtn} accessibilityLabel="Back" activeOpacity={0.8}>
          <Icon name="arrow-back" size={20} color={P.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={s.headerSub} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        <View style={{ minWidth: 38, alignItems: 'flex-end' }}>{right}</View>
      </View>
      {scroll ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={s.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={P.em} /> : undefined}
        >
          {children}
          <View style={{ height: 120 }} />
        </ScrollView>
      ) : <View style={[s.content, { flex: 1 }]}>{children}</View>}
    </MobileSafeScreen>
  );
}

export function HeroCard({ eyebrow, title, subtitle, children, icon }: { eyebrow?: string; title: string; subtitle?: string; children?: React.ReactNode; icon?: IconName }) {
  return (
    <Reveal>
      <View style={s.hero}>
        <LinearGradient colors={[EM[700], EM[800], EM[900]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={s.heroGlow} />
        <ShineSweep delay={700} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1 }}>
            {eyebrow ? <Text style={s.heroEyebrow}>{eyebrow}</Text> : null}
            {title ? <Text style={s.heroTitle}>{title}</Text> : null}
            {subtitle ? <Text style={s.heroSub}>{subtitle}</Text> : null}
          </View>
          {icon ? <View style={s.heroIcon}><Icon name={icon} size={22} color={EM[100]} /></View> : null}
        </View>
        {children}
      </View>
    </Reveal>
  );
}

export function Card({ children, style, index = 0 }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; index?: number }) {
  return <Reveal index={index}><View style={[s.card, style]}>{children}</View></Reveal>;
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.sectionTitle}>{children}</Text>
      {right}
    </View>
  );
}

export function MenuRow({ icon, title, subtitle, onPress, badge, last, tint = P.emDeep, right }: {
  icon: IconName; title: string; subtitle?: string; onPress?: () => void; badge?: string | number; last?: boolean; tint?: string; right?: React.ReactNode;
}) {
  return (
    <TouchableOpacity onPress={onPress} disabled={!onPress} activeOpacity={0.75} style={[s.menuRow, !last && s.menuDivider]} accessibilityRole={onPress ? 'button' : undefined}>
      <View style={[s.menuIcon, { backgroundColor: `${tint}14` }]}><Icon name={icon} size={18} color={tint} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.menuTitle}>{title}</Text>
        {subtitle ? <Text style={s.menuSub} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {badge !== undefined && badge !== '' && badge !== 0 ? <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View> : null}
      {right ?? (onPress ? <Icon name="chevron-forward" size={16} color={P.inkFaint} /> : null)}
    </TouchableOpacity>
  );
}

export function StatusPill({ status, label }: { status?: string; label?: string }) {
  const t = statusTone(status);
  return <View style={[s.pill, { backgroundColor: t.bg }]}><Text style={[s.pillText, { color: t.fg }]}>{label || t.label}</Text></View>;
}

export function PrimaryButton({ title, onPress, loading, disabled, icon }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean; icon?: IconName }) {
  return (
    <PressScale onPress={onPress} disabled={disabled || loading} style={s.primaryWrap} accessibilityLabel={title}>
      <LinearGradient colors={[EM[600], EM[700], EM[800]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <ShineSweep delay={1400} every={5200} />
      {loading ? <ActivityIndicator color="#fff" /> : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Icon name={icon} size={17} color="#fff" /> : null}
          <Text style={s.primaryText}>{title}</Text>
        </View>
      )}
    </PressScale>
  );
}

export function GhostButton({ title, onPress, icon, danger, disabled }: { title: string; onPress: () => void; icon?: IconName; danger?: boolean; disabled?: boolean }) {
  const color = danger ? P.danger : P.emDeep;
  return (
    <PressScale onPress={onPress} disabled={disabled} style={[s.ghost, { borderColor: danger ? '#F1C9C5' : EM[200] }]} accessibilityLabel={title}>
      {icon ? <Icon name={icon} size={16} color={color} /> : null}
      <Text style={[s.ghostText, { color }]}>{title}</Text>
    </PressScale>
  );
}

export function Field({ label, value, onChangeText, placeholder, keyboardType, multiline, maxLength, hint, error, prefix }: {
  label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; keyboardType?: KeyboardTypeOptions;
  multiline?: boolean; maxLength?: number; hint?: string; error?: string; prefix?: string;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={[s.inputWrap, error ? { borderColor: P.danger } : null]}>
        {prefix ? <Text style={s.prefix}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={P.inkFaint}
          keyboardType={keyboardType}
          multiline={multiline}
          maxLength={maxLength}
          style={[s.input, multiline && { minHeight: 90, textAlignVertical: 'top' }]}
          accessibilityLabel={label}
        />
      </View>
      {error ? <Text style={s.fieldError}>{error}</Text> : hint ? <Text style={s.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  return (
    <View style={s.seg}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <TouchableOpacity key={o.key} onPress={() => onChange(o.key)} style={[s.segItem, on && s.segOn]} activeOpacity={0.8} accessibilityState={{ selected: on }}>
            <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <Reveal>
      <View style={s.empty}>
        <View style={s.emptyIcon}><Icon name={icon} size={26} color={P.emDeep} /></View>
        <Text style={s.emptyTitle}>{title}</Text>
        {body ? <Text style={s.emptyBody}>{body}</Text> : null}
        {action ? <View style={{ marginTop: 14, alignSelf: 'stretch' }}>{action}</View> : null}
      </View>
    </Reveal>
  );
}

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'danger' | 'good'; children: React.ReactNode }) {
  const map = { info: [P.infoBg, P.info], warn: [P.warnBg, P.warn], danger: [P.dangerBg, P.danger], good: [P.goodBg, P.good] } as const;
  const [bg, fg] = map[tone];
  return <View style={[s.banner, { backgroundColor: bg }]}><Text style={[s.bannerText, { color: fg }]}>{children}</Text></View>;
}

/** Skeleton rows with a soft shimmer while data loads. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (reduced) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(v, { toValue: 0.5, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduced, v]);
  return (
    <View accessibilityLabel="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Animated.View key={i} style={[s.card, { opacity: v, flexDirection: 'row', gap: 12, alignItems: 'center' }]}>
          <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: P.line }} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ height: 11, width: '60%', borderRadius: 6, backgroundColor: P.line }} />
            <View style={{ height: 9, width: '35%', borderRadius: 6, backgroundColor: P.line }} />
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

export function KeyValue({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.kv}>
      <Text style={s.kvLabel}>{label}</Text>
      <Text style={[s.kvValue, strong && { fontWeight: '800', color: P.ink }]} selectable>{value}</Text>
    </View>
  );
}

/** Claude consent / option checkbox row. */
export function CheckRow({ checked, onToggle, children }: { checked: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <TouchableOpacity onPress={onToggle} activeOpacity={0.8} style={s.check} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View style={[s.box, checked && s.boxOn]}>{checked ? <LineIcon glyph="check" size={14} color="#fff" strokeWidth={2.6} /> : null}</View>
      <Text style={s.checkText}>{children}</Text>
    </TouchableOpacity>
  );
}

/** Full-screen centred state (Claude "result" page): big 3D tile, title, body, actions. */
export function StateBlock({ glyph, tone, title, body, children }: { glyph: Glyph; tone?: Tone; title: string; body?: string; children?: React.ReactNode }) {
  return (
    <Reveal>
      <View style={{ alignItems: 'center', paddingVertical: 28, paddingHorizontal: 12 }}>
        <TileIcon glyph={glyph} tone={tone || 'royal'} size={84} />
        <Text style={[s.emptyTitle, { fontSize: 19, marginTop: 16, textAlign: 'center' }]}>{title}</Text>
        {body ? <Text style={[s.emptyBody, { textAlign: 'center' }]}>{body}</Text> : null}
        {children ? <View style={{ alignSelf: 'stretch', marginTop: 18, gap: 10 }}>{children}</View> : null}
      </View>
    </Reveal>
  );
}

export const cStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  muted: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim },
  faint: { fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint },
  strong: { fontFamily: FONT.bold, fontSize: 14, fontWeight: 'normal', color: P.ink },
  amount: { fontFamily: FONT.extrabold, fontSize: 15, fontWeight: 'normal', color: P.ink },
});

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: P.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: P.line },
  headerTitle: { fontFamily: FONT.extrabold, fontSize: 16, fontWeight: 'normal', color: P.ink },
  headerSub: { fontFamily: FONT.regular, fontSize: 11, color: P.inkDim, marginTop: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, width: '100%', maxWidth: 720, alignSelf: 'center' },
  hero: { borderRadius: 22, padding: 18, marginBottom: 14, overflow: 'hidden' },
  heroGlow: { position: 'absolute', right: -40, top: -50, width: 170, height: 170, borderRadius: 170, backgroundColor: 'rgba(0,214,143,0.28)' },
  heroEyebrow: { fontFamily: FONT.bold, fontSize: 11, fontWeight: 'normal', letterSpacing: 0.6, color: EM[200], textTransform: 'uppercase', marginBottom: 4 },
  heroTitle: { fontFamily: FONT.headBold, fontSize: 22, fontWeight: 'normal', color: '#FFFFFF' },
  heroSub: { fontFamily: FONT.regular, fontSize: 13, color: EM[100], marginTop: 4, lineHeight: 18 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: P.card, borderRadius: 18, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: P.line },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 8, paddingHorizontal: 2 },
  sectionTitle: { fontFamily: FONT.extrabold, fontSize: 12, fontWeight: 'normal', color: P.inkDim, letterSpacing: 0.6, textTransform: 'uppercase' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  menuDivider: { borderBottomWidth: 1, borderBottomColor: P.line },
  menuIcon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  menuTitle: { fontFamily: FONT.bold, fontSize: 14, fontWeight: 'normal', color: P.ink },
  menuSub: { fontFamily: FONT.regular, fontSize: 12, color: P.inkDim, marginTop: 2 },
  badge: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: P.em, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: FONT.extrabold, fontSize: 11, fontWeight: 'normal', color: '#fff' },
  pill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  pillText: { fontFamily: FONT.extrabold, fontSize: 11, fontWeight: 'normal' },
  primaryWrap: { height: 50, borderRadius: 15, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: FONT.extrabold, color: '#fff', fontSize: 15, fontWeight: 'normal' },
  ghost: { height: 46, borderRadius: 14, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: P.card },
  ghostText: { fontFamily: FONT.extrabold, fontSize: 14, fontWeight: 'normal' },
  fieldLabel: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.inkDim, marginBottom: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: P.card, borderRadius: 13, borderWidth: 1.5, borderColor: P.line, paddingHorizontal: 12 },
  prefix: { fontFamily: FONT.bold, fontSize: 15, fontWeight: 'normal', color: P.inkDim, marginRight: 4 },
  input: { fontFamily: FONT.regular, flex: 1, fontSize: 15, color: P.ink, paddingVertical: Platform.OS === 'ios' ? 13 : 10 },
  fieldError: { fontFamily: FONT.regular, fontSize: 11, color: P.danger, marginTop: 5 },
  fieldHint: { fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint, marginTop: 5 },
  seg: { flexDirection: 'row', backgroundColor: P.emSoft, borderRadius: 13, padding: 4, marginBottom: 12 },
  segItem: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  segOn: { backgroundColor: P.card, shadowColor: '#2C4620', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  segText: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: P.inkDim },
  segTextOn: { color: P.emDark },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.6, borderColor: EM[300], alignItems: 'center', justifyContent: 'center', marginTop: 1, backgroundColor: P.card },
  boxOn: { backgroundColor: EM[700], borderColor: EM[700] },
  checkText: { flex: 1, fontFamily: FONT.regular, fontSize: 12.5, lineHeight: 18, color: P.inkDim },
  empty: { alignItems: 'center', paddingVertical: 34, paddingHorizontal: 20 },
  emptyIcon: { width: 60, height: 60, borderRadius: 20, backgroundColor: P.emSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { fontFamily: FONT.extrabold, fontSize: 16, fontWeight: 'normal', color: P.ink, textAlign: 'center' },
  emptyBody: { fontFamily: FONT.regular, fontSize: 13, color: P.inkDim, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  banner: { borderRadius: 13, padding: 12, marginBottom: 12 },
  bannerText: { fontFamily: FONT.semibold, fontSize: 12.5, fontWeight: 'normal', lineHeight: 18 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: P.line },
  kvLabel: { fontFamily: FONT.regular, fontSize: 13, color: P.inkDim },
  kvValue: { fontFamily: FONT.bold, fontSize: 13, fontWeight: 'normal', color: P.ink, flexShrink: 1, textAlign: 'right' },
});
