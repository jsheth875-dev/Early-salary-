import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';

// Seen tips are also kept on the server, so a tip never shows again even after
// reinstalling the app, clearing data, or logging in on another phone / the website.
const TIPS_URL = `${BACKEND_URL}/api/me/feature-tips`;
let serverState: { enabled: boolean; seen: string[]; once: string[] } | null = null;
let serverLoad: Promise<void> | null = null;
let serverFor = '';
const loadServer = (key: string): Promise<void> => {
  if (serverFor !== key) {
    // another account on this phone: never mix their tips
    serverFor = key;
    serverState = null;
    serverLoad = null;
  }
  if (serverState) return Promise.resolve();
  if (!serverLoad) {
    serverLoad = axios
      .get(TIPS_URL, { noCache: true, timeout: 6000 } as any)
      .then((res) => {
        serverState = { enabled: res.data?.enabled !== false, seen: res.data?.seen || [], once: res.data?.once || [] };
      })
      .catch(() => {
        serverLoad = null; // offline: use what this phone has, try again next time
      });
  }
  return serverLoad;
};
const pushServer = (patch: { enabled?: boolean; seen?: string[]; once?: string[] }) => {
  serverState = {
    enabled: patch.enabled ?? serverState?.enabled ?? true,
    seen: Array.from(new Set([...(serverState?.seen || []), ...(patch.seen || [])])),
    once: Array.from(new Set([...(serverState?.once || []), ...(patch.once || [])])),
  };
  axios.put(TIPS_URL, serverState).catch(() => undefined);
};

/**
 * First-time feature tips ("what is this?" cards, like GPay).
 *
 * - Every user (new or existing account) sees each tip once, the first time they open that
 *   feature. "Skip all tips" switches them off for that user.
 * - Each tip shows once per user, the first time they open that feature, then never again.
 * - Everything is kept in memory after one storage read, so checking a tip costs nothing
 *   and never slows down opening a screen.
 */

export type FeatureTip = { title: string; body: string; icon: string };

// Screen path -> tip. A screen without an entry here never shows a tip.
export const FEATURE_TIPS: Record<string, FeatureTip> = {
  '/dashboard': { icon: 'home-outline', title: 'Your home', body: 'See your salary, what you can withdraw early and quick actions. Pull down any time to refresh.' },
  '/wallet': { icon: 'wallet-outline', title: 'Wallet', body: 'Your Advance Money balance. Add money, withdraw to your bank and see what you spent.' },
  '/early-salary-history': { icon: 'time-outline', title: 'History', body: 'Every early salary request with its status, amount and repayment date.' },
  '/profile': { icon: 'menu-outline', title: 'Menu', body: 'Your profile, bank details, documents, security settings and help, all in one place.' },
  '/early-salary-request': { icon: 'cash-outline', title: 'Early salary', body: 'Get part of the salary you have already earned before payday. It is recovered from your next salary.' },
  '/withdraw': { icon: 'arrow-up-circle-outline', title: 'Withdraw', body: 'Move money from your wallet to your bank account. You confirm with your mPIN or fingerprint.' },
  '/add-fund': { icon: 'add-circle-outline', title: 'Add money', body: 'Top up your wallet from your bank or UPI.' },
  '/pay': { icon: 'receipt-outline', title: 'Bill pay', body: 'Pay electricity, mobile, DTH and other bills. Fetch the bill, check it, then confirm.' },
  '/withdrawal-history': { icon: 'list-outline', title: 'Withdrawals', body: 'All money you moved to your bank and where each transfer is.' },
  '/expense-history': { icon: 'pie-chart-outline', title: 'Expenses', body: 'Expenses you submitted and whether they are approved or paid.' },
  '/submit-expense': { icon: 'document-attach-outline', title: 'Submit expense', body: 'Claim money you spent for work. Add the amount, category and a photo of the bill.' },
  '/travel-request': { icon: 'airplane-outline', title: 'Travel request', body: 'Ask for approval and money for a work trip before you travel.' },
  '/conveyance-request': { icon: 'car-outline', title: 'Conveyance', body: 'Claim local travel for work, like cab or fuel costs.' },
  '/conveyance-history': { icon: 'navigate-outline', title: 'Conveyance history', body: 'Your local travel claims and their status.' },
  '/vouchers': { icon: 'gift-outline', title: 'Vouchers', body: 'Gift and meal vouchers from your employer. Tap one to see its code and balance.' },
  '/credit-card': { icon: 'card-outline', title: 'Credit cards', body: 'Add your credit cards to track dues and due dates in one place.' },
  '/my-card': { icon: 'card-outline', title: 'My card', body: 'Your Advance Money card details and limits.' },
  '/my-insurance': { icon: 'shield-checkmark-outline', title: 'Insurance', body: 'Your insurance policies and plans recommended for you.' },
  '/group-health': { icon: 'medkit-outline', title: 'Group health', body: 'Health cover from your employer: who is covered and how to claim.' },
  '/goal-tracker': { icon: 'flag-outline', title: 'Goals', body: 'Set a savings goal and track how close you are.' },
  '/networth-calculator': { icon: 'stats-chart-outline', title: 'Net worth', body: 'Add what you own and owe to see your net worth.' },
  '/tax-calculator': { icon: 'calculator-outline', title: 'Tax calculator', body: 'Estimate your income tax under the old and new regimes.' },
  '/document-locker': { icon: 'folder-open-outline', title: 'Document locker', body: 'Keep your salary slips, letters and ID documents safely in one place.' },
  '/kyc': { icon: 'shield-checkmark-outline', title: 'KYC', body: 'Verify your PAN and Aadhaar (DigiLocker), add your bank details and a passbook or cheque photo. Needed before applying for early salary.' },
  '/eligibility': { icon: 'speedometer-outline', title: 'Check eligibility', body: 'After KYC: we check your credit score and salary. It does not lower your score. Valid for 30 days.' },
  '/bank-details': { icon: 'business-outline', title: 'Bank details', body: 'The bank account your withdrawals and salary advances are sent to.' },
  '/security-privacy': { icon: 'lock-closed-outline', title: 'Security', body: 'Change your mPIN, turn fingerprint or Face ID on or off and download your data.' },
  '/notifications': { icon: 'notifications-outline', title: 'Notifications', body: 'Updates about your requests, payments and account.' },
  '/my-vehicle': { icon: 'car-sport-outline', title: 'My vehicle', body: 'Your vehicle details, used for conveyance and vehicle offers.' },
  '/help-support': { icon: 'help-circle-outline', title: 'Help', body: 'Answers to common questions and how to contact support.' },
};

type TipState = { enabled: boolean; seen: string[] };
type UserLike = { id?: string; employee_id?: string } | null | undefined;

// The same person can arrive with a user object that has only `id` or only `employee_id`
// (password login vs. mPIN unlock), so the employee ID is used first and both are checked.
const userKey = (user: UserLike): string => String((user as any)?.employee_id || (user as any)?.id || (user as any)?.email || '');
const altKeys = (user: UserLike): string[] =>
  [(user as any)?.id, (user as any)?.email].map((v) => String(v || '')).filter((v) => v && v !== userKey(user));
const storageKey = (key: string) => `feature_tips_v1:${key}`;

let loadedFor: string | null = null;
let currentAlternates: string[] = [];
let state: TipState = { enabled: false, seen: [] };
let loading: Promise<void> | null = null;

const save = (key: string) => {
  AsyncStorage.setItem(storageKey(key), JSON.stringify(state)).catch(() => {});
  pushServer({ enabled: state.enabled, seen: state.seen });
};

/** Read this user's tip state once; later calls are instant (kept in memory). */
async function load(key: string): Promise<void> {
  if (!key || loadedFor === key) return;
  if (loading) {
    await loading;
    if (loadedFor === key) return;
  }
  const alternates = currentAlternates;
  loading = AsyncStorage.multiGet([storageKey(key), ...alternates.map(storageKey)])
    .then((pairs) => {
      // Merge what was saved under any of this person's keys, so a tip is never shown twice.
      const all = pairs.map(([, raw]) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } }).filter(Boolean) as any[];
      const parsed = all.length
        ? { enabled: all.every((p) => p.enabled !== false), seen: Array.from(new Set(all.flatMap((p) => (Array.isArray(p.seen) ? p.seen : [])))) }
        : null;
      state = {
        // Every user gets each tip once (new and existing accounts). Only "Skip all tips"
        // (or having seen them all) switches them off.
        enabled: parsed ? parsed.enabled !== false : true,
        seen: Array.isArray(parsed?.seen) ? parsed.seen : [],
      };
    })
    .catch(() => {
      state = { enabled: true, seen: [] };
    })
    .then(() => loadServer(key))
    .then(() => {
      if (serverState) {
        state = {
          enabled: state.enabled && serverState.enabled,
          seen: Array.from(new Set([...state.seen, ...serverState.seen])),
        };
      }
      loadedFor = key;
      loading = null;
    });
  await loading;
}

/** Call once when a brand-new account starts using the app (signup / first login). */
export async function enableFeatureTips(user: UserLike): Promise<void> {
  const key = userKey(user);
  currentAlternates = altKeys(user);
  if (!key) return;
  await load(key);
  if (state.enabled || state.seen.length) return;
  state = { enabled: true, seen: [] };
  save(key);
}

/** The tip to show on this screen, or null (already seen / not a new account / no tip). */
export async function pendingTipFor(user: UserLike, path: string): Promise<FeatureTip | null> {
  const key = userKey(user);
  currentAlternates = altKeys(user);
  const tip = FEATURE_TIPS[path];
  if (!key || !tip) return null;
  await load(key);
  if (!state.enabled || state.seen.includes(path)) return null;
  return tip;
}

export async function markTipSeen(user: UserLike, path: string): Promise<void> {
  const key = userKey(user);
  currentAlternates = altKeys(user);
  if (!key) return;
  await load(key);
  if (state.seen.includes(path)) return;
  state = { ...state, seen: [...state.seen, path] };
  // Every tip seen: switch tips off for this user for good.
  if (Object.keys(FEATURE_TIPS).every((k) => state.seen.includes(k))) state = { ...state, enabled: false };
  save(key);
}

/** "Skip all tips": never show any tip to this user again. */
export async function skipAllTips(user: UserLike): Promise<void> {
  const key = userKey(user);
  currentAlternates = altKeys(user);
  if (!key) return;
  await load(key);
  state = { ...state, enabled: false };
  save(key);
}

/* ---------- one-time tips for security moments (every user, not only new accounts) ---------- */
// Shown the first time each thing happens on this phone, e.g. the first lock screen, or the
// first time the user chooses "Use password instead". Kept per account where one is known.
const ONCE_PREFIX = 'feature_once_v1:';
const onceCache = new Map<string, Set<string>>();

const onceKeyFor = (user: UserLike) => ONCE_PREFIX + (userKey(user) || 'device');

async function loadOnce(user: UserLike): Promise<Set<string>> {
  const storageKey = onceKeyFor(user);
  const cached = onceCache.get(storageKey);
  if (cached) return cached;
  let seen = new Set<string>();
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (raw) seen = new Set(JSON.parse(raw));
  } catch {
    // ignore
  }
  if (userKey(user)) {
    await loadServer(userKey(user));
    (serverState?.once || []).forEach((t) => seen.add(t));
  }
  onceCache.set(storageKey, seen);
  return seen;
}

/** True if this tip has not been shown to this user on this phone yet. */
export async function shouldShowOnce(user: UserLike, tip: string): Promise<boolean> {
  return !(await loadOnce(user)).has(tip);
}

export async function markOnceSeen(user: UserLike, tip: string): Promise<void> {
  const seen = await loadOnce(user);
  if (seen.has(tip)) return;
  seen.add(tip);
  AsyncStorage.setItem(onceKeyFor(user), JSON.stringify(Array.from(seen))).catch(() => {});
  if (userKey(user)) pushServer({ once: [tip] });
}

/** Set when the user picks "Use password instead" on the lock screen; read by the login screen. */
export const PASSWORD_ROUTE_FLAG = 'came_from_lock_password_route';