import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';

type InsuranceCategory = 'health' | 'life' | 'personal_accident' | 'vehicle';

const categoryMeta: Record<InsuranceCategory, { title: string; short: string; icon: any; color: string; tone: string }> = {
  health: { title: 'Health Insurance', short: 'Health', icon: 'hospital-box-outline', color: '#2563eb', tone: '#dbeafe' },
  life: { title: 'Life Insurance', short: 'Life', icon: 'heart-pulse', color: '#7c3aed', tone: '#ede9fe' },
  personal_accident: { title: 'Personal Accident Cover', short: 'Accident', icon: 'shield-alert-outline', color: '#ea580c', tone: '#ffedd5' },
  vehicle: { title: 'Personal Accident Cover', short: 'Accident', icon: 'shield-alert-outline', color: '#ea580c', tone: '#ffedd5' },
};
const visibleInsuranceCategories: InsuranceCategory[] = ['health', 'life', 'personal_accident'];

const initialForm = {
  provider_name: '',
  policy_number: '',
  coverage_amount: '',
  premium_amount: '',
  payment_frequency: 'annually',
  premium_paying_term: '',
  renewal_date: '',
  expiry_date: '',
  maturity_date: '',
};

const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const NativeFileSystem = FileSystem as any;
const paymentOptions = [
  { label: 'ANNUALLY', value: 'annually' },
  { label: 'QTRLY', value: 'quarterly' },
  { label: 'HALF YEARLY', value: 'half_yearly' },
];

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const money = (value: number) => `Rs. ${Math.round(value || 0).toLocaleString('en-IN')}`;
const fileSize = (file: any) => Number(file?.size || 0);
const fileSizeLabel = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export default function MyInsurance() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [monthlySalary, setMonthlySalary] = useState(0);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<InsuranceCategory>('health');
  const [form, setForm] = useState(initialForm);
  const [documentFile, setDocumentFile] = useState<any>(null);
  const [activeDateField, setActiveDateField] = useState<null | 'expiry_date' | 'renewal_date' | 'maturity_date'>(null);
  const [groupHealthData, setGroupHealthData] = useState<any>(null);

  useEffect(() => {
    loadInsurance();
  }, []);

  const loadInsurance = async () => {
    try {
      await configureAuthHeader();
      const userData = await AsyncStorage.getItem('user');
      if (!userData) return;
      const parsed = JSON.parse(userData);
      setUser(parsed);
      const employeeId = parsed.employee_id;
      const [recRes, policyRes, groupHealthRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/insurance/recommendations/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/insurance/policies/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/group-health/employee/${employeeId}`).catch(() => ({ data: null })),
      ]);
      setMonthlySalary(recRes.data.monthly_salary || parsed.monthly_salary || 0);
      setRecommendations(recRes.data.recommendations || []);
      setPolicies(policyRes.data.policies || []);
      setGroupHealthData(groupHealthRes.data);
    } catch (error) {
      console.error('Insurance load error:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateForm = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const applyRecommendedCover = (amount: number) => {
    updateForm('coverage_amount', String(Math.round(amount)));
  };

  const selectCategory = (category: InsuranceCategory) => {
    setSelectedCategory(category);
    setActiveDateField(null);
    if (category !== 'life') {
      updateForm('maturity_date', '');
    }
  };

  const openDatePicker = (field: 'expiry_date' | 'renewal_date' | 'maturity_date') => {
    setActiveDateField((current) => current === field ? null : field);
  };

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.length) {
      const asset = result.assets[0];
      if (fileSize(asset) > MAX_DOCUMENT_BYTES) {
        showAlert('File Too Large', `Please upload a file up to ${fileSizeLabel(MAX_DOCUMENT_BYTES)}. Selected file is ${fileSizeLabel(fileSize(asset))}.`);
        return;
      }
      setDocumentFile(asset);
    }
  };

  const readFileAsBase64 = async (file: any) => {
    if (Platform.OS === 'web') {
      const response = await fetch(file.uri);
      const blob = await response.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
    return await NativeFileSystem.readAsStringAsync(file.uri, { encoding: NativeFileSystem.EncodingType?.Base64 || 'base64' });
  };

  const savePolicy = async () => {
    const coverage = parseFloat(form.coverage_amount) || 0;
    const premium = parseFloat(form.premium_amount) || 0;
    if (!form.provider_name.trim()) return showAlert('Missing Details', 'Enter insurance provider name');
    if (coverage <= 0) return showAlert('Invalid Cover', 'Enter a valid coverage amount');
    if (!documentFile) return showAlert('Document Required', 'Upload policy document before saving');
    if (fileSize(documentFile) > MAX_DOCUMENT_BYTES) {
      return showAlert('File Too Large', `Please upload a file up to ${fileSizeLabel(MAX_DOCUMENT_BYTES)} before saving.`);
    }

    setSaving(true);
    try {
      const documentBase64 = await readFileAsBase64(documentFile);
      const res = await axios.post(`${BACKEND_URL}/api/insurance/policies`, {
        employee_id: user?.employee_id,
        category: selectedCategory,
        provider_name: form.provider_name,
        policy_number: form.policy_number,
        coverage_amount: coverage,
        premium_amount: premium,
        payment_frequency: form.payment_frequency,
        premium_paying_term: selectedCategory === 'life' ? form.premium_paying_term : '',
        renewal_date: form.renewal_date,
        expiry_date: selectedCategory === 'life' ? '' : form.expiry_date,
        maturity_date: selectedCategory === 'life' ? form.maturity_date : '',
        document_name: documentFile.name || 'policy-document.pdf',
        document_type: documentFile.mimeType || 'application/pdf',
        document_base64: documentBase64,
      });
      setPolicies((current) => [res.data.policy, ...current]);
      setForm(initialForm);
      setDocumentFile(null);
      showAlert('Saved', 'Policy document saved successfully');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save policy');
    } finally {
      setSaving(false);
    }
  };

  const downloadPolicy = async (policy: any) => {
    const url = `${BACKEND_URL}/api/insurance/policies/${policy.id}/download`;
    try {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', policy.document_name || 'policy-document.pdf');
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
      }

      const safeName = (policy.document_name || 'policy-document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileUri = `${NativeFileSystem.documentDirectory}${safeName}`;
      const downloaded = await NativeFileSystem.downloadAsync(url, fileUri);
      if (downloaded.status !== 200) return showAlert('Error', 'Failed to download policy document');
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(downloaded.uri, {
          mimeType: policy.document_type || 'application/pdf',
          dialogTitle: 'Download Policy Document',
        });
      } else {
        showAlert('Downloaded', `Saved to ${downloaded.uri}`);
      }
    } catch (error) {
      console.error('Policy download error:', error);
      showAlert('Error', 'Failed to download policy document');
    }
  };

  const selectedRecommendation = recommendations.find((item) => item.category === selectedCategory);
  const totals = useMemo(() => {
    const cover = policies.reduce((sum, item) => sum + Number(item.coverage_amount || 0), 0);
    const premium = policies.reduce((sum, item) => sum + Number(item.premium_amount || 0), 0);
    const expiring = policies.filter((item) => {
      if (!item.expiry_date) return false;
      const days = Math.ceil((new Date(item.expiry_date).getTime() - Date.now()) / 86400000);
      return days >= 0 && days <= 30;
    }).length;
    return { cover, premium, expiring };
  }, [policies]);

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.loader}><ActivityIndicator size="large" color="#2563eb" /></View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconButton}>
          <Ionicons name="chevron-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View>
          <Text style={styles.headerTitle}>My Insurance</Text>
          <Text style={styles.headerSub}>Protect what matters</Text>
        </View>
        <View style={styles.iconButton}><MaterialCommunityIcons name="shield-check-outline" size={22} color="#2563eb" /></View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#1d4ed8', '#2563eb']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroLabel}>Insurance Wallet</Text>
              <Text style={styles.heroTitle}>Coverage dashboard</Text>
              <Text style={styles.heroSub}>Based on salary: {money(monthlySalary)}</Text>
            </View>
            <View style={styles.heroIcon}><MaterialCommunityIcons name="umbrella-outline" size={34} color="#2563eb" /></View>
          </View>
          <View style={styles.heroStats}>
            <View style={styles.heroCell}><Text style={styles.heroCellLabel}>Total Cover</Text><Text style={styles.heroCellValue}>{money(totals.cover)}</Text></View>
            <View style={styles.heroCell}><Text style={styles.heroCellLabel}>Policies</Text><Text style={styles.heroCellValue}>{policies.length}</Text></View>
            <View style={styles.heroCell}><Text style={styles.heroCellLabel}>Expiring</Text><Text style={styles.heroCellValue}>{totals.expiring}</Text></View>
          </View>
        </LinearGradient>

        {groupHealthData?.enabled ? (
          <TouchableOpacity style={styles.corporateCard} onPress={() => router.push('/group-health')} activeOpacity={0.85}>
            <View style={styles.corporateIcon}>
              <MaterialCommunityIcons name="hospital-building" size={24} color="#2563eb" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.corporateTitle}>Corporate Group Health</Text>
              <Text style={styles.corporateSub}>Add family member details and view your health card.</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#2563eb" />
          </TouchableOpacity>
        ) : null}

        <View style={styles.categoryRow}>
          {visibleInsuranceCategories.map((key) => {
            const meta = categoryMeta[key];
            const active = selectedCategory === key;
            return (
              <TouchableOpacity key={key} style={[styles.categoryCard, active && { borderColor: meta.color, backgroundColor: meta.tone }]} onPress={() => selectCategory(key)}>
                <View style={[styles.categoryIcon, { backgroundColor: active ? meta.color : meta.tone }]}>
                  <MaterialCommunityIcons name={meta.icon} size={22} color={active ? '#fff' : meta.color} />
                </View>
                <Text style={[styles.categoryText, active && { color: meta.color }]}>{meta.short}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {selectedRecommendation && (
          <View style={styles.recommendCard}>
            <View style={[styles.policyIcon, { backgroundColor: categoryMeta[selectedCategory].color }]}>
              <MaterialCommunityIcons name={categoryMeta[selectedCategory].icon} size={24} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.policyTitle}>{selectedRecommendation.title}</Text>
              <Text style={styles.policySub}>{selectedRecommendation.reason}</Text>
              <Text style={styles.recommendAmount}>{money(selectedRecommendation.recommended_cover)}</Text>
            </View>
            <TouchableOpacity style={styles.useBtn} onPress={() => applyRecommendedCover(selectedRecommendation.recommended_cover)}>
              <Text style={styles.useBtnText}>Use</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.formCard}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.sectionTitle}>Add Policy</Text>
              <Text style={styles.sectionSub}>{selectedCategory === 'life' ? 'Add life policy details, term and maturity.' : 'Upload proof and track expiry.'}</Text>
            </View>
            <View style={styles.stepBadge}><Text style={styles.stepBadgeText}>{categoryMeta[selectedCategory].short}</Text></View>
          </View>

          <View style={styles.inputShell}>
            <MaterialCommunityIcons name="office-building-outline" size={20} color="#64748b" />
            <TextInput style={styles.input} value={form.provider_name} onChangeText={(value) => updateForm('provider_name', value)} placeholder="Provider name" placeholderTextColor="#94a3b8" />
          </View>
          <View style={styles.inputShell}>
            <MaterialCommunityIcons name="identifier" size={20} color="#64748b" />
            <TextInput style={styles.input} value={form.policy_number} onChangeText={(value) => updateForm('policy_number', value)} placeholder="Policy number" placeholderTextColor="#94a3b8" />
          </View>
          <View style={styles.inputShell}>
            <Text style={styles.prefix}>Rs.</Text>
            <TextInput style={styles.input} value={form.coverage_amount} onChangeText={(value) => updateForm('coverage_amount', value.replace(/[^0-9.]/g, ''))} placeholder="Coverage amount" placeholderTextColor="#94a3b8" keyboardType="numeric" />
          </View>
          <View style={styles.inputShell}>
            <Text style={styles.prefix}>Rs.</Text>
            <TextInput style={styles.input} value={form.premium_amount} onChangeText={(value) => updateForm('premium_amount', value.replace(/[^0-9.]/g, ''))} placeholder="Premium amount" placeholderTextColor="#94a3b8" keyboardType="numeric" />
          </View>

          <View style={styles.frequencyBox}>
            <Text style={styles.fieldLabel}>Payment Frequency</Text>
            <View style={styles.frequencyRow}>
              {paymentOptions.map((option) => {
                const active = form.payment_frequency === option.value;
                return (
                  <TouchableOpacity key={option.value} style={[styles.frequencyChip, active && styles.frequencyChipActive]} onPress={() => updateForm('payment_frequency', option.value)} activeOpacity={0.85}>
                    <Text style={[styles.frequencyText, active && styles.frequencyTextActive]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {selectedCategory === 'life' && (
            <View style={styles.inputShell}>
              <MaterialCommunityIcons name="timer-sand" size={20} color="#7c3aed" />
              <TextInput
                style={styles.input}
                value={form.premium_paying_term}
                onChangeText={(value) => updateForm('premium_paying_term', value.replace(/[^0-9]/g, ''))}
                placeholder="Premium paying term in years"
                placeholderTextColor="#94a3b8"
                keyboardType="numeric"
              />
            </View>
          )}

          <TouchableOpacity style={styles.inputShell} onPress={() => openDatePicker('renewal_date')} activeOpacity={0.85}>
            <Ionicons name="refresh-circle-outline" size={20} color="#64748b" />
            <Text style={[styles.dateText, !form.renewal_date && styles.placeholder]}>{form.renewal_date || 'Select renewal date'}</Text>
            <Ionicons name={activeDateField === 'renewal_date' ? 'chevron-up' : 'chevron-down'} size={18} color="#94a3b8" />
          </TouchableOpacity>
          {activeDateField === 'renewal_date' && (
            <View style={styles.calendarBox}>
              <Calendar
                current={form.renewal_date || new Date().toISOString().slice(0, 10)}
                markedDates={form.renewal_date ? { [form.renewal_date]: { selected: true, selectedColor: '#2563eb', selectedTextColor: '#fff' } } : {}}
                onDayPress={(day) => { updateForm('renewal_date', day.dateString); setActiveDateField(null); }}
                theme={{ todayTextColor: '#2563eb', arrowColor: '#2563eb', selectedDayBackgroundColor: '#2563eb' }}
              />
            </View>
          )}

          {selectedCategory !== 'life' && (
            <>
              <TouchableOpacity style={styles.inputShell} onPress={() => openDatePicker('expiry_date')} activeOpacity={0.85}>
                <Ionicons name="calendar-outline" size={20} color="#64748b" />
                <Text style={[styles.dateText, !form.expiry_date && styles.placeholder]}>{form.expiry_date || 'Select expiry date'}</Text>
                <Ionicons name={activeDateField === 'expiry_date' ? 'chevron-up' : 'chevron-down'} size={18} color="#94a3b8" />
              </TouchableOpacity>
              {activeDateField === 'expiry_date' && (
                <View style={styles.calendarBox}>
                  <Calendar
                    current={form.expiry_date || new Date().toISOString().slice(0, 10)}
                    markedDates={form.expiry_date ? { [form.expiry_date]: { selected: true, selectedColor: '#2563eb', selectedTextColor: '#fff' } } : {}}
                    onDayPress={(day) => { updateForm('expiry_date', day.dateString); setActiveDateField(null); }}
                    theme={{ todayTextColor: '#2563eb', arrowColor: '#2563eb', selectedDayBackgroundColor: '#2563eb' }}
                  />
                </View>
              )}
            </>
          )}

          {selectedCategory === 'life' && (
            <>
              <TouchableOpacity style={styles.inputShell} onPress={() => openDatePicker('maturity_date')} activeOpacity={0.85}>
                <MaterialCommunityIcons name="calendar-star" size={20} color="#7c3aed" />
                <Text style={[styles.dateText, !form.maturity_date && styles.placeholder]}>{form.maturity_date || 'Select maturity date'}</Text>
                <Ionicons name={activeDateField === 'maturity_date' ? 'chevron-up' : 'chevron-down'} size={18} color="#94a3b8" />
              </TouchableOpacity>
              {activeDateField === 'maturity_date' && (
                <View style={styles.calendarBox}>
                  <Calendar
                    current={form.maturity_date || new Date().toISOString().slice(0, 10)}
                    markedDates={form.maturity_date ? { [form.maturity_date]: { selected: true, selectedColor: '#7c3aed', selectedTextColor: '#fff' } } : {}}
                    onDayPress={(day) => { updateForm('maturity_date', day.dateString); setActiveDateField(null); }}
                    theme={{ todayTextColor: '#7c3aed', arrowColor: '#7c3aed', selectedDayBackgroundColor: '#7c3aed' }}
                  />
                </View>
              )}
            </>
          )}

          <TouchableOpacity style={styles.uploadBox} onPress={pickDocument} activeOpacity={0.85}>
            <Ionicons name={documentFile ? 'document-attach' : 'cloud-upload-outline'} size={28} color="#2563eb" />
            <Text style={styles.uploadTitle}>{documentFile ? documentFile.name : 'Upload policy document'}</Text>
            <Text style={styles.uploadSub}>PDF, PNG or JPEG up to 2 MB</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.primaryBtn} onPress={savePolicy} disabled={saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Save Policy</Text>}
          </TouchableOpacity>
        </View>

        <View style={styles.cardHeader}>
          <View>
            <Text style={styles.sectionTitle}>Saved Policies</Text>
            <Text style={styles.sectionSub}>Download documents anytime.</Text>
          </View>
          <Text style={styles.countText}>{policies.length}</Text>
        </View>

        {policies.length === 0 ? (
          <View style={styles.emptyCard}>
            <MaterialCommunityIcons name="file-document-outline" size={40} color="#94a3b8" />
            <Text style={styles.emptyTitle}>No policy added yet</Text>
            <Text style={styles.emptyText}>Add policy documents to keep your insurance records organized.</Text>
          </View>
        ) : (
          policies.map((policy) => {
            const meta = categoryMeta[policy.category as InsuranceCategory] || categoryMeta.health;
            return (
              <View key={policy.id} style={styles.savedCard}>
                <View style={[styles.policyIcon, { backgroundColor: meta.color }]}>
                  <MaterialCommunityIcons name={meta.icon} size={22} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.policyTitle}>{policy.provider_name}</Text>
                  <Text style={styles.policySub}>{meta.title}{policy.policy_number ? ` | ${policy.policy_number}` : ''}</Text>
                  <Text style={styles.savedMeta}>Cover {money(policy.coverage_amount)}{policy.expiry_date ? ` | Exp ${policy.expiry_date}` : ''}</Text>
                  <Text style={styles.savedSubMeta}>
                    {(policy.payment_frequency || 'annually').replace('_', ' ').toUpperCase()}
                    {policy.renewal_date ? ` | Renewal ${policy.renewal_date}` : ''}
                    {policy.category === 'life' && policy.premium_paying_term ? ` | PPT ${policy.premium_paying_term} yrs` : ''}
                    {policy.category === 'life' && policy.maturity_date ? ` | Maturity ${policy.maturity_date}` : ''}
                  </Text>
                </View>
                <TouchableOpacity style={styles.downloadBtn} onPress={() => downloadPolicy(policy)}>
                  <Ionicons name="download-outline" size={20} color="#fff" />
                </TouchableOpacity>
              </View>
            );
          })
        )}

        <View style={{ height: 118 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f8ff' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5edff' },
  iconButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#f8fbff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e5edff' },
  headerTitle: { color: '#0f172a', fontSize: 18, fontWeight: '400', textAlign: 'center' },
  headerSub: { color: '#64748b', fontSize: 11, fontWeight: '400', textAlign: 'center', marginTop: 2 },
  content: { flex: 1, padding: 14 },
  hero: { borderRadius: 18, padding: 18, marginBottom: 14 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  heroIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  heroLabel: { color: '#bfdbfe', fontSize: 11, fontWeight: '400', textTransform: 'uppercase', marginBottom: 6 },
  heroTitle: { color: '#fff', fontSize: 24, fontWeight: '400' },
  heroSub: { color: '#dbeafe', fontSize: 12, fontWeight: '400', marginTop: 6 },
  heroStats: { flexDirection: 'row', gap: 8 },
  heroCell: { flex: 1, backgroundColor: 'rgba(255,255,255,0.13)', borderRadius: 13, padding: 10 },
  heroCellLabel: { color: '#dbeafe', fontSize: 10, fontWeight: '400' },
  heroCellValue: { color: '#fff', fontSize: 12, fontWeight: '400', marginTop: 4 },
  corporateCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#bfdbfe', padding: 14, marginBottom: 14 },
  corporateIcon: { width: 48, height: 48, borderRadius: 15, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  corporateTitle: { color: '#0f172a', fontSize: 14, fontWeight: '400', marginBottom: 3 },
  corporateSub: { color: '#64748b', fontSize: 12, lineHeight: 17, fontWeight: '400' },
  categoryRow: { flexDirection: 'row', gap: 9, marginBottom: 14 },
  categoryCard: { flex: 1, minHeight: 86, borderRadius: 14, borderWidth: 1, borderColor: '#e5edff', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', padding: 8 },
  categoryIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  categoryText: { color: '#334155', fontSize: 11, fontWeight: '400' },
  recommendCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5edff', padding: 14, marginBottom: 14 },
  policyIcon: { width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  policyTitle: { color: '#0f172a', fontSize: 14, fontWeight: '400', marginBottom: 3 },
  policySub: { color: '#64748b', fontSize: 12, lineHeight: 17, fontWeight: '400' },
  recommendAmount: { color: '#0f172a', fontSize: 16, fontWeight: '400', marginTop: 6 },
  useBtn: { backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7, borderWidth: 1, borderColor: '#bfdbfe' },
  useBtnText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  formCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5edff', padding: 14, marginBottom: 14 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  sectionTitle: { color: '#0f172a', fontSize: 16, fontWeight: '400' },
  sectionSub: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 3 },
  stepBadge: { backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  stepBadgeText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  inputShell: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#e5edff', borderRadius: 13, backgroundColor: '#fbfdff', paddingHorizontal: 13, marginBottom: 12 },
  input: { flex: 1, color: '#0f172a', fontSize: 14, fontWeight: '400', paddingVertical: 12 },
  prefix: { color: '#64748b', fontSize: 14, fontWeight: '400' },
  fieldLabel: { color: '#475569', fontSize: 12, fontWeight: '400', marginBottom: 9 },
  frequencyBox: { borderWidth: 1, borderColor: '#e5edff', borderRadius: 13, backgroundColor: '#fbfdff', padding: 12, marginBottom: 12 },
  frequencyRow: { flexDirection: 'row', gap: 8 },
  frequencyChip: { flex: 1, minHeight: 38, borderRadius: 11, borderWidth: 1, borderColor: '#dbeafe', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 },
  frequencyChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  frequencyText: { color: '#2563eb', fontSize: 10, fontWeight: '400', textAlign: 'center' },
  frequencyTextActive: { color: '#fff' },
  dateText: { flex: 1, color: '#0f172a', fontSize: 14, fontWeight: '400' },
  placeholder: { color: '#94a3b8', fontWeight: '400' },
  calendarBox: { borderWidth: 1, borderColor: '#e5edff', borderRadius: 14, overflow: 'hidden', marginBottom: 12 },
  uploadBox: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#93c5fd', borderRadius: 14, backgroundColor: '#eff6ff', padding: 18, alignItems: 'center', marginBottom: 12 },
  uploadTitle: { color: '#0f172a', fontSize: 13, fontWeight: '400', marginTop: 7, textAlign: 'center' },
  uploadSub: { color: '#64748b', fontSize: 11, fontWeight: '400', marginTop: 3 },
  primaryBtn: { minHeight: 50, borderRadius: 13, backgroundColor: '#2563eb', alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '400' },
  countText: { color: '#2563eb', fontSize: 18, fontWeight: '400' },
  savedCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5edff', padding: 14, marginBottom: 12 },
  savedMeta: { fontSize: 12, color: '#0f172a', fontWeight: '400', marginTop: 4 },
  savedSubMeta: { fontSize: 11, color: '#64748b', fontWeight: '400', marginTop: 3, lineHeight: 16 },
  downloadBtn: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#2563eb', alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  emptyCard: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5edff', padding: 24, alignItems: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '400', color: '#0f172a', marginTop: 12, marginBottom: 6 },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 20 },
});
