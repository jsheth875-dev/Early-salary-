import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Linking,
  Animated,
  Easing,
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

export default function HelpSupport() {
  const [expanded, setExpanded] = useState<number | null>(0);
  const bubble = useRef(new Animated.Value(0)).current;
  const enterY = useRef(new Animated.Value(20)).current;
  const enterOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bubble, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(bubble, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    Animated.parallel([
      Animated.timing(enterY, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(enterOpacity, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [bubble, enterY, enterOpacity]);

  const bubbleY = bubble.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
  const bubbleScale = bubble.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  const faqs = [
    { question: 'How do I request early salary?', answer: 'Go to Dashboard > Click on Early Salary card > Enter amount > Submit request.' },
    { question: 'What are the fees for early salary?', answer: '₹499 for advances up to ₹25,000 and ₹999 for advances up to ₹1,00,000.' },
    { question: 'How is the advance repaid?', answer: 'The advance amount along with the fee is deducted from your next month salary.' },
    { question: 'Who is eligible for early salary?', answer: 'Employees with minimum 1 year of service are eligible. You can request once per month.' },
  ];

  const contactOptions = [
    { icon: 'mail-outline', title: 'Email support', desc: 'support@employeevoucher.com', action: 'mailto:support@employeevoucher.com', tone: 'mint' },
    { icon: 'call-outline', title: 'Call us', desc: '+91 1800-123-4567', action: 'tel:+911800123467', tone: 'gold' },
    { icon: 'chatbubbles-outline', title: 'Live chat', desc: 'Chat with our support team', action: 'chat', tone: 'teal' },
  ] as const;

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Help & support</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: enterOpacity, transform: [{ translateY: enterY }] }}>
          <LinearGradient
            colors={[C.teal900, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroCard}
          >
            <Animated.View style={[styles.heroIcon, { transform: [{ translateY: bubbleY }, { scale: bubbleScale }] }]}>
              <MaterialCommunityIcons name="headset" size={38} color={C.teal900} />
            </Animated.View>
            <Text style={styles.heroTitle}>How can we help?</Text>
            <Text style={styles.heroDesc}>Our support team is available 24/7</Text>
          </LinearGradient>

          <Text style={styles.sectionTitle}>Contact us</Text>
          {contactOptions.map((option, index) => {
            const tint = option.tone === 'mint' ? C.mint : option.tone === 'gold' ? C.gold : C.teal700;
            const tintBg = option.tone === 'mint' ? C.mintSoft : option.tone === 'gold' ? '#FBEBCC' : C.mintLight;
            return (
              <TouchableOpacity
                key={index}
                style={styles.contactItem}
                activeOpacity={0.85}
                onPress={() => {
                  if (option.action.startsWith('mailto') || option.action.startsWith('tel')) {
                    Linking.openURL(option.action);
                  }
                }}
              >
                <View style={[styles.contactIcon, { backgroundColor: tintBg }]}>
                  <Ionicons name={option.icon as any} size={20} color={tint} />
                </View>
                <View style={styles.contactInfo}>
                  <Text style={styles.contactTitle}>{option.title}</Text>
                  <Text style={styles.contactDesc}>{option.desc}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.inkFaint} />
              </TouchableOpacity>
            );
          })}

          <Text style={[styles.sectionTitle, { marginTop: 22 }]}>Frequently asked</Text>
          {faqs.map((faq, index) => {
            const open = expanded === index;
            return (
              <TouchableOpacity
                key={index}
                style={[styles.faqItem, open && styles.faqItemOpen]}
                activeOpacity={0.85}
                onPress={() => setExpanded(open ? null : index)}
              >
                <View style={styles.faqRow}>
                  <Text style={styles.faqQuestion}>{faq.question}</Text>
                  <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.mint} />
                </View>
                {open ? <Text style={styles.faqAnswer}>{faq.answer}</Text> : null}
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity style={styles.feedbackButton} activeOpacity={0.85}>
            <LinearGradient
              colors={[C.gold, '#c88b28']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.feedbackGrad}
            >
              <Ionicons name="star" size={18} color="#fff" />
              <Text style={styles.feedbackText}>Rate us on Play Store</Text>
            </LinearGradient>
          </TouchableOpacity>
        </Animated.View>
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
  content: { padding: 20, paddingBottom: 48 },
  heroCard: { borderRadius: 18, padding: 24, alignItems: 'center', marginBottom: 24, shadowColor: C.teal900, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.22, shadowRadius: 20, elevation: 6 },
  heroIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  heroTitle: { fontSize: 20, fontWeight: '700', color: '#fff', marginBottom: 4 },
  heroDesc: { fontSize: 13, color: 'rgba(255,255,255,0.75)' },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: C.inkDim, marginBottom: 10, marginLeft: 4, letterSpacing: 0.4, textTransform: 'uppercase' },
  contactItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: C.line },
  contactIcon: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  contactInfo: { flex: 1 },
  contactTitle: { fontSize: 14.5, fontWeight: '700', color: C.teal900 },
  contactDesc: { fontSize: 12, color: C.inkDim, marginTop: 2 },
  faqItem: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: C.line },
  faqItemOpen: { borderColor: C.mintLight, backgroundColor: C.mintSoft },
  faqRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  faqQuestion: { flex: 1, fontSize: 14, fontWeight: '700', color: C.teal900 },
  faqAnswer: { fontSize: 13, color: C.inkDim, lineHeight: 19, marginTop: 8 },
  feedbackButton: { marginTop: 22, borderRadius: 14, overflow: 'hidden' },
  feedbackGrad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: 15, gap: 8 },
  feedbackText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});
