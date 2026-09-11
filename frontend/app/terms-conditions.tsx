import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

export default function TermsConditions() {
  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Terms & Conditions</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        <Text style={styles.lastUpdated}>Last Updated: March 2025</Text>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. Acceptance of Terms</Text>
          <Text style={styles.sectionText}>
            By accessing and using the Employee Voucher application, you agree to be bound by these Terms and Conditions. If you do not agree with any part of these terms, you may not use the application.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. Early Salary Service</Text>
          <Text style={styles.sectionText}>
            The Early Salary feature allows eligible employees to request an advance of up to 50% of their monthly salary. Eligibility requires a minimum of 1 year of service with the employer. A processing fee applies:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>• ₹499 for advances up to ₹25,000</Text>
            <Text style={styles.bulletItem}>• ₹999 for advances up to ₹1,00,000</Text>
          </View>
          <Text style={styles.sectionText}>
            The advance amount and fee will be deducted from your next month salary.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. User Responsibilities</Text>
          <Text style={styles.sectionText}>
            You are responsible for maintaining the confidentiality of your account credentials. You agree to notify us immediately of any unauthorized use of your account.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. Voucher Usage</Text>
          <Text style={styles.sectionText}>
            Vouchers provided through this application are subject to their individual terms and expiry dates. Unused voucher balances may not be converted to cash unless explicitly stated.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>5. Limitation of Liability</Text>
          <Text style={styles.sectionText}>
            We shall not be liable for any indirect, incidental, special, consequential, or punitive damages resulting from your use of the application or services.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>6. Modifications</Text>
          <Text style={styles.sectionText}>
            We reserve the right to modify these terms at any time. Continued use of the application after changes constitutes acceptance of the modified terms.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>7. Contact</Text>
          <Text style={styles.sectionText}>
            For any questions regarding these terms, please contact us at:
          </Text>
          <Text style={styles.contactInfo}>support@employeevoucher.com</Text>
        </View>
      </ScrollView>
    </MobileSafeScreen>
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
    fontWeight: '400',
    color: '#0f172a',
  },
  content: {
    flex: 1,
    padding: 20,
  },
  lastUpdated: {
    fontSize: 13,
    color: '#64748b',
    marginBottom: 24,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 12,
  },
  sectionText: {
    fontSize: 14,
    color: '#475569',
    lineHeight: 22,
  },
  bulletList: {
    marginVertical: 12,
    paddingLeft: 8,
  },
  bulletItem: {
    fontSize: 14,
    color: '#475569',
    lineHeight: 24,
  },
  contactInfo: {
    fontSize: 14,
    color: '#3b82f6',
    marginTop: 8,
  },
});

