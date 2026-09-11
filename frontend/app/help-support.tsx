import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Linking,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';

export default function HelpSupport() {
  const faqs = [
    {
      question: 'How do I request early salary?',
      answer: 'Go to Dashboard > Click on Early Salary card > Enter amount > Submit request.',
    },
    {
      question: 'What are the fees for early salary?',
      answer: '₹499 for advances up to ₹25,000 and ₹999 for advances up to ₹1,00,000.',
    },
    {
      question: 'How is the advance repaid?',
      answer: 'The advance amount along with the fee is deducted from your next month salary.',
    },
    {
      question: 'Who is eligible for early salary?',
      answer: 'Employees with minimum 1 year of service are eligible. You can request once per month.',
    },
  ];

  const contactOptions = [
    { icon: 'mail-outline', title: 'Email Support', desc: 'support@employeevoucher.com', action: 'mailto:support@employeevoucher.com' },
    { icon: 'call-outline', title: 'Call Us', desc: '+91 1800-123-4567', action: 'tel:+911800123467' },
    { icon: 'chatbubbles-outline', title: 'Live Chat', desc: 'Chat with our support team', action: 'chat' },
  ];

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Help & Support</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        <View style={styles.heroCard}>
          <MaterialCommunityIcons name="headset" size={48} color="#2563eb" />
          <Text style={styles.heroTitle}>How can we help you?</Text>
          <Text style={styles.heroDesc}>Our support team is available 24/7</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Contact Us</Text>
          {contactOptions.map((option, index) => (
            <TouchableOpacity
              key={index}
              style={styles.contactItem}
              onPress={() => {
                if (option.action.startsWith('mailto') || option.action.startsWith('tel')) {
                  Linking.openURL(option.action);
                }
              }}
            >
              <View style={styles.contactIcon}>
                <Ionicons name={option.icon as any} size={22} color="#0f172a" />
              </View>
              <View style={styles.contactInfo}>
                <Text style={styles.contactTitle}>{option.title}</Text>
                <Text style={styles.contactDesc}>{option.desc}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Frequently Asked Questions</Text>
          {faqs.map((faq, index) => (
            <View key={index} style={styles.faqItem}>
              <Text style={styles.faqQuestion}>{faq.question}</Text>
              <Text style={styles.faqAnswer}>{faq.answer}</Text>
            </View>
          ))}
        </View>

        <TouchableOpacity style={styles.feedbackButton}>
          <Ionicons name="star-outline" size={20} color="#2563eb" />
          <Text style={styles.feedbackText}>Rate Us on Play Store</Text>
        </TouchableOpacity>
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
  heroCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '400',
    color: '#0f172a',
    marginTop: 16,
    marginBottom: 8,
  },
  heroDesc: {
    fontSize: 14,
    color: '#64748b',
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
  contactItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  contactIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  contactInfo: {
    flex: 1,
  },
  contactTitle: {
    fontSize: 15,
    fontWeight: '400',
    color: '#0f172a',
  },
  contactDesc: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  faqItem: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  faqQuestion: {
    fontSize: 15,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 8,
  },
  faqAnswer: {
    fontSize: 14,
    color: '#64748b',
    lineHeight: 20,
  },
  feedbackButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 40,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 8,
  },
  feedbackText: {
    fontSize: 15,
    fontWeight: '400',
    color: '#2563eb',
  },
});

