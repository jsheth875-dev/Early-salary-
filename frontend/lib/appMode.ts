/**
 * Demo vs live (brief section 10). The SERVER decides: GET /api/v2/me/mode.
 * The designated demo number (7977537126) may see simulated providers and sample data, clearly
 * labelled Demo. Everyone else sees real data, or an honest "Coming soon" where a provider is
 * not connected yet. Nothing here bypasses OTP, KYC or any authorisation.
 */
import { useEffect, useState } from 'react';
import axios from 'axios';
import { BACKEND_URL } from '../constants';

export type AppMode = {
  demo: boolean;
  /** admin feature switches for this user (GET /api/v2/me/mode -> enabled) */
  enabled: Record<string, boolean>;
  features: { bill_payments: boolean; bill_payments_live: boolean; pixel_referral: boolean; document_ocr: boolean; digilocker_import: boolean; account_aggregator: boolean };
};

const LIVE_DEFAULT: AppMode = {
  demo: false,
  enabled: {},
  features: { bill_payments: false, bill_payments_live: false, pixel_referral: false, document_ocr: false, digilocker_import: false, account_aggregator: false },
};

let cached: { at: number; mode: AppMode } | null = null;

export async function fetchAppMode(): Promise<AppMode> {
  if (cached && Date.now() - cached.at < 60_000) return cached.mode;
  try {
    const r = await axios.get(`${BACKEND_URL}/api/v2/me/mode`);
    const mode: AppMode = { demo: Boolean(r.data?.demo), enabled: r.data?.enabled || {}, features: { ...LIVE_DEFAULT.features, ...(r.data?.features || {}) } };
    cached = { at: Date.now(), mode };
    return mode;
  } catch {
    return LIVE_DEFAULT; // unknown = treat as a real user: never show simulated success
  }
}

export function clearAppModeCache() { cached = null; }

/** Feature switch for this user; unknown keys count as on (the server is the real gate). */
export const featureOn = (m: AppMode | null, key: string) => (m ? m.enabled[key] !== false : true);

/** null while loading. */
export function useAppMode(): AppMode | null {
  const [mode, setMode] = useState<AppMode | null>(cached?.mode ?? null);
  useEffect(() => { let alive = true; fetchAppMode().then((m) => { if (alive) setMode(m); }); return () => { alive = false; }; }, []);
  return mode;
}
