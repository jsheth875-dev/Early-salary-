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

export default function PrivacyPolicy() {
  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Privacy Policy</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        <Text style={styles.lastUpdated}>Last Updated: March 2025</Text>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. Information We Collect</Text>
          <Text style={styles.sectionText}>
            We collect information you provide directly to us, including:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>• Personal information (name, email, phone number)</Text>
            <Text style={styles.bulletItem}>• Employment details (employer, salary, joining date)</Text>
            <Text style={styles.bulletItem}>• Bank account information for disbursements</Text>
            <Text style={styles.bulletItem}>• Transaction history within the app</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. How We Use Your Information</Text>
          <Text style={styles.sectionText}>
            We use the collected information to:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>• Process early salary requests and disbursements</Text>
            <Text style={styles.bulletItem}>• Manage your vouchers and benefits</Text>
            <Text style={styles.bulletItem}>• Send transaction alerts and notifications</Text>
            <Text style={styles.bulletItem}>• Improve our services and user experience</Text>
            <Text style={styles.bulletItem}>• Comply with legal obligations</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. Data Security</Text>
          <Text style={styles.sectionText}>
            We implement industry-standard security measures to protect your personal information. Your data is encrypted in transit and at rest. We regularly audit our security practices to ensure your information remains protected.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. Information Sharing</Text>
          <Text style={styles.sectionText}>
            We do not sell your personal information. We may share your information with:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>• Your employer (for salary advance verification)</Text>
            <Text style={styles.bulletItem}>• Banking partners (for fund transfers)</Text>
            <Text style={styles.bulletItem}>• Service providers who assist our operations</Text>
            <Text style={styles.bulletItem}>• Legal authorities when required by law</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>5. Your Rights</Text>
          <Text style={styles.sectionText}>
            You have the right to:
          </Text>
          <View style={styles.bulletList}>
            <Text style={styles.bulletItem}>• Access your personal data</Text>
            <Text style={styles.bulletItem}>• Request correction of inaccurate data</Text>
            <Text style={styles.bulletItem}>• Request deletion of your data</Text>
            <Text style={styles.bulletItem}>• Opt-out of marketing communications</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>6. Contact Us</Text>
          <Text style={styles.sectionText}>
            For privacy-related inquiries, please contact our Data Protection Officer:
          </Text>
          <Text style={styles.contactInfo}>privacy@employeevoucher.com</Text>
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

