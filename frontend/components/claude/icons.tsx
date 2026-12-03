/**
 * Claude icon system, ported from the prototype:
 *   <MetalIcon name="electricity" />  the exact 3D metallic home icons (generated from the prototype source)
 *   <TileIcon glyph="wallet" tone="emerald" />  the prototype's 3D category tile: gradient tile + back shadow
 *                                              + highlight edge + dark line glyph (same geometry as Bill Payments)
 *   <LineIcon glyph="home" color="#046A4D" />  the prototype's 24px line icons (stroke 1.8, round)
 * Glyphs for categories (electricity ... tax) are copied from the prototype; the rest are drawn
 * in the same 24px, round-stroke style.
 */
import React, { useId } from 'react';
import { StyleProp, ViewStyle, View } from 'react-native';
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, SvgXml } from 'react-native-svg';
import { METAL_ICONS } from './metalIcons';

export const GLYPHS = {
  // --- copied from the Claude Bill Payments categories ---
  electricity: 'M13 2L5 14h6l-1 8 9-13h-6z',
  mobile: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2M12 8v5M9.5 10.5h5',
  card: 'M3 6h18v12H3zM3 10h18M6 15h4',
  broadband: 'M4 10a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M10 16a4 4 0 0 1 4 0M12 19.5h.01',
  dth: 'M4 5h16v11H4zM8 20h8M12 16v4',
  gas: 'M12 3c3 3 5 5 5 8a5 5 0 0 1-10 0c0-1.5.8-2.5 2-3.5.2 1.2.8 1.8 1.5 2C10.5 7.5 11 5 12 3z',
  water: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
  fastag: 'M3 13l2-5h14l2 5v5h-3v-2H6v2H3zM5 8l1-3h12l1 3M7 13h.01M17 13h.01',
  lpg: 'M8 8h8v12a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1zM9 5a3 3 0 0 1 6 0v3H9zM8 13h8',
  landline: 'M5 5c0 8 6 14 14 14l1-4-4-2-2 2c-2-1-4-3-5-5l2-2-2-4z',
  loan: 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18',
  tax: 'M5 21V8l7-5 7 5v13M9 21v-6h6v6M9 11h6',
  // --- copied from the Claude nav / payment method icons ---
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z',
  lock: 'M5 10h14v10H5zM8 10V7a4 4 0 0 1 8 0v3',
  user: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 20c0-4 4-6 8-6s8 2 8 6',
  upi: 'M5 17l4-10M10 17l4-10M15 17l4-10',
  wallet: 'M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4zM4 7V6a2 2 0 0 1 2-2h10M16 14h.01',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4',
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 6l6 6-6 6',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01',
  doc: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
  // --- same style, for the GitHub app's own features ---
  bolt: 'M13 2L5 14h6l-1 8 9-13h-6z',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-1.5-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-3.5-2-5 1',
  car: 'M3 13l2-5h14l2 5v5h-3v-2H6v2H3zM7 13h.01M17 13h.01',
  plane: 'M10 14L3 11l1-2 7 1 4-6h2l-2 7 5 1 1-2h1l-1 4 1 4h-1l-1-2-5 1 2 7h-2l-4-6z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  folder: 'M3 6h6l2 2h10v11H3zM3 10h18',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  pie: 'M12 3v9h9a9 9 0 1 1-9-9zM15 3.5A9 9 0 0 1 20.5 9H15z',
  calc: 'M6 3h12v18H6zM9 7h6M9 11h.01M12 11h.01M15 11h.01M9 14h.01M12 14h.01M15 14h.01M9 17h.01M12 17h3',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  menu: 'M4 7h16M4 12h16M4 17h16',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  cash: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM6 10v4M18 10v4',
  people: 'M9 11a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7zM2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.4.6 4 2.4 4 5.5',
  check: 'M5 12l5 5 9-11',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  bag: 'M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2',
  cup: 'M5 8h11v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 4h-2M8 3v2M11 3v2',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  coin: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4M12 8v1.5M12 15.5V17',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2',
  swap: 'M7 7h13l-3-3M17 17H4l3 3',
  chat: 'M4 5h16v11H9l-5 4z',
  settings: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  bank: 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18',
  vehicle: 'M5 17h14M6 17l1.5-6h9L18 17M8 11l1-3h6l1 3M7 20a1 1 0 1 1 0-2 1 1 0 0 1 0 2zM17 20a1 1 0 1 1 0-2 1 1 0 0 1 0 2z',
  location: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  // Claude Document Locker 'Vehicle' category glyph
  vehicleClaude: 'M3 16v-3l2-5h14l2 5v3M3 16h18M6 12.5h.01M18 12.5h.01M5 16v2.5M19 16v2.5',
  // exact Claude bottom-nav icons (rounded rects)
  navcard: 'M5.5 6h13A2.5 2.5 0 0 1 21 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 15.5v-7A2.5 2.5 0 0 1 5.5 6zM3 10h18',
  navlock: 'M7.5 10h9A2.5 2.5 0 0 1 19 12.5v5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5v-5A2.5 2.5 0 0 1 7.5 10zM8 10V7a4 4 0 0 1 8 0v3',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
} as const;
export type Glyph = keyof typeof GLYPHS;

/** Tile palettes: [highlight, mid, shadow], Claude light-theme values. */
export const TONES = {
  gold: ['#FFF0C9', '#B38B45', '#7A5A2C'],
  emerald: ['#7DFFD0', '#00B97B', '#03553F'],
  royal: ['#7FD6B2', '#046A4D', '#003D2B'],
  purple: ['#E3C4FF', '#9333EA', '#4B1D8C'],
  cyan: ['#B8F6FF', '#00A8CC', '#006A82'],
  sapphire: ['#CFE0FF', '#2F6BEA', '#0A2266'],
  orange: ['#FFD2A1', '#FF8A3D', '#8F3A0A'],
  aqua: ['#C2ECFF', '#3FB3F5', '#0B4F7C'],
  green: ['#C9F5D2', '#4FBF72', '#14582B'],
  copper: ['#F2C9A8', '#C9733A', '#5E2F10'],
  titanium: ['#F1F4F5', '#B5BEC4', '#4A5459'],
  violet: ['#D9C7FF', '#7C3AED', '#3A1480'],
  pink: ['#FFC4E4', '#E0268F', '#7A0F4C'],
} as const;
export type Tone = keyof typeof TONES;

export function TileIcon({ glyph, tone = 'emerald', size = 48, style }: { glyph: Glyph; tone?: Tone; size?: number; style?: StyleProp<ViewStyle> }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = `t${raw}`;
  const [a, b, c] = TONES[tone];
  return (
    <View style={style}>
      <Svg width={size} height={size} viewBox="0 0 56 56">
        <Defs>
          <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={a} /><Stop offset="0.45" stopColor={b} /><Stop offset="1" stopColor={c} />
          </LinearGradient>
          <LinearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={b} /><Stop offset="1" stopColor="#050807" />
          </LinearGradient>
        </Defs>
        <Ellipse cx="28" cy="52" rx="15" ry="2.8" fill="#000" opacity={0.14} />
        <Rect x="10.5" y="9.5" width="38" height="38" rx="11" fill={`url(#${id}s)`} />
        <Rect x="8" y="7" width="38" height="38" rx="11" fill={`url(#${id}f)`} />
        <Rect x="8.5" y="7.5" width="37" height="37" rx="10.5" fill="none" stroke="#fff" strokeOpacity={0.5} />
        <G transform="translate(14.5 13.5) scale(1.04)" fill="none" stroke="#0A0F0D" strokeOpacity={0.78} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <Path d={GLYPHS[glyph]} />
        </G>
        <Path d="M14 10.5h22" stroke="#fff" strokeOpacity={0.5} strokeWidth={1.2} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

export function LineIcon({ glyph, size = 22, color = '#101C17', strokeWidth = 1.8 }: { glyph: Glyph; size?: number; color?: string; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d={GLYPHS[glyph]} />
    </Svg>
  );
}

export type MetalName = 'electricity' | 'mobile' | 'card' | 'broadband' | 'gas' | 'all';
export function MetalIcon({ name, size = 52 }: { name: MetalName; size?: number }) {
  return <SvgXml xml={METAL_ICONS[name]} width={size} height={size} />;
}

/** Claude has no emojis: each emoji the GitHub screens used becomes the Claude tile with the same meaning. */
const EMOJI_TILES: Record<string, [Glyph, Tone]> = {
  '🍔': ['cup', 'orange'], '🍽️': ['cup', 'orange'], '⛽': ['gas', 'copper'], '💊': ['sparkle', 'pink'], '🛍️': ['bag', 'purple'],
  '📱': ['mobile', 'emerald'], '✈️': ['plane', 'sapphire'], '🚕': ['car', 'gold'], '📎': ['doc', 'cyan'], '🤝': ['people', 'royal'],
  '📦': ['grid', 'titanium'], '🧑‍💼': ['user', 'emerald'], '🧾': ['receipt', 'sapphire'], '👔': ['people', 'royal'], '💰': ['wallet', 'gold'],
  '🕒': ['clock', 'cyan'], '💳': ['card', 'purple'], '🪪': ['card', 'gold'], '🤳': ['user', 'violet'], '📊': ['chart', 'sapphire'], '🗑': ['lock', 'copper'],
  '✏️': ['doc', 'titanium'], '🆔': ['user', 'sapphire'], '🎓': ['star', 'violet'], '🎧': ['sparkle', 'cyan'], '🏠': ['home', 'gold'],
  '🏦': ['bank', 'royal'], '💍': ['sparkle', 'pink'], '💵': ['cash', 'emerald'], '📄': ['doc', 'titanium'], '📈': ['trend', 'emerald'],
  '📘': ['globe', 'sapphire'], '🚗': ['vehicleClaude', 'cyan'], '🚙': ['vehicleClaude', 'copper'], '🚨': ['shield', 'orange'],
};
export function EmojiTile({ emoji, size = 40 }: { emoji: string; size?: number }) {
  const t = EMOJI_TILES[emoji];
  if (!t) return null;
  return <TileIcon glyph={t[0]} tone={t[1]} size={size} />;
}
