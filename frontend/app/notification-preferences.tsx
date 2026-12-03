/** Notification preferences (V2, new screen): channels and topics, saved on the server. */
import React, { useEffect, useState } from 'react';
import { Switch, Text } from 'react-native';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { P, EM } from '../lib/emerald';
import { Banner, Card, MenuRow, ClaudeScreen, SectionTitle, Skeleton } from '../components/claude/ui';
import { FONT } from '../lib/fonts';

type Prefs = { channels: Record<string, boolean>; topics: Record<string, boolean> };
const CHANNELS: [string, string, any][] = [['push', 'Push notifications', 'phone-portrait-outline'], ['email', 'Email', 'mail-outline'], ['sms', 'SMS', 'chatbox-outline']];
const TOPICS: [string, string, string, any][] = [
  ['salary', 'Early salary', 'Requests, disbursals, repayments', 'flash-outline'],
  ['expenses', 'Expenses', 'Claim status and payouts', 'receipt-outline'],
  ['approvals', 'Approvals', 'Claims waiting for you', 'checkmark-done-outline'],
  ['bills', 'Bills', 'Due dates and payment results', 'document-text-outline'],
  ['insurance', 'Insurance', 'Premium and renewal reminders', 'shield-checkmark-outline'],
  ['documents', 'Documents', 'Expiry reminders', 'folder-outline'],
  ['offers', 'Offers', 'Promotional messages', 'pricetag-outline'],
];

export default function NotificationPreferences() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get(`${BACKEND_URL}/api/v2/notification-preferences`).then((r) => setPrefs(r.data?.preferences)).catch((e) => setError(e?.response?.data?.detail || 'Could not load your preferences.'));
  }, []);

  const flip = async (group: 'channels' | 'topics', key: string, value: boolean) => {
    if (!prefs) return;
    const prev = prefs;
    setPrefs({ ...prefs, [group]: { ...prefs[group], [key]: value } });
    try { const r = await axios.put(`${BACKEND_URL}/api/v2/notification-preferences`, { [group]: { [key]: value } }); setPrefs(r.data?.preferences); }
    catch (e: any) { setPrefs(prev); setError(e?.response?.data?.detail || 'Could not save. Try again.'); }
  };
  const sw = (on: boolean, onChange: (v: boolean) => void, label: string) => (
    <Switch value={on} onValueChange={onChange} trackColor={{ true: EM[500], false: P.line }} thumbColor="#fff" accessibilityLabel={label} />
  );

  return (
    <ClaudeScreen title="Notification preferences">
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!prefs ? <Skeleton rows={4} /> : (
        <>
          <SectionTitle>Channels</SectionTitle>
          <Card>
            {CHANNELS.map(([k, label, icon], i) => <MenuRow key={k} icon={icon} title={label} last={i === CHANNELS.length - 1} right={sw(!!prefs.channels[k], (v) => flip('channels', k, v), label)} />)}
          </Card>
          <SectionTitle>Topics</SectionTitle>
          <Card index={1}>
            {TOPICS.map(([k, label, sub, icon], i) => <MenuRow key={k} icon={icon} title={label} subtitle={sub} last={i === TOPICS.length - 1} right={sw(!!prefs.topics[k], (v) => flip('topics', k, v), label)} />)}
          </Card>
          <Text style={{ fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint, lineHeight: 16 }}>Security alerts, OTPs and messages the law requires us to send are always delivered. Your phone’s own notification setting for this app also applies.</Text>
        </>
      )}
    </ClaudeScreen>
  );
}
