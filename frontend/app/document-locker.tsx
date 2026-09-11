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

type LockerCategory = 'licence' | 'pan' | 'aadhaar' | 'passport' | 'insurance' | 'education' | 'other';

const categories: Array<{ key: LockerCategory; label: string; icon: any; color: string; tone: string }> = [
  { key: 'licence', label: 'License', icon: 'card-account-details-outline', color: '#2563eb', tone: '#dbeafe' },
  { key: 'pan', label: 'PAN', icon: 'credit-card-outline', color: '#7c3aed', tone: '#ede9fe' },
  { key: 'aadhaar', label: 'Aadhaar', icon: 'fingerprint', color: '#f97316', tone: '#ffedd5' },
  { key: 'passport', label: 'Passport', icon: 'passport', color: '#16a34a', tone: '#dcfce7' },
  { key: 'insurance', label: 'Insurance', icon: 'shield-heart-outline', color: '#ef4444', tone: '#fee2e2' },
  { key: 'education', label: 'Education', icon: 'school-outline', color: '#0891b2', tone: '#cffafe' },
  { key: 'other', label: 'Others', icon: 'dots-horizontal', color: '#64748b', tone: '#f1f5f9' },
];

const initialForm = {
  title: '',
  document_number: '',
  expiry_date: '',
};

const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const NativeFileSystem = FileSystem as any;

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const confirmAction = (title: string, message: string, onConfirm: () => void) => {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onConfirm },
  ]);
};

const fileSize = (file: any) => Number(file?.size || 0);
const fileSizeLabel = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const maskDocumentNumber = (value?: string) => {
  if (!value) return 'Not added';
  if (value.length <= 4) return value;
  return `${'X'.repeat(Math.min(6, value.length - 4))} ${value.slice(-4)}`;
};

const formatDate = (value?: string) => {
  if (!value) return 'No expiry';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function DocumentLocker() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [documents, setDocuments] = useState<any[]>([]);
  const [category, setCategory] = useState<LockerCategory>('licence');
  const [filterCategory, setFilterCategory] = useState<LockerCategory | 'all'>('all');
  const [form, setForm] = useState(initialForm);
  const [documentFile, setDocumentFile] = useState<any>(null);
  const [showExpiryPicker, setShowExpiryPicker] = useState(false);
  const [editingDocument, setEditingDocument] = useState<any>(null);
  const [deleteMode, setDeleteMode] = useState(false);

  useEffect(() => {
    loadDocuments();
  }, []);

  const loadDocuments = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (!userData) return;
      const parsed = JSON.parse(userData);
      setUser(parsed);
      const res = await axios.get(`${BACKEND_URL}/api/locker/documents/${parsed.employee_id}`);
      setDocuments(res.data.documents || []);
    } catch (error) {
      console.error('Locker load error:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateForm = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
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
      if (!form.title.trim()) {
        updateForm('title', asset.name?.replace(/\.[^/.]+$/, '') || '');
      }
    }
  };

  const autoFillFromFile = () => {
    if (!documentFile?.name) {
      showAlert('Select File', 'Upload or scan a document first.');
      return;
    }
    const name = String(documentFile.name || '').toLowerCase();
    const inferred = categories.find((item) => name.includes(item.key) || name.includes(item.label.toLowerCase()));
    if (inferred) setCategory(inferred.key);
    setForm((current) => ({
      ...current,
      title: current.title || documentFile.name.replace(/\.[^/.]+$/, ''),
    }));
    showAlert('Auto Fill Complete', 'Document type and title have been filled from the file name.');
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

  const saveDocument = async () => {
    if (!form.title.trim()) return showAlert('Missing Details', 'Enter document title');
    if (!editingDocument && !documentFile) return showAlert('Document Required', 'Upload a PDF or image document');
    if (fileSize(documentFile) > MAX_DOCUMENT_BYTES) {
      return showAlert('File Too Large', `Please upload a file up to ${fileSizeLabel(MAX_DOCUMENT_BYTES)} before saving.`);
    }

    setSaving(true);
    try {
      const filePayload = documentFile ? {
        document_name: documentFile.name || 'locker-document.pdf',
        document_type: documentFile.mimeType || 'application/pdf',
        document_base64: await readFileAsBase64(documentFile),
      } : {};
      const payload = {
        employee_id: user?.employee_id,
        category,
        title: form.title,
        document_number: form.document_number,
        expiry_date: form.expiry_date,
        ...filePayload,
      };
      const res = editingDocument
        ? await axios.patch(`${BACKEND_URL}/api/locker/documents/${editingDocument.id}`, payload)
        : await axios.post(`${BACKEND_URL}/api/locker/documents`, payload);
      setDocuments((current) => editingDocument
        ? current.map((doc) => (doc.id === editingDocument.id ? res.data.document : doc))
        : [res.data.document, ...current]);
      setForm(initialForm);
      setDocumentFile(null);
      setEditingDocument(null);
      showAlert(editingDocument ? 'Updated' : 'Saved', editingDocument ? 'Document details updated' : 'Document saved in locker');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save document');
    } finally {
      setSaving(false);
    }
  };

  const documentUrl = (lockerDocument: any, inline = false) => {
    const url = `${BACKEND_URL}/api/locker/documents/${lockerDocument.id}/download`;
    return inline ? `${url}?disposition=inline` : url;
  };

  const viewDocument = async (lockerDocument: any) => {
    const url = documentUrl(lockerDocument, true);
    if (Platform.OS === 'web') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    await downloadDocument(lockerDocument);
  };

  const downloadDocument = async (lockerDocument: any) => {
    const url = documentUrl(lockerDocument);
    try {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', lockerDocument.document_name || 'locker-document.pdf');
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
      }

      const safeName = (lockerDocument.document_name || 'locker-document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
      const downloaded = await NativeFileSystem.downloadAsync(url, `${NativeFileSystem.documentDirectory}${safeName}`);
      if (downloaded.status !== 200) {
        showAlert('Error', 'Failed to download document');
        return;
      }
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(downloaded.uri, {
          mimeType: lockerDocument.document_type || 'application/pdf',
          dialogTitle: 'Download Locker Document',
        });
      } else {
        showAlert('Downloaded', `Saved to ${downloaded.uri}`);
      }
    } catch (error) {
      console.error('Locker download error:', error);
      showAlert('Error', 'Failed to download document');
    }
  };

  const shareDocument = async (lockerDocument: any) => {
    const url = documentUrl(lockerDocument);
    try {
      if (Platform.OS === 'web') {
        const nav = navigator as any;
        if (nav.share) {
          await nav.share({ title: lockerDocument.title || 'Locker Document', url });
        } else {
          window.open(url, '_blank', 'noopener,noreferrer');
          showAlert('Share Link Opened', 'Use the opened document link to share or save the file.');
        }
        return;
      }
      await downloadDocument(lockerDocument);
    } catch (error) {
      console.error('Locker share error:', error);
      showAlert('Error', 'Failed to share document');
    }
  };

  const editDocument = (lockerDocument: any) => {
    setEditingDocument(lockerDocument);
    setCategory((lockerDocument.category || 'other') as LockerCategory);
    setForm({
      title: lockerDocument.title || '',
      document_number: lockerDocument.document_number || '',
      expiry_date: lockerDocument.expiry_date || '',
    });
    setDocumentFile(null);
    setDeleteMode(false);
    showAlert('Edit Document', 'Update details in the form, then tap Save Document.');
  };

  const deleteDocument = (lockerDocument: any) => {
    confirmAction('Delete Document', `Delete ${lockerDocument.title || 'this document'} from your locker?`, async () => {
      try {
        await axios.delete(`${BACKEND_URL}/api/locker/documents/${lockerDocument.id}`, {
          params: { employee_id: user?.employee_id },
        });
        setDocuments((current) => current.filter((doc) => doc.id !== lockerDocument.id));
        if (editingDocument?.id === lockerDocument.id) {
          setEditingDocument(null);
          setForm(initialForm);
          setDocumentFile(null);
        }
        showAlert('Deleted', 'Document removed from locker');
      } catch (error: any) {
        showAlert('Error', error.response?.data?.detail || 'Failed to delete document');
      }
    });
  };

  const startDeleteMode = () => {
    if (!documents.length) {
      showAlert('No Documents', 'There are no saved documents to delete.');
      return;
    }
    setDeleteMode((current) => !current);
  };

  const categoryByKey = (key: LockerCategory) => categories.find((item) => item.key === key) || categories[0];
  const filteredDocuments = filterCategory === 'all'
    ? documents
    : documents.filter((doc) => doc.category === filterCategory);
  const selectedMeta = categoryByKey(category);
  const totalStorageMb = useMemo(() => {
    const bytes = documents.reduce((sum, doc) => sum + Number(doc.document_size || 0), 0);
    return Math.max(0.1, bytes / (1024 * 1024));
  }, [documents]);

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.loader}>
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#1d5cff', '#3968ff', '#635bff']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.heroCard}>
          <View style={styles.heroText}>
            <View style={styles.heroTitleRow}>
              <Text style={styles.heroTitle}>Secure Document{'\n'}Locker</Text>
              <MaterialCommunityIcons name="shield-check" size={18} color="#dbeafe" />
            </View>
            <Text style={styles.heroSub}>Store PAN, Aadhaar, Driving Licence and other important documents securely.</Text>
            <View style={styles.securityRow}>
              {[
                ['lock-check-outline', 'End-to-end', 'Encrypted'],
                ['cloud-lock-outline', 'Secure Cloud', 'Backup'],
                ['bell-check-outline', 'Expiry', 'Reminders'],
              ].map(([icon, top, bottom]) => (
                <View key={top} style={styles.securityItem}>
                  <MaterialCommunityIcons name={icon as any} size={13} color="#fff" />
                  <View>
                    <Text style={styles.securityTop}>{top}</Text>
                    <Text style={styles.securityBottom}>{bottom}</Text>
                  </View>
                </View>
              ))}
            </View>
            <View style={styles.heroStats}>
              <View style={styles.heroStat}>
                <MaterialCommunityIcons name="folder-outline" size={17} color="#dbeafe" />
                <View>
                  <Text style={styles.heroStatLabel}>Documents</Text>
                  <Text style={styles.heroStatValue}>{documents.length}</Text>
                </View>
              </View>
              <View style={styles.heroStat}>
                <MaterialCommunityIcons name="chart-pie" size={17} color="#dbeafe" />
                <View>
                  <Text style={styles.heroStatLabel}>Storage</Text>
                  <Text style={styles.heroStatValue}>{totalStorageMb.toFixed(1)} MB</Text>
                </View>
              </View>
            </View>
          </View>
          <View style={styles.safeArt}>
            <View style={styles.safeBackCard} />
            <View style={styles.safeBody}>
              <View style={styles.safeDoor}>
                <View style={styles.safeDialOuter}><View style={styles.safeDialInner} /></View>
              </View>
              <View style={styles.safeHandle} />
            </View>
            <View style={styles.safeCloud}><Ionicons name="cloud" size={20} color="#fff" /></View>
          </View>
        </LinearGradient>

        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.actionButton} onPress={pickDocument}>
            <Ionicons name="document-attach-outline" size={18} color="#2563eb" />
            <Text style={styles.actionText}>Add Document</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.actionButton, { backgroundColor: '#f0fdf4' }]} onPress={pickDocument}>
            <MaterialCommunityIcons name="line-scan" size={18} color="#16a34a" />
            <Text style={[styles.actionText, { color: '#16a34a' }]}>Scan Document</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.actionButton, { backgroundColor: deleteMode ? '#fee2e2' : '#fff1f2' }]} onPress={startDeleteMode}>
            <Ionicons name="trash-outline" size={18} color="#dc2626" />
            <Text style={[styles.actionText, { color: '#dc2626' }]}>{deleteMode ? 'Cancel Delete' : 'Delete Document'}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryScroller}>
          {categories.map((item) => (
            <TouchableOpacity key={item.key} style={styles.categoryOption} onPress={() => setCategory(item.key)}>
              <View style={[styles.categoryCircle, { backgroundColor: item.tone }, category === item.key && { borderColor: item.color, borderWidth: 2 }]}>
                <MaterialCommunityIcons name={item.icon} size={22} color={item.color} />
              </View>
              <Text style={[styles.categoryLabel, category === item.key && { color: item.color }]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.formCard}>
          <View style={styles.formHeader}>
            <Text style={styles.sectionTitle}>{editingDocument ? 'Edit Document' : 'Add New Document'}</Text>
            <View style={styles.formHeaderActions}>
              {editingDocument && (
                <TouchableOpacity
                  style={[styles.autoFillButton, { backgroundColor: '#f8fafc' }]}
                  onPress={() => {
                    setEditingDocument(null);
                    setForm(initialForm);
                    setDocumentFile(null);
                  }}
                >
                  <Ionicons name="close" size={14} color="#64748b" />
                  <Text style={[styles.autoFillText, { color: '#64748b' }]}>Cancel</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.autoFillButton} onPress={autoFillFromFile}>
                <MaterialCommunityIcons name="auto-fix" size={14} color="#2563eb" />
                <Text style={styles.autoFillText}>Scan & Auto Fill</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.inputRow}>
            <MaterialCommunityIcons name={selectedMeta.icon} size={18} color="#94a3b8" />
            <TextInput style={styles.inlineInput} value={form.title} onChangeText={(value) => updateForm('title', value)} placeholder="Document Title" placeholderTextColor="#94a3b8" />
            <Text style={styles.inputHint}>e.g. {selectedMeta.label}</Text>
          </View>
          <View style={styles.inputRow}>
            <MaterialCommunityIcons name="card-text-outline" size={18} color="#94a3b8" />
            <TextInput style={styles.inlineInput} value={form.document_number} onChangeText={(value) => updateForm('document_number', value)} placeholder="Document Number" placeholderTextColor="#94a3b8" />
          </View>
          <TouchableOpacity style={styles.inputRow} onPress={() => setShowExpiryPicker(!showExpiryPicker)} activeOpacity={0.8}>
            <MaterialCommunityIcons name="calendar-month-outline" size={18} color="#94a3b8" />
            <Text style={[styles.dateText, !form.expiry_date && styles.placeholderText]}>{form.expiry_date ? formatDate(form.expiry_date) : 'Expiry Date (Optional)'}</Text>
            <Text style={styles.inputHint}>DD / MM / YYYY</Text>
            <Ionicons name="calendar-outline" size={18} color="#94a3b8" />
          </TouchableOpacity>
          {showExpiryPicker && (
            <View style={styles.calendarBox}>
              <Calendar
                current={form.expiry_date || new Date().toISOString().slice(0, 10)}
                markedDates={form.expiry_date ? { [form.expiry_date]: { selected: true, selectedColor: '#2563eb', selectedTextColor: '#fff' } } : {}}
                onDayPress={(day) => {
                  updateForm('expiry_date', day.dateString);
                  setShowExpiryPicker(false);
                }}
                theme={{ todayTextColor: '#2563eb', arrowColor: '#2563eb', selectedDayBackgroundColor: '#2563eb' }}
              />
            </View>
          )}

          <TouchableOpacity style={styles.dropZone} onPress={pickDocument} activeOpacity={0.82}>
            <Ionicons name="cloud-upload-outline" size={32} color="#2563eb" />
            <Text style={styles.dropText}>{documentFile ? documentFile.name : editingDocument ? 'Keep existing file or choose replacement' : 'Drag & drop file here'}</Text>
            <Text style={styles.browseText}>{editingDocument ? 'browse replacement file' : 'or browse files'}</Text>
            <Text style={styles.supportText}>Supported: PDF, PNG, JPEG • Max size: 2 MB</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.saveButton} onPress={saveDocument} disabled={saving}>
            {saving ? <ActivityIndicator color="#fff" /> : (
              <>
                <Ionicons name="lock-closed-outline" size={16} color="#fff" />
                <Text style={styles.saveText}>{editingDocument ? 'Update Document' : 'Save Document'}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.documentsHeader}>
          <Text style={styles.sectionTitle}>Your Documents</Text>
          <TouchableOpacity onPress={() => setFilterCategory('all')}><Text style={styles.viewAllText}>View All</Text></TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {categories.map((item) => (
            <TouchableOpacity key={item.key} style={[styles.filterChip, filterCategory === item.key && { backgroundColor: item.color, borderColor: item.color }]} onPress={() => setFilterCategory(filterCategory === item.key ? 'all' : item.key)}>
              <Text style={[styles.filterText, filterCategory === item.key && { color: '#fff' }]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {filteredDocuments.length === 0 ? (
          <View style={styles.emptyCard}>
            <MaterialCommunityIcons name="file-document-outline" size={40} color="#94a3b8" />
            <Text style={styles.emptyTitle}>{documents.length === 0 ? 'No documents yet' : 'No matching documents'}</Text>
            <Text style={styles.emptyText}>{documents.length === 0 ? 'Upload your first document using the form above.' : 'Change the filter or add a document in this category.'}</Text>
          </View>
        ) : (
          <View style={styles.documentGrid}>
            {filteredDocuments.map((doc) => {
              const meta = categoryByKey(doc.category as LockerCategory);
              return (
                <View key={doc.id} style={[styles.documentCard, { backgroundColor: meta.tone }]}>
                  <View style={styles.docTopRow}>
                    <View style={[styles.docIcon, { backgroundColor: meta.color }]}>
                      <MaterialCommunityIcons name={meta.icon} size={18} color="#fff" />
                    </View>
                    <TouchableOpacity onPress={() => downloadDocument(doc)}>
                      <Ionicons name="download-outline" size={17} color="#64748b" />
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.docTitle} numberOfLines={1}>{doc.title || meta.label}</Text>
                  <Text style={styles.docNumber}>{maskDocumentNumber(doc.document_number)}</Text>
                  <Text style={styles.docValidity}>Valid till</Text>
                  <Text style={[styles.docDate, { color: meta.color }]}>{formatDate(doc.expiry_date)}</Text>
                  <View style={styles.verifiedRow}>
                    <Ionicons name="checkmark-circle" size={13} color="#16a34a" />
                    <Text style={styles.verifiedText}>Verified</Text>
                  </View>
                  <View style={styles.docActions}>
                    <TouchableOpacity style={styles.docActionButton} onPress={() => viewDocument(doc)}>
                      <Ionicons name="eye-outline" size={16} color="#64748b" />
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.docActionButton} onPress={() => editDocument(doc)}>
                      <Ionicons name="create-outline" size={16} color="#64748b" />
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.docActionButton} onPress={() => shareDocument(doc)}>
                      <Ionicons name="share-social-outline" size={16} color="#64748b" />
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.docActionButton} onPress={() => deleteDocument(doc)}>
                      <Ionicons name="trash-outline" size={16} color={deleteMode ? '#dc2626' : '#64748b'} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <TouchableOpacity style={styles.fab} onPress={pickDocument}>
          <Ionicons name="add" size={30} color="#fff" />
        </TouchableOpacity>

        <View style={{ height: 42 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f8ff' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1, paddingHorizontal: 10, paddingTop: 8 },
  heroCard: { minHeight: 210, borderRadius: 16, padding: 18, overflow: 'hidden', flexDirection: 'row', marginBottom: 14 },
  heroText: { flex: 1, minWidth: 0, zIndex: 2 },
  heroTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  heroTitle: { color: '#fff', fontSize: 23, lineHeight: 27, fontWeight: '400', letterSpacing: 0 },
  heroSub: { color: '#dbeafe', fontSize: 11, fontWeight: '400', lineHeight: 16, marginTop: 10, maxWidth: 190 },
  securityRow: { flexDirection: 'row', gap: 10, marginTop: 18 },
  securityItem: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 },
  securityTop: { color: '#fff', fontSize: 8, fontWeight: '400' },
  securityBottom: { color: '#dbeafe', fontSize: 8, fontWeight: '400' },
  heroStats: { flexDirection: 'row', gap: 20, marginTop: 18 },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  heroStatLabel: { color: '#dbeafe', fontSize: 9, fontWeight: '400' },
  heroStatValue: { color: '#fff', fontSize: 14, fontWeight: '400', marginTop: 1 },
  safeArt: { width: 132, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  safeBackCard: { position: 'absolute', width: 54, height: 68, borderRadius: 8, backgroundColor: '#dbeafe', right: 12, top: 20, transform: [{ rotate: '-4deg' }] },
  safeBody: { width: 104, height: 112, borderRadius: 20, backgroundColor: '#9fd0ff', borderWidth: 2, borderColor: '#dbeafe', alignItems: 'center', justifyContent: 'center', shadowColor: '#1e3a8a', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
  safeDoor: { width: 70, height: 76, borderRadius: 16, backgroundColor: '#dbeafe', borderWidth: 1, borderColor: '#7bb6ff', alignItems: 'center', justifyContent: 'center' },
  safeDialOuter: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#fff', borderWidth: 4, borderColor: '#529bff', alignItems: 'center', justifyContent: 'center' },
  safeDialInner: { width: 13, height: 13, borderRadius: 7, backgroundColor: '#2563eb' },
  safeHandle: { position: 'absolute', right: 22, width: 12, height: 34, borderRadius: 8, backgroundColor: '#5da8ff' },
  safeCloud: { position: 'absolute', left: 0, bottom: 34, width: 38, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' },
  actionRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  actionButton: { flex: 1, minHeight: 58, backgroundColor: '#fff', borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: '#e5edff' },
  actionText: { color: '#2563eb', fontSize: 10, fontWeight: '400', textAlign: 'center' },
  categoryScroller: { gap: 10, paddingBottom: 14 },
  categoryOption: { alignItems: 'center', width: 58 },
  categoryCircle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  categoryLabel: { color: '#334155', fontSize: 9, fontWeight: '400', textAlign: 'center' },
  formCard: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5e7eb', padding: 12, marginBottom: 16 },
  formHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  formHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { color: '#0f172a', fontSize: 14, fontWeight: '400' },
  autoFillButton: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  autoFillText: { color: '#2563eb', fontSize: 9, fontWeight: '400' },
  inputRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, borderRadius: 0, borderBottomWidth: 0 },
  inlineInput: { flex: 1, color: '#0f172a', fontSize: 12, fontWeight: '400', paddingVertical: 10 },
  inputHint: { color: '#94a3b8', fontSize: 9, fontWeight: '400' },
  dateText: { flex: 1, color: '#0f172a', fontSize: 12, fontWeight: '400' },
  placeholderText: { color: '#94a3b8', fontWeight: '400' },
  calendarBox: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, overflow: 'hidden', marginTop: 10, marginBottom: 10 },
  dropZone: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#93c5fd', borderRadius: 12, backgroundColor: '#eff6ff', paddingVertical: 22, alignItems: 'center', marginTop: 12, marginBottom: 12 },
  dropText: { color: '#334155', fontSize: 11, fontWeight: '400', marginTop: 5 },
  browseText: { color: '#2563eb', fontSize: 11, fontWeight: '400', marginTop: 1 },
  supportText: { color: '#94a3b8', fontSize: 9, fontWeight: '400', marginTop: 7 },
  saveButton: { minHeight: 45, borderRadius: 10, backgroundColor: '#2563eb', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  saveText: { color: '#fff', fontSize: 12, fontWeight: '400' },
  documentsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  viewAllText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  filterRow: { gap: 7, paddingBottom: 12 },
  filterChip: { borderRadius: 999, borderWidth: 1, borderColor: '#dbeafe', backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 7 },
  filterText: { color: '#334155', fontSize: 10, fontWeight: '400' },
  documentGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  documentCard: { width: '31.5%', minWidth: 106, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#edf2f7' },
  docTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  docIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  docTitle: { color: '#0f172a', fontSize: 11, fontWeight: '400', marginBottom: 3 },
  docNumber: { color: '#64748b', fontSize: 8, fontWeight: '400', marginBottom: 10 },
  docValidity: { color: '#94a3b8', fontSize: 8, fontWeight: '400' },
  docDate: { fontSize: 9, fontWeight: '400', marginTop: 2 },
  verifiedRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 9 },
  verifiedText: { color: '#16a34a', fontSize: 8, fontWeight: '400' },
  docActions: { flexDirection: 'row', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: 'rgba(100,116,139,0.16)', marginTop: 9, paddingTop: 8 },
  docActionButton: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emptyCard: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5e7eb', padding: 24, alignItems: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '400', color: '#0f172a', marginTop: 12, marginBottom: 6 },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 20 },
  fab: { position: 'absolute', right: 16, bottom: 18, width: 58, height: 58, borderRadius: 29, backgroundColor: '#2563eb', alignItems: 'center', justifyContent: 'center', shadowColor: '#1d4ed8', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
});
