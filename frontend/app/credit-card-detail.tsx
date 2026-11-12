import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ImageBackground,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { useAppTheme } from '../theme';
import { configureAuthHeader } from '../lib/auth';
import { getBankTheme, getDisplayBankName } from '../lib/bankThemes';

const CARD_STORAGE_KEY = 'credit_cards';
const PAYMENT_STORAGE_KEY = 'credit_card_payments';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

interface CreditCard {
  id: string;
  employee_id: string;
  cardholder_name: string;
  bank_name?: string;
  brand: string;
  last4: string;
  expiry: string;
  due_date: string;
  nickname: string;
  reminder_enabled: boolean;
  reminder_days_before: number;
  amount_due: number;
  created_at: string;
}

interface CreditCardPayment {
  id: string;
  employee_id: string;
  card_id: string;
  amount: number;
  paid_at: string;
  status: string;
  note: string;
  created_at: string;
}

const renderBankPattern = (pattern: string, accent: string) => (
  <View pointerEvents="none" style={styles.bankPatternLayer}>
    {pattern === 'wave' && [0, 1, 2, 3].map((item) => (
      <View key={`wave-${item}`} style={[styles.bankWaveLine, { borderColor: accent, bottom: 18 + item * 9, opacity: 0.1 + item * 0.04 }]} />
    ))}
    {pattern === 'diagonal' && [0, 1, 2].map((item) => (
      <View key={`diagonal-${item}`} style={[styles.bankDiagonalLine, { backgroundColor: accent, right: 22 + item * 54, opacity: 0.08 + item * 0.03 }]} />
    ))}
    {pattern === 'grid' && [0, 1, 2, 3].map((item) => (
      <View key={`grid-${item}`} style={[styles.bankGridLine, { borderColor: accent, right: 18 + item * 28, bottom: 8 + item * 9, opacity: 0.12 }]} />
    ))}
    {pattern === 'dots' && [0, 1, 2, 3, 4].map((item) => (
      <View key={`dots-${item}`} style={[styles.bankDot, { backgroundColor: accent, right: 24 + item * 18, bottom: 18 + (item % 2) * 18, opacity: 0.12 }]} />
    ))}
    {pattern === 'rings' && [0, 1, 2].map((item) => (
      <View key={`rings-${item}`} style={[styles.bankRing, { borderColor: accent, right: 20 + item * 12, bottom: 18 + item * 10, opacity: 0.08 + item * 0.03 }]} />
    ))}
  </View>
);

export default function CreditCardDetailPage() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [card, setCard] = useState<CreditCard | null>(null);
  const [payments, setPayments] = useState<CreditCardPayment[]>([]);
  const [amountToPay, setAmountToPay] = useState('');
  const [facilityDisabled, setFacilityDisabled] = useState(false);
  const cardId = Array.isArray(params.id) ? params.id[0] : params.id;

  useEffect(() => {
    loadCard();
  }, [cardId]);

  const loadCard = async () => {
    setLoading(true);
    try {
      await configureAuthHeader();
      const currentEmployeeId = JSON.parse((await AsyncStorage.getItem('user')) || '{}')?.employee_id || '';
      const cachedCards: CreditCard[] = JSON.parse((await AsyncStorage.getItem(CARD_STORAGE_KEY)) || '[]')
        .filter((item: CreditCard) => item.employee_id === currentEmployeeId);
      const cachedPayments: CreditCardPayment[] = JSON.parse((await AsyncStorage.getItem(PAYMENT_STORAGE_KEY)) || '[]')
        .filter((item: CreditCardPayment) => item.employee_id === currentEmployeeId);
      let found = cachedCards.find(item => item.id === cardId) || null;
      let paymentRows = cachedPayments;

      const employeeId = currentEmployeeId;
      if (employeeId) {
        const [cardsRes, paymentsRes] = await Promise.all([
          axios.get(`${BACKEND_URL}/api/credit-cards/${employeeId}`),
          axios.get(`${BACKEND_URL}/api/credit-card-payments/${employeeId}`),
        ]);
        const fetchedCards = cardsRes.data.cards || [];
        paymentRows = paymentsRes.data.payments || [];
        found = fetchedCards.find((item: CreditCard) => item.id === cardId) || found;
        await AsyncStorage.setItem(CARD_STORAGE_KEY, JSON.stringify(fetchedCards));
        await AsyncStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(paymentRows));
      }

      setCard(found);
      setPayments(paymentRows.filter(item => item.card_id === cardId));
    } catch (error: any) {
      if (error?.response?.status === 403) {
        setFacilityDisabled(true);
        setCard(null);
        setPayments([]);
        await AsyncStorage.removeItem(CARD_STORAGE_KEY);
        await AsyncStorage.removeItem(PAYMENT_STORAGE_KEY);
        return;
      }
      console.warn('Unable to load card detail, using offline cache.', error);
      const currentEmployeeId = JSON.parse((await AsyncStorage.getItem('user')) || '{}')?.employee_id || '';
      const cachedCards: CreditCard[] = JSON.parse((await AsyncStorage.getItem(CARD_STORAGE_KEY)) || '[]')
        .filter((item: CreditCard) => item.employee_id === currentEmployeeId);
      const cachedPayments: CreditCardPayment[] = JSON.parse((await AsyncStorage.getItem(PAYMENT_STORAGE_KEY)) || '[]')
        .filter((item: CreditCardPayment) => item.employee_id === currentEmployeeId);
      setCard(cachedCards.find(item => item.id === cardId) || null);
      setPayments(cachedPayments.filter(item => item.card_id === cardId));
    } finally {
      setLoading(false);
    }
  };

  const persistCardAfterPayment = async (amount: number) => {
    const savedCards: CreditCard[] = JSON.parse((await AsyncStorage.getItem(CARD_STORAGE_KEY)) || '[]');
    const updatedCards = savedCards.map(item => (
      item.id === card?.id ? { ...item, amount_due: Math.max(0, (item.amount_due || 0) - amount) } : item
    ));
    await AsyncStorage.setItem(CARD_STORAGE_KEY, JSON.stringify(updatedCards));
    setCard(prev => prev ? { ...prev, amount_due: Math.max(0, (prev.amount_due || 0) - amount) } : prev);
  };

  const payCardDue = async () => {
    if (!card) return;
    const amount = parseFloat(amountToPay) || 0;
    if (amount <= 0) {
      showAlert('Invalid amount', 'Please enter a payment amount greater than zero.');
      return;
    }
    showAlert('Coming Soon', 'Final credit card payment is coming soon. You can review card dues now; live debit is not enabled yet.');
    return;
    setPaying(true);
    const paymentRecord: CreditCardPayment = {
      id: String(Date.now()),
      employee_id: card!.employee_id,
      card_id: card!.id,
      amount,
      paid_at: new Date().toISOString(),
      status: 'success',
      note: `Paid using ${card!.brand} •••• ${card!.last4}`,
      created_at: new Date().toISOString(),
    };

    try {
      const response = await axios.post(`${BACKEND_URL}/api/credit-card-payments`, paymentRecord);
      const savedPayment = response.data.payment || paymentRecord;
      const allPayments: CreditCardPayment[] = JSON.parse((await AsyncStorage.getItem(PAYMENT_STORAGE_KEY)) || '[]');
      await AsyncStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify([savedPayment, ...allPayments]));
      await persistCardAfterPayment(amount);
      setPayments(prev => [savedPayment, ...prev]);
      setAmountToPay('');
      showAlert('Payment Successful', `Rs. ${amount.toFixed(2)} has been recorded.`);
    } catch (error: any) {
      if (error?.response?.status === 403) {
        setFacilityDisabled(true);
        showAlert('Facility Unavailable', error.response?.data?.detail || 'Credit Card facility is disabled by Admin for your employer.');
        return;
      }
      console.warn('Could not send payment to backend, saving offline.', error);
      const allPayments: CreditCardPayment[] = JSON.parse((await AsyncStorage.getItem(PAYMENT_STORAGE_KEY)) || '[]');
      await AsyncStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify([paymentRecord, ...allPayments]));
      await persistCardAfterPayment(amount);
      setPayments(prev => [paymentRecord, ...prev]);
      setAmountToPay('');
      showAlert('Payment recorded offline', 'Payment saved locally and will sync when backend is available.');
    } finally {
      setPaying(false);
    }
  };

  if (loading) {
    return <View style={styles.loader}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  if (!card) {
    return (
      <MobileSafeScreen style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: colors.text }]}>Card Detail</Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={styles.emptyState}>
          <MaterialCommunityIcons name="credit-card-off-outline" size={44} color="#94A6A2" />
          <Text style={styles.emptyTitle}>{facilityDisabled ? 'Facility Unavailable' : 'Card not found'}</Text>
          {facilityDisabled ? <Text style={styles.emptyDesc}>Credit Card facility is disabled by Admin for your employer.</Text> : null}
        </View>
      </MobileSafeScreen>
    );
  }

  const bankTheme = getBankTheme(card.bank_name);
  const displayBank = getDisplayBankName(card.bank_name);
  const amountDue = card.amount_due || 0;
  const minimumDue = amountDue > 0 ? Math.min(amountDue, Math.max(100, Math.round(amountDue * 0.05))) : 0;
  const cardContent = (
    <View style={styles.cardArtworkContent}>
      <View style={styles.cardHeaderRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.cardTitle, { color: bankTheme.text }]} numberOfLines={1}>{card.nickname || card.brand}</Text>
          {!bankTheme.cardImage && displayBank ? <Text style={[styles.cardBank, { color: bankTheme.accent }]} numberOfLines={1}>{displayBank}</Text> : null}
        </View>
        <MaterialCommunityIcons name="credit-card" size={24} color={bankTheme.text} />
      </View>
      <Text style={styles.cardNumber}>•••• {card.last4}</Text>
      <View style={styles.cardDetailsRow}>
        <View>
          <Text style={styles.cardDetailTitle}>Holder</Text>
          <Text style={styles.cardDetailText} numberOfLines={1}>{card.cardholder_name}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.cardDetailTitle}>Expires</Text>
          <Text style={styles.cardDetailText}>{card.expiry}</Text>
        </View>
      </View>
    </View>
  );

  return (
    <MobileSafeScreen style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Card Payment</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {bankTheme.cardImage ? (
          <ImageBackground source={bankTheme.cardImage} resizeMode="stretch" imageStyle={styles.cardBackgroundImage} style={[styles.cardItem, { borderColor: bankTheme.border }]}>
            {cardContent}
          </ImageBackground>
        ) : (
          <LinearGradient colors={bankTheme.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.cardItem, { borderColor: bankTheme.border }]}>
            {renderBankPattern(bankTheme.pattern, bankTheme.accent)}
            {cardContent}
          </LinearGradient>
        )}

        <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment Details</Text>
          <View style={styles.detailGrid}>
            <View style={styles.detailBox}>
              <Text style={styles.detailLabel}>Due Date</Text>
              <Text style={styles.detailValue}>{card.due_date || '-'}</Text>
            </View>
            <View style={styles.detailBox}>
              <Text style={styles.detailLabel}>Minimum Due</Text>
              <Text style={styles.detailValue}>₹{minimumDue.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.detailBoxWide}>
              <Text style={styles.detailLabel}>Amount Due</Text>
              <Text style={styles.amountValue}>₹{amountDue.toLocaleString('en-IN')}</Text>
            </View>
          </View>

          <View style={[styles.inputBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder="Amount to pay"
              placeholderTextColor="#94A6A2"
              keyboardType="numeric"
              value={amountToPay}
              onChangeText={setAmountToPay}
            />
          </View>
          <View style={styles.comingSoonBanner}>
            <MaterialCommunityIcons name="progress-clock" size={20} color="#92400e" />
            <Text style={styles.comingSoonText}>
              Final payment is coming soon. Card viewing and reminders remain available.
            </Text>
          </View>
          <TouchableOpacity style={[styles.payButton, { backgroundColor: colors.primary }]} onPress={payCardDue} disabled={paying}>
            {paying ? <ActivityIndicator color="#fff" /> : <Text style={styles.payButtonText}>Payment Coming Soon</Text>}
          </TouchableOpacity>
        </View>

        <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent Payments</Text>
          {payments.length === 0 ? (
            <Text style={styles.emptyDesc}>No payments recorded for this card.</Text>
          ) : payments.slice(0, 5).map(payment => (
            <View key={payment.id} style={styles.paymentRow}>
              <View>
                <Text style={[styles.paymentTitle, { color: colors.text }]}>₹{payment.amount.toFixed(2)}</Text>
                <Text style={styles.paymentMeta}>{new Date(payment.paid_at).toLocaleDateString('en-IN')}</Text>
              </View>
              <Text style={styles.paymentStatus}>{payment.status}</Text>
            </View>
          ))}
        </View>
        <View style={{ height: 80 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 18, borderBottomWidth: 1 },
  backButton: { padding: 4 },
  title: { fontSize: 18, fontWeight: '400' },
  content: { flex: 1, padding: 20 },
  cardItem: { borderRadius: 16, padding: 16, borderWidth: 1, overflow: 'hidden', minHeight: 198, marginBottom: 20 },
  cardBackgroundImage: { borderRadius: 16 },
  cardArtworkContent: { flex: 1, justifyContent: 'flex-end', minHeight: 166, paddingTop: 70 },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: '400' },
  cardBank: { fontSize: 11, fontWeight: '400', marginTop: 3, textTransform: 'uppercase' },
  cardNumber: { color: '#F3F7F5', fontSize: 18, letterSpacing: 4, marginBottom: 14 },
  cardDetailsRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  cardDetailTitle: { color: '#94A6A2', fontSize: 11, textTransform: 'uppercase', marginBottom: 4 },
  cardDetailText: { color: '#F3F7F5', fontSize: 14, fontWeight: '400', maxWidth: 190 },
  section: { marginBottom: 20, borderWidth: 1, borderRadius: 16, padding: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '400', marginBottom: 14 },
  detailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  detailBox: { flex: 1, minWidth: 120, backgroundColor: '#F3F7F5', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E7EEEB' },
  detailBoxWide: { width: '100%', backgroundColor: '#E4F0EE', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#CFE8DD' },
  detailLabel: { color: '#5E7370', fontSize: 12, fontWeight: '400', marginBottom: 5 },
  detailValue: { color: '#0E2321', fontSize: 15, fontWeight: '400' },
  amountValue: { color: '#12554F', fontSize: 24, fontWeight: '400' },
  inputBox: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 12, backgroundColor: '#fff' },
  input: { fontSize: 15, minHeight: 40 },
  comingSoonBanner: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: 14, padding: 12, marginBottom: 12 },
  comingSoonText: { flex: 1, color: '#92400e', fontSize: 12, lineHeight: 17, fontWeight: '400' },
  payButton: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', justifyContent: 'center' },
  payButtonText: { fontSize: 15, fontWeight: '400', color: '#fff' },
  paymentRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#E7EEEB', marginBottom: 12, backgroundColor: '#fff' },
  paymentTitle: { fontSize: 15, fontWeight: '400' },
  paymentMeta: { fontSize: 12, color: '#5E7370', marginTop: 4 },
  paymentStatus: { fontSize: 12, color: '#12554F', fontWeight: '400' },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 },
  emptyTitle: { fontSize: 16, fontWeight: '400', color: '#0E2321', marginTop: 12 },
  emptyDesc: { fontSize: 13, color: '#5E7370', lineHeight: 20 },
  bankPatternLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  bankWaveLine: { position: 'absolute', width: 250, height: 72, right: -58, borderTopWidth: 1, borderRadius: 130, transform: [{ rotate: '-9deg' }] },
  bankDiagonalLine: { position: 'absolute', width: 28, height: 220, top: -42, borderRadius: 20, transform: [{ rotate: '34deg' }] },
  bankGridLine: { position: 'absolute', width: 84, height: 84, borderWidth: 1, transform: [{ rotate: '45deg' }] },
  bankDot: { position: 'absolute', width: 9, height: 9, borderRadius: 999 },
  bankRing: { position: 'absolute', width: 92, height: 92, borderRadius: 999, borderWidth: 1 },
});