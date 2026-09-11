import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Calendar } from 'react-native-calendars';
import * as DocumentPicker from 'expo-document-picker';
import { BACKEND_URL } from '../constants';

const showAlert = (title: string, message: string) =>
  Platform.OS === 'web' ? window.alert(`${title}\n${message}`) : Alert.alert(title, message);

type Step = 'trip' | 'expenses' | 'review';
type ExpenseType = 'hotel' | 'conveyance' | 'meals' | 'other';
type DateTarget = 'startDate' | 'endDate' | 'checkIn' | 'checkOut' | 'convDate' | 'mealDate';

interface TripInfo {
  title: string;
  fromCity: string;
  toCity: string;
  startDate: string;
  endDate: string;
  intercityMode: string;
  purpose: string;
}

interface ExpenseItem {
  id: string;
  type: ExpenseType;
  amount: string;
  hotelName?: string;
  checkIn?: string;
  checkOut?: string;
  nights?: string;
  convFrom?: string;
  convTo?: string;
  convMode?: string;
  convDate?: string;
  mealType?: string;
  vendor?: string;
  mealDate?: string;
  description?: string;
}

const INTERCITY_MODES = [
  { id: 'flight', label: 'Flight', icon: 'airplane' },
  { id: 'train', label: 'Train', icon: 'train' },
  { id: 'bus', label: 'Bus', icon: 'bus' },
  { id: 'own_car', label: 'Own Car', icon: 'car' },
  { id: 'cab', label: 'Cab', icon: 'taxi' },
];

const EXPENSE_TYPES: { id: ExpenseType; label: string; icon: string; color: string; bg: string }[] = [
  { id: 'hotel', label: 'Hotel', icon: 'bed', color: '#7c3aed', bg: '#ede9fe' },
  { id: 'conveyance', label: 'Local Travel', icon: 'car-clock', color: '#2563eb', bg: '#dbeafe' },
  { id: 'meals', label: 'Meals', icon: 'food', color: '#2563eb', bg: '#dbeafe' },
  { id: 'other', label: 'Other', icon: 'dots-horizontal', color: '#64748b', bg: '#f1f5f9' },
];

const LOCAL_MODES = ['Cab', 'Auto', 'Bus', 'Metro', 'Own Vehicle', 'Other'];
const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Tea/Coffee'];
const LOCATION_PRESETS = ['Airport', 'Hotel', 'Office', 'Client Site', 'Railway Station', 'Bus Stand', 'Other'];

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function formatIsoToDisplay(isoDate: string) {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatDisplayToIso(displayDate: string) {
  if (!displayDate) return '';
  const parts = displayDate.split('/');
  if (parts.length !== 3) return displayDate;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

function parseDisplayDate(displayDate: string) {
  const isoDate = formatDisplayToIso(displayDate);
  const date = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function calculateNights(checkIn?: string, checkOut?: string) {
  if (!checkIn || !checkOut) return '';
  const checkInDate = parseDisplayDate(checkIn);
  const checkOutDate = parseDisplayDate(checkOut);
  if (!checkInDate || !checkOutDate) return '';
  const diffMs = checkOutDate.getTime() - checkInDate.getTime();
  const nights = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  return nights > 0 ? String(nights) : '';
}

export default function TravelRequest() {
  const [employeeId, setEmployeeId] = useState('');
  const [step, setStep] = useState<Step>('trip');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [trip, setTrip] = useState<TripInfo>({
    title: '',
    fromCity: '',
    toCity: '',
    startDate: '',
    endDate: '',
    intercityMode: '',
    purpose: '',
  });
  const [items, setItems] = useState<ExpenseItem[]>([]);
  const [receipt, setReceipt] = useState<any>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addType, setAddType] = useState<ExpenseType>('hotel');
  const [newItem, setNewItem] = useState<Partial<ExpenseItem>>({ type: 'hotel', amount: '' });
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [dateTarget, setDateTarget] = useState<DateTarget>('startDate');

  useEffect(() => {
    AsyncStorage.getItem('user').then((data) => {
      if (data) {
        const parsed = JSON.parse(data);
        setEmployeeId(parsed.employee_id || '');
      }
    });
  }, []);

  const updateTrip = (key: keyof TripInfo, value: string) => {
    setTrip((current) => ({ ...current, [key]: value }));
  };

  const updateNewItem = (patch: Partial<ExpenseItem>) => {
    setNewItem((current) => {
      const updated = { ...current, ...patch };
      if ('checkIn' in patch || 'checkOut' in patch) {
        updated.nights = calculateNights(updated.checkIn, updated.checkOut);
      }
      return updated;
    });
  };

  const openDatePicker = (target: DateTarget) => {
    setDateTarget(target);
    setShowDatePicker(true);
  };

  const getCurrentDateValue = () => {
    if (dateTarget === 'startDate' || dateTarget === 'endDate') return trip[dateTarget];
    return (newItem[dateTarget] as string) || '';
  };

  const handleDateSelect = (isoDate: string) => {
    const displayDate = formatIsoToDisplay(isoDate);
    if (dateTarget === 'startDate' || dateTarget === 'endDate') {
      updateTrip(dateTarget, displayDate);
    } else {
      updateNewItem({ [dateTarget]: displayDate } as Partial<ExpenseItem>);
    }
    setShowDatePicker(false);
  };

  const totalAmount = items.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

  const pickReceipt = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled) {
      const file = result.assets[0];
      setReceipt({ name: file.name, size: file.size || 0, mimeType: file.mimeType || '', uri: file.uri });
    }
  };

  const isDateWithinTrip = (displayDate: string) => {
    const itemDate = parseDisplayDate(displayDate);
    const startDate = parseDisplayDate(trip.startDate);
    const endDate = parseDisplayDate(trip.endDate);
    if (!itemDate || !startDate || !endDate) return false;
    return itemDate >= startDate && itemDate <= endDate;
  };

  const getItemDateError = (item: Partial<ExpenseItem>) => {
    if (item.type === 'hotel') {
      if (!item.checkIn || !item.checkOut) return 'Date is different: Hotel check-in and check-out dates are required.';
      const checkInDate = parseDisplayDate(item.checkIn);
      const checkOutDate = parseDisplayDate(item.checkOut);
      if (!checkInDate || !checkOutDate) return 'Date is different: Enter valid hotel dates.';
      if (checkOutDate <= checkInDate) return 'Date is different: Hotel check-out must be after check-in.';
      if (!isDateWithinTrip(item.checkIn) || !isDateWithinTrip(item.checkOut)) {
        return 'Date is different: Hotel dates must be between trip start and end date.';
      }
    }

    if (item.type === 'conveyance') {
      if (!item.convDate) return 'Date is different: Conveyance travel date is required.';
      if (!isDateWithinTrip(item.convDate)) {
        return 'Date is different: Conveyance travel date must be between trip start and end date.';
      }
    }

    if (item.type === 'meals') {
      if (!item.mealDate) return 'Date is different: Meal date is required.';
      if (!isDateWithinTrip(item.mealDate)) {
        return 'Date is different: Meal date must be between trip start and end date.';
      }
    }

    return '';
  };

  const validateAllItemDates = () => {
    for (const item of items) {
      const error = getItemDateError(item);
      if (error) {
        showAlert('Error', error);
        return false;
      }
    }
    return true;
  };

  const validateTrip = () => {
    if (!trip.title.trim()) {
      showAlert('Error', 'Enter trip title');
      return false;
    }
    if (!trip.fromCity.trim()) {
      showAlert('Error', 'Enter departure city');
      return false;
    }
    if (!trip.toCity.trim()) {
      showAlert('Error', 'Enter destination city');
      return false;
    }
    if (!trip.startDate.trim()) {
      showAlert('Error', 'Enter start date');
      return false;
    }
    if (!trip.endDate.trim()) {
      showAlert('Error', 'Enter end date');
      return false;
    }
    const startDate = parseDisplayDate(trip.startDate);
    const endDate = parseDisplayDate(trip.endDate);
    if (!startDate || !endDate || endDate < startDate) {
      showAlert('Error', 'Date is different: End date cannot be earlier than start date.');
      return false;
    }
    if (!trip.intercityMode) {
      showAlert('Error', 'Select intercity travel mode');
      return false;
    }
    if (!trip.purpose.trim()) {
      showAlert('Error', 'Enter purpose of travel');
      return false;
    }
    return true;
  };

  const openAdd = (type: ExpenseType) => {
    setAddType(type);
    setNewItem({ type, amount: '', convMode: type === 'conveyance' ? 'Cab' : undefined });
    setShowAddModal(true);
  };

  const confirmAdd = () => {
    if (!newItem.amount || parseFloat(newItem.amount) <= 0) {
      showAlert('Error', 'Enter a valid amount');
      return;
    }

    if (addType === 'hotel' && !newItem.hotelName?.trim()) {
      showAlert('Error', 'Enter hotel name');
      return;
    }

    if (addType === 'hotel' && (!newItem.checkIn || !newItem.checkOut)) {
      showAlert('Error', 'Select hotel check-in and check-out dates');
      return;
    }

    if (addType === 'conveyance' && (!newItem.convFrom?.trim() || !newItem.convTo?.trim())) {
      showAlert('Error', 'Enter From and To locations');
      return;
    }

    if (addType === 'conveyance' && !newItem.convDate) {
      showAlert('Error', 'Select conveyance travel date');
      return;
    }

    if (addType === 'meals' && !newItem.mealType) {
      showAlert('Error', 'Select meal type');
      return;
    }

    if (addType === 'meals' && !newItem.mealDate) {
      showAlert('Error', 'Select meal date');
      return;
    }

    if (addType === 'other' && !newItem.description?.trim()) {
      showAlert('Error', 'Enter description');
      return;
    }

    const finalItem = {
      ...newItem,
      id: uid(),
      type: addType,
      nights: addType === 'hotel' ? calculateNights(newItem.checkIn, newItem.checkOut) : newItem.nights,
    } as ExpenseItem;

    const dateError = getItemDateError(finalItem);
    if (dateError) {
      showAlert('Error', dateError);
      return;
    }

    setItems((current) => [...current, finalItem]);
    setShowAddModal(false);
    setNewItem({ type: addType, amount: '' });
  };

  const handleSubmit = async () => {
    if (items.length === 0) {
      showAlert('Error', 'Add at least one expense item');
      return;
    }
    if (!validateAllItemDates()) return;

    setLoading(true);
    try {
      await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
        employee_id: employeeId,
        category: 'travel',
        amount: totalAmount,
        description: buildDescription(),
        details: { trip, items },
        receipt: receipt || {},
        expense_date: formatDisplayToIso(trip.startDate),
      });
      setSubmitted(true);
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Submission failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const buildDescription = () => {
    const lines = [
      `OUTSTATION TRAVEL: ${trip.title}`,
      `Route: ${trip.fromCity} -> ${trip.toCity}`,
      `Dates: ${trip.startDate} to ${trip.endDate}`,
      `Intercity Mode: ${trip.intercityMode}`,
      `Purpose: ${trip.purpose}`,
      '',
      'EXPENSE BREAKDOWN:',
    ];

    items.forEach((item, index) => {
      const expenseType = EXPENSE_TYPES.find((entry) => entry.id === item.type);
      lines.push(`${index + 1}. ${expenseType?.label || item.type} - Rs. ${parseFloat(item.amount).toLocaleString('en-IN')}`);
      if (item.type === 'hotel') lines.push(`   Hotel: ${item.hotelName}, ${item.checkIn} to ${item.checkOut}, ${item.nights || '0'} night(s)`);
      if (item.type === 'conveyance') lines.push(`   ${item.convDate} | ${item.convFrom} -> ${item.convTo} (${item.convMode || 'Cab'})`);
      if (item.type === 'meals') lines.push(`   ${item.mealDate} | ${item.mealType}${item.vendor ? ` at ${item.vendor}` : ''}`);
      if (item.type === 'other') lines.push(`   ${item.description}`);
    });

    lines.push('', `TOTAL: Rs. ${totalAmount.toLocaleString('en-IN')}`);
    return lines.join('\n');
  };

  const resetFlow = () => {
    setSubmitted(false);
    setStep('trip');
    setTrip({
      title: '',
      fromCity: '',
      toCity: '',
      startDate: '',
      endDate: '',
      intercityMode: '',
      purpose: '',
    });
    setItems([]);
    setReceipt(null);
    setNewItem({ type: 'hotel', amount: '' });
  };

  if (submitted) {
    return (
      <MobileSafeScreen style={s.container}>
        <View style={s.successWrap}>
          <View style={s.successIcon}>
            <Ionicons name="checkmark-circle" size={64} color="#2563eb" />
          </View>
          <Text style={s.successTitle}>Travel Claim Submitted!</Text>
          <Text style={s.successSub}>
            Your outstation travel expenses of Rs. {totalAmount.toLocaleString('en-IN')} are pending approval.
          </Text>
          <View style={s.summaryCard}>
            <Text style={s.summaryRoute}>{trip.fromCity}{' -> '}{trip.toCity}</Text>
            <Text style={s.summaryDates}>{trip.startDate} - {trip.endDate}</Text>
            <View style={s.summaryDivider} />
            {items.map((item) => {
              const expenseType = EXPENSE_TYPES.find((entry) => entry.id === item.type)!;
              return (
                <View key={item.id} style={s.summaryRow}>
                  <View style={[s.summaryDot, { backgroundColor: expenseType.bg }]}>
                    <MaterialCommunityIcons name={expenseType.icon as any} size={14} color={expenseType.color} />
                  </View>
                  <Text style={s.summaryItemLabel}>{expenseType.label}</Text>
                  <Text style={s.summaryItemAmt}>Rs. {parseFloat(item.amount).toLocaleString('en-IN')}</Text>
                </View>
              );
            })}
            <View style={s.summaryDivider} />
            <View style={s.summaryRow}>
              <Text style={s.summaryTotal}>Total</Text>
              <Text style={s.summaryTotalAmt}>Rs. {totalAmount.toLocaleString('en-IN')}</Text>
            </View>
          </View>
          <TouchableOpacity style={s.primaryBtn} onPress={() => router.replace('/dashboard')}>
            <Text style={s.primaryBtnText}>Back to Dashboard</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ghostBtn} onPress={resetFlow}>
            <Text style={s.ghostBtnText}>Submit Another Travel Claim</Text>
          </TouchableOpacity>
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={s.container}>
      <View style={s.header}>
        <TouchableOpacity
          onPress={() => step === 'trip' ? router.back() : setStep(step === 'review' ? 'expenses' : 'trip')}
          style={s.backBtn}
        >
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <Text style={s.headerTitle}>Outstation Travel</Text>
          <Text style={s.headerSub}>
            {step === 'trip' ? 'Step 1 of 3 - Trip Info' : step === 'expenses' ? 'Step 2 of 3 - Add Expenses' : 'Step 3 of 3 - Review & Submit'}
          </Text>
        </View>
        <View style={s.headerSpacer} />
      </View>

      <View style={s.stepBar}>
        {(['trip', 'expenses', 'review'] as Step[]).map((currentStep, index) => {
          const isDone = (step === 'expenses' && index === 0) || (step === 'review' && index < 2);
          const isActive = step === currentStep;
          return (
            <React.Fragment key={currentStep}>
              <View style={s.stepItem}>
                <View style={[s.stepDot, isActive && s.stepDotActive, isDone && s.stepDotDone]}>
                  {isDone ? (
                    <Ionicons name="checkmark" size={12} color="#fff" />
                  ) : (
                    <Text style={[s.stepNum, isActive && s.stepNumActive]}>{index + 1}</Text>
                  )}
                </View>
                <Text style={[s.stepLabel, isActive && s.stepLabelActive]}>{['Trip', 'Expenses', 'Review'][index]}</Text>
              </View>
              {index < 2 && <View style={[s.stepLine, isDone && s.stepLineDone]} />}
            </React.Fragment>
          );
        })}
      </View>

      {step === 'trip' && (
        <ScrollView style={s.scroll} showsVerticalScrollIndicator={false}>
          <Text style={s.sectionLabel}>Trip Title</Text>
          <TextInput
            style={s.input}
            placeholder="e.g. Mumbai Client Visit"
            placeholderTextColor="#94a3b8"
            value={trip.title}
            onChangeText={(value) => updateTrip('title', value)}
          />

          <Text style={s.sectionLabel}>Route</Text>
          <View style={s.routeCard}>
            <View style={s.routeRow}>
              <View style={[s.routeDot, { backgroundColor: '#2563eb' }]} />
              <View style={s.routeFieldWrap}>
                <Text style={s.routeFieldLabel}>DEPARTURE CITY</Text>
                <TextInput
                  style={s.routeInput}
                  placeholder="Your city"
                  placeholderTextColor="#94a3b8"
                  value={trip.fromCity}
                  onChangeText={(value) => updateTrip('fromCity', value)}
                />
              </View>
            </View>
            <View style={s.routeConnector} />
            <View style={s.routeRow}>
              <View style={[s.routeDot, { backgroundColor: '#ef4444' }]} />
              <View style={s.routeFieldWrap}>
                <Text style={s.routeFieldLabel}>DESTINATION CITY</Text>
                <TextInput
                  style={s.routeInput}
                  placeholder="Where are you going?"
                  placeholderTextColor="#94a3b8"
                  value={trip.toCity}
                  onChangeText={(value) => updateTrip('toCity', value)}
                />
              </View>
            </View>
          </View>

          <Text style={s.sectionLabel}>Travel Dates</Text>
          <View style={s.datesRow}>
            <CalendarField
              label="Start Date"
              value={trip.startDate}
              onPress={() => openDatePicker('startDate')}
            />
            <CalendarField
              label="End Date"
              value={trip.endDate}
              onPress={() => openDatePicker('endDate')}
            />
          </View>

          <Text style={s.sectionLabel}>Intercity Mode of Travel</Text>
          <View style={s.modeRow}>
            {INTERCITY_MODES.map((mode) => (
              <TouchableOpacity
                key={mode.id}
                style={[s.modeChip, trip.intercityMode === mode.id && s.modeChipActive]}
                onPress={() => updateTrip('intercityMode', mode.id)}
              >
                <MaterialCommunityIcons
                  name={mode.icon as any}
                  size={18}
                  color={trip.intercityMode === mode.id ? '#fff' : '#374151'}
                />
                <Text style={[s.modeChipText, trip.intercityMode === mode.id && s.modeChipTextActive]}>{mode.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={s.sectionLabel}>Purpose of Travel</Text>
          <TextInput
            style={[s.input, s.textArea]}
            placeholder="e.g. Client meeting, project site visit, conference..."
            placeholderTextColor="#94a3b8"
            multiline
            numberOfLines={3}
            value={trip.purpose}
            onChangeText={(value) => updateTrip('purpose', value)}
          />

          <TouchableOpacity style={s.primaryBtn} onPress={() => { if (validateTrip()) setStep('expenses'); }}>
            <Text style={s.primaryBtnText}>Next - Add Expenses</Text>
            <Ionicons name="arrow-forward" size={18} color="#fff" />
          </TouchableOpacity>
          <View style={s.bottomSpacer} />
        </ScrollView>
      )}

      {step === 'expenses' && (
        <View style={s.flexOne}>
          <ScrollView style={s.scroll} showsVerticalScrollIndicator={false}>
            <View style={s.tripPill}>
              <MaterialCommunityIcons name="map-marker-path" size={16} color="#7c3aed" />
              <Text style={s.tripPillText}>{trip.fromCity}{' -> '}{trip.toCity}{' | '}{trip.startDate}{' - '}{trip.endDate}</Text>
            </View>

            <Text style={s.sectionLabel}>Add Expense</Text>
            <View style={s.expTypesGrid}>
              {EXPENSE_TYPES.map((expenseType) => (
                <TouchableOpacity key={expenseType.id} style={s.expTypeBtn} onPress={() => openAdd(expenseType.id)} activeOpacity={0.8}>
                  <View style={[s.expTypeIcon, { backgroundColor: expenseType.bg }]}>
                    <MaterialCommunityIcons name={expenseType.icon as any} size={22} color={expenseType.color} />
                  </View>
                  <Text style={s.expTypeLabel}>{expenseType.label}</Text>
                  <Ionicons name="add-circle" size={16} color={expenseType.color} />
                </TouchableOpacity>
              ))}
            </View>

            {items.length > 0 && (
              <View>
                <Text style={s.sectionLabel}>Added Expenses ({items.length})</Text>
                {items.map((item) => {
                  const expenseType = EXPENSE_TYPES.find((entry) => entry.id === item.type)!;
                  return (
                    <View key={item.id} style={s.itemCard}>
                      <View style={[s.itemIconWrap, { backgroundColor: expenseType.bg }]}>
                        <MaterialCommunityIcons name={expenseType.icon as any} size={20} color={expenseType.color} />
                      </View>
                      <View style={s.itemContent}>
                        <Text style={s.itemLabel}>{expenseType.label}</Text>
                        <Text style={s.itemSub} numberOfLines={2}>
                          {item.type === 'hotel' && `${item.hotelName} | ${item.checkIn} - ${item.checkOut} | ${item.nights || '0'} night(s)`}
                          {item.type === 'conveyance' && `${item.convDate} | ${item.convFrom} -> ${item.convTo} (${item.convMode || 'Cab'})`}
                          {item.type === 'meals' && `${item.mealDate} | ${item.mealType}${item.vendor ? ` at ${item.vendor}` : ''}`}
                          {item.type === 'other' && item.description}
                        </Text>
                      </View>
                      <Text style={s.itemAmt}>Rs. {parseFloat(item.amount).toLocaleString('en-IN')}</Text>
                      <TouchableOpacity onPress={() => setItems((current) => current.filter((entry) => entry.id !== item.id))} style={s.itemDelete}>
                        <Ionicons name="trash-outline" size={18} color="#dc2626" />
                      </TouchableOpacity>
                    </View>
                  );
                })}

                <View style={s.totalCard}>
                  <Text style={s.totalLabel}>Total Claim</Text>
                  <Text style={s.totalAmt}>Rs. {totalAmount.toLocaleString('en-IN')}</Text>
                </View>
              </View>
            )}
            <View style={s.largeSpacer} />
          </ScrollView>

          <View style={s.bottomBar}>
            <View>
              <Text style={s.bottomTotal}>Rs. {totalAmount.toLocaleString('en-IN')}</Text>
              <Text style={s.bottomSub}>{items.length} item{items.length !== 1 ? 's' : ''}</Text>
            </View>
            <TouchableOpacity
              style={[s.reviewBtn, items.length === 0 && s.dimmed]}
              disabled={items.length === 0}
              onPress={() => {
                if (validateAllItemDates()) setStep('review');
              }}
            >
              <Text style={s.reviewBtnText}>Review & Submit</Text>
              <Ionicons name="arrow-forward" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {step === 'review' && (
        <ScrollView style={s.scroll} showsVerticalScrollIndicator={false}>
          <View style={s.reviewCard}>
            <Text style={s.reviewCardTitle}>Trip Details</Text>
            {[
              { label: 'Trip', value: trip.title },
              { label: 'Route', value: `${trip.fromCity} -> ${trip.toCity}` },
              { label: 'Dates', value: `${trip.startDate} - ${trip.endDate}` },
              { label: 'Travel By', value: INTERCITY_MODES.find((mode) => mode.id === trip.intercityMode)?.label || trip.intercityMode },
              { label: 'Purpose', value: trip.purpose },
            ].map((row) => (
              <View key={row.label} style={s.reviewRow}>
                <Text style={s.reviewRowLabel}>{row.label}</Text>
                <Text style={s.reviewRowValue}>{row.value}</Text>
              </View>
            ))}
          </View>

          <View style={[s.reviewCard, s.reviewCardSpacing]}>
            <Text style={s.reviewCardTitle}>Expense Breakdown</Text>
            {items.map((item) => {
              const expenseType = EXPENSE_TYPES.find((entry) => entry.id === item.type)!;
              return (
                <View key={item.id} style={s.reviewExpRow}>
                  <View style={[s.reviewExpDot, { backgroundColor: expenseType.bg }]}>
                    <MaterialCommunityIcons name={expenseType.icon as any} size={14} color={expenseType.color} />
                  </View>
                  <View style={s.reviewExpContent}>
                    <Text style={s.reviewExpLabel}>{expenseType.label}</Text>
                    <Text style={s.reviewExpSub} numberOfLines={3}>
                      {item.type === 'hotel' && `${item.hotelName} | ${item.nights || '0'} night(s) | ${item.checkIn} - ${item.checkOut}`}
                      {item.type === 'conveyance' && `${item.convDate} | ${item.convFrom} -> ${item.convTo} via ${item.convMode || 'Cab'}`}
                      {item.type === 'meals' && `${item.mealDate} | ${item.mealType}${item.vendor ? ` at ${item.vendor}` : ''}`}
                      {item.type === 'other' && item.description}
                    </Text>
                  </View>
                  <Text style={s.reviewExpAmt}>Rs. {parseFloat(item.amount).toLocaleString('en-IN')}</Text>
                </View>
              );
            })}
            <View style={s.reviewDivider} />
            <View style={s.reviewTotalRow}>
              <Text style={s.reviewTotalLabel}>Total Claim</Text>
              <Text style={s.reviewTotalAmt}>Rs. {totalAmount.toLocaleString('en-IN')}</Text>
            </View>
          </View>

          <View style={s.approvalCard}>
            <Text style={s.approvalTitle}>Approval Flow</Text>
            {['L1 - Direct Manager', 'L2 - Senior Manager', 'Finance Approval'].map((approvalStep, index) => (
              <View key={approvalStep} style={s.approvalStep}>
                <View style={[s.approvalDot, index === 0 && s.approvalDotActive]}>
                  <Text style={[s.approvalDotNum, index === 0 && s.approvalDotNumActive]}>{index + 1}</Text>
                </View>
                <Text style={[s.approvalLabel, index === 0 && s.approvalLabelActive]}>{approvalStep}</Text>
                <Text style={[s.approvalStatus, index === 0 ? s.awaitingStatus : s.pendingStatus]}>
                  {index === 0 ? 'Awaiting' : 'Pending'}
                </Text>
              </View>
            ))}
          </View>

          <TouchableOpacity style={s.uploadBox} onPress={pickReceipt} activeOpacity={0.85}>
            <Ionicons name={receipt ? 'document-attach' : 'cloud-upload-outline'} size={22} color={receipt ? '#059669' : '#2563eb'} />
            <View style={s.uploadCopy}>
              <Text style={s.uploadTitle}>{receipt ? receipt.name : 'Upload bills or tickets'}</Text>
              <Text style={s.uploadSub}>Attach hotel bills, travel tickets, meal invoices or PDF proof</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity style={[s.primaryBtn, loading && s.dimmed]} onPress={handleSubmit} disabled={loading}>
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <MaterialCommunityIcons name="send" size={18} color="#fff" />
                <Text style={s.primaryBtnText}>Submit Travel Claim</Text>
              </>
            )}
          </TouchableOpacity>
          <View style={s.bottomSpacer} />
        </ScrollView>
      )}

      <Modal visible={showAddModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <View style={s.modalHeader}>
              {(() => {
                const expenseType = EXPENSE_TYPES.find((entry) => entry.id === addType)!;
                return (
                  <>
                    <View style={[s.modalTypeIcon, { backgroundColor: expenseType.bg }]}>
                      <MaterialCommunityIcons name={expenseType.icon as any} size={22} color={expenseType.color} />
                    </View>
                    <Text style={s.modalTitle}>Add {expenseType.label}</Text>
                  </>
                );
              })()}
              <TouchableOpacity onPress={() => setShowAddModal(false)} style={s.modalClose}>
                <Ionicons name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {addType === 'hotel' && (
                <>
                  <Field
                    label="Hotel Name *"
                    placeholder="e.g. Taj Hotels, OYO Rooms"
                    value={newItem.hotelName || ''}
                    onChange={(value) => updateNewItem({ hotelName: value })}
                  />
                  <View style={s.datesRow}>
                    <CalendarField label="Check-In Date" value={newItem.checkIn || ''} onPress={() => openDatePicker('checkIn')} />
                    <CalendarField label="Check-Out Date" value={newItem.checkOut || ''} onPress={() => openDatePicker('checkOut')} />
                  </View>
                  <Text style={s.fieldLabel}>No. of Nights (Auto)</Text>
                  <View style={s.readOnlyBox}>
                    <Text style={s.readOnlyText}>{newItem.nights || '0'}</Text>
                  </View>
                </>
              )}

              {addType === 'conveyance' && (
                <>
                  <Field
                    label="From *"
                    placeholder="e.g. Airport, Hotel"
                    value={newItem.convFrom || ''}
                    onChange={(value) => updateNewItem({ convFrom: value })}
                  />
                  <View style={s.presetRow}>
                    {LOCATION_PRESETS.map((location) => (
                      <TouchableOpacity key={`from-${location}`} style={s.smallChip} onPress={() => updateNewItem({ convFrom: location })}>
                        <Text style={s.smallChipText}>{location}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Field
                    label="To *"
                    placeholder="e.g. Client Office, Station"
                    value={newItem.convTo || ''}
                    onChange={(value) => updateNewItem({ convTo: value })}
                  />
                  <View style={s.presetRow}>
                    {LOCATION_PRESETS.map((location) => (
                      <TouchableOpacity key={`to-${location}`} style={s.smallChip} onPress={() => updateNewItem({ convTo: location })}>
                        <Text style={s.smallChipText}>{location}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <CalendarField label="Travel Date" value={newItem.convDate || ''} onPress={() => openDatePicker('convDate')} />
                  <Text style={s.fieldLabel}>Mode of Transport</Text>
                  <View style={s.chipRow}>
                    {LOCAL_MODES.map((mode) => (
                      <TouchableOpacity
                        key={mode}
                        style={[s.smallChip, newItem.convMode === mode && s.smallChipActive]}
                        onPress={() => updateNewItem({ convMode: mode })}
                      >
                        <Text style={[s.smallChipText, newItem.convMode === mode && s.smallChipTextActive]}>{mode}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              {addType === 'meals' && (
                <>
                  <Text style={s.fieldLabel}>Meal Type *</Text>
                  <View style={s.chipRow}>
                    {MEAL_TYPES.map((mealType) => (
                      <TouchableOpacity
                        key={mealType}
                        style={[s.smallChip, newItem.mealType === mealType && s.smallChipActive]}
                        onPress={() => updateNewItem({ mealType })}
                      >
                        <Text style={[s.smallChipText, newItem.mealType === mealType && s.smallChipTextActive]}>{mealType}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Field
                    label="Restaurant / Vendor"
                    placeholder="Optional: restaurant or vendor name"
                    value={newItem.vendor || ''}
                    onChange={(value) => updateNewItem({ vendor: value })}
                  />
                  <CalendarField label="Meal Date" value={newItem.mealDate || ''} onPress={() => openDatePicker('mealDate')} />
                </>
              )}

              {addType === 'other' && (
                <Field
                  label="Description *"
                  placeholder="e.g. Stationery, Sim card, Parking, Tips"
                  value={newItem.description || ''}
                  onChange={(value) => updateNewItem({ description: value })}
                  multiline
                />
              )}

              <Text style={s.fieldLabel}>Amount (Rs.) *</Text>
              <View style={s.amtRow}>
                <Text style={s.amtSymbol}>Rs.</Text>
                <TextInput
                  style={s.amtInput}
                  placeholder="0"
                  placeholderTextColor="#94a3b8"
                  keyboardType="numeric"
                  value={newItem.amount || ''}
                  onChangeText={(value) => updateNewItem({ amount: value })}
                />
              </View>

              <TouchableOpacity style={s.primaryBtn} onPress={confirmAdd}>
                <Ionicons name="add-circle" size={18} color="#fff" />
                <Text style={s.primaryBtnText}>Add This Expense</Text>
              </TouchableOpacity>
              <View style={s.modalBottomSpacer} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={showDatePicker} transparent animationType="fade">
        <View style={s.modalOverlay}>
          <View style={s.calendarSheet}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>
                {dateTarget === 'startDate' ? 'Select Start Date' :
                  dateTarget === 'endDate' ? 'Select End Date' :
                  dateTarget === 'checkIn' ? 'Select Check-In Date' :
                  dateTarget === 'checkOut' ? 'Select Check-Out Date' :
                  dateTarget === 'convDate' ? 'Select Travel Date' :
                  'Select Meal Date'}
              </Text>
              <TouchableOpacity onPress={() => setShowDatePicker(false)} style={s.modalClose}>
                <Ionicons name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>
            <Calendar
              current={formatDisplayToIso(getCurrentDateValue()) || new Date().toISOString().slice(0, 10)}
              onDayPress={(day) => handleDateSelect(day.dateString)}
              markedDates={
                getCurrentDateValue()
                  ? {
                      [formatDisplayToIso(getCurrentDateValue())]: {
                        selected: true,
                        selectedColor: '#2563eb',
                      },
                    }
                  : {}
              }
              theme={{
                todayTextColor: '#2563eb',
                arrowColor: '#2563eb',
                selectedDayTextColor: '#ffffff',
              }}
            />
          </View>
        </View>
      </Modal>
    </MobileSafeScreen>
  );
}

function Field({
  label,
  placeholder,
  value,
  onChange,
  multiline,
  keyboard,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  keyboard?: any;
}) {
  return (
    <View style={s.fieldBlock}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={[s.fieldInput, multiline && s.fieldTextArea]}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        numberOfLines={multiline ? 3 : 1}
        keyboardType={keyboard || 'default'}
      />
    </View>
  );
}

function CalendarField({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress: () => void;
}) {
  return (
    <View style={s.halfBox}>
      <Text style={s.halfLabel}>{label}</Text>
      <TouchableOpacity style={s.halfInput} onPress={onPress} activeOpacity={0.8}>
        <Ionicons name="calendar-outline" size={15} color="#64748b" />
        <Text style={[s.halfTextInput, !value && s.placeholderText]}>{value || 'DD/MM/YYYY'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  flexOne: { flex: 1 },
  dimmed: { opacity: 0.6 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#2563eb',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerSpacer: { width: 38 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: { fontSize: 16, fontWeight: '400', color: '#fff' },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.6)', marginTop: 2, textAlign: 'center' },

  stepBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  stepItem: { alignItems: 'center', gap: 4 },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#e5e7eb',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepDotActive: { backgroundColor: '#2563eb' },
  stepDotDone: { backgroundColor: '#2563eb' },
  stepNum: { fontSize: 11, fontWeight: '400', color: '#94a3b8' },
  stepNumActive: { color: '#fff' },
  stepLabel: { fontSize: 10, color: '#94a3b8', fontWeight: '400' },
  stepLabelActive: { color: '#2563eb' },
  stepLine: { flex: 1, height: 1.5, backgroundColor: '#e5e7eb', marginHorizontal: 4, marginBottom: 14 },
  stepLineDone: { backgroundColor: '#2563eb' },

  scroll: { flex: 1, paddingHorizontal: 16 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '400',
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 20,
    marginBottom: 10,
  },
  input: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    color: '#0f172a',
    marginBottom: 4,
  },
  textArea: { minHeight: 80, textAlignVertical: 'top' },

  routeCard: { backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  routeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  routeFieldWrap: { flex: 1 },
  routeDot: { width: 12, height: 12, borderRadius: 6, marginTop: 20 },
  routeFieldLabel: {
    fontSize: 10,
    fontWeight: '400',
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  routeInput: {
    fontSize: 15,
    fontWeight: '400',
    color: '#0f172a',
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  routeConnector: { width: 1.5, height: 16, backgroundColor: '#e5e7eb', marginLeft: 5, marginVertical: 6 },

  datesRow: { flexDirection: 'row', gap: 12 },
  halfBox: { flex: 1 },
  halfLabel: { fontSize: 12, fontWeight: '400', color: '#475569', marginBottom: 6 },
  halfInput: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  halfTextInput: { flex: 1, fontSize: 14, color: '#0f172a', fontWeight: '400' },
  placeholderText: { color: '#94a3b8' },

  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  modeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#e5e7eb',
  },
  modeChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  modeChipText: { fontSize: 13, fontWeight: '400', color: '#374151' },
  modeChipTextActive: { color: '#fff' },

  tripPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ede9fe',
    borderRadius: 10,
    padding: 12,
    marginTop: 16,
  },
  tripPillText: { fontSize: 13, fontWeight: '400', color: '#5b21b6', flex: 1 },

  expTypesGrid: { gap: 10 },
  expTypeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  expTypeIcon: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  expTypeLabel: { flex: 1, fontSize: 15, fontWeight: '400', color: '#0f172a' },

  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  itemIconWrap: { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  itemContent: { flex: 1 },
  itemLabel: { fontSize: 14, fontWeight: '400', color: '#0f172a' },
  itemSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  itemAmt: { fontSize: 15, fontWeight: '400', color: '#0f172a' },
  itemDelete: { padding: 4 },

  totalCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginTop: 8,
    borderWidth: 2,
    borderColor: '#2563eb',
  },
  totalLabel: { fontSize: 14, fontWeight: '400', color: '#fff', backgroundColor: '#2563eb', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  totalAmt: { fontSize: 22, fontWeight: '400', color: '#0f172a' },

  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  bottomTotal: { fontSize: 20, fontWeight: '400', color: '#0f172a' },
  bottomSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  reviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#2563eb',
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 12,
  },
  reviewBtnText: { fontSize: 14, fontWeight: '400', color: '#fff' },

  reviewCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginTop: 16,
  },
  reviewCardSpacing: { marginTop: 12 },
  reviewCardTitle: {
    fontSize: 14,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f8fafc' },
  reviewRowLabel: { fontSize: 13, color: '#64748b', fontWeight: '400' },
  reviewRowValue: { fontSize: 13, color: '#0f172a', fontWeight: '400', flex: 1, textAlign: 'right', marginLeft: 16 },
  reviewExpRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f8fafc' },
  reviewExpDot: { width: 32, height: 32, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginTop: 2 },
  reviewExpContent: { flex: 1 },
  reviewExpLabel: { fontSize: 13, fontWeight: '400', color: '#0f172a' },
  reviewExpSub: { fontSize: 12, color: '#64748b', marginTop: 2, lineHeight: 17 },
  reviewExpAmt: { fontSize: 14, fontWeight: '400', color: '#0f172a', marginTop: 2 },
  reviewDivider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 12 },
  reviewTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reviewTotalLabel: { fontSize: 15, fontWeight: '400', color: '#0f172a' },
  reviewTotalAmt: { fontSize: 22, fontWeight: '400', color: '#2563eb' },

  approvalCard: { backgroundColor: '#fff', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#e5e7eb', marginTop: 12 },
  approvalTitle: { fontSize: 13, fontWeight: '400', color: '#0f172a', marginBottom: 16, textTransform: 'uppercase', letterSpacing: 0.5 },
  approvalStep: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  approvalDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#e5e7eb', justifyContent: 'center', alignItems: 'center' },
  approvalDotActive: { backgroundColor: '#2563eb' },
  approvalDotNum: { fontSize: 12, fontWeight: '400', color: '#94a3b8' },
  approvalDotNumActive: { color: '#fff' },
  approvalLabel: { flex: 1, fontSize: 13, color: '#64748b', fontWeight: '400' },
  approvalLabelActive: { color: '#0f172a', fontWeight: '400' },
  approvalStatus: { fontSize: 12, fontWeight: '400' },
  awaitingStatus: { color: '#2563eb' },
  pendingStatus: { color: '#94a3b8' },
  uploadBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#93c5fd',
    padding: 14,
    marginTop: 12,
  },
  uploadCopy: { flex: 1, minWidth: 0 },
  uploadTitle: { fontSize: 14, fontWeight: '400', color: '#0f172a' },
  uploadSub: { fontSize: 12, fontWeight: '400', color: '#64748b', marginTop: 3, lineHeight: 17 },

  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#2563eb',
    borderRadius: 12,
    paddingVertical: 15,
    marginTop: 20,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '400', color: '#fff' },
  ghostBtn: { alignItems: 'center', paddingVertical: 14 },
  ghostBtnText: { fontSize: 14, fontWeight: '400', color: '#64748b' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '90%',
  },
  calendarSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#e5e7eb', alignSelf: 'center', marginBottom: 16 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  modalTypeIcon: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  modalTitle: { flex: 1, fontSize: 18, fontWeight: '400', color: '#0f172a' },
  modalClose: { padding: 4 },
  modalBottomSpacer: { height: 20 },

  fieldBlock: { marginBottom: 14 },
  fieldLabel: { fontSize: 12, fontWeight: '400', color: '#475569', marginBottom: 8 },
  fieldInput: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: '#0f172a',
    marginBottom: 4,
  },
  fieldTextArea: { minHeight: 80, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -2, marginBottom: 14 },
  smallChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    borderWidth: 1.5,
    borderColor: '#e5e7eb',
  },
  smallChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  smallChipText: { fontSize: 13, fontWeight: '400', color: '#374151' },
  smallChipTextActive: { color: '#fff' },
  amtRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#e5e7eb',
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  amtSymbol: { fontSize: 20, fontWeight: '400', color: '#2563eb', marginRight: 8 },
  amtInput: { flex: 1, fontSize: 22, fontWeight: '400', color: '#0f172a', paddingVertical: 14 },
  readOnlyBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 14,
  },
  readOnlyText: { fontSize: 14, fontWeight: '400', color: '#334155' },

  successWrap: { flex: 1, alignItems: 'center', padding: 24, paddingTop: 48 },
  successIcon: {
    width: 100,
    height: 100,
    borderRadius: 32,
    backgroundColor: '#dbeafe',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  successTitle: { fontSize: 24, fontWeight: '400', color: '#0f172a', marginBottom: 8 },
  successSub: { fontSize: 14, color: '#64748b', textAlign: 'center', lineHeight: 22, marginBottom: 24, paddingHorizontal: 16 },
  summaryCard: { width: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#e5e7eb', marginBottom: 24 },
  summaryRoute: { fontSize: 18, fontWeight: '400', color: '#0f172a', textAlign: 'center' },
  summaryDates: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 4, marginBottom: 16 },
  summaryDivider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 12 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  summaryDot: { width: 30, height: 30, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  summaryItemLabel: { flex: 1, fontSize: 14, fontWeight: '400', color: '#374151' },
  summaryItemAmt: { fontSize: 14, fontWeight: '400', color: '#0f172a' },
  summaryTotal: { flex: 1, fontSize: 16, fontWeight: '400', color: '#0f172a' },
  summaryTotalAmt: { fontSize: 20, fontWeight: '400', color: '#2563eb' },

  bottomSpacer: { height: 40 },
  largeSpacer: { height: 100 },
});

