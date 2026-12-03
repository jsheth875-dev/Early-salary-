/**
 * Approval detail (V2, new screen): one claim for the approver. Receipt preview, details,
 * duplicate warnings, timeline, and four actions: approve, reject, ask for clarification,
 * return for correction. Approve/reject apply the same status change as the existing
 * supervisor endpoint, so the employer stage and wallet credit work exactly as before.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { dateTime, money, P, EM, titleCase } from '../lib/emerald';
import { Banner, Card, Field, GhostButton, KeyValue, ClaudeScreen, PrimaryButton, SectionTitle, Skeleton, StatusPill } from '../components/claude/ui';
import Timeline from '../components/claude/Timeline';
import { FONT } from '../lib/fonts';

type Action = 'approved' | 'rejected' | 'clarify' | 'return';
const ACTION_LABEL: Record<Action, string> = { approved: 'Approve', rejected: 'Reject', clarify: 'Ask for clarification', return: 'Return for correction' };

export default function ApprovalDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Action | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  const load = useCallback(async () => {
    try { const r = await axios.get(`${BACKEND_URL}/api/v2/expenses/${id}/timeline`); setD(r.data); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not load this claim.'); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const act = async (action: Action) => {
    if (action !== 'approved' && !note.trim()) { setError('Please add a note for the employee.'); return; }
    setBusy(true); setError('');
    try {
      await axios.post(`${BACKEND_URL}/api/v2/approvals/expense/${id}/decide`, { action, remarks: note });
      setDone(action === 'approved' ? 'Approved. It now goes to your employer for final approval.' : action === 'rejected' ? 'Rejected. The employee has been told why.' : 'Sent to the employee. The claim stays with you until they reply.');
      setMode(''); setNote('');
      await load();
    } catch (e: any) { setError(e?.response?.data?.detail || 'Could not update the claim.'); } finally { setBusy(false); }
  };

  const e = d?.expense;
  const receipt = e?.receipt || {};
  // The existing claim form stores only the file name and the phone's local path, which another
  // phone cannot open. A preview is shown only for a real web or data URL.
  const rawUri = String(receipt.url || receipt.uri || (receipt.base64 ? `data:${receipt.mimeType || receipt.type || 'image/jpeg'};base64,${receipt.base64}` : ''));
  const receiptUri = /^(https?:|data:image)/i.test(rawUri) ? rawUri : '';
  const isImage = !!receiptUri && !/pdf/i.test(String(receipt.mimeType || receipt.type || receipt.name || ''));

  return (
    <ClaudeScreen title="Review claim" subtitle={e?.claim_number}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {done ? <Banner tone="good">{done}</Banner> : null}
      {!d ? <Skeleton rows={3} /> : (
        <>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={s.amount}>{money(e.amount, 2)}</Text>
              <StatusPill status={e.status} />
            </View>
            <Text style={s.who}>{e.details?.employee_name || 'Employee'} · {titleCase(e.category)}</Text>
            <KeyValue label="Expense date" value={e.expense_date || '—'} />
            <KeyValue label="Submitted" value={dateTime(e.submitted_at)} />
            <KeyValue label="Department" value={e.details?.department_name || '—'} />
            {e.description ? <Text style={s.desc}>{e.description}</Text> : null}
          </Card>

          {d.possible_duplicates?.length ? (
            <Banner tone="danger">Possible duplicate: {d.possible_duplicates.map((x: any) => `${x.claim_number || 'claim'} (${titleCase(x.status)})`).join(', ')}. Same category, same amount, within 3 days.</Banner>
          ) : null}

          <SectionTitle>Receipt</SectionTitle>
          <Card>
            {isImage ? <Image source={{ uri: receiptUri }} style={s.receipt} resizeMode="contain" accessibilityLabel="Receipt image" /> : null}
            <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: P.inkDim }}>{receipt.name ? `Attached: ${receipt.name}` : 'No receipt attached'}</Text>
          </Card>

          <SectionTitle>Progress</SectionTitle>
          <Card><Timeline steps={d.timeline?.steps || []} /></Card>
          {d.timeline?.events?.length ? (
            <>
              <SectionTitle>Conversation</SectionTitle>
              <Card>{d.timeline.events.map((ev: any) => (
                <View key={ev.id} style={{ paddingVertical: 6 }}>
                  <Text style={{ fontFamily: FONT.regular, fontSize: 11, color: P.inkFaint }}>{dateTime(ev.at)} · {ev.action === 'respond' ? 'Employee replied' : ev.action === 'clarify' ? 'Clarification asked' : ev.action === 'return' ? 'Returned for correction' : titleCase(ev.action)}</Text>
                  {ev.remarks ? <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: P.ink, marginTop: 2 }}>{ev.remarks}</Text> : null}
                </View>
              ))}</Card>
            </>
          ) : null}

          {d.can_act ? (
            mode && mode !== 'approved' ? (
              <Card>
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, fontWeight: 'normal', color: P.ink, marginBottom: 10 }}>{ACTION_LABEL[mode]}</Text>
                <Field label="Note for the employee" value={note} onChangeText={setNote} multiline maxLength={1000} placeholder={mode === 'clarify' ? 'What do you need to know?' : mode === 'return' ? 'What should they correct?' : 'Why is it rejected?'} />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}><GhostButton title="Cancel" onPress={() => { setMode(''); setNote(''); }} /></View>
                  <View style={{ flex: 1 }}>{mode === 'rejected' ? <GhostButton title="Reject" danger onPress={() => act('rejected')} disabled={busy || !note.trim()} /> : <PrimaryButton title="Send" onPress={() => act(mode)} loading={busy} disabled={!note.trim()} />}</View>
                </View>
              </Card>
            ) : (
              <View style={{ gap: 10 }}>
                <PrimaryButton title="Approve" icon="checkmark" onPress={() => act('approved')} loading={busy} />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}><GhostButton title="Clarify" icon="help-circle-outline" onPress={() => setMode('clarify')} /></View>
                  <View style={{ flex: 1 }}><GhostButton title="Return" icon="arrow-undo-outline" onPress={() => setMode('return')} /></View>
                </View>
                <GhostButton title="Reject" icon="close" danger onPress={() => setMode('rejected')} />
              </View>
            )
          ) : d.is_claimant ? (
            <GhostButton title="Open my claim tracker" icon="git-branch-outline" onPress={() => router.replace({ pathname: '/expense-timeline', params: { id } } as any)} />
          ) : (
            <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: P.inkFaint, textAlign: 'center' }}>No action needed from you on this claim.</Text>
          )}
          <Text style={{ fontFamily: FONT.regular, fontSize: 11, color: EM[800], textAlign: 'center', marginTop: 14 }}>You can never approve your own claim. Every action is recorded with your name and time.</Text>
        </>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  amount: { fontFamily: FONT.headBold, fontSize: 26, fontWeight: 'normal', color: P.ink },
  who: { fontFamily: FONT.regular, fontSize: 13, color: P.inkDim, marginTop: 4, marginBottom: 6 },
  desc: { fontFamily: FONT.regular, fontSize: 13, color: P.ink, marginTop: 10, lineHeight: 19 },
  receipt: { width: '100%', height: 220, borderRadius: 12, backgroundColor: P.cardSoft, marginBottom: 8 },
});
