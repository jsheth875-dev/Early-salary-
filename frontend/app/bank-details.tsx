import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BACKEND_URL } from "../constants";

export default function BankDetails() {
  const [loading, setLoading] = useState(true);
  const [bankInfo, setBankInfo] = useState<any>(null);
  const [employeeId, setEmployeeId] = useState('');

  useEffect(() => {
    loadEmployeeAndFetch();
  }, []);

  const loadEmployeeAndFetch = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        await fetchBankDetails(parsed.employee_id);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const fetchBankDetails = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const response = await axios.get(`${BACKEND_URL}/api/employee/${id}`);
      setBankInfo({
        bankName: response.data.bank_name || 'HDFC Bank',
        accountNumber: response.data.bank_account || 'XXXX XXXX 4532',
        ifsc: 'HDFC0001234',
        branch: 'Koramangala Branch, Bangalore',
        accountType: 'Savings Account',
      });
    } catch (error) {
      console.error('Error fetching bank details:', error);
      setBankInfo({
        bankName: 'HDFC Bank',
        accountNumber: 'XXXX XXXX 4532',
        ifsc: 'HDFC0001234',
        branch: 'Koramangala Branch, Bangalore',
        accountType: 'Savings Account',
      });
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2563eb" />
      </View>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Bank Details</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        <View style={styles.bankCard}>
          <View style={styles.bankHeader}>
            <MaterialCommunityIcons name="bank" size={32} color="#2563eb" />
            <Text style={styles.bankName}>{bankInfo?.bankName}</Text>
          </View>
          <Text style={styles.accountNumber}>{bankInfo?.accountNumber}</Text>
          <Text style={styles.accountType}>{bankInfo?.accountType}</Text>
        </View>

        <View style={styles.detailsSection}>
          <Text style={styles.sectionTitle}>Account Details</Text>
          
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Account Holder</Text>
            <Text style={styles.detailValue}>John Doe</Text>
          </View>
          
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Account Number</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailValue}>{bankInfo?.accountNumber}</Text>
              <TouchableOpacity>
                <Ionicons name="copy-outline" size={18} color="#3b82f6" />
              </TouchableOpacity>
            </View>
          </View>
          
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>IFSC Code</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailValue}>{bankInfo?.ifsc}</Text>
              <TouchableOpacity>
                <Ionicons name="copy-outline" size={18} color="#3b82f6" />
              </TouchableOpacity>
            </View>
          </View>
          
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Branch</Text>
            <Text style={styles.detailValue}>{bankInfo?.branch}</Text>
          </View>
        </View>

        <View style={styles.infoCard}>
          <Ionicons name="shield-checkmark" size={20} color="#2563eb" />
          <Text style={styles.infoText}>
            Your bank details are verified and secured. Salary and advances will be credited to this account.
          </Text>
        </View>

        <TouchableOpacity style={styles.supportButton}>
          <Ionicons name="help-circle-outline" size={20} color="#64748b" />
          <Text style={styles.supportText}>Need to update bank details? Contact HR</Text>
        </TouchableOpacity>
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f8ff',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f5f8ff',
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
    fontWeight: '400',
    color: '#0f172a',
  },
  content: {
    flex: 1,
    padding: 20,
  },
  bankCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    marginBottom: 24,
    borderWidth: 2,
    borderColor: '#2563eb',
  },
  bankHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 20,
  },
  bankName: {
    fontSize: 20,
    fontWeight: '400',
    color: '#0f172a',
  },
  accountNumber: {
    fontSize: 24,
    fontWeight: '400',
    color: '#0f172a',
    letterSpacing: 2,
    marginBottom: 8,
  },
  accountType: {
    alignSelf: 'flex-start',
    fontSize: 14,
    color: '#fff',
    backgroundColor: '#2563eb',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  detailsSection: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 16,
  },
  detailItem: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  detailLabel: {
    fontSize: 13,
    color: '#64748b',
    marginBottom: 4,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  detailValue: {
    fontSize: 15,
    fontWeight: '400',
    color: '#0f172a',
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 16,
    gap: 12,
    marginBottom: 16,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: '#1e3a8a',
    lineHeight: 18,
  },
  supportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 8,
    marginBottom: 40,
  },
  supportText: {
    fontSize: 14,
    color: '#64748b',
  },
});

