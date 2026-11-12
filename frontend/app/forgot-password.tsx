import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

export default function ForgotPassword() {
  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSendToken = async () => {
    if (!email || !email.includes('@')) {
      showAlert('Error', 'Please enter a valid email address');
      return;
    }

    setLoading(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/forgot-password`, { email: email.toLowerCase().trim() });
      if (response.data.success) {
        // The code is emailed to the user; it is only returned here in local development.
        if (response.data.dev_reset_code) setToken(response.data.dev_reset_code);
        setStep('reset');
        const devStatus = __DEV__ && response.data.dev_status ? `\n\n[Local test] ${response.data.dev_status}` : '';
        showAlert('Check your email', `If an account exists for this email, we sent an 8-character reset code. It expires in 1 hour.${devStatus}`);
      }
    } catch (error: any) {
      const message = error.response?.data?.detail || 'Failed to send reset request.';
      showAlert('Error', message);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!token.trim()) {
      showAlert('Error', 'Please enter the reset code from your email');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      showAlert('Error', 'Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      showAlert('Error', 'Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/reset-password`, {
        token: token.trim().toUpperCase(),
        new_password: newPassword,
      });
      if (response.data.success) {
        showAlert('Success', 'Password reset successfully! Please login with your new password.');
        router.replace('/');
      }
    } catch (error: any) {
      const message = error.response?.data?.detail || 'Failed to reset password.';
      showAlert('Error', message);
    } finally {
      setLoading(false);
    }
  };

  const isPasswordMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  return (
    <MobileSafeScreen style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton} data-testid="forgot-password-back-btn">
              <Ionicons name="arrow-back" size={24} color="#0E2321" />
            </TouchableOpacity>
            <View style={styles.headerContent}>
              <View style={styles.logoContainer}>
                <Ionicons name="key" size={40} color="#12554F" />
              </View>
              <Text style={styles.title}>
                {step === 'email' ? 'Forgot Password' : 'Reset Password'}
              </Text>
              <Text style={styles.subtitle}>
                {step === 'email'
                  ? 'Enter your registered email to reset your password'
                  : 'Enter the code from your email and your new password'}
              </Text>
            </View>
          </View>

          <View style={styles.form}>
            {step === 'email' ? (
              <>
                <Text style={styles.label}>Email Address</Text>
                <View style={styles.inputContainer}>
                  <Ionicons name="mail-outline" size={20} color="#94A6A2" style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Enter your registered email"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={email}
                    onChangeText={setEmail}
                    placeholderTextColor="#94A6A2"
                    data-testid="forgot-password-email-input"
                  />
                </View>

                <TouchableOpacity
                  style={[styles.submitButton, !email && styles.submitButtonDisabled]}
                  onPress={handleSendToken}
                  disabled={loading || !email}
                  data-testid="forgot-password-submit-btn"
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.submitButtonText}>Send Reset Request</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.label}>Reset Code</Text>
                <View style={styles.inputContainer}>
                  <Ionicons name="keypad-outline" size={20} color="#94A6A2" style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="8-character code from your email"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={8}
                    value={token}
                    onChangeText={setToken}
                    placeholderTextColor="#94A6A2"
                    data-testid="reset-code-input"
                  />
                </View>

                <Text style={styles.label}>New Password</Text>
                <View style={styles.inputContainer}>
                  <Ionicons name="lock-closed-outline" size={20} color="#94A6A2" style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Enter new password (min 6 chars)"
                    secureTextEntry={!showPassword}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    placeholderTextColor="#94A6A2"
                    data-testid="reset-new-password-input"
                  />
                  <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                    <Ionicons
                      name={showPassword ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color="#94A6A2"
                    />
                  </TouchableOpacity>
                </View>

                <Text style={styles.label}>Confirm New Password</Text>
                <View style={[styles.inputContainer, isPasswordMismatch && styles.inputError]}>
                  <Ionicons name="lock-closed-outline" size={20} color="#94A6A2" style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Confirm your new password"
                    secureTextEntry={!showPassword}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    placeholderTextColor="#94A6A2"
                    data-testid="reset-confirm-password-input"
                  />
                </View>

                {isPasswordMismatch && (
                  <View style={styles.errorContainer}>
                    <Ionicons name="alert-circle" size={16} color="#D2463D" />
                    <Text style={styles.errorText}>Passwords do not match</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.submitButton, (!newPassword || isPasswordMismatch) && styles.submitButtonDisabled]}
                  onPress={handleResetPassword}
                  disabled={loading || !token.trim() || !newPassword || isPasswordMismatch}
                  data-testid="reset-password-submit-btn"
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.submitButtonText}>Reset Password</Text>
                  )}
                </TouchableOpacity>
              </>
            )}

            {/* Back to Login */}
            <View style={styles.loginContainer}>
              <Text style={styles.loginText}>Remember your password?</Text>
              <TouchableOpacity onPress={() => router.replace('/')}>
                <Text style={styles.loginLink}> Login</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F7F5',
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
  },
  header: {
    marginTop: 16,
  },
  backButton: {
    padding: 4,
    alignSelf: 'flex-start',
    marginBottom: 16,
  },
  headerContent: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logoContainer: {
    width: 72,
    height: 72,
    borderRadius: 18,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#E7EEEB',
  },
  title: {
    fontSize: 26,
    fontWeight: '400',
    color: '#0E2321',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#5E7370',
    textAlign: 'center',
    lineHeight: 20,
  },
  form: {
    flex: 1,
  },
  label: {
    fontSize: 14,
    fontWeight: '400',
    color: '#0E2321',
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E7EEEB',
    marginBottom: 16,
    paddingHorizontal: 12,
  },
  inputError: {
    borderColor: '#D2463D',
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 16,
    color: '#0E2321',
  },
  eyeIcon: {
    padding: 8,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    marginTop: -8,
    gap: 6,
  },
  errorText: {
    fontSize: 13,
    color: '#D2463D',
  },
  submitButton: {
    backgroundColor: '#12554F',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    marginTop: 8,
  },
  submitButtonDisabled: {
    backgroundColor: '#E7EEEB',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '400',
  },
  loginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  loginText: {
    fontSize: 14,
    color: '#5E7370',
  },
  loginLink: {
    fontSize: 14,
    color: '#12554F',
    fontWeight: '400',
  },
});