import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

export default function SubmitExpense() {
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [details, setDetails] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [employeeId, setEmployeeId] = useState('');

  useEffect(() => {
    const loadUser = async () => {
      try {
        const userData = await AsyncStorage.getItem('user');
        if (userData) {
          const user = JSON.parse(userData);
          if (user.employee_id) setEmployeeId(user.employee_id);
        }
      } catch (e) {}
    };
    loadUser();
  }, []);

  const categories = [
    { id: 'travel',      name: 'Travel',       icon: 'car' },
    { id: 'food',        name: 'Food & Meals',  icon: 'food' },
    { id: 'office',      name: 'Office Supplies', icon: 'office-building' },
    { id: 'client',      name: 'Client Meeting', icon: 'account-group' },
    { id: 'conveyance',  name: 'Conveyance',    icon: 'car-clock' },
    { id: 'other',       name: 'Other',         icon: 'dots-horizontal' },
  ];

  const detailFlows: Record<string, { title: string; fields: { key: string; label: string; placeholder: string; multiline?: boolean; required?: boolean }[] }> = {
    travel: {
      title: 'Travel Details',
      fields: [
        { key: 'from', label: 'From', placeholder: 'Start location', required: true },
        { key: 'to', label: 'To', placeholder: 'Destination', required: true },
        { key: 'travelDate', label: 'Travel Date', placeholder: 'DD/MM/YYYY', required: true },
        { key: 'mode', label: 'Travel Mode', placeholder: 'Cab, train, bus, flight', required: true },
        { key: 'purpose', label: 'Purpose', placeholder: 'Client visit, office travel, field work', multiline: true },
      ],
    },
    food: {
      title: 'Food & Meal Details',
      fields: [
        { key: 'mealType', label: 'Meal Type', placeholder: 'Breakfast, lunch, dinner, snacks', required: true },
        { key: 'restaurant', label: 'Restaurant / Vendor', placeholder: 'Restaurant or vendor name', required: true },
        { key: 'mealDate', label: 'Meal Date', placeholder: 'DD/MM/YYYY', required: true },
        { key: 'attendees', label: 'Attendees', placeholder: 'Self, team, client names' },
        { key: 'purpose', label: 'Purpose', placeholder: 'Office meal, client meeting, travel meal', multiline: true },
      ],
    },
    default: {
      title: 'Expense Details',
      fields: [
        { key: 'merchant', label: 'Merchant / Vendor', placeholder: 'Vendor, shop, or service provider', required: true },
        { key: 'expenseDate', label: 'Expense Date', placeholder: 'DD/MM/YYYY', required: true },
        { key: 'invoiceNo', label: 'Bill / Invoice No.', placeholder: 'Optional invoice or bill number' },
        { key: 'purpose', label: 'Purpose', placeholder: 'Why this expense was required', multiline: true },
      ],
    },
  };

  const selectedFlow = category === 'travel' || category === 'food' ? detailFlows[category] : detailFlows.default;

  const updateDetail = (key: string, value: string) => {
    setDetails((current) => ({ ...current, [key]: value }));
  };

  const buildDetailedDescription = () => {
    const fields = selectedFlow.fields
      .map((field) => ({ label: field.label, value: details[field.key]?.trim() }))
      .filter((field) => field.value)
      .map((field) => `${field.label}: ${field.value}`);

    return [description.trim(), ...fields].filter(Boolean).join('\n');
  };

  const handleSubmit = async () => {
    if (!category) {
      showAlert('Error', 'Please select a category');
      return;
    }
    if (!amount || parseFloat(amount) <= 0) {
      showAlert('Error', 'Please enter a valid amount');
      return;
    }
    if (!description) {
      showAlert('Error', 'Please enter a description');
      return;
    }

    const missingField = selectedFlow.fields.find((field) => field.required && !details[field.key]?.trim());
    if (missingField) {
      showAlert('Error', `Please enter ${missingField.label}`);
      return;
    }

    setLoading(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
        employee_id: employeeId,
        category,
        amount: parseFloat(amount),
        description: buildDetailedDescription(),
      });

      if (response.data.success) {
        setSubmitted(true);
      }
    } catch (error: any) {
      const message = error.response?.data?.detail || 'Failed to submit expense. Please try again.';
      showAlert('Error', message);
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.successContainer}>
          <View style={styles.successIcon}>
            <Ionicons name="checkmark-circle" size={72} color="#22c55e" />
          </View>
          <Text style={styles.successTitle}>Expense Submitted!</Text>
          <Text style={styles.successMessage}>
            Your expense of â‚¹{parseFloat(amount).toLocaleString()} for {categories.find(c => c.id === category)?.name} has been submitted and is pending approval.
          </Text>
          <TouchableOpacity
            style={styles.submitButton}
            onPress={() => {
              setSubmitted(false);
              setCategory('');
              setAmount('');
              setDescription('');
              setDetails({});
            }}
            data-testid="submit-another-expense-btn"
          >
            <Text style={styles.submitButtonText}>Submit Another Expense</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.goBackButton}
            onPress={() => router.back()}
            data-testid="go-back-btn"
          >
            <Text style={styles.goBackButtonText}>Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} data-testid="submit-expense-back-btn">
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Submit Expense</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        <Text style={styles.label}>Category</Text>
        <View style={styles.categoriesGrid}>
          {categories.map((cat) => (
            <TouchableOpacity
              key={cat.id}
              style={[
                styles.categoryItem,
                category === cat.id && styles.categoryItemSelected,
              ]}
              onPress={() => {
                if (cat.id === 'conveyance') { router.push('/conveyance-request'); return; }
                if (cat.id === 'travel') { router.push('/travel-request'); return; }
                setCategory(cat.id);
                setDetails({});
              }}
              data-testid={`category-${cat.id}`}
            >
              <MaterialCommunityIcons
                name={cat.icon as any}
                size={24}
                color={category === cat.id ? '#fff' : '#0f172a'}
              />
              <Text
                style={[
                  styles.categoryName,
                  category === cat.id && styles.categoryNameSelected,
                ]}
              >
                {cat.name}
              </Text>
              {cat.id === 'conveyance' && (
                <Text style={styles.categoryArrow}>→</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Amount</Text>
        <View style={styles.inputContainer}>
          <Text style={styles.currency}>â‚¹</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter expense amount"
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            placeholderTextColor="#94a3b8"
            data-testid="expense-amount-input"
          />
        </View>

        <Text style={styles.label}>Description</Text>
        <View style={[styles.inputContainer, styles.textAreaContainer]}>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Short reason for the expense"
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            placeholderTextColor="#94a3b8"
            data-testid="expense-description-input"
          />
        </View>

        {category ? (
          <View style={styles.detailCard}>
            <View style={styles.detailHeader}>
              <MaterialCommunityIcons
                name={(categories.find((cat) => cat.id === category)?.icon || 'receipt') as any}
                size={20}
                color="#0f172a"
              />
              <Text style={styles.detailTitle}>{selectedFlow.title}</Text>
            </View>
            {selectedFlow.fields.map((field) => (
              <View key={field.key} style={styles.detailField}>
                <Text style={styles.detailLabel}>
                  {field.label}{field.required ? ' *' : ''}
                </Text>
                <TextInput
                  style={[styles.detailInput, field.multiline && styles.detailTextArea]}
                  placeholder={field.placeholder}
                  value={details[field.key] || ''}
                  onChangeText={(value) => updateDetail(field.key, value)}
                  multiline={field.multiline}
                  numberOfLines={field.multiline ? 3 : 1}
                  placeholderTextColor="#94a3b8"
                  data-testid={`expense-detail-${field.key}`}
                />
              </View>
            ))}
          </View>
        ) : null}

        <TouchableOpacity style={styles.attachButton}>
          <Ionicons name="attach" size={20} color="#64748b" />
          <Text style={styles.attachText}>Attach Receipt (Optional)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.submitButton, loading && styles.submitButtonDisabled]}
          onPress={handleSubmit}
          disabled={loading}
          data-testid="submit-expense-btn"
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.submitButtonText}>Submit Expense</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fafafa',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  content: {
    flex: 1,
    padding: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 12,
  },
  categoriesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 24,
  },
  categoryItem: {
    width: '31%',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  categoryItemSelected: {
    backgroundColor: '#1a1a1a',
    borderColor: '#1a1a1a',
  },
  categoryName: {
    fontSize: 12,
    fontWeight: '500',
    color: '#0f172a',
    marginTop: 8,
    textAlign: 'center',
  },
  categoryNameSelected: {
    color: '#fff',
  },
  categoryArrow: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  textAreaContainer: {
    alignItems: 'flex-start',
    paddingVertical: 8,
  },
  currency: {
    fontSize: 18,
    fontWeight: '600',
    color: '#0f172a',
    marginRight: 8,
  },
  input: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 16,
    color: '#0f172a',
  },
  textArea: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
  detailCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 16,
    marginBottom: 18,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  detailTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  detailField: {
    marginBottom: 12,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  detailInput: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0f172a',
  },
  detailTextArea: {
    minHeight: 78,
    textAlignVertical: 'top',
  },
  attachButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderStyle: 'dashed',
    padding: 16,
    marginBottom: 24,
    gap: 8,
  },
  attachText: {
    fontSize: 14,
    color: '#64748b',
  },
  submitButton: {
    backgroundColor: '#1a1a1a',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 40,
  },
  submitButtonDisabled: {
    backgroundColor: '#94a3b8',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  successIcon: {
    marginBottom: 24,
  },
  successTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 12,
  },
  successMessage: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 32,
  },
  goBackButton: {
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  goBackButtonText: {
    color: '#64748b',
    fontSize: 15,
    fontWeight: '600',
  },
});
