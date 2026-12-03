/**
 * Claude design tokens: Royal / Radiant Emerald on the Claude "pearl" (light) palette.
 * Copied from the Claude prototype's ARHAM-THEME tokens so every screen matches it.
 *
 *   Dark (obsidian) palette, used by the launch splash:  bg #080B0A, radiant #00D68F, royal #046A4D, deep #003D2B
 *   Light (pearl) palette, used by the app screens:       bg #F7F9F8, radiant #00B97B, royal #046A4D, deep #003D2B
 */
export const EM = {
  50: '#F1F7F4',  // elevated
  100: '#E4F4EE', // soft mint
  200: '#BFE6D5',
  300: '#7FD6B2',
  400: '#33C38F',
  500: '#00B97B', // radiant (light)
  600: '#0A8F63',
  700: '#046A4D', // royal emerald
  800: '#03553F',
  900: '#003D2B', // deep forest
  radiant: '#00D68F', // radiant (dark)
  obsidian: '#080B0A',
} as const;

/** Claude accent colours (light-theme values). */
export const ACCENT = {
  gold: '#B38B45',
  champagne: '#D4AF77',
  purple: '#9333EA',
  cyan: '#00A8CC',
  sapphire: '#2F6BEA',
  pink: '#E0268F',
  copper: '#A5622A',
  titanium: '#8A97A3',
  softPurple: '#F1E9FA',
  softBlue: '#E8F0FF',
  softPink: '#FCEAF4',
  softMint: '#E4F4EE',
  softChampagne: '#FAF1DF',
} as const;

export const P = {
  bg: '#F7F9F8',
  card: '#FFFFFF',
  cardSoft: EM[50],
  line: '#E5ECE8',
  ink: '#101C17',
  inkDim: '#566A5F',
  inkFaint: '#8FA39A',
  em: EM[700],
  emDeep: EM[700],
  emDark: EM[900],
  emSoft: EM[100],
  good: '#0A7F55',
  goodBg: EM[100],
  warn: '#B45F06',
  warnBg: ACCENT.softChampagne,
  danger: '#C62B3A',
  dangerBg: '#FBE9EB',
  info: ACCENT.sapphire,
  infoBg: ACCENT.softBlue,
} as const;

/** Light-to-deep emerald, for buttons and accents. */
export const EM_GRADIENT: [string, string, string] = [EM[500], EM[700], EM[900]];
/** Claude hero card gradient (white text on top). */
export const EM_HERO: [string, string, string] = [EM[700], EM[800], EM[900]];
/** The moving light band used by the shine sweep (radiant emerald tint). */
export const EM_SHINE: [string, string, string] = ['rgba(255,255,255,0)', 'rgba(191,235,217,0.45)', 'rgba(255,255,255,0)'];

export const money = (value: number | string | null | undefined, decimals = 0): string => {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return '₹0';
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
};

export const shortDate = (value?: string | null): string => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const dateTime = (value?: string | null): string => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export const titleCase = (value?: string | null): string =>
  String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Status -> pill colours, shared by every list. */
export function statusTone(status?: string | null): { fg: string; bg: string; label: string } {
  const s = String(status || '').toLowerCase();
  if (['approved', 'completed', 'success', 'successful', 'paid', 'credited', 'disbursed', 'resolved', 'done', 'delivered', 'dispatched'].includes(s)) return { fg: P.good, bg: P.goodBg, label: titleCase(s) };
  if (['rejected', 'failed', 'cancelled', 'reversed', 'overdue', 'declined'].includes(s)) return { fg: P.danger, bg: P.dangerBg, label: titleCase(s) };
  if (s.startsWith('pending') || ['processing', 'initiated', 'open', 'in_progress', 'submitted', 'current', 'verification', 'review', 'info'].includes(s)) {
    const label = s === 'pending_supervisor' ? 'With manager' : s === 'pending_employer' ? 'With employer' : titleCase(s);
    return { fg: P.warn, bg: P.warnBg, label };
  }
  return { fg: P.inkDim, bg: P.line, label: titleCase(s) || '—' };
}
