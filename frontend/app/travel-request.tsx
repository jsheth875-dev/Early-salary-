import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  SafeAreaView, ScrollView, Platform, Alert, ActivityIndicator, Modal,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';

const showAlert = (t: string, m: string) =>
  Platform.OS === 'web' ? window.alert(`${t}\n${m}`) : Alert.alert(t, m);

/* ── Types ── */
type Step = 'trip' | 'expenses' | 'review';
type ExpenseType = 'hotel' | 'conveyance' | 'meals' | 'other';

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
  // Hotel
  hotelName?: string;
  checkIn?: string;
  checkOut?: string;
  nights?: string;
  // Conveyance
  convFrom?: string;
  convTo?: string;
  convMode?: string;
  // Meals
  mealType?: string;
  vendor?: string;
  // Other
  description?: string;
}

const INTERCITY_MODES = [
  { id: 'flight',  label: 'Flight',  icon: 'airplane' },
  { id: 'train',   label: 'Train',   icon: 'train' },
  { id: 'bus',     label: 'Bus',     icon: 'bus' },
  { id: 'own_car', label: 'Own Car', icon: 'car' },
  { id: 'cab',     label: 'Cab',     icon: 'taxi' },
];

const EXPENSE_TYPES: { id: ExpenseType; label: string; icon: string; color: string; bg: string }[] = [
  { id: 'hotel',      label: 'Hotel',         icon: 'bed',             color: '#7c3aed', bg: '#ede9fe' },
  { id: 'conveyance', label: 'Local Travel',   icon: 'car-clock',       color: '#d97706', bg: '#fef3c7' },
  { id: 'meals',      label: 'Meals',          icon: 'food',            color: '#16a34a', bg: '#dcfce7' },
  { id: 'other',      label: 'Other',          icon: 'dots-horizontal', color: '#64748b', bg: '#f1f5f9' },
];

const LOCAL_MODES = ['Cab', 'Auto', 'Bus', 'Metro', 'Own Vehicle', 'Other'];
const MEAL_TYPES  = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Tea/Coffee'];

function uid() { return Math.random().toString(36).slice(2, 10); }

/* ─── Main Component ─── */
export default function TravelRequest() {
  const [employeeId, setEmployeeId] = useState('');
  const [step, setStep] = useState<Step>('trip');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const [trip, setTrip] = useState<TripInfo>({
    title: '', fromCity: '', toCity: '', startDate: '', endDate: '',
    intercityMode: '', purpose: '',
  });

  const [items, setItems] = useState<ExpenseItem[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addType, setAddType] = useState<ExpenseType>('hotel');
  const [newItem, setNewItem] = useState<Partial<ExpenseItem>>({});

  useEffect(() => {
    AsyncStorage.getItem('user').then(d => {
      if (d) { const u = JSON.parse(d); setEmployeeId(u.employee_id || ''); }
    });
  }, []);

  const updateTrip = (k: keyof TripInfo, v: string) => setTrip(t => ({ ...t, [k]: v }));

  const totalAmount = items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);

  /* ── Add Expense Item ── */
  const openAdd = (type: ExpenseType) => {
    setAddType(type);
    setNewItem({ type, amount: '' });
    setShowAddModal(true);
  };

  const confirmAdd = () => {
    if (!newItem.amount || parseFloat(newItem.amount) <= 0) {
      showAlert('Error', 'Enter a valid amount'); return;
    }
    if (addType === 'hotel' && !newItem.hotelName) {
      showAlert('Error', 'Enter hotel name'); return;
    }
    if (addType === 'conveyance' && (!newItem.convFrom || !newItem.convTo)) {
      showAlert('Error', 'Enter From and To locations'); return;
    }
    if (addType === 'meals' && !newItem.mealType) {
      showAlert('Error', 'Select meal type'); return;
    }
    if (addType === 'other' && !newItem.description) {
      showAlert('Error', 'Enter description'); return;
    }
    setItems(prev => [...prev, { ...newItem, id: uid(), type: addType } as ExpenseItem]);
    setShowAddModal(false);
    setNewItem({});
  };

  const removeItem = (id: string) => setItems(prev => prev.filter(i => i.id !== id));

  /* ── Validation ── */
  const validateTrip = () => {
    if (!trip.title.trim())        { showAlert('Error', 'Enter trip title');          return false; }
    if (!trip.fromCity.trim())     { showAlert('Error', 'Enter departure city');      return false; }
    if (!trip.toCity.trim())       { showAlert('Error', 'Enter destination city');    return false; }
    if (!trip.startDate.trim())    { showAlert('Error', 'Enter start date');          return false; }
    if (!trip.endDate.trim())      { showAlert('Error', 'Enter end date');            return false; }
    if (!trip.intercityMode)       { showAlert('Error', 'Select intercity travel mode'); return false; }
    if (!trip.purpose.trim())      { showAlert('Error', 'Enter purpose of travel');   return false; }
    return true;
  };

  /* ── Submit ── */
  const handleSubmit = async () => {
    if (items.length === 0) { showAlert('Error', 'Add at least one expense item'); return; }
    setLoading(true);
    try {
      const description = buildDescription();
      await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
        employee_id: employeeId,
        category: 'travel',
        amount: totalAmount,
        description,
      });
      setSubmitted(true);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Submission failed. Please try again.');
    } finally { setLoading(false); }
  };

  const buildDescription = () => {
    const lines = [
      `OUTSTATION TRAVEL: ${trip.title}`,
      `Route: ${trip.fromCity} → ${trip.toCity}`,
      `Dates: ${trip.startDate} to ${trip.endDate}`,
      `Intercity Mode: ${trip.intercityMode}`,
      `Purpose: ${trip.purpose}`,
      '',
      'EXPENSE BREAKDOWN:',
    ];
    items.forEach((item, i) => {
      const t = EXPENSE_TYPES.find(e => e.id === item.type);
      lines.push(`${i + 1}. ${t?.label || item.type} – ₹${parseFloat(item.amount).toLocaleString()}`);
      if (item.type === 'hotel')      lines.push(`   Hotel: ${item.hotelName}, ${item.checkIn} to ${item.checkOut}`);
      if (item.type === 'conveyance') lines.push(`   ${item.convFrom} → ${item.convTo} (${item.convMode || 'Cab'})`);
      if (item.type === 'meals')      lines.push(`   ${item.mealType}${item.vendor ? ` at ${item.vendor}` : ''}`);
      if (item.type === 'other')      lines.push(`   ${item.description}`);
    });
    lines.push('', `TOTAL: ₹${totalAmount.toLocaleString()}`);
    return lines.join('\n');
  };

  /* ── SUCCESS ── */
  if (submitted) {
    return (
      <SafeAreaView style={s.container}>
        <View style={s.successWrap}>
          <View style={s.successIcon}><Ionicons name="checkmark-circle" size={64} color="#16a34a" /></View>
          <Text style={s.successTitle}>Travel Claim Submitted!</Text>
          <Text style={s.successSub}>Your outstation travel expenses of ₹{totalAmount.toLocaleString('en-IN')} are pending approval.</Text>
          <View style={s.summaryCard}>
            <Text style={s.summaryRoute}>{trip.fromCity} → {trip.toCity}</Text>
            <Text style={s.summaryDates}>{trip.startDate}  –  {trip.endDate}</Text>
            <View style={s.summaryDivider} />
            {items.map(item => {
              const t = EXPENSE_TYPES.find(e => e.id === item.type)!;
              return (
                <View key={item.id} style={s.summaryRow}>
                  <View style={[s.summaryDot, { backgroundColor: t.bg }]}>
                    <MaterialCommunityIcons name={t.icon as any} size={14} color={t.color} />
                  </View>
                  <Text style={s.summaryItemLabel}>{t.label}</Text>
                  <Text style={s.summaryItemAmt}>₹{parseFloat(item.amount).toLocaleString()}</Text>
                </View>
              );
            })}
            <View style={s.summaryDivider} />
            <View style={s.summaryRow}>
              <Text style={s.summaryTotal}>Total</Text>
              <Text style={s.summaryTotalAmt}>₹{totalAmount.toLocaleString('en-IN')}</Text>
            </View>
          </View>
          <TouchableOpacity style={s.primaryBtn} onPress={() => router.replace('/dashboard')}>
            <Text style={s.primaryBtnText}>Back to Dashboard</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ghostBtn} onPress={() => {
            setSubmitted(false); setStep('trip');
            setTrip({ title:'',fromCity:'',toCity:'',startDate:'',endDate:'',intercityMode:'',purpose:'' });
            setItems([]);
          }}>
            <Text style={s.ghostBtnText}>Submit Another Travel Claim</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container}>

      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => step === 'trip' ? router.back() : setStep(step === 'review' ? 'expenses' : 'trip')} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.headerTitle}>Outstation Travel</Text>
          <Text style={s.headerSub}>
            {step === 'trip' ? 'Step 1 of 3 – Trip Info' : step === 'expenses' ? 'Step 2 of 3 – Add Expenses' : 'Step 3 of 3 – Review & Submit'}
          </Text>
        </View>
        <View style={{ width: 38 }} />
      </View>

      {/* Step Indicator */}
      <View style={s.stepBar}>
        {(['trip', 'expenses', 'review'] as Step[]).map((st, i) => (
          <React.Fragment key={st}>
            <View style={s.stepItem}>
              <View style={[s.stepDot, step === st && s.stepDotActive, (step === 'expenses' && i === 0) || (step === 'review' && i < 2) ? s.stepDotDone : null]}>
                {((step === 'expenses' && i === 0) || (step === 'review' && i < 2))
                  ? <Ionicons name="checkmark" size={12} color="#fff" />
                  : <Text style={[s.stepNum, step === st && { color: '#fff' }]}>{i + 1}</Text>
                }
              </View>
              <Text style={[s.stepLabel, step === st && s.stepLabelActive]}>
                {['Trip', 'Expenses', 'Review'][i]}
              </Text>
            </View>
            {i < 2 && <View style={[s.stepLine, (step === 'expenses' && i === 0) || (step === 'review' && i < 2) ? s.stepLineDone : null]} />}
          </React.Fragment>
        ))}
      </View>

      {/* ── STEP 1: TRIP INFO ── */}
      {step === 'trip' && (
        <ScrollView style={s.scroll} showsVerticalScrollIndicator={false}>
          <Text style={s.sectionLabel}>Trip Title</Text>
          <TextInput style={s.input} placeholder="e.g. Mumbai Client Visit" placeholderTextColor="#94a3b8"
            value={trip.title} onChangeText={v => updateTrip('title', v)} />

          <Text style={s.sectionLabel}>Route</Text>
          <View style={s.routeCard}>
            <View style={s.routeRow}>
              <View style={[s.routeDot, { backgroundColor: '#10b981' }]} />
              <View style={{ flex: 1 }}>
                <Text style={s.routeFieldLabel}>DEPARTURE CITY</Text>
                <TextInput style={s.routeInput} placeholder="Your city" placeholderTextColor="#94a3b8"
                  value={trip.fromCity} onChangeText={v => updateTrip('fromCity', v)} />
              </View>
            </View>
            <View style={s.routeConnector} />
            <View style={s.routeRow}>
              <View style={[s.routeDot, { backgroundColor: '#ef4444' }]} />
              <View style={{ flex: 1 }}>
                <Text style={s.routeFieldLabel}>DESTINATION CITY</Text>
                <TextInput style={s.routeInput} placeholder="Where are you going?" placeholderTextColor="#94a3b8"
                  value={trip.toCity} onChangeText={v => updateTrip('toCity', v)} />
              </View>
            </View>
          </View>

          <Text style={s.sectionLabel}>Travel Dates</Text>
          <View style={s.datesRow}>
            <View style={s.halfBox}>
              <Text style={s.halfLabel}>Start Date</Text>
              <View style={s.halfInput}>
                <Ionicons name="calendar-outline" size={15} color="#64748b" />
                <TextInput style={s.halfTextInput} placeholder="DD/MM/YYYY" placeholderTextColor="#94a3b8"
                  value={trip.startDate} onChangeText={v => updateTrip('startDate', v)} />
              </View>
            </View>
            <View style={s.halfBox}>
              <Text style={s.halfLabel}>End Date</Text>
              <View style={s.halfInput}>
                <Ionicons name="calendar-outline" size={15} color="#64748b" />
                <TextInput style={s.halfTextInput} placeholder="DD/MM/YYYY" placeholderTextColor="#94a3b8"
                  value={trip.endDate} onChangeText={v => updateTrip('endDate', v)} />
              </View>
            </View>
          </View>

          <Text style={s.sectionLabel}>Intercity Mode of Travel</Text>
          <View style={s.modeRow}>
            {INTERCITY_MODES.map(m => (
              <TouchableOpacity key={m.id} style={[s.modeChip, trip.intercityMode === m.id && s.modeChipActive]}
                onPress={() => updateTrip('intercityMode', m.id)}>
                <MaterialCommunityIcons name={m.icon as any} size={18} color={trip.intercityMode === m.id ? '#fff' : '#374151'} />
                <Text style={[s.modeChipText, trip.intercityMode === m.id && { color: '#fff' }]}>{m.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={s.sectionLabel}>Purpose of Travel</Text>
          <TextInput style={[s.input, s.textArea]} placeholder="e.g. Client meeting, project site visit, conference..."
            placeholderTextColor="#94a3b8" multiline numberOfLines={3}
            value={trip.purpose} onChangeText={v => updateTrip('purpose', v)} />

          <TouchableOpacity style={s.primaryBtn} onPress={() => { if (validateTrip()) setStep('expenses'); }}>
            <Text style={s.primaryBtnText}>Next – Add Expenses</Text>
            <Ionicons name="arrow-forward" size={18} color="#fff" />
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      )}

      {/* ── STEP 2: EXPENSES ── */}
      {step === 'expenses' && (
        <View style={{ flex: 1 }}>
          <ScrollView style={s.scroll} showsVerticalScrollIndicator={false}>

            {/* Trip summary pill */}
            <View style={s.tripPill}>
              <MaterialCommunityIcons name="map-marker-path" size={16} color="#7c3aed" />
              <Text style={s.tripPillText}>{trip.fromCity} → {trip.toCity}  |  {trip.startDate} – {trip.endDate}</Text>
            </View>

            {/* Add Expense Buttons */}
            <Text style={s.sectionLabel}>Add Expense</Text>
            <View style={s.expTypesGrid}>
              {EXPENSE_TYPES.map(et => (
                <TouchableOpacity key={et.id} style={s.expTypeBtn} onPress={() => openAdd(et.id)} activeOpacity={0.8}>
                  <View style={[s.expTypeIcon, { backgroundColor: et.bg }]}>
                    <MaterialCommunityIcons name={et.icon as any} size={22} color={et.color} />
                  </View>
                  <Text style={s.expTypeLabel}>{et.label}</Text>
                  <Ionicons name="add-circle" size={16} color={et.color} />
                </TouchableOpacity>
              ))}
            </View>

            {/* Added Items */}
            {items.length > 0 && (
              <View>
                <Text style={s.sectionLabel}>Added Expenses ({items.length})</Text>
                {items.map(item => {
                  const et = EXPENSE_TYPES.find(e => e.id === item.type)!;
                  return (
                    <View key={item.id} style={s.itemCard}>
                      <View style={[s.itemIconWrap, { backgroundColor: et.bg }]}>
                        <MaterialCommunityIcons name={et.icon as any} size={20} color={et.color} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.itemLabel}>{et.label}</Text>
                        <Text style={s.itemSub} numberOfLines={1}>
                          {item.type === 'hotel'      && `${item.hotelName} · ${item.checkIn} – ${item.checkOut}`}
                          {item.type === 'conveyance' && `${item.convFrom} → ${item.convTo} (${item.convMode || 'Cab'})`}
                          {item.type === 'meals'      && `${item.mealType}${item.vendor ? ` at ${item.vendor}` : ''}`}
                          {item.type === 'other'      && item.description}
                        </Text>
                      </View>
                      <Text style={s.itemAmt}>₹{parseFloat(item.amount).toLocaleString()}</Text>
                      <TouchableOpacity onPress={() => removeItem(item.id)} style={s.itemDelete}>
                        <Ionicons name="trash-outline" size={18} color="#dc2626" />
                      </TouchableOpacity>
                    </View>
                  );
                })}

                {/* Total */}
                <View style={s.totalCard}>
                  <Text style={s.totalLabel}>Total Claim</Text>
                  <Text style={s.totalAmt}>₹{totalAmount.toLocaleString('en-IN')}</Text>
                </View>
              </View>
            )}
            <View style={{ height: 100 }} />
          </ScrollView>

          {/* Bottom bar */}
          <View style={s.bottomBar}>
            <View>
              <Text style={s.bottomTotal}>₹{totalAmount.toLocaleString('en-IN')}</Text>
              <Text style={s.bottomSub}>{items.length} item{items.length !== 1 ? 's' : ''}</Text>
            </View>
            <TouchableOpacity style={[s.reviewBtn, items.length === 0 && { opacity: 0.4 }]}
              disabled={items.length === 0} onPress={() => setStep('review')}>
              <Text style={s.reviewBtnText}>Review & Submit</Text>
              <Ionicons name="arrow-forward" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── STEP 3: REVIEW ── */}
      {step === 'review' && (
        <ScrollView style={s.scroll} showsVerticalScrollIndicator={false}>
          <View style={s.reviewCard}>
            <Text style={s.reviewCardTitle}>Trip Details</Text>
            {[
              { label: 'Trip', value: trip.title },
              { label: 'Route', value: `${trip.fromCity} → ${trip.toCity}` },
              { label: 'Dates', value: `${trip.startDate} – ${trip.endDate}` },
              { label: 'Travel By', value: INTERCITY_MODES.find(m => m.id === trip.intercityMode)?.label || trip.intercityMode },
              { label: 'Purpose', value: trip.purpose },
            ].map(row => (
              <View key={row.label} style={s.reviewRow}>
                <Text style={s.reviewRowLabel}>{row.label}</Text>
                <Text style={s.reviewRowValue}>{row.value}</Text>
              </View>
            ))}
          </View>

          <View style={[s.reviewCard, { marginTop: 12 }]}>
            <Text style={s.reviewCardTitle}>Expense Breakdown</Text>
            {items.map(item => {
              const et = EXPENSE_TYPES.find(e => e.id === item.type)!;
              return (
                <View key={item.id} style={s.reviewExpRow}>
                  <View style={[s.reviewExpDot, { backgroundColor: et.bg }]}>
                    <MaterialCommunityIcons name={et.icon as any} size={14} color={et.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.reviewExpLabel}>{et.label}</Text>
                    <Text style={s.reviewExpSub} numberOfLines={2}>
                      {item.type === 'hotel'      && `${item.hotelName} · ${item.nights || ''} night(s) · ${item.checkIn} – ${item.checkOut}`}
                      {item.type === 'conveyance' && `${item.convFrom} → ${item.convTo} via ${item.convMode || 'Cab'}`}
                      {item.type === 'meals'      && `${item.mealType}${item.vendor ? ` at ${item.vendor}` : ''}`}
                      {item.type === 'other'      && item.description}
                    </Text>
                  </View>
                  <Text style={s.reviewExpAmt}>₹{parseFloat(item.amount).toLocaleString()}</Text>
                </View>
              );
            })}
            <View style={s.reviewDivider} />
            <View style={s.reviewTotalRow}>
              <Text style={s.reviewTotalLabel}>Total Claim</Text>
              <Text style={s.reviewTotalAmt}>₹{totalAmount.toLocaleString('en-IN')}</Text>
            </View>
          </View>

          <View style={s.approvalCard}>
            <Text style={s.approvalTitle}>Approval Flow</Text>
            {['L1 – Direct Manager', 'L2 – Senior Manager', 'Finance Approval'].map((step, i) => (
              <View key={step} style={s.approvalStep}>
                <View style={[s.approvalDot, i === 0 && s.approvalDotActive]}>
                  <Text style={[s.approvalDotNum, i === 0 && { color: '#fff' }]}>{i + 1}</Text>
                </View>
                <Text style={[s.approvalLabel, i === 0 && { color: '#0f172a', fontWeight: '700' }]}>{step}</Text>
                <Text style={[s.approvalStatus, { color: i === 0 ? '#d97706' : '#94a3b8' }]}>
                  {i === 0 ? '● Awaiting' : '○ Pending'}
                </Text>
              </View>
            ))}
          </View>

          <TouchableOpacity style={[s.primaryBtn, loading && { opacity: 0.6 }]} onPress={handleSubmit} disabled={loading}>
            {loading ? <ActivityIndicator color="#fff" /> : (
              <><MaterialCommunityIcons name="send" size={18} color="#fff" /><Text style={s.primaryBtnText}>Submit Travel Claim</Text></>
            )}
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      )}

      {/* ── ADD EXPENSE MODAL ── */}
      <Modal visible={showAddModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <View style={s.modalHeader}>
              {(() => {
                const et = EXPENSE_TYPES.find(e => e.id === addType)!;
                return (
                  <>
                    <View style={[s.modalTypeIcon, { backgroundColor: et.bg }]}>
                      <MaterialCommunityIcons name={et.icon as any} size={22} color={et.color} />
                    </View>
                    <Text style={s.modalTitle}>Add {et.label}</Text>
                  </>
                );
              })()}
              <TouchableOpacity onPress={() => setShowAddModal(false)} style={s.modalClose}>
                <Ionicons name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>

              {/* HOTEL fields */}
              {addType === 'hotel' && (
                <>
                  <Field label="Hotel Name *" placeholder="e.g. Taj Hotels, OYO Rooms"
                    value={newItem.hotelName || ''} onChange={v => setNewItem(p => ({ ...p, hotelName: v }))} />
                  <View style={s.datesRow}>
                    <View style={s.halfBox}>
                      <Field label="Check-In Date" placeholder="DD/MM/YYYY"
                        value={newItem.checkIn || ''} onChange={v => setNewItem(p => ({ ...p, checkIn: v }))} />
                    </View>
                    <View style={s.halfBox}>
                      <Field label="Check-Out Date" placeholder="DD/MM/YYYY"
                        value={newItem.checkOut || ''} onChange={v => setNewItem(p => ({ ...p, checkOut: v }))} />
                    </View>
                  </View>
                  <Field label="No. of Nights" placeholder="e.g. 2" keyboard="numeric"
                    value={newItem.nights || ''} onChange={v => setNewItem(p => ({ ...p, nights: v }))} />
                </>
              )}

              {/* CONVEYANCE fields */}
              {addType === 'conveyance' && (
                <>
                  <Field label="From *" placeholder="e.g. Airport, Hotel"
                    value={newItem.convFrom || ''} onChange={v => setNewItem(p => ({ ...p, convFrom: v }))} />
                  <Field label="To *" placeholder="e.g. Client Office, Station"
                    value={newItem.convTo || ''} onChange={v => setNewItem(p => ({ ...p, convTo: v }))} />
                  <Text style={s.fieldLabel}>Mode of Transport</Text>
                  <View style={s.chipRow}>
                    {LOCAL_MODES.map(m => (
                      <TouchableOpacity key={m} style={[s.smallChip, newItem.convMode === m && s.smallChipActive]}
                        onPress={() => setNewItem(p => ({ ...p, convMode: m }))}>
                        <Text style={[s.smallChipText, newItem.convMode === m && { color: '#fff' }]}>{m}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              {/* MEALS fields */}
              {addType === 'meals' && (
                <>
                  <Text style={s.fieldLabel}>Meal Type *</Text>
                  <View style={s.chipRow}>
                    {MEAL_TYPES.map(m => (
                      <TouchableOpacity key={m} style={[s.smallChip, newItem.mealType === m && s.smallChipActive]}
                        onPress={() => setNewItem(p => ({ ...p, mealType: m }))}>
                        <Text style={[s.smallChipText, newItem.mealType === m && { color: '#fff' }]}>{m}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Field label="Restaurant / Vendor" placeholder="Optional: restaurant or vendor name"
                    value={newItem.vendor || ''} onChange={v => setNewItem(p => ({ ...p, vendor: v }))} />
                </>
              )}

              {/* OTHER fields */}
              {addType === 'other' && (
                <Field label="Description *" placeholder="e.g. Stationery, Sim card, Parking, Tips"
                  value={newItem.description || ''} onChange={v => setNewItem(p => ({ ...p, description: v }))}
                  multiline />
              )}

              {/* Amount (all types) */}
              <Text style={s.fieldLabel}>Amount (₹) *</Text>
              <View style={s.amtRow}>
                <Text style={s.amtSymbol}>₹</Text>
                <TextInput style={s.amtInput} placeholder="0" placeholderTextColor="#94a3b8"
                  keyboardType="numeric" value={newItem.amount || ''}
                  onChangeText={v => setNewItem(p => ({ ...p, amount: v }))} />
              </View>

              <TouchableOpacity style={s.primaryBtn} onPress={confirmAdd}>
                <Ionicons name="add-circle" size={18} color="#fff" />
                <Text style={s.primaryBtnText}>Add This Expense</Text>
              </TouchableOpacity>
              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

/* Reusable field */
function Field({ label, placeholder, value, onChange, multiline, keyboard }: {
  label: string; placeholder: string; value: string;
  onChange: (v: string) => void; multiline?: boolean; keyboard?: any;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={[s.fieldInput, multiline && s.fieldTextArea]}
        placeholder={placeholder} placeholderTextColor="#94a3b8"
        value={value} onChangeText={onChange}
        multiline={multiline} numberOfLines={multiline ? 3 : 1}
        keyboardType={keyboard || 'default'}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#111827', paddingHorizontal: 16, paddingVertical: 14,
  },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '800', color: '#fff' },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.6)', marginTop: 2, textAlign: 'center' },

  stepBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  stepItem: { alignItems: 'center', gap: 4 },
  stepDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#e5e7eb', justifyContent: 'center', alignItems: 'center' },
  stepDotActive: { backgroundColor: '#111827' },
  stepDotDone: { backgroundColor: '#16a34a' },
  stepNum: { fontSize: 11, fontWeight: '800', color: '#94a3b8' },
  stepLabel: { fontSize: 10, color: '#94a3b8', fontWeight: '600' },
  stepLabelActive: { color: '#111827' },
  stepLine: { flex: 1, height: 1.5, backgroundColor: '#e5e7eb', marginHorizontal: 4, marginBottom: 14 },
  stepLineDone: { backgroundColor: '#16a34a' },

  scroll: { flex: 1, paddingHorizontal: 16 },
  sectionLabel: { fontSize: 11, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 20, marginBottom: 10 },

  input: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: '#0f172a', marginBottom: 4 },
  textArea: { minHeight: 80, textAlignVertical: 'top' },

  routeCard: { backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  routeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  routeDot: { width: 12, height: 12, borderRadius: 6, marginTop: 20 },
  routeFieldLabel: { fontSize: 10, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  routeInput: { fontSize: 15, fontWeight: '600', color: '#0f172a', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  routeConnector: { width: 1.5, height: 16, backgroundColor: '#e5e7eb', marginLeft: 5, marginVertical: 6 },

  datesRow: { flexDirection: 'row', gap: 12 },
  halfBox: { flex: 1 },
  halfLabel: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 6 },
  halfInput: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, paddingVertical: 10 },
  halfTextInput: { flex: 1, fontSize: 14, color: '#0f172a', fontWeight: '600' },

  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  modeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#e5e7eb' },
  modeChipActive: { backgroundColor: '#111827', borderColor: '#111827' },
  modeChipText: { fontSize: 13, fontWeight: '600', color: '#374151' },

  tripPill: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#ede9fe', borderRadius: 10, padding: 12, marginTop: 16 },
  tripPillText: { fontSize: 13, fontWeight: '600', color: '#5b21b6', flex: 1 },

  expTypesGrid: { gap: 10 },
  expTypeBtn: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  expTypeIcon: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  expTypeLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: '#0f172a' },

  itemCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  itemIconWrap: { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  itemLabel: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  itemSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  itemAmt: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  itemDelete: { padding: 4 },

  totalCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#111827', borderRadius: 12, padding: 16, marginTop: 8 },
  totalLabel: { fontSize: 14, fontWeight: '600', color: 'rgba(255,255,255,0.7)' },
  totalAmt: { fontSize: 22, fontWeight: '800', color: '#fff' },

  bottomBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff', paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  bottomTotal: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  bottomSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  reviewBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#111827', paddingHorizontal: 20, paddingVertical: 13, borderRadius: 12 },
  reviewBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },

  reviewCard: { backgroundColor: '#fff', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#e5e7eb', marginTop: 16 },
  reviewCardTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 14, textTransform: 'uppercase', letterSpacing: 0.5 },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f8fafc' },
  reviewRowLabel: { fontSize: 13, color: '#64748b', fontWeight: '500' },
  reviewRowValue: { fontSize: 13, color: '#0f172a', fontWeight: '600', flex: 1, textAlign: 'right', marginLeft: 16 },
  reviewExpRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f8fafc' },
  reviewExpDot: { width: 32, height: 32, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginTop: 2 },
  reviewExpLabel: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  reviewExpSub: { fontSize: 12, color: '#64748b', marginTop: 2, lineHeight: 17 },
  reviewExpAmt: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  reviewDivider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 12 },
  reviewTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reviewTotalLabel: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  reviewTotalAmt: { fontSize: 22, fontWeight: '800', color: '#111827' },

  approvalCard: { backgroundColor: '#fff', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#e5e7eb', marginTop: 12 },
  approvalTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginBottom: 16, textTransform: 'uppercase', letterSpacing: 0.5 },
  approvalStep: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  approvalDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#e5e7eb', justifyContent: 'center', alignItems: 'center' },
  approvalDotActive: { backgroundColor: '#111827' },
  approvalDotNum: { fontSize: 12, fontWeight: '800', color: '#94a3b8' },
  approvalLabel: { flex: 1, fontSize: 13, color: '#64748b', fontWeight: '500' },
  approvalStatus: { fontSize: 12, fontWeight: '600' },

  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#111827', borderRadius: 12, paddingVertical: 15, marginTop: 20 },
  primaryBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  ghostBtn: { alignItems: 'center', paddingVertical: 14 },
  ghostBtnText: { fontSize: 14, fontWeight: '600', color: '#64748b' },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '90%' },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#e5e7eb', alignSelf: 'center', marginBottom: 16 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  modalTypeIcon: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  modalTitle: { flex: 1, fontSize: 18, fontWeight: '800', color: '#0f172a' },
  modalClose: { padding: 4 },

  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 8 },
  fieldInput: { backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: '#0f172a', marginBottom: 4 },
  fieldTextArea: { minHeight: 80, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  smallChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#f1f5f9', borderWidth: 1.5, borderColor: '#e5e7eb' },
  smallChipActive: { backgroundColor: '#111827', borderColor: '#111827' },
  smallChipText: { fontSize: 13, fontWeight: '600', color: '#374151' },
  amtRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 12, borderWidth: 1.5, borderColor: '#e5e7eb', paddingHorizontal: 16, marginBottom: 4 },
  amtSymbol: { fontSize: 24, fontWeight: '800', color: '#111827', marginRight: 8 },
  amtInput: { flex: 1, fontSize: 22, fontWeight: '800', color: '#0f172a', paddingVertical: 14 },

  // Success
  successWrap: { flex: 1, alignItems: 'center', padding: 24, paddingTop: 48 },
  successIcon: { width: 100, height: 100, borderRadius: 32, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  successTitle: { fontSize: 24, fontWeight: '800', color: '#0f172a', marginBottom: 8 },
  successSub: { fontSize: 14, color: '#64748b', textAlign: 'center', lineHeight: 22, marginBottom: 24, paddingHorizontal: 16 },
  summaryCard: { width: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#e5e7eb', marginBottom: 24 },
  summaryRoute: { fontSize: 18, fontWeight: '800', color: '#0f172a', textAlign: 'center' },
  summaryDates: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 4, marginBottom: 16 },
  summaryDivider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 12 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  summaryDot: { width: 30, height: 30, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  summaryItemLabel: { flex: 1, fontSize: 14, fontWeight: '500', color: '#374151' },
  summaryItemAmt: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  summaryTotal: { flex: 1, fontSize: 16, fontWeight: '800', color: '#0f172a' },
  summaryTotalAmt: { fontSize: 20, fontWeight: '800', color: '#111827' },
});
