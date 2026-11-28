import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  ImageBackground,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from '../constants';
import { useAppTheme } from '../theme';
import { configureAuthHeader } from '../lib/auth';
import { getBankTheme, getDisplayBankName } from '../lib/bankThemes';
import { LinearGradient } from 'expo-linear-gradient';
import LendingPartner from '../components/LendingPartner';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

const CARD_STORAGE_KEY = 'credit_cards';
const PAYMENT_STORAGE_KEY = 'credit_card_payments';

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

export default function CreditCardPage() {
  const { colors } = useAppTheme();
  const [loading, setLoading] = useState(true);
  const [employeeId, setEmployeeId] = useState('');
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [payments, setPayments] = useState<CreditCardPayment[]>([]);
  const [amountToPay, setAmountToPay] = useState('');
  const [addingCard, setAddingCard] = useState(false);
  const [userName, setUserName] = useState('');
  const [cardholderName, setCardholderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [nickname, setNickname] = useState('');
  const [amountDue, setAmountDue] = useState('0');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderDaysBefore, setReminderDaysBefore] = useState('3');
  const [offlineMode, setOfflineMode] = useState(false);
  const [facilityDisabled, setFacilityDisabled] = useState(false);
  const [showDueDatePicker, setShowDueDatePicker] = useState(false);

  useEffect(() => {
    loadUserAndCards();
  }, []);

  const parseUser = async () => {
    const userData = await AsyncStorage.getItem('user');
    if (!userData) return null;
    return JSON.parse(userData);
  };

  const loadUserAndCards = async () => {
    setLoading(true);
    // Kept outside "try" so the offline fallback below can use it (it used to crash with "user is not defined").
    let currentEmployeeId = '';
    try {
      await configureAuthHeader();
      const user = await parseUser();
      if (!user) {
        showAlert('Not Authenticated', 'Please login first.');
        router.replace('/');
        return;
      }
      currentEmployeeId = user.employee_id || '';
      setEmployeeId(user.employee_id || '');
      const defaultName = user.name || '';
      setUserName(defaultName);
      setCardholderName(defaultName);
      const [cardsRes, paymentsRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/credit-cards/${user.employee_id}`),
        axios.get(`${BACKEND_URL}/api/credit-card-payments/${user.employee_id}`),
      ]);
      const fetchedCards = cardsRes.data.cards || [];
      const fetchedPayments = paymentsRes.data.payments || [];
      setCards(fetchedCards);
      setPayments(fetchedPayments);
      await AsyncStorage.setItem(CARD_STORAGE_KEY, JSON.stringify(fetchedCards));
      await AsyncStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(fetchedPayments));
      setOfflineMode(false);
    } catch (error: any) {
      if (error?.response?.status === 403) {
        setFacilityDisabled(true);
        setOfflineMode(false);
        setCards([]);
        setPayments([]);
        await AsyncStorage.removeItem(CARD_STORAGE_KEY);
        await AsyncStorage.removeItem(PAYMENT_STORAGE_KEY);
        return;
      }
      console.warn('Credit card backend unavailable, using offline cache.', error);
      setOfflineMode(true);
      const savedCards = JSON.parse((await AsyncStorage.getItem(CARD_STORAGE_KEY)) || '[]')
        .filter((card: CreditCard) => card.employee_id === currentEmployeeId);
      const savedPayments = JSON.parse((await AsyncStorage.getItem(PAYMENT_STORAGE_KEY)) || '[]')
        .filter((payment: CreditCardPayment) => payment.employee_id === currentEmployeeId);
      setCards(savedCards);
      setPayments(savedPayments);
    } finally {
      setLoading(false);
    }
  };

  const detectCardBrand = (number: string) => {
    if (number.startsWith('4')) return 'Visa';
    if (number.startsWith('5')) return 'Mastercard';
    if (number.startsWith('3')) return 'Amex';
    return 'Card';
  };

  const formatExpiry = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6);
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  };

  const isValidExpiry = (value: string) => {
    const match = value.match(/^(0[1-9]|1[0-2])\/\d{4}$/);
    if (!match) return false;
    const [monthText, yearText] = value.split('/');
    const expiryDate = new Date(parseInt(yearText, 10), parseInt(monthText, 10), 0, 23, 59, 59);
    return expiryDate >= new Date();
  };

  const resetForm = () => {
    setCardholderName(userName);
    setBankName('');
    setCardNumber('');
    setExpiry('');
    setDueDate('');
    setShowDueDatePicker(false);
    setNickname('');
    setAmountDue('0');
    setReminderEnabled(true);
    setReminderDaysBefore('3');
  };

  const persistCards = async (updatedCards: CreditCard[]) => {
    setCards(updatedCards);
    await AsyncStorage.setItem(CARD_STORAGE_KEY, JSON.stringify(updatedCards));
  };

  const persistPayments = async (updatedPayments: CreditCardPayment[]) => {
    setPayments(updatedPayments);
    await AsyncStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(updatedPayments));
  };

  const addCard = async () => {
    if (!cardholderName.trim() || !bankName.trim() || !cardNumber.trim() || !expiry.trim() || !dueDate.trim()) {
      showAlert('Missing fields', 'Please fill in cardholder name, bank name, card number, expiry and due date.');
      return;
    }
    if (cardNumber.replace(/\s+/g, '').length < 12) {
      showAlert('Invalid card number', 'Enter at least 12 digits.');
      return;
    }
    if (!isValidExpiry(expiry.trim())) {
      showAlert('Invalid expiry', 'Enter card expiry in MM/YYYY format.');
      return;
    }
    const newCard: CreditCard = {
      id: String(Date.now()),
      employee_id: employeeId,
      cardholder_name: cardholderName.trim(),
      bank_name: bankName.trim(),
      brand: detectCardBrand(cardNumber.trim()),
      last4: cardNumber.trim().slice(-4),
      expiry: expiry.trim(),
      due_date: dueDate.trim(),
      nickname: nickname.trim() || 'My Credit Card',
      reminder_enabled: reminderEnabled,
      reminder_days_before: parseInt(reminderDaysBefore, 10) || 3,
      amount_due: parseFloat(amountDue) || 0,
      created_at: new Date().toISOString(),
    };

    try {
      const response = await axios.post(`${BACKEND_URL}/api/credit-cards`, newCard);
      const savedCard = response.data.card || newCard;
      const updated = [...cards, savedCard];
      await persistCards(updated);
      showAlert('Saved', 'Credit card added successfully.');
      setAddingCard(false);
      resetForm();
    } catch (error: any) {
      if (error?.response?.status === 403) {
        setFacilityDisabled(true);
        showAlert('Facility Unavailable', error.response?.data?.detail || 'Credit Card facility is disabled by Admin for your employer.');
        return;
      }
      console.warn('Could not save card to backend, saving offline instead.', error);
      const updated = [...cards, newCard];
      await persistCards(updated);
      showAlert('Offline Save', 'Card saved locally and will sync when backend is available.');
      setAddingCard(false);
      resetForm();
    }
  };

  const getDaysLeft = (dueDateValue: string) => {
    const d = new Date(dueDateValue);
    if (Number.isNaN(d.getTime())) return null;
    return Math.ceil((d.getTime() - Date.now()) / 86400000);
  };

  return (
    <MobileSafeScreen style={[styles.container, { backgroundColor: colors.background }]}> 
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}> 
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Credit Card Manager</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {facilityDisabled ? (
          <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.emptyCard}>
              <MaterialCommunityIcons name="credit-card-off-outline" size={48} color="#94A6A2" />
              <Text style={styles.emptyTitle}>Facility Unavailable</Text>
              <Text style={styles.emptyDesc}>Credit Card facility is disabled by Admin for your employer.</Text>
            </View>
          </View>
        ) : (
        <>
        {offlineMode && (
          <View style={[styles.notice, { backgroundColor: '#E4F0EE', borderColor: '#12554F' }]}> 
            <Ionicons name="cloud-offline-outline" size={18} color="#0B3B3A" />
            <Text style={[styles.noticeText, { color: '#0B3B3A' }]}>Backend unavailable, using offline cache.</Text>
          </View>
        )}

        <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
          <View style={styles.sectionHeading}> 
            <Text style={[styles.sectionTitle, { color: colors.text }]}>My Credit Cards</Text>
            <TouchableOpacity onPress={() => {
              const nextAdding = !addingCard;
              setAddingCard(nextAdding);
              if (nextAdding && !cardholderName.trim()) setCardholderName(userName);
            }}>
              <Text style={[styles.sectionAction, { color: colors.primary }]}>+ Add Card</Text>
            </TouchableOpacity>
          </View>
          {cards.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialCommunityIcons name="credit-card-outline" size={40} color="#94A6A2" />
              <Text style={styles.emptyTitle}>No saved credit cards yet</Text>
              <Text style={styles.emptyDesc}>Add your credit card details and set a due date reminder.</Text>
            </View>
          ) : (
            cards.map(card => {
              const daysLeft = getDaysLeft(card.due_date);
              const urgent = daysLeft !== null && daysLeft <= 7;
              const bankTheme = getBankTheme(card.bank_name);
              const displayBank = getDisplayBankName(card.bank_name);
              const cardContent = (
                <View style={styles.cardArtworkContent}>
                  <View style={styles.cardRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.cardTitle, { color: bankTheme.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>{card.nickname}</Text>
                      {!bankTheme.cardImage && displayBank ? (
                        <Text style={[styles.cardBank, { color: bankTheme.accent }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62}>
                          {displayBank}
                        </Text>
                      ) : null}
                      <Text style={[styles.cardSub, { color: bankTheme.muted }]} numberOfLines={1}>{card.brand} •••• {card.last4}</Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: urgent ? '#FBE3E1' : 'rgba(255,255,255,0.9)' }]}>
                      <Text style={[styles.badgeText, { color: urgent ? '#B3483F' : '#1E7A72' }]}>{daysLeft !== null ? `${daysLeft}d left` : 'No due date'}</Text>
                    </View>
                  </View>
                  <View style={styles.cardRow}> 
                    <Text style={[styles.cardMeta, { color: bankTheme.muted }]}>Expiry: {card.expiry || '—'}</Text>
                    <Text style={[styles.cardMeta, { color: bankTheme.muted }]}>Due: {card.due_date || '—'}</Text>
                  </View>
                  <View style={styles.cardRow}> 
                    <Text style={[styles.cardMeta, { color: bankTheme.muted }]}>Amount due: ₹{card.amount_due.toFixed(2)}</Text>
                    <View style={styles.reminderRow}>
                      <Text style={[styles.cardMeta, { color: bankTheme.muted }]}>Reminder</Text>
                      <Switch value={card.reminder_enabled} onValueChange={async value => {
                        const updated = cards.map(c => c.id === card.id ? { ...c, reminder_enabled: value } : c);
                        await persistCards(updated);
                      }} thumbColor={card.reminder_enabled ? '#12554F' : '#fff'} trackColor={{ false: '#E7EEEB', true: '#CFE8DD' }} />
                    </View>
                  </View>
                </View>
              );
              return (
                <TouchableOpacity
                  key={card.id}
                  style={styles.cardPressable}
                  onPress={() => router.push({ pathname: '/credit-card-detail', params: { id: card.id } })}
                  activeOpacity={0.8}
                >
                  {bankTheme.cardImage ? (
                    <ImageBackground
                      source={bankTheme.cardImage}
                      resizeMode="stretch"
                      imageStyle={styles.cardBackgroundImage}
                      style={[
                        styles.cardItem,
                        { borderColor: bankTheme.border },
                      ]}
                    >
                      {cardContent}
                    </ImageBackground>
                  ) : (
                    <LinearGradient
                      colors={bankTheme.gradient}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={[
                        styles.cardItem,
                        { borderColor: bankTheme.border },
                      ]}
                    >
                      {renderBankPattern(bankTheme.pattern, bankTheme.accent)}
                      {cardContent}
                    </LinearGradient>
                  )}
                </TouchableOpacity>
              );
            })
          )}
        </View>

        {addingCard && (
          <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Add New Card</Text>
            <View style={[styles.inputBox, { borderColor: colors.border, backgroundColor: colors.background }]}> 
              <TextInput style={[styles.input, { color: colors.text }]} placeholder={userName || 'Cardholder Name'} placeholderTextColor="#94A6A2" value={cardholderName} onChangeText={setCardholderName} />
            </View>
            <View style={[styles.inputBox, { borderColor: colors.border, backgroundColor: colors.background }]}> 
              <TextInput style={[styles.input, { color: colors.text }]} placeholder="Bank Name" placeholderTextColor="#94A6A2" value={bankName} onChangeText={setBankName} autoCapitalize="words" />
            </View>
            <View style={[styles.inputBox, { borderColor: colors.border, backgroundColor: colors.background }]}> 
              <TextInput style={[styles.input, { color: colors.text }]} placeholder="Card Number" placeholderTextColor="#94A6A2" value={cardNumber} onChangeText={setCardNumber} keyboardType="numeric" maxLength={19} />
            </View>
            <View style={styles.rowInputs}> 
              <View style={[styles.inputBox, { flex: 1, borderColor: colors.border, backgroundColor: colors.background }]}> 
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  placeholder="MM/YYYY"
                  placeholderTextColor="#94A6A2"
                  value={expiry}
                  onChangeText={(value) => setExpiry(formatExpiry(value))}
                  keyboardType="numeric"
                  maxLength={7}
                />
              </View>
              <View style={{ flex: 1 }}>
                <TouchableOpacity
                  style={[styles.dateField, { borderColor: colors.border, backgroundColor: colors.background }]}
                  onPress={() => setShowDueDatePicker(!showDueDatePicker)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="calendar-outline" size={18} color="#5E7370" />
                  <Text style={[styles.dateFieldText, { color: dueDate ? colors.text : '#94A6A2' }]}>
                    {dueDate || 'Due Date'}
                  </Text>
                  <Ionicons name={showDueDatePicker ? 'chevron-up' : 'chevron-down'} size={16} color="#94A6A2" />
                </TouchableOpacity>
              </View>
            </View>
            {showDueDatePicker && (
              <View style={[styles.calendarBox, { borderColor: colors.border }]}>
                <Calendar
                  current={dueDate || new Date().toISOString().slice(0, 10)}
                  minDate={new Date().toISOString().slice(0, 10)}
                  markedDates={dueDate ? { [dueDate]: { selected: true, selectedColor: colors.primary, selectedTextColor: '#fff' } } : {}}
                  onDayPress={(day) => {
                    setDueDate(day.dateString);
                    setShowDueDatePicker(false);
                  }}
                  theme={{ todayTextColor: colors.primary, arrowColor: colors.primary, selectedDayBackgroundColor: colors.primary }}
                />
              </View>
            )}
            <View style={[styles.inputBox, { borderColor: colors.border, backgroundColor: colors.background }]}> 
              <TextInput style={[styles.input, { color: colors.text }]} placeholder="Card Nickname" placeholderTextColor="#94A6A2" value={nickname} onChangeText={setNickname} />
            </View>
            <View style={[styles.inputBox, { borderColor: colors.border, backgroundColor: colors.background }]}> 
              <TextInput style={[styles.input, { color: colors.text }]} placeholder="Current amount due" placeholderTextColor="#94A6A2" keyboardType="numeric" value={amountDue} onChangeText={setAmountDue} />
            </View>
            <View style={styles.rowInputs}> 
              <View style={styles.reminderControl}>
                <Text style={[styles.reminderText, { color: colors.text }]}>Reminder</Text>
                <Switch
                  value={reminderEnabled}
                  onValueChange={setReminderEnabled}
                  thumbColor={reminderEnabled ? '#12554F' : '#fff'}
                  trackColor={{ false: '#E7EEEB', true: '#CFE8DD' }}
                />
              </View>
              <View style={[styles.inputBox, { flex: 1, borderColor: colors.border, backgroundColor: colors.background }]}> 
                <TextInput style={[styles.input, { color: colors.text }]} placeholder="Days before due" placeholderTextColor="#94A6A2" keyboardType="numeric" value={reminderDaysBefore} onChangeText={setReminderDaysBefore} />
              </View>
            </View>
            <TouchableOpacity style={[styles.payButton, { backgroundColor: colors.primary }]} onPress={addCard} disabled={loading}> 
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.payButtonText}>Save Card</Text>}
            </TouchableOpacity>
          </View>
        )}

        <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
          <View style={styles.sectionHeading}> 
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent Payments</Text>
          </View>
          {payments.length === 0 ? (
            <Text style={[styles.emptyDesc, { color: colors.muted }]}>No payments recorded yet.</Text>
          ) : (
            payments.slice(0, 5).map(payment => (
              <View key={payment.id} style={styles.paymentRow}> 
                <View>
                  <Text style={[styles.paymentTitle, { color: colors.text }]}>₹{payment.amount.toFixed(2)}</Text>
                  <Text style={styles.paymentMeta}>{new Date(payment.paid_at).toLocaleDateString('en-IN')} • {payment.note}</Text>
                </View>
                <Text style={styles.paymentStatus}>{payment.status}</Text>
              </View>
            ))
          )}
        </View>

        <View style={{ height: 80 }} />
        </>
        )}
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 18, borderBottomWidth: 1 },
  backButton: { padding: 4 },
  title: { fontSize: 18, fontWeight: '400' },
  content: { flex: 1, padding: 20 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 20 },
  noticeText: { flex: 1, fontSize: 13, fontWeight: '400' },
  section: { marginBottom: 20, borderWidth: 1, borderRadius: 16, padding: 16 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '400' },
  sectionAction: { fontSize: 14, fontWeight: '400' },
  emptyCard: { alignItems: 'center', justifyContent: 'center', padding: 30 },
  emptyTitle: { fontSize: 16, fontWeight: '400', color: '#0E2321', marginTop: 12 },
  emptyDesc: { fontSize: 13, color: '#5E7370', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  cardPressable: { marginBottom: 12, width: '100%' },
  cardItem: { borderRadius: 14, padding: 16, borderWidth: 1, borderColor: '#E7EEEB', backgroundColor: '#fff', overflow: 'hidden', minHeight: 196 },
  cardItemSelected: { borderWidth: 2 },
  cardArtworkContent: {
    flex: 1,
    justifyContent: 'flex-end',
    minHeight: 164,
    paddingTop: 76,
  },
  cardBackgroundImage: {
    borderRadius: 14,
  },
  bankPatternLayer: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    overflow: 'hidden',
  },
  bankWaveLine: {
    position: 'absolute',
    width: 250,
    height: 72,
    right: -58,
    borderTopWidth: 1,
    borderRadius: 130,
    transform: [{ rotate: '-9deg' }],
  },
  bankDiagonalLine: {
    position: 'absolute',
    width: 28,
    height: 220,
    top: -42,
    borderRadius: 20,
    transform: [{ rotate: '34deg' }],
  },
  bankGridLine: {
    position: 'absolute',
    width: 84,
    height: 84,
    borderWidth: 1,
    transform: [{ rotate: '45deg' }],
  },
  bankDot: {
    position: 'absolute',
    width: 9,
    height: 9,
    borderRadius: 999,
  },
  bankRing: {
    position: 'absolute',
    width: 92,
    height: 92,
    borderRadius: 999,
    borderWidth: 1,
  },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '400', flexShrink: 1 },
  cardBank: { fontSize: 11, lineHeight: 14, fontWeight: '400', marginTop: 3, textTransform: 'uppercase', flexShrink: 1 },
  cardSub: { fontSize: 13, color: '#E7EEEB', marginTop: 4, flexShrink: 1 },
  cardMeta: { fontSize: 12, color: '#E7EEEB' },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, flexShrink: 0 },
  badgeText: { fontSize: 11, fontWeight: '400' },
  reminderRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputBox: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 12, backgroundColor: '#fff' },
  input: { fontSize: 15, minHeight: 40 },
  dateField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
    minHeight: 62,
  },
  dateFieldText: { flex: 1, fontSize: 15, fontWeight: '400' },
  calendarBox: { borderWidth: 1, borderRadius: 14, overflow: 'hidden', marginBottom: 12 },
  rowInputs: { flexDirection: 'row', gap: 12 },
  reminderControl: { flex: 1, justifyContent: 'space-between', backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#E7EEEB', padding: 14 },
  reminderText: { fontSize: 13, fontWeight: '400', marginBottom: 10 },
  payButton: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  payButtonText: { fontSize: 15, fontWeight: '400', color: '#fff' },
  payHint: { fontSize: 13, color: '#5E7370', marginBottom: 10 },
  paymentRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#E7EEEB', marginBottom: 12, backgroundColor: '#fff' },
  paymentTitle: { fontSize: 15, fontWeight: '400' },
  paymentMeta: { fontSize: 12, color: '#5E7370', marginTop: 4 },
  paymentStatus: { fontSize: 12, color: '#12554F', fontWeight: '400' },
});

