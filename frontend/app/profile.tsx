import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';

import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';
import { useAuth } from '../lib/session';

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

const formatMoney = (value?: number) => {
  const amount = Number(value || 0);
  return amount > 0 ? `Rs. ${amount.toLocaleString('en-IN')}` : 'Salary not configured';
};

export default function Profile() {
  const { colors } = useAppTheme();
  const { user: sessionUser, signOut } = useAuth();
  const [user, setUser] = useState<User | null>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [employeeId, setEmployeeId] = useState('');
  const [groupHealthEnabled, setGroupHealthEnabled] = useState(false);

  useEffect(() => {
    loadUserAndData();
  }, [sessionUser?.employee_id]);

  const loadUserAndData = async () => {
    try {
      if (sessionUser) {
        const parsed = sessionUser;
        setUser(parsed);
        setEmployeeId(parsed.employee_id);
        await fetchEmployeeData(parsed.employee_id);
      } else {
        setLoading(false);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const fetchEmployeeData = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const response = await axios.get(`${BACKEND_URL}/api/employee/${id}`);
      setEmployee(response.data);
      const groupHealthRes = await axios.get(`${BACKEND_URL}/api/group-health/employee/${id}`).catch(() => ({ data: { enabled: false } }));
      setGroupHealthEnabled(groupHealthRes.data?.enabled === true);
    } catch (error) {
      console.error('Error fetching employee:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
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

  const getInitials = (name?: string) =>
    (name || 'User').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const displayName = user?.name || employee?.name || 'User';
  const displayEmail = user?.email || employee?.email || 'user@example.com';
  const displayMobile = user?.mobile || 'N/A';
  const companyName = employee?.employer_name || 'Company';
  const bankName = employee?.bank_name || 'HDFC Bank';

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={22} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Profile</Text>
        <View style={{ width: 42 }} />
      </View>

      <ScrollView style={styles.scroll} showsVerticalScrollIndicator contentContainerStyle={styles.scrollContent}>
        <View style={styles.profileCard}>
          <View style={styles.decorCircleLeft} />
          <View style={styles.decorCircleRight} />
          <View style={styles.decorStripe} />

          <View style={styles.avatarContainer}>
            <Text style={styles.avatarText}>{getInitials(displayName)}</Text>
          </View>
          <TouchableOpacity style={styles.editAvatarButton} onPress={() => router.push('/personal-info')} activeOpacity={0.8}>
            <MaterialCommunityIcons name="pencil-outline" size={16} color="#0f172a" />
          </TouchableOpacity>

          <Text style={styles.profileName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{displayName}</Text>

          <View style={styles.contactChip}>
            <Ionicons name="mail-outline" size={13} color="#2563eb" />
            <Text style={styles.contactText} numberOfLines={1}>{displayEmail}</Text>
          </View>
          <View style={styles.contactChip}>
            <Ionicons name="call-outline" size={13} color="#2563eb" />
            <Text style={styles.contactText}>+91 {displayMobile}</Text>
          </View>
          <View style={styles.companyChip}>
            <MaterialCommunityIcons name="office-building-outline" size={14} color="#2563eb" />
            <Text style={styles.companyText} numberOfLines={1}>{companyName}</Text>
          </View>

          <View style={styles.profileDivider} />

          <View style={styles.infoRow}>
            <View style={styles.infoItem}>
              <View style={[styles.infoIcon, { backgroundColor: '#dcfce7' }]}>
                <MaterialCommunityIcons name="cash" size={18} color="#16a34a" />
              </View>
              <View>
                <Text style={styles.infoLabel}>Salary</Text>
                <Text style={styles.infoValue}>{formatMoney(employee?.monthly_salary)}</Text>
              </View>
            </View>
            <View style={styles.infoDivider} />
            <View style={styles.infoItem}>
              <View style={[styles.infoIcon, { backgroundColor: '#ede9fe' }]}>
                <Ionicons name="calendar-outline" size={17} color="#7c3aed" />
              </View>
              <View>
                <Text style={styles.infoLabel}>Joined On</Text>
                <Text style={styles.infoValue}>{employee?.joining_date || '2026-04-01'}</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.accountHeader}>
          <Text style={styles.sectionTitle}>Account</Text>
          <View style={styles.sectionUnderline} />
        </View>

        <View style={styles.menuGroup}>
          <ProfileRow
            icon="person-outline"
            iconFamily="ion"
            tone="#eaf2ff"
            color="#2563eb"
            title="Personal Information"
            subtitle="View and update your personal details"
            onPress={() => router.push('/personal-info')}
          />
          <ProfileRow
            icon="bank-outline"
            iconFamily="mci"
            tone="#dcfce7"
            color="#16a34a"
            title="Bank Details"
            subtitle="Manage your bank accounts"
            badge={bankName}
            onPress={() => router.push('/bank-details')}
          />
          <ProfileRow
            icon="shield-check-outline"
            iconFamily="mci"
            tone="#f3e8ff"
            color="#7c3aed"
            title="Security & Privacy"
            subtitle="Password, 2FA and privacy settings"
            onPress={() => router.push('/security-privacy')}
          />
          <ProfileRow
            icon="folder-lock-outline"
            iconFamily="mci"
            tone="#ffedd5"
            color="#f97316"
            title="Locker"
            subtitle="Securely store your documents"
            onPress={() => router.push('/document-locker')}
          />
          {groupHealthEnabled ? (
            <ProfileRow
              icon="hospital-building"
              iconFamily="mci"
              tone="#dbeafe"
              color="#2563eb"
              title="Group Health Insurance"
              subtitle="Add family details and view health card"
              badge="Corporate"
              onPress={() => router.push('/group-health')}
            />
          ) : null}
        </View>

        <View style={styles.accountHeader}>
          <Text style={styles.sectionTitle}>Settings</Text>
          <View style={styles.sectionUnderline} />
        </View>

        <View style={styles.menuGroup}>
          <ProfileRow
            icon="notifications-outline"
            iconFamily="ion"
            tone="#eaf2ff"
            color="#2563eb"
            title="Notifications"
            subtitle="Manage alerts and reminders"
            onPress={() => router.push('/notifications')}
          />
          <ProfileRow
            icon="color-palette-outline"
            iconFamily="ion"
            tone="#f3e8ff"
            color="#7c3aed"
            title="Appearance"
            subtitle="Theme and display preferences"
            onPress={() => router.push('/appearance')}
          />
          <ProfileRow
            icon="language-outline"
            iconFamily="ion"
            tone="#dcfce7"
            color="#16a34a"
            title="Language"
            subtitle="Choose your preferred language"
            onPress={() => {}}
          />
          <ProfileRow
            icon="help-circle-outline"
            iconFamily="ion"
            tone="#ffedd5"
            color="#f97316"
            title="Help & Support"
            subtitle="Get assistance and contact support"
            onPress={() => router.push('/help-support')}
          />
        </View>

        <View style={styles.accountHeader}>
          <Text style={styles.sectionTitle}>About</Text>
          <View style={styles.sectionUnderline} />
        </View>

        <View style={styles.menuGroup}>
          <ProfileRow
            icon="document-text-outline"
            iconFamily="ion"
            tone="#eaf2ff"
            color="#2563eb"
            title="Terms & Conditions"
            subtitle="Read app usage terms"
            onPress={() => router.push('/terms-conditions')}
          />
          <ProfileRow
            icon="shield-lock-outline"
            iconFamily="mci"
            tone="#f3e8ff"
            color="#7c3aed"
            title="Privacy Policy"
            subtitle="How your data is protected"
            onPress={() => router.push('/privacy-policy')}
          />
          <ProfileRow
            icon="information-circle-outline"
            iconFamily="ion"
            tone="#dcfce7"
            color="#16a34a"
            title="About App"
            subtitle="App version and information"
            badge="v1.0.0"
            onPress={() => {}}
          />
        </View>

        <TouchableOpacity style={styles.signOutButton} onPress={handleLogout} disabled={loggingOut} activeOpacity={0.82}>
          {loggingOut ? (
            <ActivityIndicator color="#ef4444" />
          ) : (
            <>
              <Ionicons name="log-out-outline" size={16} color="#ef4444" />
              <Text style={styles.signOutText}>Sign Out</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </MobileSafeScreen>
  );
}

function ProfileRow({
  icon,
  iconFamily,
  tone,
  color,
  title,
  subtitle,
  badge,
  onPress,
}: {
  icon: string;
  iconFamily: 'ion' | 'mci';
  tone: string;
  color: string;
  title: string;
  subtitle: string;
  badge?: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.menuItem} onPress={onPress} activeOpacity={0.8}>
      <View style={[styles.menuIconContainer, { backgroundColor: tone }]}>
        {iconFamily === 'ion' ? (
          <Ionicons name={icon as any} size={20} color={color} />
        ) : (
          <MaterialCommunityIcons name={icon as any} size={20} color={color} />
        )}
      </View>
      <View style={styles.menuContent}>
        <Text style={styles.menuTitle}>{title}</Text>
        <Text style={styles.menuSubtitle} numberOfLines={1}>{subtitle}</Text>
      </View>
      {badge ? (
        <View style={styles.menuBadge}>
          <Text style={styles.menuBadgeText} numberOfLines={1}>{badge}</Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color="#0f172a" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 0,
    paddingTop: 8,
    paddingBottom: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#eef2f7',
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dbe4f0',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 0,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '400',
    color: '#0f172a',
  },
  scrollContent: {
    paddingBottom: 116,
  },
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  profileCard: {
    marginHorizontal: 16,
    marginTop: 14,
    minHeight: 342,
    backgroundColor: '#f8fbff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#dbeafe',
    alignItems: 'center',
    paddingTop: 32,
    paddingHorizontal: 16,
    overflow: 'hidden',
    shadowColor: '#64748b',
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  decorCircleLeft: {
    position: 'absolute',
    left: -52,
    top: -48,
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: 'rgba(219,234,254,0.55)',
  },
  decorCircleRight: {
    position: 'absolute',
    right: -50,
    bottom: 58,
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: 'rgba(191,219,254,0.75)',
  },
  decorStripe: {
    position: 'absolute',
    right: -10,
    top: 76,
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  avatarContainer: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: '#6366f1',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#4f46e5',
    shadowOpacity: 0.26,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 9 },
    elevation: 7,
  },
  avatarText: {
    fontSize: 30,
    fontWeight: '400',
    color: '#fff',
  },
  editAvatarButton: {
    position: 'absolute',
    top: 27,
    right: '36%',
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#64748b',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  profileName: {
    color: '#0f172a',
    fontSize: 21,
    fontWeight: '400',
    marginTop: 16,
    marginBottom: 11,
  },
  contactChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderWidth: 1,
    borderColor: '#e5edff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 8,
    maxWidth: '88%',
  },
  contactText: {
    color: '#2563eb',
    fontSize: 11,
    fontWeight: '400',
  },
  companyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderWidth: 1,
    borderColor: '#e5edff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: '90%',
  },
  companyText: {
    color: '#2563eb',
    fontSize: 11,
    fontWeight: '400',
  },
  profileDivider: {
    width: '100%',
    height: 1,
    backgroundColor: '#cfe0ff',
    marginTop: 22,
    marginBottom: 14,
  },
  infoRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  infoItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minWidth: 0,
  },
  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoLabel: {
    color: '#64748b',
    fontSize: 10,
    fontWeight: '400',
    marginBottom: 2,
  },
  infoValue: {
    color: '#0f172a',
    fontSize: 13,
    fontWeight: '400',
  },
  infoDivider: {
    width: 1,
    height: 42,
    backgroundColor: '#dbeafe',
    marginHorizontal: 8,
  },
  accountHeader: {
    marginTop: 16,
    marginHorizontal: 16,
  },
  sectionTitle: {
    color: '#0f172a',
    fontSize: 17,
    fontWeight: '400',
    paddingHorizontal: 0,
    marginLeft: 0,
    marginBottom: 8,
  },
  sectionUnderline: {
    width: 28,
    height: 3,
    backgroundColor: '#2563eb',
    borderRadius: 999,
  },
  menuGroup: {
    marginTop: 10,
    marginHorizontal: 16,
  },
  menuItem: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  menuIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  menuContent: {
    flex: 1,
    minWidth: 0,
  },
  menuTitle: {
    fontSize: 13,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 4,
  },
  menuSubtitle: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '400',
  },
  menuBadge: {
    maxWidth: 78,
    backgroundColor: '#eef2ff',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginHorizontal: 8,
  },
  menuBadgeText: {
    color: '#4f46e5',
    fontSize: 9,
    fontWeight: '400',
  },
  signOutButton: {
    minHeight: 46,
    marginHorizontal: 16,
    marginTop: 4,
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  signOutText: {
    color: '#ef4444',
    fontSize: 13,
    fontWeight: '400',
  },
});
