import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Animated,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import LendingPartner from '../components/LendingPartner';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintSoft: '#EBF7F0',
  gold: '#E7A93C',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

export default function TermsConditions() {
  const scrollY = useRef(new Animated.Value(0)).current;
  const [contentHeight, setContentHeight] = useState(1);
  const [containerHeight, setContainerHeight] = useState(1);

  const progressWidth = scrollY.interpolate({
    inputRange: [0, Math.max(1, contentHeight - containerHeight)],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });

  const sections = [
    { n: '1', title: 'Acceptance of terms', text: 'By accessing and using the Employee Voucher application, you agree to be bound by these Terms and Conditions. If you do not agree with any part of these terms, you may not use the application.', bullets: [] },
    { n: '2', title: 'Early salary service', text: 'The Early Salary feature allows eligible employees to request an advance of up to 50% of their monthly salary. Eligibility requires a minimum of 1 year of service with the employer. A processing fee applies:', bullets: ['₹499 for advances up to ₹25,000', '₹999 for advances up to ₹1,00,000'], footer: 'The advance amount and fee will be deducted from your next month salary.' },
    { n: '3', title: 'User responsibilities', text: 'You are responsible for maintaining the confidentiality of your account credentials. You agree to notify us immediately of any unauthorized use of your account.', bullets: [] },
    { n: '4', title: 'Voucher usage', text: 'Vouchers provided through this application are subject to their individual terms and expiry dates. Unused voucher balances may not be converted to cash unless explicitly stated.', bullets: [] },
    { n: '5', title: 'Limitation of liability', text: 'We shall not be liable for any indirect, incidental, special, consequential, or punitive damages resulting from your use of the application or services.', bullets: [] },
    { n: '6', title: 'Modifications', text: 'We reserve the right to modify these terms at any time. Continued use of the application after changes constitutes acceptance of the modified terms.', bullets: [] },
    { n: '7', title: 'Contact', text: 'For any questions regarding these terms, please contact us at:', bullets: [], contact: 'support@employeevoucher.com' },
  ];

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Terms & conditions</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.progressTrack}>
        <Animated.View style={[styles.progressFill, { width: progressWidth }]}>
          <LinearGradient
            colors={[C.mint, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: false })}
        onLayout={e => setContainerHeight(e.nativeEvent.layout.height)}
        onContentSizeChange={(_w, h) => setContentHeight(h)}
      >
        <LinearGradient
          colors={[C.teal900, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}
        >
          <View style={styles.heroIcon}>
            <MaterialCommunityIcons name="file-document-outline" size={26} color={C.teal900} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroTitle}>The fine print, made friendly</Text>
            <Text style={styles.heroSub}>Last updated: March 2025</Text>
          </View>
        </LinearGradient>

        {sections.map((section) => (
          <View key={section.n} style={styles.section}>
            <View style={styles.sectionHead}>
              <View style={styles.sectionBadge}>
                <Text style={styles.sectionBadgeText}>{section.n}</Text>
              </View>
              <Text style={styles.sectionTitle}>{section.title}</Text>
            </View>
            <Text style={styles.sectionText}>{section.text}</Text>
            {section.bullets.length > 0 ? (
              <View style={styles.bulletList}>
                {section.bullets.map((b, i) => (
                  <View key={i} style={styles.bulletRow}>
                    <View style={styles.bulletDot} />
                    <Text style={styles.bulletItem}>{b}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {section.footer ? <Text style={[styles.sectionText, { marginTop: 10 }]}>{section.footer}</Text> : null}
            {section.contact ? <Text style={styles.contactInfo}>{section.contact}</Text> : null}
          </View>
        ))}
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  backButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.teal900 },
  progressTrack: { height: 3, backgroundColor: C.line },
  progressFill: { height: 3, borderRadius: 2, overflow: 'hidden' },
  content: { padding: 20, paddingBottom: 48 },
  heroCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 16, padding: 16, marginBottom: 22, shadowColor: C.teal900, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 16, elevation: 6 },
  heroIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 15.5, fontWeight: '700', color: '#fff' },
  heroSub: { fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 3 },
  section: { backgroundColor: C.card, borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  sectionBadge: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  sectionBadgeText: { fontSize: 13, fontWeight: '700', color: C.teal700 },
  sectionTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: C.teal900 },
  sectionText: { fontSize: 13.5, color: C.inkDim, lineHeight: 20 },
  bulletList: { marginTop: 10, gap: 6 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bulletDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.mint, marginTop: 7 },
  bulletItem: { flex: 1, fontSize: 13, color: C.inkDim, lineHeight: 20 },
  contactInfo: { fontSize: 14, color: C.mint, fontWeight: '700', marginTop: 8 },
});
