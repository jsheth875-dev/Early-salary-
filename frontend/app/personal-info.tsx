import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Animated,
  Easing,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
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

interface User {
  id: string;
  name: string;
  email: string;
  mobile: string;
}

export default function PersonalInfo() {
  const [user, setUser] = useState<User | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const wobble = useRef(new Animated.Value(0)).current;
  const btnScale = useRef(new Animated.Value(1)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const enterY = useRef(new Animated.Value(20)).current;
  const enterOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    loadUserData();
  }, []);

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(wobble, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(wobble, { toValue: -1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    Animated.parallel([
      Animated.timing(enterY, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(enterOpacity, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [wobble, enterY, enterOpacity]);

  const wobbleDeg = wobble.interpolate({ inputRange: [-1, 1], outputRange: ['-4deg', '4deg'] });
  const burstScale = burst.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.8] });
  const burstOpacity = burst.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] });

  const pressIn = () => {
    Animated.spring(btnScale, { toValue: 0.94, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  };
  const pressOut = () => {
    Animated.spring(btnScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 12 }).start();
  };

  const playBurst = () => {
    burst.setValue(0);
    Animated.timing(burst, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };

  const loadUserData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        setName(parsed.name || '');
        setEmail(parsed.email || '');
        setMobile(parsed.mobile || '');
      }
    } catch (error) {
      console.error('Error loading user:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!name) {
      Alert.alert('Hold on', 'Name is required.');
      return;
    }
    setSaving(true);
    try {
      const updatedUser = { ...user, name, email, mobile };
      await AsyncStorage.setItem('user', JSON.stringify(updatedUser));
      playBurst();
      setTimeout(() => Alert.alert('Saved!', 'Profile updated successfully.'), 250);
    } catch (error) {
      Alert.alert('Error', 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={C.mint} />
      </View>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Personal info</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: enterOpacity, transform: [{ translateY: enterY }] }}>
          <View style={styles.avatarSection}>
            <View style={styles.avatarWrap}>
              <View style={styles.avatarRing} />
              <Animated.View style={{ transform: [{ rotate: wobbleDeg }] }}>
                <LinearGradient
                  colors={[C.mint, C.teal700]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.avatar}
                >
                  <Text style={styles.avatarText}>{name ? name[0].toUpperCase() : 'U'}</Text>
                </LinearGradient>
              </Animated.View>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.burst,
                  { opacity: burstOpacity, transform: [{ scale: burstScale }] },
                ]}
              >
                <Text style={styles.burstEmoji}>🎉</Text>
              </Animated.View>
            </View>
            <TouchableOpacity style={styles.changePhotoButton} activeOpacity={0.7}>
              <Ionicons name="camera" size={16} color={C.mint} />
              <Text style={styles.changePhotoText}>Change photo</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Full name</Text>
          <View style={styles.inputContainer}>
            <Ionicons name="person-outline" size={20} color={C.inkFaint} />
            <TextInput
              style={styles.input}
              placeholder="Enter your name"
              value={name}
              onChangeText={setName}
              placeholderTextColor={C.inkFaint}
            />
          </View>

          <Text style={styles.label}>Email</Text>
          <View style={[styles.inputContainer, styles.inputDisabled]}>
            <Ionicons name="mail-outline" size={20} color={C.inkFaint} />
            <TextInput
              style={styles.input}
              value={email}
              editable={false}
              placeholderTextColor={C.inkFaint}
            />
            <Ionicons name="lock-closed" size={16} color={C.inkFaint} />
          </View>

          <Text style={styles.label}>Mobile number</Text>
          <View style={[styles.inputContainer, styles.inputDisabled]}>
            <Text style={styles.countryCode}>+91</Text>
            <TextInput
              style={styles.input}
              value={mobile}
              editable={false}
              placeholderTextColor={C.inkFaint}
            />
            <Ionicons name="lock-closed" size={16} color={C.inkFaint} />
          </View>

          <View style={styles.infoCard}>
            <Ionicons name="information-circle" size={20} color={C.teal700} />
            <Text style={styles.infoText}>
              Email and mobile number cannot be changed. Contact support if you need to update them.
            </Text>
          </View>

          <Animated.View style={{ transform: [{ scale: btnScale }] }}>
            <TouchableOpacity
              activeOpacity={0.9}
              onPressIn={pressIn}
              onPressOut={pressOut}
              onPress={handleSave}
              disabled={saving}
            >
              <LinearGradient
                colors={saving ? [C.inkFaint, C.inkDim] : [C.mint, C.teal700]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.saveButton}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={18} color="#fff" style={{ marginRight: 8 }} />
                    <Text style={styles.saveButtonText}>Save changes</Text>
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          </Animated.View>
        </Animated.View>
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: C.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: C.card,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.mintSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: C.teal900,
  },
  content: {
    padding: 20,
    paddingBottom: 48,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: 28,
  },
  avatarWrap: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  avatarRing: {
    position: 'absolute',
    width: 116,
    height: 116,
    borderRadius: 58,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: C.mint,
    opacity: 0.55,
  },
  avatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: C.teal900,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 6,
  },
  avatarText: {
    fontSize: 40,
    fontWeight: '700',
    color: '#fff',
  },
  burst: {
    position: 'absolute',
    top: 0,
    right: 4,
  },
  burstEmoji: {
    fontSize: 32,
  },
  changePhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: C.mintSoft,
    borderRadius: 999,
  },
  changePhotoText: {
    fontSize: 13,
    color: C.teal700,
    fontWeight: '600',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: C.inkDim,
    marginBottom: 8,
    marginLeft: 2,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 14,
    marginBottom: 16,
    gap: 10,
  },
  inputDisabled: {
    backgroundColor: C.mintSoft,
    borderColor: C.mintLight,
  },
  countryCode: {
    fontSize: 15,
    fontWeight: '600',
    color: C.teal900,
  },
  input: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 15,
    color: C.ink,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: C.mintSoft,
    borderRadius: 14,
    padding: 14,
    gap: 10,
    marginTop: 4,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: C.mintLight,
  },
  infoText: {
    flex: 1,
    fontSize: 12.5,
    color: C.teal700,
    lineHeight: 18,
  },
  saveButton: {
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    shadowColor: C.teal900,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 4,
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
