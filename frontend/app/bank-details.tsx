import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Animated,
  Easing,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BACKEND_URL } from "../constants";
import LendingPartner from '../components/LendingPartner';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintSoft: '#EBF7F0',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

export default function BankDetails() {
  const [loading, setLoading] = useState(true);
  const [bankInfo, setBankInfo] = useState<any>(null);
  const [employeeId, setEmployeeId] = useState('');

  const coinSpin = useRef(new Animated.Value(0)).current;
  const enterY = useRef(new Animated.Value(20)).current;
  const enterOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => { loadEmployeeAndFetch(); }, []);

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.timing(coinSpin, { toValue: 1, duration: 4200, easing: Easing.linear, useNativeDriver: true }),
    );
    Animated.parallel([
      Animated.timing(enterY, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(enterOpacity, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [coinSpin, enterY, enterOpacity]);

  const spinDeg = coinSpin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  const loadEmployeeAndFetch = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        await fetchBankDetails(parsed.employee_id);
      }
    } catch (error) {
      setLoading(false);
    }
  };

  const fetchBankDetails = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) { setLoading(false); return; }
    // Show only the user's real details. (Before: IFSC and branch were always a fake HDFC
    // Koramangala branch, and a fake account was shown when nothing was saved or loading failed.)
    const mask = (acc: string) => {
      const digits = String(acc || '').replace(/\s+/g, '');
      return digits.length > 4 ? `XXXX XXXX ${digits.slice(-4)}` : digits;
    };
    try {
      const response = await axios.get(`${BACKEND_URL}/api/employee/${id}`);
      const emp = response.data?.employee || response.data || {};
      setBankInfo({
        bankName: emp.bank_name || 'Bank not added yet',
        accountNumber: emp.bank_account ? mask(emp.bank_account) : 'Not added',
        ifsc: emp.ifsc_code || 'Not added',
        branch: emp.bank_branch || '—',
        accountType: emp.account_type || 'Bank account',
      });
    } catch (error) {
      setBankInfo({
        bankName: 'Could not load bank details',
        accountNumber: '—',
        ifsc: '—',
        branch: '—',
        accountType: 'Please try again',
      });
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={C.mint} />
      </View>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Bank details</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: enterOpacity, transform: [{ translateY: enterY }] }}>
          <LinearGradient
            colors={[C.teal900, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.bankCard}
          >
            <View style={styles.bankHeader}>
              <View style={styles.bankIconWrap}>
                <Animated.View style={[styles.coinRing, { transform: [{ rotate: spinDeg }] }]} />
                <MaterialCommunityIcons name="bank" size={26} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.bankLabel}>PRIMARY BANK</Text>
                <Text style={styles.bankName}>{bankInfo?.bankName}</Text>
              </View>
            </View>
            <Text style={styles.accountNumber}>{bankInfo?.accountNumber}</Text>
            <View style={styles.accountTypeRow}>
              <View style={styles.accountTypeChip}>
                <Ionicons name="checkmark-circle" size={12} color={C.teal900} />
                <Text style={styles.accountTypeText}>{bankInfo?.accountType}</Text>
              </View>
            </View>
          </LinearGradient>

          <View style={styles.detailsSection}>
            <Text style={styles.sectionTitle}>Account details</Text>

            <DetailRow label="Account holder" value="John Doe" />
            <DetailRow label="Account number" value={bankInfo?.accountNumber} copyable />
            <DetailRow label="IFSC code" value={bankInfo?.ifsc} copyable />
            <DetailRow label="Branch" value={bankInfo?.branch} last />
          </View>

          <View style={styles.infoCard}>
            <Ionicons name="shield-checkmark" size={20} color={C.teal700} />
            <Text style={styles.infoText}>
              Your bank details are verified and secured. Salary and advances will be credited to this account.
            </Text>
          </View>

          <TouchableOpacity style={styles.supportButton} activeOpacity={0.8}>
            <Ionicons name="help-circle-outline" size={18} color={C.inkDim} />
            <Text style={styles.supportText}>Need to update bank details? Contact HR</Text>
          </TouchableOpacity>
        </Animated.View>
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

function DetailRow({ label, value, copyable, last }: { label: string; value?: string; copyable?: boolean; last?: boolean }) {
  return (
    <View style={[styles.detailItem, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.detailLabel}>{label}</Text>
      <View style={styles.detailRow}>
        <Text style={styles.detailValue}>{value}</Text>
        {copyable ? (
          <TouchableOpacity activeOpacity={0.7}>
            <Ionicons name="copy-outline" size={16} color={C.mint} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  backButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.teal900 },
  content: { padding: 20, paddingBottom: 48 },
  bankCard: { borderRadius: 18, padding: 22, marginBottom: 20, shadowColor: C.teal900, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.24, shadowRadius: 20, elevation: 8 },
  bankHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 22 },
  bankIconWrap: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  coinRing: { position: 'absolute', width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(231,169,60,0.9)' },
  bankLabel: { fontSize: 10, letterSpacing: 1.2, color: 'rgba(255,255,255,0.65)', fontWeight: '700' },
  bankName: { fontSize: 18, fontWeight: '700', color: '#fff', marginTop: 3 },
  accountNumber: { fontSize: 22, fontWeight: '700', color: '#fff', letterSpacing: 3, marginBottom: 12 },
  accountTypeRow: { flexDirection: 'row' },
  accountTypeChip: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', backgroundColor: C.gold, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  accountTypeText: { fontSize: 12, color: C.teal900, fontWeight: '700' },
  detailsSection: { backgroundColor: C.card, borderRadius: 16, padding: 18, marginBottom: 16, borderWidth: 1, borderColor: C.line },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: C.teal900, marginBottom: 8 },
  detailItem: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  detailLabel: { fontSize: 12, color: C.inkDim, marginBottom: 4, fontWeight: '600' },
  detailRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  detailValue: { fontSize: 15, fontWeight: '600', color: C.teal900 },
  infoCard: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: C.mintSoft, borderRadius: 14, padding: 14, gap: 10, marginBottom: 16, borderWidth: 1, borderColor: C.mintLight },
  infoText: { flex: 1, fontSize: 12.5, color: C.teal700, lineHeight: 18 },
  supportButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: 14, gap: 8, marginBottom: 24 },
  supportText: { fontSize: 13, color: C.inkDim, fontWeight: '500' },
});
