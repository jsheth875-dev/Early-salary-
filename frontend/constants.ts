import Constants from 'expo-constants';

const envBackendUrl =
  typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_BACKEND_URL : undefined;

const isBrowser =
  typeof window !== 'undefined' && typeof window.location !== 'undefined';

const isLocalBrowser =
  isBrowser && ['localhost', '127.0.0.1'].includes(window.location.hostname);

const isLocalBackendUrl =
  typeof envBackendUrl === 'string' &&
  (envBackendUrl.includes('localhost') || envBackendUrl.includes('127.0.0.1'));

const getExpoDevHost = () => {
  const constants = Constants as typeof Constants & {
    manifest?: { debuggerHost?: string };
    manifest2?: { extra?: { expoClient?: { hostUri?: string } } };
  };
  const hostUri =
    constants.expoConfig?.hostUri ||
    constants.manifest2?.extra?.expoClient?.hostUri ||
    constants.manifest?.debuggerHost;
  const host = hostUri?.split(':')[0];
  if (!host || host === 'localhost' || host === '127.0.0.1') return null;
  return host;
};

const isIpAddress = (host: string) =>
  /^\d{1,3}(\.\d{1,3}){3}$/.test(host);

const browserBackendUrl =
  isBrowser && !isLocalBrowser
    ? isIpAddress(window.location.hostname)
      ? `${window.location.protocol}//${window.location.hostname}:8001`
      : window.location.origin
    : 'http://localhost:8001';

const productionBackendUrl = 'https://early-salary.vercel.app';
const nativeDevBackendUrl = (() => {
  const host = getExpoDevHost();
  return host ? `http://${host}:8001` : productionBackendUrl;
})();

/**
 * Which server the app talks to.
 * Bug fixed: with EXPO_PUBLIC_BACKEND_URL=http://localhost:8001, the web app on
 * localhost:8081 used to fall through to nativeDevBackendUrl, which in a browser
 * has no Expo dev host and silently fell back to the LIVE site
 * (https://early-salary.vercel.app). Local testing then hit production.
 */
const resolveBackendUrl = (): string => {
  if (isLocalBackendUrl) {
    if (isLocalBrowser) return envBackendUrl as string; // web on this laptop
    if (isBrowser) return browserBackendUrl;             // web opened via the laptop's IP
    return nativeDevBackendUrl;                          // Expo Go on a phone
  }
  return envBackendUrl || (isBrowser ? browserBackendUrl : productionBackendUrl);
};

export const BACKEND_URL = resolveBackendUrl();

if (typeof __DEV__ !== 'undefined' && __DEV__) {
  // Shows in the Metro / browser console so it's obvious which server is used.
  console.log(`[API] Backend URL: ${BACKEND_URL}`);
}