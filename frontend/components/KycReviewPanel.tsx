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
import { FONT } from '../lib/fonts';

/**
 * KYC tab for the Admin portal (all employees) and the Employer portal (only that
 * employer's employees). PAN and Aadhaar are checked automatically. This tab shows every
 * detail, the passbook photo, the eligibility result (credit score: admin only) and the salary
 * the employee entered, which the employer or admin can confirm.
 * Verification is automatic only (PAN, Aadhaar, selfie face match): admin and employer just see
 * whether it is verified. Admin only: view photos, edit or delete details and photos, erase all
 * KYC data, delete an employee completely, and set limits for employees not linked to an employer.
 */

type Mode = 'admin' | 'employer';
type Row = {
  employee_id: string;
  user_id?: string;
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

const askYes = (title: string, message: string): Promise<boolean> => {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n${message}`));
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Delete', style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
};

const C = {
  ink: '#101C17',
  dim: '#566A5F',
  faint: '#8FA39A',
  line: '#E5ECE8',
  card: '#FFFFFF',
  bg: '#F7F9F8',
  teal: '#046A4D',
  mint: '#00B97B',
  mintLight: '#E4F4EE',
  gold: '#9A6A12',
  goldLight: '#FAF1DF',
  red: '#B4232F',
  redLight: '#FBE9EB',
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
  const [photos, setPhotos] = useState<{ row: Row; items: Record<string, any> } | null>(null);
  const [edit, setEdit] = useState<{ row: Row; form: Record<string, any> } | null>(null);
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

  /* ---------- Admin: selfie review, photos, edit everything ---------- */
  const viewPhotos = async (row: Row) => {
    setBusy(`${row.employee_id}:photos`);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/admin/kyc/${row.employee_id}/photos`, { noCache: true } as any);
      setPhotos({ row, items: res.data?.photos || {} });
    } catch (e) {
      notify('Could not load photos', errorText(e, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const deletePhoto = async (row: Row, docType: 'selfie' | 'bank') => {
    if (!(await askYes(docType === 'selfie' ? 'Delete selfie?' : 'Delete passbook photo?', 'The employee will need to add it again.'))) return;
    setBusy(`${row.employee_id}:del-${docType}`);
    try {
      const res = await axios.delete(`${BACKEND_URL}/api/kyc/${row.employee_id}/photo/${docType}`);
      setRows((prev) => prev.map((r) => (r.employee_id === row.employee_id ? { ...r, kyc: res.data?.kyc || r.kyc } : r)));
      setPhotos((prev) => (prev ? { ...prev, items: { ...prev.items, ...(docType === 'selfie' ? { selfie: undefined, selfie_turn: undefined } : { bank: undefined }) } } : prev));
    } catch (e) {
      notify('Could not delete', errorText(e, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const eraseKyc = async (row: Row) => {
    if (!(await askYes('Erase all KYC data?', `Every KYC detail, photo, eligibility result and credit report of ${row.name || 'this employee'} will be deleted. This cannot be undone.`))) return;
    setBusy(`${row.employee_id}:erase`);
    try {
      await axios.delete(`${BACKEND_URL}/api/admin/kyc/${row.employee_id}`);
      notify('Erased', 'All KYC data of this employee was deleted.');
      load();
    } catch (e) {
      notify('Could not erase', errorText(e, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const deleteEmployee = async (row: Row) => {
    if (!row.user_id) return notify('Not available', 'This employee has no login account to delete.');
    if (!(await askYes('Delete employee completely?', `${row.name || 'This employee'}, their login, KYC, photos and eligibility will be deleted. This cannot be undone.`))) return;
    setBusy(`${row.employee_id}:delete`);
    try {
      await axios.delete(`${BACKEND_URL}/api/admin/users/${row.user_id}`);
      setRows((prev) => prev.filter((r) => r.employee_id !== row.employee_id));
      notify('Deleted', 'The employee was deleted.');
    } catch (e) {
      notify('Could not delete', errorText(e, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const openEdit = (row: Row) => {
    const k = row.kyc || {};
    setEdit({
      row,
      form: {
        pan_number: k.pan_number || '', pan_name: k.pan_name || '', aadhaar_name: k.aadhaar_name || '', aadhaar_last4: k.aadhaar_last4 || '',
        phone: k.phone || '', company_name: k.company_name || '', bank_account_number: k.bank_account_number || '',
        bank_ifsc: k.bank_ifsc || '', bank_name: k.bank_name || '', bank_holder_name: k.bank_holder_name || '',
        credit_score: row.eligibility?.credit_score != null ? String(row.eligibility.credit_score) : '',
        declared_salary: row.eligibility?.declared_salary ? String(Math.round(row.eligibility.declared_salary)) : '',
        reset_credit_check: false,
      },
    });
  };

  const saveEdit = async () => {
    if (!edit) return;
    const f = edit.form;
    const k = edit.row.kyc || {};
    const el = edit.row.eligibility || {};
    // Send only what the admin actually changed (so a save never resets other dates).
    const body: Record<string, any> = {};
    ['pan_number', 'pan_name', 'aadhaar_name', 'aadhaar_last4', 'phone', 'company_name', 'bank_account_number', 'bank_ifsc', 'bank_name', 'bank_holder_name']
      .forEach((key) => {
        const value = String(f[key] ?? '').trim();
        if (value !== String(k[key] ?? '')) body[key] = value;
      });
    if (f.reset_credit_check) body.reset_credit_check = true;
    if (String(f.credit_score).trim() && Number(f.credit_score) !== Number(el.credit_score)) body.credit_score = Number(f.credit_score);
    if (String(f.declared_salary).trim() && Number(f.declared_salary) !== Math.round(Number(el.declared_salary || 0))) body.declared_salary = Number(f.declared_salary);
    if (!Object.keys(body).length) {
      setEdit(null);
      return;
    }
    setBusy('edit');
    try {
      const res = await axios.put(`${BACKEND_URL}/api/admin/kyc/${edit.row.employee_id}`, body);
      setRows((prev) => prev.map((r) => (r.employee_id === edit.row.employee_id
        ? { ...r, kyc: res.data?.kyc || r.kyc, eligibility: { ...(r.eligibility || {}), ...(res.data?.eligibility || {}) } }
        : r)));
      setEdit(null);
      notify('Saved', 'KYC details updated.');
      load();
    } catch (e) {
      notify('Could not save', errorText(e, 'Please check the details and try again.'));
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
              ? 'All employees. PAN, Aadhaar and selfie are verified automatically. You can view, edit and delete details, and set limits for employees not linked to an employer.'
              : 'Your employees. PAN, Aadhaar and selfie are checked automatically; you can view the details and confirm the salary they entered.'}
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
                  <Detail
                    label="Selfie"
                    value={k.selfie_verified
                      ? `✓ face matched with Aadhaar${mode === 'admin' && k.face_match_confidence != null ? ` (score ${k.face_match_confidence})` : ''}`
                      : 'not done'}
                  />
                  {mode === 'admin' && !k.selfie_verified && k.last_face_attempt ? (
                    <Detail
                      label="Last selfie try"
                      value={`${String(k.last_face_attempt.decision || '').replace('_', ' ')}${k.last_face_attempt.score != null ? ` · Aadhaar score ${k.last_face_attempt.score}` : ''}${k.last_face_attempt.pair != null ? ` · selfies ${k.last_face_attempt.pair}` : ''} · ${new Date(k.last_face_attempt.at).toLocaleString('en-IN')}`}
                    />
                  ) : null}
                  {mode === 'admin' ? <Detail label="Liveness (head turn)" value={k.selfie_liveness === true ? '✓ passed' : k.selfie_liveness === false ? 'unclear' : '—'} /> : null}
                  <Detail label="Phone" value={k.phone} />
                  <Detail label="Company / business" value={k.company_name} />
                  <Detail label="Name on eligibility check" value={`${row.eligibility?.first_name || ''} ${row.eligibility?.last_name || ''}`.trim()} />
                  <Detail label="Account holder" value={k.bank_holder_name ? `${k.bank_holder_name}${k.bank_verified ? ' ✓ verified by bank' : ' (not verified)'}` : ''} />
                  <Detail label="Account number" value={k.bank_account_number} />
                  <Detail label="IFSC" value={k.bank_ifsc} />
                  <Detail label="Bank" value={k.bank_name} />
                  {mode === 'admin' ? (
                    <Detail
                      label="Consent"
                      value={[k.kyc_consent_at ? `KYC ${new Date(k.kyc_consent_at).toLocaleDateString('en-IN')}` : '', k.bank_consent_at ? `Bank ${new Date(k.bank_consent_at).toLocaleDateString('en-IN')}` : ''].filter(Boolean).join(' · ')}
                    />
                  ) : null}
                  {mode === 'admin' && Array.isArray(k.admin_edits) && k.admin_edits.length ? (
                    <Text style={s.meta}>Last edited by admin {new Date(k.admin_edits[k.admin_edits.length - 1].at).toLocaleString('en-IN')}</Text>
                  ) : null}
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

                  {mode === 'admin' ? (
                    <View style={s.docRow}>
                      <Pressable style={s.docBtn} onPress={() => viewPhotos(row)} disabled={Boolean(busy)}>
                        {busy === `${row.employee_id}:photos` ? <ActivityIndicator size="small" color={C.teal} /> : <Text style={s.docText}>View all photos</Text>}
                      </Pressable>
                      <Pressable style={s.docBtn} onPress={() => openEdit(row)} disabled={Boolean(busy)}>
                        <Text style={s.docText}>✏️ Edit details</Text>
                      </Pressable>
                      <Pressable style={s.btnDanger} onPress={() => eraseKyc(row)} disabled={Boolean(busy)}>
                        {busy === `${row.employee_id}:erase` ? <ActivityIndicator size="small" color={C.red} /> : <Text style={[s.btnText, { color: C.red }]}>Erase KYC data</Text>}
                      </Pressable>
                      <Pressable style={s.btnDanger} onPress={() => deleteEmployee(row)} disabled={Boolean(busy)}>
                        {busy === `${row.employee_id}:delete` ? <ActivityIndicator size="small" color={C.red} /> : <Text style={[s.btnText, { color: C.red }]}>Delete employee</Text>}
                      </Pressable>
                    </View>
                  ) : null}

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

      <Modal visible={Boolean(photos)} transparent animationType="fade" onRequestClose={() => setPhotos(null)}>
        <View style={s.modalBack}>
          <View style={s.modalCard}>
            <Text style={s.name}>{photos?.row.name} — photos</Text>
            <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
              {[['selfie', 'Selfie (straight)'], ['selfie_turn', 'Selfie (head turned)'], ['aadhaar_photo', 'Aadhaar photo'], ['bank', 'Passbook / cheque']].map(([key, label]) => {
                const item = photos?.items?.[key];
                return (
                  <View key={key} style={{ flexGrow: 1, flexBasis: 180 }}>
                    <Text style={s.meta}>{label}</Text>
                    {item && !String(item.mime_type).includes('pdf') ? (
                      <Image source={{ uri: `data:${item.mime_type};base64,${item.file_base64}` }} style={{ width: '100%', height: 220, borderRadius: 10, backgroundColor: C.bg }} resizeMode="contain" />
                    ) : (
                      <View style={{ height: 220, borderRadius: 10, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={s.meta}>{item ? 'PDF: use "View Bank proof"' : key === 'aadhaar_photo' ? 'Deleted after the face match (privacy)' : 'Not available'}</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              {photos?.items?.selfie ? (
                <Pressable style={[s.btnDanger, { flexGrow: 1 }]} onPress={() => photos && deletePhoto(photos.row, 'selfie')} disabled={Boolean(busy)}>
                  <Text style={[s.btnText, { color: C.red }]}>Delete selfies</Text>
                </Pressable>
              ) : null}
              {photos?.items?.bank ? (
                <Pressable style={[s.btnDanger, { flexGrow: 1 }]} onPress={() => photos && deletePhoto(photos.row, 'bank')} disabled={Boolean(busy)}>
                  <Text style={[s.btnText, { color: C.red }]}>Delete passbook photo</Text>
                </Pressable>
              ) : null}
            </View>
            <Pressable style={[s.btnPrimary, { marginTop: 12 }]} onPress={() => setPhotos(null)}>
              <Text style={s.btnText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(edit)} transparent animationType="fade" onRequestClose={() => setEdit(null)}>
        <View style={s.modalBack}>
          <View style={s.modalCard}>
            <Text style={s.name}>Edit {edit?.row.name}</Text>
            <ScrollView style={{ maxHeight: 540 }} keyboardShouldPersistTaps="handled">
              {[
                ['pan_number', 'PAN'], ['pan_name', 'Name on PAN'], ['aadhaar_name', 'Name on Aadhaar'], ['aadhaar_last4', 'Aadhaar last 4 digits'],
                ['phone', 'Mobile'], ['company_name', 'Company / business'], ['bank_holder_name', 'Account holder'],
                ['bank_account_number', 'Account number'], ['bank_ifsc', 'IFSC'], ['bank_name', 'Bank name'],
                ['credit_score', 'Credit score (300-900)'], ['declared_salary', 'Monthly salary entered (Rs.)'],
              ].map(([key, label]) => (
                <View key={key} style={{ marginTop: 8 }}>
                  <Text style={s.limitLabel}>{label}</Text>
                  <TextInput
                    style={[s.search, { marginTop: 0 }]}
                    value={String(edit?.form[key] ?? '')}
                    autoCapitalize={['pan_number', 'bank_ifsc'].includes(key) ? 'characters' : 'none'}
                    onChangeText={(v) => setEdit((prev) => (prev ? { ...prev, form: { ...prev.form, [key]: ['pan_number', 'bank_ifsc'].includes(key) ? v.toUpperCase() : v } } : prev))}
                  />
                </View>
              ))}
              <View style={[s.docRow, { marginTop: 12 }]}>
                {[['reset_credit_check', 'Reset eligibility check']].map(([key, label]) => {
                  const on = Boolean(edit?.form[key]);
                  return (
                    <Pressable
                      key={key}
                      onPress={() => setEdit((prev) => (prev ? { ...prev, form: { ...prev.form, [key]: !on } } : prev))}
                      style={[s.chip, on && s.chipOn]}
                    >
                      <Text style={[s.chipText, on && s.chipTextOn]}>{on ? '✓ ' : ''}{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={[s.meta, { marginTop: 8 }]}>Verification (PAN, Aadhaar, selfie, bank) is only done by the automatic checks. Every change is saved with your name and time.</Text>
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Pressable style={[s.btnDanger, { flex: 1 }]} onPress={() => setEdit(null)}>
                <Text style={[s.btnText, { color: C.red }]}>Cancel</Text>
              </Pressable>
              <Pressable style={[s.btnPrimary, { flex: 1 }]} onPress={saveEdit} disabled={busy === 'edit'}>
                {busy === 'edit' ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.btnText}>Save</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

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
  title: { fontFamily: FONT.headBold, fontSize: 20, fontWeight: 'normal', color: C.ink },
  sub: { fontFamily: FONT.regular, fontSize: 13, color: C.dim, marginTop: 4 },
  refresh: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  refreshText: { color: C.teal, fontWeight: '700' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  chipOn: { backgroundColor: C.teal, borderColor: C.teal },
  chipText: { fontFamily: FONT.semibold, fontSize: 13, color: C.dim, fontWeight: 'normal' },
  chipTextOn: { color: '#fff' },
  search: { fontFamily: FONT.regular, marginTop: 10, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: C.card, color: C.ink, fontSize: 14 },
  empty: { textAlign: 'center', color: C.dim, marginTop: 30 },
  card: { marginTop: 10, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  name: { fontFamily: FONT.bold, fontSize: 15, fontWeight: 'normal', color: C.ink },
  meta: { fontFamily: FONT.regular, fontSize: 12, color: C.dim, marginTop: 3 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontFamily: FONT.extrabold, fontSize: 12, fontWeight: 'normal' },
  body: { paddingHorizontal: 14, paddingBottom: 14, borderTopWidth: 1, borderTopColor: C.line },
  detail: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.bg },
  detailLabel: { fontFamily: FONT.regular, width: 150, fontSize: 13, color: C.dim },
  detailValue: { fontFamily: FONT.semibold, flex: 1, fontSize: 13, color: C.ink, fontWeight: 'normal' },
  missing: { fontFamily: FONT.regular, marginTop: 8, fontSize: 12.5, color: C.red },
  verifiedBy: { fontFamily: FONT.regular, marginTop: 8, fontSize: 12.5, color: C.mint },
  docRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  docBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: C.mintLight, minWidth: 120, alignItems: 'center' },
  docText: { fontFamily: FONT.bold, color: C.teal, fontWeight: 'normal', fontSize: 13 },
  eligBox: { marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: C.bg },
  limitBox: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: C.bg },
  limitLabel: { fontFamily: FONT.semibold, fontSize: 12.5, color: C.dim, marginBottom: 6, fontWeight: 'normal' },
  btnPrimary: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' },
  btnDanger: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.redLight, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontFamily: FONT.extrabold, color: '#fff', fontWeight: 'normal', fontSize: 14 },
  modalBack: { flex: 1, backgroundColor: 'rgba(16,28,23,0.6)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  newBanner: { backgroundColor: C.goldLight, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#F0D59A' },
  newBannerTitle: { fontFamily: FONT.bold, fontSize: 14, fontWeight: 'normal', color: C.gold },
  newBannerText: { fontFamily: FONT.regular, fontSize: 12.5, color: C.ink, marginTop: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  tagText: { fontFamily: FONT.bold, fontSize: 11, fontWeight: 'normal' },
  modalCard: { width: '100%', maxWidth: 640, backgroundColor: C.card, borderRadius: 16, padding: 16 },
});