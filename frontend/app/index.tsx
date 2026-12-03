/**
 * Advance Money: the employee app is the Claude reference app (public/claude), served exactly as designed and
 * connected to this backend. Signed out: the Claude sign-in (mobile OTP). Admin and employer email sign-in is at /login.
 * ?r=<claude route> opens a screen directly (used by old links and notifications).
 */
import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import ClaudeHost from '../components/ClaudeHost';

export default function Index() {
  const { r } = useLocalSearchParams<{ r?: string }>();
  return <ClaudeHost route={typeof r === 'string' ? r : undefined} />;
}
