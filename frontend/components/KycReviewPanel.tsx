import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import axios from 'axios';
import { BACKEND_URL } from '../constants';

/**
 * KYC tab for the Admin portal (all employees) and the Employer portal (only that
 * employer's employees). KYC is checked by the APIs (PAN, Aadhaar via DigiLocker), so there
 * is no manual Verify / Reject: this tab shows the result, the bank proof photo, the
 * eligibility result (credit score: admin only) and the salary the employee entered, which
 * the employer or admin can confirm. Admin only: set the early salary limit for employees
 * who are not linked to an employer (default from Admin -> Eligibility).
 */

type Mode = 'admin' | 'employer';
type Row = {
  employee_id: string;
  name: string;
  email: string;
  mobile: string;
  employer_name: string;
  is_mapped: boolean;
  advance_limit: number | null;
  created_at?: string;
  new_signup?: boolean;
  salary_on_record?: number;
  eligibility?: any;
  kyc: any;
};

const C = {
  ink: '#0E2321',
  dim: '#5E7370',
  faint: '#94A6A2',
  line: '#E7EEEB',
  card: '#FFFFFF',
  bg: '#F3F7F5',
  teal: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  gold: '#9A6A12',
  goldLight: '#FBEBCC',
  red: '#B3483F',
  redLight: '#FBE3E1',
};

const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  incomplete: { label: 'Incomplete', color: C.dim, bg: C.bg },
  verified: { label: 'Verified', color: C.mint, bg: C.mintLight },
};

const DOC_LABELS: Record<string, string> = { pan: 'PAN card', aadhaar: 'Aadhaar card', bank: 'Bank proof', selfie: 'Selfie' };
const rupees = (n: any) => `Rs. ${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;

const notify = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};
const errorText = (e: any, fallback: string) => (typeof e?.response?.data?.detail === 'string' ? e.response.data.detail : fallback);

export default function KycReviewPanel({ mode }: { mode: Mode }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('incomplete');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [limitDraft, setLimitDraft] = useState<Record<string, string>>({});
  const [doc, setDocState] = useState<{ title: string; uri: string; isPdf: boolean } | null>(null);
  const setDoc = useCallback((next: { title: string; uri: string; isPdf: boolean } | null) => {
    setDocState((prev) => {
      // free the memory of a PDF shown on the web
      if (prev?.uri.startsWith('blob:') && Platform.OS === 'web') URL.revokeObjectURL(prev.uri);
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/${mode === 'admin' ? 'admin' : 'employer'}/kyc`, { noCache: true } as any);
      setRows(res.data?.employees || []);
    } catch (e) {
      notify('Could not load KYC', errorText(e, 'Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {
      all: rows.length,
      unmapped: rows.filter((r) => !r.is_mapped).length,
      new_signups: rows.filter((r) => r.new_signup).length,
    };
    rows.forEach((r) => { c[r.kyc?.status || 'incomplete'] = (c[r.kyc?.status || 'incomplete'] || 0) + 1; });
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'unmapped' && r.is_mapped) return false;
      if (!['all', 'unmapped'].includes(filter) && (r.kyc?.status || 'incomplete') !== filter) return false;
      if (!q) return true;
      return [r.name, r.email, r.employee_id, r.mobile, r.employer_name].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [rows, filter, search]);

  // Accept the monthly salary the employee entered on the eligibility check (optional for employers).
  const confirmSalary = async (row: Row) => {
    setBusy(`${row.employee_id}:salary`);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/employer/employee-salary/${row.employee_id}/confirm`);
      setRows((prev) => prev.map((r) => (r.employee_id === row.employee_id
        ? { ...r, salary_on_record: res.data?.monthly_salary, eligibility: { ...(r.eligibility || {}), salary_confirmed: true } }
        : r)));
      notify('Salary confirmed', `Monthly salary saved as ${rupees(res.data?.monthly_salary)}.`);
    } catch (e) {
      notify('Could not confirm', errorText(e, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const saveLimit = async (row: Row) => {
    const value = Number(String(limitDraft[row.employee_id] ?? row.advance_limit ?? '').replace(/[^0-9]/g, ''));
    if (!value && value !== 0) return;
    setBusy(`${row.employee_id}:limit`);
    try {
      const res = await axios.put(`${BACKEND_URL}/api/admin/employee-limit/${row.employee_id}`, { limit: value });
      setRows((prev) => prev.map((r) => (r.employee_id === row.employee_id ? { ...r, advance_limit: res.data?.advance_limit } : r)));
      notify('Limit saved', `Early salary limit is now Rs. ${Number(res.data?.advance_limit || 0).toLocaleString('en-IN')}.`);
    } catch (e) {
      notify('Could not save limit', errorText(e, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const viewDoc = async (row: Row, type: string) => {
    setBusy(`${row.employee_id}:doc:${type}`);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/kyc/${row.employee_id}/document/${type}`, { noCache: true } as any);
      const mime = res.data?.mime_type || 'image/jpeg';
      const uri = `data:${mime};base64,${res.data?.file_base64 || ''}`;
      const isPdf = mime.includes('pdf');
      let viewUri = uri;
      if (isPdf && Platform.OS === 'web') {
        // Show the PDF inside the page (a pop-up window gets blocked by Brave / Chrome).
        const bytes = Uint8Array.from(atob(res.data?.file_base64 || ''), (ch) => ch.charCodeAt(0));
        viewUri = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      }
      setDoc({ title: `${row.name} — ${DOC_LABELS[type]}`, uri: viewUri, isPdf });
    } catch (e) {
      notify('Not available', errorText(e, 'Document not uploaded.'));
    } finally {
      setBusy(null);
    }
  };

  const filters: { key: string; label: string }[] = [
    { key: 'incomplete', label: 'Incomplete' },
    { key: 'verified', label: 'Verified' },
    ...(mode === 'admin' ? [{ key: 'unmapped', label: 'Not mapped' }] : []),
    { key: 'all', label: 'All' },
  ];

  return (
    <View>
      <View style={s.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Employee KYC</Text>
          <Text style={s.sub}>
            {mode === 'admin'
              ? 'All employees. PAN and Aadhaar are verified automatically through the APIs. Set limits for employees not linked to an employer.'
              : 'Your employees. PAN and Aadhaar are verified automatically; you can view the details and confirm the salary they entered.'}
          </Text>
        </View>
        <Pressable style={s.refresh} onPress={load}>
          <Text style={s.refreshText}>Refresh</Text>
        </Pressable>
      </View>

      {mode === 'admin' && counts.new_signups > 0 ? (
        <Pressable style={s.newBanner} onPress={() => setFilter('unmapped')}>
          <Text style={s.newBannerTitle}>
            {counts.new_signups} new {counts.new_signups === 1 ? 'employee has' : 'employees have'} signed up without an employer (last 7 days)
          </Text>
          <Text style={s.newBannerText}>
            They are not mapped to any company, so they get the default limit set in the Eligibility tab. Tap to see them and change a limit.
          </Text>
        </Pressable>
      ) : null}

      <View style={s.filters}>
        {filters.map((f) => (
          <Pressable key={f.key} onPress={() => setFilter(f.key)} style={[s.chip, filter === f.key && s.chipOn]}>
            <Text style={[s.chipText, filter === f.key && s.chipTextOn]}>{f.label} ({counts[f.key] || 0})</Text>
          </Pressable>
        ))}
      </View>
      <TextInput style={s.search} value={search} onChangeText={setSearch} placeholder="Search name, email, phone or employee ID" placeholderTextColor={C.faint} />

      {loading ? (
        <ActivityIndicator style={{ marginTop: 30 }} color={C.teal} />
      ) : shown.length === 0 ? (
        <Text style={s.empty}>No employees here.</Text>
      ) : (
        shown.map((row) => {
          const k = row.kyc || {};
          const st = STATUS[k.status] || STATUS.incomplete;
          const open = openId === row.employee_id;
          return (
            <View key={row.employee_id} style={s.card}>
              <Pressable onPress={() => setOpenId(open ? null : row.employee_id)} style={s.cardHead}>
                <View style={{ flex: 1 }}>
                  <View style={s.nameRow}>
                    <Text style={s.name}>{row.name || row.email}</Text>
                    {mode === 'admin' && !row.is_mapped ? (
                      <View style={[s.tag, { backgroundColor: C.goldLight }]}><Text style={[s.tagText, { color: C.gold }]}>Not mapped</Text></View>
                    ) : null}
                    {mode === 'admin' && row.new_signup ? (
                      <View style={[s.tag, { backgroundColor: C.mintLight }]}><Text style={[s.tagText, { color: C.teal }]}>New sign-up</Text></View>
                    ) : null}
                  </View>
                  <Text style={s.meta} numberOfLines={1}>
                    {row.employee_id} · {row.email}
                    {mode === 'admin' && row.is_mapped ? ` · ${row.employer_name || 'Employer'}` : ''}
                    {mode === 'admin' && !row.is_mapped && row.created_at ? ` · joined ${new Date(row.created_at).toLocaleDateString('en-IN')}` : ''}
                  </Text>
                </View>
                <View style={[s.badge, { backgroundColor: st.bg }]}>
                  <Text style={[s.badgeText, { color: st.color }]}>{st.label}</Text>
                </View>
              </Pressable>

              {open ? (
                <View style={s.body}>
                  <Detail label="PAN" value={k.pan_number ? `${k.pan_number}${k.pan_verified ? ` ✓ verified${k.pan_name ? ` (${k.pan_name})` : ''}` : ' (not verified)'}` : ''} />
                  <Detail label="Aadhaar" value={k.aadhaar_verified ? `${k.aadhaar_masked} ✓ verified${k.aadhaar_name ? ` (${k.aadhaar_name})` : ''}` : ''} />
                  <Detail label="Selfie" value={k.selfie_verified ? `✓ face matched with Aadhaar${k.face_match_confidence ? ` (${k.face_match_confidence})` : ''}` : 'not done'} />
                  <Detail label="Phone" value={k.phone} />
                  <Detail label="Company / business" value={k.company_name} />
                  <Detail label="Name on eligibility check" value={`${row.eligibility?.first_name || ''} ${row.eligibility?.last_name || ''}`.trim()} />
                  <Detail label="Account holder" value={k.bank_holder_name ? `${k.bank_holder_name}${k.bank_verified ? ' ✓ verified by bank' : ' (not verified)'}` : ''} />
                  <Detail label="Account number" value={k.bank_account_number} />
                  <Detail label="IFSC" value={k.bank_ifsc} />
                  <Detail label="Bank" value={k.bank_name} />
                  {k.missing?.length ? <Text style={s.missing}>Missing: {k.missing.join(', ')}</Text> : null}
                  {k.status === 'verified' ? <Text style={s.verifiedBy}>Verified automatically {k.verified_at ? new Date(k.verified_at).toLocaleString('en-IN') : ''}</Text> : null}

                  <View style={s.eligBox}>
                    <Text style={s.limitLabel}>Eligibility check</Text>
                    {row.eligibility?.checked_at ? (
                      <>
                        <Text style={s.meta}>
                          {row.eligibility.passed ? 'Passed' : row.eligibility.expired ? 'Expired' : 'Not passed'}
                          {mode === 'admin' && row.eligibility.credit_score != null ? ` · Credit score ${row.eligibility.credit_score}` : ''}
                          {` · ${new Date(row.eligibility.checked_at).toLocaleDateString('en-IN')}`}
                        </Text>
                        <Text style={s.meta}>
                          Salary on record: {row.salary_on_record ? rupees(row.salary_on_record) : 'not added'}
                          {Number(row.eligibility.declared_salary || 0) > 0 ? ` · Employee entered ${rupees(row.eligibility.declared_salary)}${row.eligibility.salary_confirmed ? ' (confirmed)' : ''}` : ''}
                        </Text>
                        {row.is_mapped && Number(row.eligibility.declared_salary || 0) > 0 && !row.eligibility.salary_confirmed ? (
                          <Pressable style={[s.btnPrimary, { marginTop: 8, alignSelf: 'flex-start' }]} onPress={() => confirmSalary(row)} disabled={Boolean(busy)}>
                            {busy === `${row.employee_id}:salary` ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.btnText}>Confirm {rupees(row.eligibility.declared_salary)} as salary</Text>}
                          </Pressable>
                        ) : null}
                      </>
                    ) : (
                      <Text style={s.meta}>Not checked yet</Text>
                    )}
                  </View>

                  <View style={s.docRow}>
                    {(['selfie', 'bank'] as const).map((t) => (
                      <Pressable
                        key={t}
                        disabled={!k[`has_${t}_doc`] || Boolean(busy)}
                        onPress={() => viewDoc(row, t)}
                        style={[s.docBtn, !k[`has_${t}_doc`] && { opacity: 0.4 }]}
                      >
                        {busy === `${row.employee_id}:doc:${t}` ? <ActivityIndicator size="small" color={C.teal} /> : (
                          <Text style={s.docText}>{k[`has_${t}_doc`] ? `View ${DOC_LABELS[t]}` : `${DOC_LABELS[t]} missing`}</Text>
                        )}
                      </Pressable>
                    ))}
                  </View>

                  {mode === 'admin' && !row.is_mapped ? (
                    <View style={s.limitBox}>
                      <Text style={s.limitLabel}>Early salary limit (not mapped to an employer)</Text>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TextInput
                          style={[s.search, { flex: 1, marginTop: 0 }]}
                          keyboardType="number-pad"
                          value={limitDraft[row.employee_id] ?? String(row.advance_limit ?? '')}
                          onChangeText={(v) => setLimitDraft((p) => ({ ...p, [row.employee_id]: v.replace(/[^0-9]/g, '') }))}
                        />
                        <Pressable style={s.btnPrimary} onPress={() => saveLimit(row)} disabled={Boolean(busy)}>
                          {busy === `${row.employee_id}:limit` ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.btnText}>Save limit</Text>}
                        </Pressable>
                      </View>
                    </View>
                  ) : null}

                </View>
              ) : null}
            </View>
          );
        })
      )}

      <Modal visible={Boolean(doc)} transparent animationType="fade" onRequestClose={() => setDoc(null)}>
        <Pressable style={s.modalBack} onPress={() => setDoc(null)}>
          <View style={s.modalCard}>
            <Text style={s.name}>{doc?.title}</Text>
            {doc?.isPdf && Platform.OS === 'web' ? (
              React.createElement('iframe', { src: doc.uri, title: doc.title, style: { border: 0, width: '100%', height: 520, borderRadius: 8 } })
            ) : doc?.isPdf ? (
              <Text style={s.meta}>This is a PDF. Open the portal on a computer to view it.</Text>
            ) : doc ? (
              <ScrollView style={{ maxHeight: 520 }}>
                <Image source={{ uri: doc.uri }} style={{ width: '100%', height: 480 }} resizeMode="contain" />
              </ScrollView>
            ) : null}
            <Pressable style={[s.btnPrimary, { marginTop: 12 }]} onPress={() => setDoc(null)}>
              <Text style={s.btnText}>Close</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function Detail({ label, value }: { label: string; value?: string }) {
  return (
    <View style={s.detail}>
      <Text style={s.detailLabel}>{label}</Text>
      <Text style={s.detailValue}>{value || '—'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '800', color: C.ink },
  sub: { fontSize: 13, color: C.dim, marginTop: 4 },
  refresh: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  refreshText: { color: C.teal, fontWeight: '700' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  chipOn: { backgroundColor: C.teal, borderColor: C.teal },
  chipText: { fontSize: 13, color: C.dim, fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  search: { marginTop: 10, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: C.card, color: C.ink, fontSize: 14 },
  empty: { textAlign: 'center', color: C.dim, marginTop: 30 },
  card: { marginTop: 10, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  name: { fontSize: 15, fontWeight: '700', color: C.ink },
  meta: { fontSize: 12, color: C.dim, marginTop: 3 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '800' },
  body: { paddingHorizontal: 14, paddingBottom: 14, borderTopWidth: 1, borderTopColor: C.line },
  detail: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.bg },
  detailLabel: { width: 150, fontSize: 13, color: C.dim },
  detailValue: { flex: 1, fontSize: 13, color: C.ink, fontWeight: '600' },
  missing: { marginTop: 8, fontSize: 12.5, color: C.red },
  verifiedBy: { marginTop: 8, fontSize: 12.5, color: C.mint },
  docRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  docBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: C.mintLight, minWidth: 120, alignItems: 'center' },
  docText: { color: C.teal, fontWeight: '700', fontSize: 13 },
  eligBox: { marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: C.bg },
  limitBox: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: C.bg },
  limitLabel: { fontSize: 12.5, color: C.dim, marginBottom: 6, fontWeight: '600' },
  btnPrimary: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' },
  btnDanger: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.redLight, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  modalBack: { flex: 1, backgroundColor: 'rgba(14,35,33,0.6)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  newBanner: { backgroundColor: C.goldLight, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#F0D59A' },
  newBannerTitle: { fontSize: 14, fontWeight: '700', color: C.gold },
  newBannerText: { fontSize: 12.5, color: C.ink, marginTop: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  tagText: { fontSize: 11, fontWeight: '700' },
  modalCard: { width: '100%', maxWidth: 640, backgroundColor: C.card, borderRadius: 16, padding: 16 },
});