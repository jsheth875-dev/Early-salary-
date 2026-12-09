/**
 * Hosts the Claude reference app (public/claude) as the employee frontend.
 * Web: same-origin iframe (shares the session in localStorage). Native: WebView pointed at the web build,
 * with the session injected before the page loads. The Claude shell talks back with postMessage:
 *   am:session  -> signed in through the Claude login (store the session in the app too)
 *   am:logout / am:expired -> sign out here as well
 *   am:route    -> open an app screen (admin/employer panels, modules served by the app)
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { BackHandler, Linking, Platform, StatusBar, StyleSheet, ToastAndroid, View } from 'react-native';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { getRefreshToken } from '../lib/auth';
import { confirmSensitive, allowSystemScreen, setLockTheme } from './SecurityGate';

const WebView: any = Platform.OS === 'web' ? null : require('react-native-webview').WebView;

// the app draws edge to edge: the screens start below the status bar (fixed at launch, so the page never reloads for it)
const STATUS_TOP = Platform.OS === 'web' ? 0 : Math.round(initialWindowMetrics?.insets?.top || StatusBar.currentHeight || 0);

function webBase(): string {
  const env = process.env.EXPO_PUBLIC_WEB_URL;
  if (env) return env.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  const host = (Constants.expoConfig as any)?.hostUri || '';
  return host ? `http://${host}` : 'https://early-salary.vercel.app';
}

export default function ClaudeHost({ route }: { route?: string }) {
  const { user, signIn, signOut } = useAuth() as any;
  const frame = useRef<any>(null);
  const lastBack = useRef(0);
  const role = (user as any)?.role;

  useEffect(() => {
    if (role === 'admin') router.replace('/admin-panel');
    else if (role === 'employer') router.replace('/employer-panel');
  }, [role]);

  const src = useMemo(() => {
    const hash = route ? `#/${route.replace(/^#?\/?/, '')}` : '';
    const sat = STATUS_TOP > 0 ? `&sat=${STATUS_TOP}` : '';
    return `${webBase()}/claude/index.html?api=${encodeURIComponent(BACKEND_URL)}${sat}${hash}`;
  }, [route]);

  const onMsg = useCallback(async (d: any) => {
    if (!d || typeof d !== 'object') return;
    if (d.type === 'am:session' && d.user && d.token) { await signIn(d.user, d.token, d.refresh || null); return; }
    if (d.type === 'am:logout' || d.type === 'am:expired') { await signOut(); return; }
    if (d.type === 'am:route' && typeof d.path === 'string' && d.path.startsWith('/')) router.push(d.path as any);
    if (d.type === 'am:theme' && (d.theme === 'light' || d.theme === 'dark')) { setLockTheme(d.theme); return; }
    // Back on the first screen: press Back twice to leave the app
    if (d.type === 'am:back-exit') {
      if (Date.now() - lastBack.current < 2000) { BackHandler.exitApp(); return; }
      lastBack.current = Date.now();
      try { ToastAndroid.show('Press Back again to exit', ToastAndroid.SHORT); } catch { /* ignore */ }
      return;
    }
    // the Claude app asks for the phone's mPIN / fingerprint (Locker, money actions)
    // a screen is about to open the file picker / camera: coming straight back must not ask for the mPIN
    if (d.type === 'am:external') { try { allowSystemScreen(3 * 60 * 1000); } catch { /* ignore */ } return; }
    if (d.type === 'am:confirm' && typeof d.id === 'string') {
      let ok = false;
      try { ok = await confirmSensitive(String(d.reason || 'Confirm it is you')); } catch { ok = false; }
      frame.current?.injectJavaScript?.(`try{window.AM&&AM.lock&&AM.lock._reply(${JSON.stringify(d.id)},${ok ? 'true' : 'false'})}catch(e){};true;`);
      return;
    }
    // DigiLocker and other https pages open in the phone's browser; the user comes back and taps "I've finished"
    if (d.type === 'am:open-url' && typeof d.url === 'string' && /^https:\/\//.test(d.url)) {
      try { allowSystemScreen(10 * 60 * 1000); } catch { /* ignore */ }
      Linking.openURL(d.url).catch(() => undefined);
    }
  }, [signIn, signOut]);

  // Android Back button: goes back inside the app's screens (a sheet, the previous screen, then Home),
  // only while these screens are on display (the app's own screens keep their normal Back)
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!frame.current) return false;
      frame.current.injectJavaScript("(function(){var ok=false;try{ok=!!(window.__shell&&window.__shell.back(false))}catch(e){}if(!ok)window.ReactNativeWebView.postMessage(JSON.stringify({type:'am:back-exit'}))})();true;");
      return true;
    });
    return () => sub.remove();
  }, []));

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const h = (e: MessageEvent) => { if (e.origin === window.location.origin) onMsg(e.data); };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, [onMsg]);

  const [inject, setInject] = React.useState<string | null>(Platform.OS === 'web' ? '' : null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    (async () => {
      const token = (await AsyncStorage.getItem('auth_token')) || '';
      const u = (await AsyncStorage.getItem('user')) || '';
      let rt = '';
      try { rt = (await getRefreshToken()) || ''; } catch { rt = ''; }
      const q = (v: string) => JSON.stringify(v);
      // the saved login lets the screens renew an expired 8-hour session instead of signing out
      const keep = rt ? `localStorage.setItem('advance_pay_refresh_token',${q(rt)});` : '';
      setInject(`try{${token ? `localStorage.setItem('auth_token',${q(token)});localStorage.setItem('user',${q(u)});${keep}` : `localStorage.removeItem('auth_token');`}localStorage.setItem('am_api',${q(BACKEND_URL)});}catch(e){};true;`);
    })();
  }, [user]);

  if (Platform.OS === 'web') {
    return (
      <View style={s.wrap}>
        {React.createElement('iframe', {
          ref: frame, src, title: 'Advance Money', allow: 'camera; clipboard-write; publickey-credentials-get *; publickey-credentials-create *',
          style: { border: 0, width: '100%', height: '100%', display: 'block', background: '#080B0A' },
        })}
      </View>
    );
  }
  if (inject === null) return <View style={s.wrap} />;
  return (
    <View style={s.wrap}>
      <WebView
        ref={frame}
        source={{ uri: src }}
        injectedJavaScriptBeforeContentLoaded={inject}
        onMessage={(e: any) => { try { onMsg(JSON.parse(e.nativeEvent.data)); } catch { /* ignore */ } }}
        // if the phone ever stops the page (low memory, a crash), reopen it; the saved login keeps the person signed in
        onRenderProcessGone={() => { try { frame.current?.reload(); } catch { /* ignore */ } }}
        onContentProcessDidTerminate={() => { try { frame.current?.reload(); } catch { /* ignore */ } }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess
        mediaCapturePermissionGrantType="grant"
        allowsInlineMediaPlayback
        setSupportMultipleWindows={false}
        // no Android stretch / glow when a screen reaches its end (it made the whole app wobble while scrolling)
        overScrollMode="never"
        // the phone's font-size setting no longer enlarges the text past the screen layouts
        textZoom={100}
        style={{ flex: 1, backgroundColor: '#080B0A' }}
      />
    </View>
  );
}

const s = StyleSheet.create({ wrap: { flex: 1, backgroundColor: '#080B0A' } });
