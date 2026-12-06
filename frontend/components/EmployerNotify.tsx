/**
 * Employer: send a notification (push + in-app) to the company's own employees only.
 * Server: POST /api/employer/notifications (recipients are always limited to this employer's employees),
 *         GET  /api/employer/notifications (what this employer sent before).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import axios from 'axios';
import { BACKEND_URL } from '../constants';

const notify = (t: string, m: string) => { if (Platform.OS === 'web') window.alert(`${t}\n\n${m}`); else Alert.alert(t, m); };
const errorText = (e: any, f: string) => (typeof e?.response?.data?.detail === 'string' ? e.response.data.detail : f);
const CATS: [string, string][] = [['system', 'General'], ['employee_wellness', 'Wellness'], ['payments', 'Payments'], ['documents', 'Documents'], ['offers', 'Offers']];

export default function EmployerNotify() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [cat, setCat] = useState('system');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<any[]>([]);

  const load = useCallback(async () => {
    try { setSent((await axios.get(`${BACKEND_URL}/api/employer/notifications`)).data?.notifications || []); } catch { /* list is optional */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const send = async () => {
    if (!title.trim() || !body.trim()) { notify('Notification', 'Enter a title and a message.'); return; }
    setBusy(true);
    try {
      const r = (await axios.post(`${BACKEND_URL}/api/employer/notifications`, { title: title.trim(), body: body.trim(), category: cat, deep_link: '/notifications' })).data;
      const d = r.delivery || {};
      notify('Sent', `Sent to ${d.total ?? 0} employee${d.total === 1 ? '' : 's'}${d.failed ? ` (${d.failed} could not be reached on their phone; they still see it in the app)` : ''}.`);
      setTitle(''); setBody(''); load();
    } catch (e) {
      notify('Notification', errorText(e, 'Could not send. Please try again.'));
    } finally { setBusy(false); }
  };

  return (
    <View style={st.box}>
      <Text style={st.h}>Notify your employees</Text>
      <Text style={st.sub}>Goes only to employees of your company, as a phone notification and in their app inbox.</Text>
      <TextInput style={st.in} placeholder="Title" value={title} maxLength={120} onChangeText={setTitle} />
      <TextInput style={[st.in, { minHeight: 84, textAlignVertical: 'top' }]} placeholder="Message" value={body} maxLength={600} multiline onChangeText={setBody} />
      <View style={st.row}>
        {CATS.map(([k, l]) => (
          <Pressable key={k} onPress={() => setCat(k)} style={[st.chip, cat === k && st.chipOn]}><Text style={[st.chipT, cat === k && { color: '#fff' }]}>{l}</Text></Pressable>
        ))}
      </View>
      <Pressable style={[st.btn, busy && { opacity: 0.5 }]} disabled={busy} onPress={send}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={st.btnT}>Send to my employees</Text>}
      </Pressable>
      {sent.length > 0 && <Text style={[st.h, { fontSize: 14, marginTop: 14 }]}>Sent before</Text>}
      {sent.slice(0, 8).map((n) => (
        <View key={n.id} style={st.item}><Text style={st.b}>{n.title}</Text><Text style={st.sub}>{String(n.created_at || '').slice(0, 10)} · {n.body}</Text></View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  box: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E5ECE8', marginBottom: 16, gap: 8 },
  h: { fontSize: 16, fontWeight: '700', color: '#101C17' },
  sub: { fontSize: 12.5, color: '#5B6B63', lineHeight: 18 },
  b: { fontSize: 13.5, fontWeight: '600', color: '#101C17' },
  in: { borderWidth: 1, borderColor: '#D5E0DA', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#101C17', backgroundColor: '#FAFCFB' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, backgroundColor: '#E5ECE8' },
  chipOn: { backgroundColor: '#046A4D' },
  chipT: { fontSize: 12.5, fontWeight: '600', color: '#101C17' },
  btn: { backgroundColor: '#046A4D', borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
  btnT: { color: '#fff', fontWeight: '700', fontSize: 14.5 },
  item: { borderTopWidth: 1, borderTopColor: '#EEF2F0', paddingTop: 8 },
});
