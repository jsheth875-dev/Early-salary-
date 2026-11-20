import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { prefetchApi } from './apiCache';
import { afterInteractions } from './afterInteractions';

/**
 * Speed helpers used before the user taps anything.
 *
 * warmBackend(): called once when the app opens (while the login screen or splash is
 * showing). It wakes up the Vercel server so the first real request (login, dashboard)
 * does not pay the "cold start" delay.
 *
 * preloadEmployeeData(id): called the moment we know who is logged in (right after
 * login, or when the app reopens with a saved session). It loads what the bottom-bar
 * tabs and the main Wallet/Menu screens need, in parallel, so the FIRST tap on
 * Wallet / History / Menu shows data instantly instead of waiting 5-10 seconds.
 * Identical requests made at the same time share one network call, so calling this
 * more than once is harmless.
 */
let warmed = false;
export const warmBackend = () => {
  if (warmed || !BACKEND_URL) return;
  warmed = true;
  axios.get(`${BACKEND_URL}/api/`, { noCache: true, timeout: 15000 } as any).catch(() => undefined);
};

let lastPreload = { id: '', at: 0 };
export const preloadEmployeeData = (employeeId?: string | null) => {
  if (!employeeId || !BACKEND_URL) return;
  const now = Date.now();
  if (lastPreload.id === employeeId && now - lastPreload.at < 10000) return;
  lastPreload = { id: employeeId, at: now };

  // Wave 1: bottom-bar tabs (Wallet, History, Menu) + dashboard.
  prefetchApi([
    `${BACKEND_URL}/api/mobile/dashboard-summary?fast=true`,
    `${BACKEND_URL}/api/employee/${employeeId}`,
    `${BACKEND_URL}/api/wallet/balance/${employeeId}`,
    `${BACKEND_URL}/api/expenses/${employeeId}`,
    `${BACKEND_URL}/api/early-salary/history/${employeeId}`,
    `${BACKEND_URL}/api/group-health/employee/${employeeId}`,
  ]);

  // Wave 2: every other screen in the menu / dashboard tiles, so their first open is instant too.
  // Loaded only after the dashboard has finished drawing and animating, in small groups,
  // so it never competes with what the user is looking at (that caused stutter).
  const wave2 = [
    `${BACKEND_URL}/api/wallet/withdrawals/${employeeId}`,
    `${BACKEND_URL}/api/vouchers/${employeeId}`,
    `${BACKEND_URL}/api/early-salary/eligibility/${employeeId}`,
    `${BACKEND_URL}/api/kyc/${employeeId}`,
    `${BACKEND_URL}/api/credit-cards/${employeeId}`,
    `${BACKEND_URL}/api/insurance/policies/${employeeId}`,
    `${BACKEND_URL}/api/conveyance/my/${employeeId}`,
    `${BACKEND_URL}/api/wallet/goal/${employeeId}`,
    `${BACKEND_URL}/api/wallet/networth/${employeeId}`,
    `${BACKEND_URL}/api/insurance/recommendations/${employeeId}`,
    `${BACKEND_URL}/api/credit-card-payments/${employeeId}`,
  ];
  setTimeout(() => {
    afterInteractions(() => {
      for (let i = 0; i < wave2.length; i += 3) {
        const group = wave2.slice(i, i + 3);
        setTimeout(() => prefetchApi(group), (i / 3) * 400);
      }
    });
  }, 2500);
};