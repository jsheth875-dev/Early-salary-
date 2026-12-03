/** Claude obsidian auth building blocks (sign up, forgot password). */
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { FONT } from '../../lib/fonts';

export const AUTH = { bg: '#080B0A', card: 'rgba(255,255,255,0.06)', line: 'rgba(255,255,255,0.09)', ink: '#F5F7F6', dim: '#A0B8AB', faint: '#6F8579', radiant: '#00D68F', danger: '#FF7A85' };

export function AuthInput({ label, value, onChangeText, placeholder, keyboardType, prefix, autoCapitalize, spaced, secure }: {
  label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; keyboardType?: any; prefix?: string; autoCapitalize?: any; spaced?: boolean; secure?: boolean;
}) {
  return (
    <View style={{ alignSelf: 'stretch', marginBottom: 14 }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.box}>
        {prefix ? <Text style={s.prefix}>{prefix}</Text> : null}
        <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={AUTH.faint} keyboardType={keyboardType}
          autoCapitalize={autoCapitalize || 'none'} autoCorrect={false} style={[s.input, spaced && { letterSpacing: 6 }]} accessibilityLabel={label} keyboardAppearance="dark" secureTextEntry={secure} />
      </View>
    </View>
  );
}

export function AuthButton({ title, onPress, disabled, busy }: { title: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled || busy} activeOpacity={0.9} style={[s.btn, (disabled || busy) && { opacity: 0.45 }]} accessibilityRole="button" accessibilityLabel={title}>
      <LinearGradient colors={['#00D68F', '#00B97B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {busy ? <ActivityIndicator color="#04140E" /> : <Text style={s.btnT}>{title}</Text>}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  label: { fontFamily: FONT.semibold, fontSize: 12, color: AUTH.dim, marginBottom: 6 },
  box: { flexDirection: 'row', alignItems: 'center', backgroundColor: AUTH.card, borderRadius: 16, borderWidth: 1, borderColor: AUTH.line, paddingHorizontal: 14 },
  prefix: { fontFamily: FONT.semibold, fontSize: 15, color: AUTH.ink, marginRight: 6 },
  input: { flex: 1, fontFamily: FONT.regular, fontSize: 15, color: AUTH.ink, paddingVertical: 14 },
  btn: { alignSelf: 'stretch', height: 52, borderRadius: 99, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  btnT: { fontFamily: FONT.semibold, fontSize: 15, color: '#04140E' },
});
