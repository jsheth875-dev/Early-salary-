import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Platform,
  Easing,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { peekApi, useApiRevalidate } from '../lib/apiCache';
import { useAuth } from '../lib/session';
import { forgetDeviceLogin } from '../lib/auth';
import { forgetRememberedAccount } from '../lib/quickAuth';
import { appConfirm } from '../lib/appDialog';
import LendingPartner from '../components/LendingPartner';

const COLORS = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintSoft: '#EBF7F0',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  coral: '#F06E5B',
  redSoft: '#FDF1EF',
  redLine: '#F0B4AC',
  redInk: '#B3483F',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

interface User {
  id: string;
  name: string;
  email: string;
  mobile: string;
  employee_id: string;
}

interface Employee {
  name: string;
  email: string;
  monthly_salary: number;
  joining_date: string;
  bank_account: string;
  bank_name: string;
  employer_name?: string;
  salary_missing?: boolean;
  salary_message?: string;
}

const getInitials = (name?: string) =>
  (name || 'User').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

export default function Profile() {
  const { user: sessionUser, signOut } = useAuth();
  // The menu never waits for the network: it draws at once from the logged-in user,
  // using the pre-loaded profile when available, and fills in fresh details when they arrive.
  const sessionId = sessionUser?.employee_id;
  const [user, setUser] = useState<User | null>((sessionUser as any) || null);
  const [employee, setEmployee] = useState<Employee | null>(
    () => (sessionId ? peekApi(`${BACKEND_URL}/api/employee/${sessionId}`) : undefined) || null,
  );
  const [loading, setLoading] = useState(!sessionUser);
  const [loggingOut, setLoggingOut] = useState(false);
  const [groupHealthEnabled, setGroupHealthEnabled] = useState(
    () => (sessionId ? peekApi(`${BACKEND_URL}/api/group-health/employee/${sessionId}`)?.enabled === true : false),
  );

  // interactive state
  const [notifOn, setNotifOn] = useState(true);
  const [darkOn, setDarkOn] = useState(false);
  const [rating, setRating] = useState(0);
  const [showLogout, setShowLogout] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // animated
  const avatarScale = useRef(new Animated.Value(0)).current;
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef<any>(null);

  useEffect(() => {
    loadUserAndData();
  }, [sessionUser?.employee_id]);
  // Re-draw when a background refresh brings newer data (screen may have shown the saved copy).
  useApiRevalidate(['/api/employee/', '/api/group-health/employee/'], () => { if (user?.employee_id) fetchEmployeeData(user.employee_id); });

  useEffect(() => {
    Animated.spring(avatarScale, { toValue: 1, tension: 90, friction: 6, useNativeDriver: true }).start();
  }, []);

  const loadUserAndData = async () => {
    try {
      if (sessionUser) {
        const parsed = sessionUser;
        setUser(parsed);
        await fetchEmployeeData(parsed.employee_id);
      } else {
        setLoading(false);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  // KYC status: the "KYC Verified" badge shows only once PAN, Aadhaar and bank details are verified.
  const [kycStatus, setKycStatus] = useState<string>(() => {
    const id = (user as any)?.employee_id;
    return id ? (peekApi(`${BACKEND_URL}/api/kyc/${id}`)?.kyc?.status as string) || '' : '';
  });
  useEffect(() => {
    const id = (user as any)?.employee_id;
    if (!id) return;
    axios
      .get(`${BACKEND_URL}/api/kyc/${id}`)
      .then((res) => setKycStatus(res.data?.kyc?.status || 'incomplete'))
      .catch(() => undefined);
  }, [user]);

  const fetchEmployeeData = async (empId: string) => {
    if (!empId) { setLoading(false); return; }
    try {
      const [response, groupHealthRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/employee/${empId}`),
        axios.get(`${BACKEND_URL}/api/group-health/employee/${empId}`).catch(() => ({ data: { enabled: false } })),
      ]);
      setEmployee(response.data);
      setGroupHealthEnabled(groupHealthRes.data?.enabled === true);
    } catch (error) {
      console.error('Error fetching employee:', error);
    } finally {
      setLoading(false);
    }
  };

  const showToast = (msg: string) => {
    setToast(msg);
    Animated.timing(toastAnim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      Animated.timing(toastAnim, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => setToast(null));
    }, 1800);
  };

  // Menu > Delete account. (Deleting or editing only the KYC is in Menu > My KYC.)
  const [deletingAccount, setDeletingAccount] = useState(false);
  const say = (title: string, message: string) => {
    if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
    else Alert.alert(title, message);
  };
  const runDeleteAccount = async () => {
    setDeletingAccount(true);
    try {
      await axios.delete(`${BACKEND_URL}/api/me/account`);
      // forget this phone's saved login / mPIN so the login page starts fresh
      try { await forgetDeviceLogin(); } catch { /* ignore */ }
      try { await forgetRememberedAccount(); } catch { /* ignore */ }
      await signOut();
      say('Account deleted', 'Your Advance Pay account and KYC have been deleted.');
      router.replace('/');
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      say('Could not delete', typeof detail === 'string' ? detail : 'Please try again.');
    } finally {
      setDeletingAccount(false);
    }
  };
  const askDeleteAccount = () => {
    const title = 'Delete your account?';
    const message = 'Your account, KYC, photos, bank details and eligibility will be permanently deleted. This cannot be undone. (Not possible while an early salary is in progress or not repaid.)';
    if (Platform.OS === 'web') {
      appConfirm(title, message, 'Delete account', 'Cancel', true).then((ok) => { if (ok) runDeleteAccount(); });
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => { runDeleteAccount(); } },
    ]);
  };

  const handleLogout = async () => {
    setShowLogout(false);
    setLoggingOut(true);
    try {
      await axios.post(`${BACKEND_URL}/api/logout`);
      await signOut();
      router.replace('/');
    } catch (error) {
      console.error('Logout error:', error);
      await signOut();
      router.replace('/');
    } finally {
      setLoggingOut(false);
    }
  };

  const toggleNotif = () => {
    setNotifOn(v => {
      const next = !v;
      showToast(next ? 'Notifications on 🔔' : 'Notifications muted 🔕');
      return next;
    });
  };

  const toggleDark = () => {
    // Match mockup — dark mode "still brewing" behaviour: flick on then snap back
    setDarkOn(true);
    setTimeout(() => {
      setDarkOn(false);
      showToast("Ooh nice try — dark mode's still brewing ☕");
    }, 350);
  };

  const rateApp = (v: number) => {
    setRating(v);
    const msgs = ['Ouch, noted 😅', 'Fair enough', 'Thanks!', 'Love that! 🎉', "You're the best! ⭐"];
    showToast(msgs[v - 1]);
  };

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={COLORS.teal700} />
      </View>
    );
  }

  const displayName = user?.name || employee?.name || 'User';
  const companyName = employee?.employer_name || 'Company';

  return (
    <MobileSafeScreen style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={{ width: 36 }} />
        <Text style={styles.headerTitle}>Menu</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} activeOpacity={0.8}>
          <Ionicons name="close" size={18} color={COLORS.inkDim} />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Profile hero */}
        <View style={styles.profileWrap}>
          <TouchableOpacity
            style={styles.avatarWrap}
            activeOpacity={0.9}
            onPress={() => router.push('/personal-info')}
          >
            <Animated.View style={{ transform: [{ scale: avatarScale }] }}>
              <LinearGradient colors={[COLORS.mint, COLORS.teal700]} style={styles.avatar}>
                <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
              </LinearGradient>
            </Animated.View>
            <View style={styles.avatarCam}>
              <Ionicons name="camera" size={12} color={COLORS.teal700} />
            </View>
          </TouchableOpacity>

          <Text style={styles.profileName}>{displayName}</Text>
          <Text style={styles.profileSub}>{companyName}</Text>
          {kycStatus === 'verified' ? (
            <View style={styles.kycBadge}>
              <Ionicons name="checkmark-circle" size={11} color={COLORS.teal700} />
              <Text style={styles.kycText}>KYC Verified</Text>
            </View>
          ) : (
            <TouchableOpacity onPress={() => router.push('/my-kyc' as any)} style={[styles.kycBadge, { backgroundColor: '#FBEBCC' }]}>
              <Text style={[styles.kycText, { color: '#9A6A12' }]}>
                {kycStatus === 'submitted' ? 'KYC under review' : kycStatus === 'rejected' ? 'KYC needs changes' : 'Complete KYC'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Account */}
        <Text style={styles.sectionTitle}>Account</Text>
        <View style={styles.menuGroup}>
          <MenuRow
            iconLib="ion" icon="person-outline"
            title="Edit Profile"
            onPress={() => router.push('/personal-info')}
          />
          <MenuRow
            iconLib="mci" icon="card-account-details-outline"
            title="My KYC (view, edit, delete)"
            onPress={() => router.push('/my-kyc' as any)}
          />
          <MenuRow
            iconLib="mci" icon="bank-outline"
            title="Bank Details"
            onPress={() => router.push('/bank-details')}
          />
          <MenuRow
            iconLib="mci" icon="shield-lock-outline"
            title="Security & Privacy"
            onPress={() => router.push('/security-privacy')}
          />
          <MenuRow
            iconLib="mci" icon="folder-lock-outline"
            title="Locker"
            onPress={() => router.push('/document-locker')}
            last={!groupHealthEnabled}
          />
          {groupHealthEnabled && (
            <MenuRow
              iconLib="mci" icon="hospital-building"
              title="Group Health"
              badge="Corporate"
              onPress={() => router.push('/group-health')}
              last
            />
          )}
        </View>

        {/* Preferences */}
        <Text style={styles.sectionTitle}>Preferences</Text>
        <View style={styles.menuGroup}>
          <MenuRow
            iconLib="ion" icon="notifications-outline"
            title="Push Notifications"
            right={<Toggle active={notifOn} onPress={toggleNotif} />}
            noPress
          />
          <MenuRow
            iconLib="ion" icon="moon-outline"
            title="Dark Mode"
            right={<Toggle active={darkOn} onPress={toggleDark} snapBack={darkOn} />}
            noPress
          />
          <MenuRow
            iconLib="ion" icon="language-outline"
            title="Language"
            right={<Text style={styles.rowValue}>English</Text>}
            onPress={() => showToast('English (India) selected — more languages brewing 🌍')}
            last
          />
        </View>

        {/* Support */}
        <Text style={styles.sectionTitle}>Support</Text>
        <View style={styles.menuGroup}>
          <MenuRow
            iconLib="ion" icon="star-outline"
            title="Rate the App"
            right={<Stars value={rating} onRate={rateApp} />}
            noPress
          />
          <MenuRow
            iconLib="ion" icon="chatbubble-ellipses-outline"
            title="Chat with us"
            onPress={() => router.push('/help-support')}
          />
          <MenuRow
            iconLib="ion" icon="help-circle-outline"
            title="Help Center"
            onPress={() => router.push('/help-support')}
            last
          />
        </View>

        {/* Legal */}
        <Text style={styles.sectionTitle}>Legal</Text>
        <View style={styles.menuGroup}>
          <MenuRow
            iconLib="ion" icon="document-text-outline"
            title="Terms & Conditions"
            onPress={() => router.push('/terms-conditions')}
          />
          <MenuRow
            iconLib="mci" icon="shield-check-outline"
            title="Privacy Policy"
            onPress={() => router.push('/privacy-policy')}
            last
          />
        </View>

        {/* Logout */}
        <TouchableOpacity style={styles.logoutBtn} onPress={() => setShowLogout(true)} activeOpacity={0.85} disabled={loggingOut}>
          {loggingOut ? (
            <ActivityIndicator color={COLORS.redInk} />
          ) : (
            <>
              <Ionicons name="log-out-outline" size={17} color={COLORS.redInk} />
              <Text style={styles.logoutText}>Log out</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={[styles.logoutBtn, { marginTop: 12, backgroundColor: 'transparent' }]} onPress={askDeleteAccount} activeOpacity={0.85} disabled={deletingAccount}>
          {deletingAccount ? (
            <ActivityIndicator color={COLORS.redInk} />
          ) : (
            <>
              <Ionicons name="trash-outline" size={17} color={COLORS.redInk} />
              <Text style={styles.logoutText}>Delete account</Text>
            </>
          )}
        </TouchableOpacity>

        <Text style={styles.versionText}>Advance Pay · v2.6.1</Text>
        <LendingPartner />
      </ScrollView>

      {/* Toast */}
      {toast && (
        <Animated.View
          style={[
            styles.toast,
            {
              opacity: toastAnim,
              transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            },
          ]}
          pointerEvents="none"
        >
          <Text style={styles.toastText}>{toast}</Text>
        </Animated.View>
      )}

      {/* Logout confirm sheet */}
      <Modal visible={showLogout} transparent animationType="fade" onRequestClose={() => setShowLogout(false)}>
        <TouchableOpacity style={styles.sheetOverlay} activeOpacity={1} onPress={() => setShowLogout(false)}>
          <TouchableOpacity style={styles.logoutSheet} activeOpacity={1} onPress={() => { /* swallow */ }}>
            <View style={styles.sheetHandle} />
            <WaveEmoji />
            <Text style={styles.sheetTitle}>Leaving so soon?</Text>
            <Text style={styles.sheetSub}>We'll keep the lights on for you</Text>
            <TouchableOpacity style={styles.confirmLogoutBtn} onPress={handleLogout} activeOpacity={0.9}>
              <Text style={styles.confirmLogoutText}>Yes, log out</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.stayBtn} onPress={() => setShowLogout(false)} activeOpacity={0.85}>
              <Text style={styles.stayBtnText}>Stay a little longer</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </MobileSafeScreen>
  );
}

/* ============ ROW ============ */
// Colourful menu icons: a fixed colour for the known rows, otherwise one picked from the palette.
const ICON_PALETTE = ['#0F9D8A', '#E39B2D', '#4C7BE0', '#9461D6', '#E0567A', '#2BA3C9', '#7DB548', '#E0703A'];
const ICON_COLORS: Record<string, string> = {
  'card-account-details-outline': '#4C7BE0',
  'bank-outline': '#0F9D8A',
  'shield-lock-outline': '#9461D6',
  'folder-lock-outline': '#E39B2D',
  'hospital-building': '#E0567A',
  'notifications-outline': '#E0703A',
  'moon-outline': '#5B5BD6',
  'language-outline': '#2BA3C9',
  'star-outline': '#E3A92D',
  'chatbubble-ellipses-outline': '#7DB548',
  'help-circle-outline': '#4C7BE0',
  'document-text-outline': '#6B7C93',
  'shield-check-outline': '#0F9D8A',
};
function iconColor(icon: string) {
  if (ICON_COLORS[icon]) return ICON_COLORS[icon];
  let h = 0;
  for (let i = 0; i < icon.length; i += 1) h = (h * 31 + icon.charCodeAt(i)) >>> 0;
  return ICON_PALETTE[h % ICON_PALETTE.length];
}
function MenuRow({
  iconLib, icon, title, right, badge, onPress, noPress, last,
}: {
  iconLib: 'ion' | 'mci';
  icon: string;
  title: string;
  right?: React.ReactNode;
  badge?: string;
  onPress?: () => void;
  noPress?: boolean;
  last?: boolean;
}) {
  const Content = (
    <View style={[styles.row, !last && styles.rowBorder]}>
      <View style={[styles.rowIcon, { backgroundColor: `${iconColor(icon)}1F` }]}>
        {iconLib === 'ion'
          ? <Ionicons name={icon as any} size={17} color={iconColor(icon)} />
          : <MaterialCommunityIcons name={icon as any} size={17} color={iconColor(icon)} />}
      </View>
      <Text style={styles.rowText}>{title}</Text>
      {badge && (
        <View style={styles.rowBadge}>
          <Text style={styles.rowBadgeText}>{badge}</Text>
        </View>
      )}
      {right ? right : (!noPress && <Ionicons name="chevron-forward" size={16} color={COLORS.inkFaint} />)}
    </View>
  );
  if (noPress) return Content;
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress}>{Content}</TouchableOpacity>
  );
}

/* ============ TOGGLE ============ */
function Toggle({ active, onPress, snapBack }: { active: boolean; onPress: () => void; snapBack?: boolean }) {
  const anim = useRef(new Animated.Value(active ? 1 : 0)).current;
  const shake = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(anim, { toValue: active ? 1 : 0, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [active]);

  useEffect(() => {
    if (snapBack) {
      Animated.sequence([
        Animated.timing(shake, { toValue: 1, duration: 80, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -1, duration: 80, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 80, useNativeDriver: true }),
      ]).start();
    }
  }, [snapBack]);

  const bg = anim.interpolate({ inputRange: [0, 1], outputRange: [COLORS.line, COLORS.mint] });
  const dotX = anim.interpolate({ inputRange: [0, 1], outputRange: [3, 21] });
  const shakeX = shake.interpolate({ inputRange: [-1, 1], outputRange: [-3, 3] });

  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress}>
      <Animated.View style={[styles.toggle, { backgroundColor: bg, transform: [{ translateX: shakeX }] }]}>
        <Animated.View style={[styles.toggleDot, { left: dotX }]} />
      </Animated.View>
    </TouchableOpacity>
  );
}

/* ============ STARS ============ */
function Stars({ value, onRate }: { value: number; onRate: (v: number) => void }) {
  const pops = useRef([0, 1, 2, 3, 4].map(() => new Animated.Value(1))).current;

  const rate = (v: number) => {
    onRate(v);
    // pop each star up to v with staggered timing
    pops.forEach((p, i) => {
      if (i < v) {
        Animated.sequence([
          Animated.delay(i * 40),
          Animated.spring(p, { toValue: 1.25, tension: 200, friction: 4, useNativeDriver: true }),
          Animated.spring(p, { toValue: 1, tension: 200, friction: 5, useNativeDriver: true }),
        ]).start();
      }
    });
  };

  return (
    <View style={styles.starsRow}>
      {[1, 2, 3, 4, 5].map((v) => (
        <TouchableOpacity key={v} onPress={() => rate(v)} activeOpacity={0.7}>
          <Animated.View style={{ transform: [{ scale: pops[v - 1] }] }}>
            <Ionicons name={v <= value ? 'star' : 'star-outline'} size={16} color={v <= value ? COLORS.gold : COLORS.inkFaint} />
          </Animated.View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/* ============ WAVING HAND (logout sheet) ============ */
function WaveEmoji() {
  const rot = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(rot, { toValue: 1, duration: 250, useNativeDriver: true }),
        Animated.timing(rot, { toValue: -1, duration: 250, useNativeDriver: true }),
        Animated.timing(rot, { toValue: 0, duration: 250, useNativeDriver: true }),
        Animated.delay(200),
      ]),
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);
  const deg = rot.interpolate({ inputRange: [-1, 1], outputRange: ['-15deg', '20deg'] });
  return (
    <Animated.Text style={[styles.waveEmoji, { transform: [{ rotate: deg }] }]}>👋</Animated.Text>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  loader: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1, borderBottomColor: COLORS.line,
  },
  headerTitle: { fontSize: 15, fontWeight: '700', color: COLORS.teal900 },
  iconBtn: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line,
    alignItems: 'center', justifyContent: 'center',
  },

  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 60 },

  // Profile hero
  profileWrap: { alignItems: 'center', paddingTop: 6, paddingBottom: 6 },
  avatarWrap: { position: 'relative', width: 78, height: 78 },
  avatar: {
    width: 78, height: 78, borderRadius: 39,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: COLORS.teal900, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 5,
  },
  avatarText: { color: '#fff', fontSize: 26, fontWeight: '700' },
  avatarCam: {
    position: 'absolute', bottom: -2, right: -2,
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: COLORS.card, borderWidth: 2, borderColor: COLORS.bg,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: COLORS.teal900, shadowOpacity: 0.15, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 3,
  },
  profileName: { fontSize: 17, fontWeight: '700', color: COLORS.teal900, marginTop: 12 },
  profileSub: { fontSize: 12, color: COLORS.inkFaint, marginTop: 3 },
  kycBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    marginTop: 10,
    backgroundColor: COLORS.mintLight, borderRadius: 100,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  kycText: { color: COLORS.teal700, fontSize: 10.5, fontWeight: '700' },

  // Sections
  sectionTitle: {
    fontSize: 11, fontWeight: '700', color: COLORS.inkFaint,
    textTransform: 'uppercase', letterSpacing: 0.4,
    marginTop: 20, marginBottom: 8, marginLeft: 4,
  },
  menuGroup: {
    backgroundColor: COLORS.card,
    borderRadius: 14, borderWidth: 1, borderColor: COLORS.line,
    overflow: 'hidden',
  },

  // Row
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, paddingVertical: 13,
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  rowIcon: {
    width: 32, height: 32, borderRadius: 9,
    backgroundColor: COLORS.mintLight,
    alignItems: 'center', justifyContent: 'center',
  },
  rowText: { flex: 1, fontSize: 13, fontWeight: '700', color: COLORS.ink },
  rowValue: { fontSize: 12, color: COLORS.inkFaint, marginRight: 4 },
  rowBadge: {
    backgroundColor: COLORS.mintLight, borderRadius: 100,
    paddingHorizontal: 8, paddingVertical: 3,
    marginRight: 4,
  },
  rowBadgeText: { color: COLORS.teal700, fontSize: 10, fontWeight: '700' },

  // Toggle
  toggle: {
    width: 42, height: 24, borderRadius: 100,
    position: 'relative', justifyContent: 'center',
  },
  toggleDot: {
    position: 'absolute', top: 3,
    width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2,
  },

  // Stars
  starsRow: { flexDirection: 'row', gap: 3 },

  // Logout
  logoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 50, marginTop: 24,
    borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.redLine,
    backgroundColor: COLORS.redSoft,
  },
  logoutText: { color: COLORS.redInk, fontSize: 13.5, fontWeight: '700' },
  versionText: { textAlign: 'center', fontSize: 10.5, color: COLORS.inkFaint, marginTop: 14 },

  // Toast
  toast: {
    position: 'absolute', bottom: 60, alignSelf: 'center',
    backgroundColor: COLORS.teal900, borderRadius: 100,
    paddingHorizontal: 18, paddingVertical: 10,
    left: 20, right: 20, marginHorizontal: 'auto', maxWidth: 320,
    alignItems: 'center',
  },
  toastText: { color: '#fff', fontSize: 12.5, fontWeight: '700', textAlign: 'center' },

  // Sheet
  sheetOverlay: {
    flex: 1, backgroundColor: 'rgba(11,59,58,0.3)',
    justifyContent: 'flex-end',
  },
  logoutSheet: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 20, paddingTop: 10, paddingBottom: 28,
    alignItems: 'center',
  },
  sheetHandle: { width: 36, height: 4, borderRadius: 100, backgroundColor: COLORS.line, marginBottom: 14 },
  waveEmoji: { fontSize: 44, marginBottom: 6 },
  sheetTitle: { fontSize: 15, fontWeight: '700', color: COLORS.teal900, marginTop: 4 },
  sheetSub: { fontSize: 12.5, color: COLORS.inkFaint, marginTop: 4 },
  confirmLogoutBtn: {
    minHeight: 50, borderRadius: 14, width: '100%',
    backgroundColor: COLORS.redInk,
    alignItems: 'center', justifyContent: 'center',
    marginTop: 18,
  },
  confirmLogoutText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  stayBtn: {
    minHeight: 46, borderRadius: 14, width: '100%',
    backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line,
    alignItems: 'center', justifyContent: 'center',
    marginTop: 10,
  },
  stayBtnText: { color: COLORS.inkDim, fontSize: 13, fontWeight: '600' },
});
