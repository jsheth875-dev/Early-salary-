import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { FONT } from '../lib/fonts';

/**
 * Admin -> Eligibility (admin only; employers can't change these).
 * Two sets of rules: employees mapped to an employer, and employees not mapped.
 *  - Minimum credit score (default 750)
 *  - Minimum monthly salary
 *  - Non-mapped only: default early salary limit (Rs. 20,000; each employee can still get their own limit in the KYC tab)
 * Below: two tables with every employee's latest eligibility result.
 */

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
  red: '#B4232F',
  redLight: '#FBE9EB',
  gold: '#9A6A12',
  goldLight: '#FAF1DF',
};

const notify = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};
const errorText = (e: any, fallback: string) => (typeof e?.response?.data?.detail === 'string' ? e.response.data.detail : fallback);
const rupees = (n: any) => `Rs. ${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
const digits = (v: string) => v.replace(/[^0-9]/g, '');

type Group = { min_credit_score: string; min_monthly_salary: string; default_limit?: string };

export default function EligibilityRulesPanel({ prefillEmployeeId }: { prefillEmployeeId?: string | null } = {}) {
  // Admin's own credit check: anyone, any time. Saved only in the admin log.
  const [cc, setCc] = useState({ first_name: '', last_name: '', mobile: '', pan: '', employee_id: '' });
  const [ccBusy, setCcBusy] = useState(false);
  const [ccResult, setCcResult] = useState<any>(null);
  const [ccHistory, setCcHistory] = useState<any[]>([]);
  const [integration, setIntegration] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mapped, setMapped] = useState<Group>({ min_credit_score: '750', min_monthly_salary: '0' });
  const [unmapped, setUnmapped] = useState<Group>({ min_credit_score: '750', min_monthly_salary: '0', default_limit: '20000' });
  const [validDays, setValidDays] = useState('30');
  const [kycDays, setKycDays] = useState('365');
  const [limits, setLimits] = useState<any>({});
  // Mapped employees' amount limits (saved to the platform settings, same as Admin -> Settings).
  const [mappedLimits, setMappedLimits] = useState({ max_salary_percentage: '50', max_early_salary_amount: '100000', min_early_salary_amount: '1000', max_withdrawals_per_month: '2' });
  const [results, setResults] = useState<{ mapped: any[]; unmapped: any[] }>({ mapped: [], unmapped: [] });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, resultsRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/admin/eligibility-rules`, { noCache: true } as any),
        axios.get(`${BACKEND_URL}/api/admin/eligibility-results`, { noCache: true } as any),
      ]);
      axios.get(`${BACKEND_URL}/api/admin/integrations-status`, { noCache: true } as any).then((r) => setIntegration(r.data)).catch(() => setIntegration(null));
      axios.get(`${BACKEND_URL}/api/admin/credit-checks`, { noCache: true } as any).then((r) => setCcHistory(r.data?.checks || [])).catch(() => undefined);
      const r = rulesRes.data?.rules || {};
      setMapped({
        min_credit_score: String(Math.round(r.mapped?.min_credit_score ?? 750)),
        min_monthly_salary: String(Math.round(r.mapped?.min_monthly_salary ?? 0)),
      });
      setUnmapped({
        min_credit_score: String(Math.round(r.unmapped?.min_credit_score ?? 750)),
        min_monthly_salary: String(Math.round(r.unmapped?.min_monthly_salary ?? 0)),
        default_limit: String(Math.round(r.unmapped?.default_limit ?? 20000)),
      });
      setValidDays(String(r.credit_check_valid_days ?? 30));
      setKycDays(String(r.kyc_valid_days ?? 365));
      const ml = rulesRes.data?.mapped_limits || {};
      setLimits(ml);
      setMappedLimits({
        max_salary_percentage: String(Math.round(Number(ml.max_salary_percentage ?? 50))),
        max_early_salary_amount: String(Math.round(Number(ml.max_early_salary_amount ?? 100000))),
        min_early_salary_amount: String(Math.round(Number(ml.min_early_salary_amount ?? 1000))),
        max_withdrawals_per_month: String(Math.round(Number(ml.max_withdrawals_per_month ?? 2))),
      });
      setResults({ mapped: resultsRes.data?.mapped || [], unmapped: resultsRes.data?.unmapped || [] });
    } catch (e) {
      notify('Could not load eligibility', errorText(e, 'Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const fillFrom = useCallback((row: any) => {
    const p = row?.prefill || {};
    setCc({ first_name: p.first_name || '', last_name: p.last_name || '', mobile: String(p.mobile || ''), pan: p.pan || '', employee_id: row?.employee_id || '' });
    setCcResult(null);
  }, []);

  // Opened from Employees -> CIBIL button: fill the form with that employee's details.
  useEffect(() => {
    if (!prefillEmployeeId) return;
    const row = [...results.mapped, ...results.unmapped].find((r) => r.employee_id === prefillEmployeeId);
    if (row) fillFrom(row);
  }, [prefillEmployeeId, results, fillFrom]);

  const runCreditCheck = async () => {
    const pan = cc.pan.trim().toUpperCase();
    if (!cc.first_name.trim()) return notify('Please check', 'Enter the first name as on PAN.');
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return notify('Please check', 'PAN must look like ABCDE1234F');
    if (cc.mobile.replace(/\D/g, '').length < 10) return notify('Please check', 'Enter a 10-digit mobile number.');
    setCcBusy(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/admin/credit-check`, { ...cc, pan, employee_id: cc.employee_id || null });
      setCcResult(res.data);
      setCcHistory((prev) => [res.data, ...prev].slice(0, 50));
    } catch (e) {
      notify('Could not fetch credit score', errorText(e, 'Please try again.'));
    } finally {
      setCcBusy(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await axios.put(`${BACKEND_URL}/api/admin/eligibility-rules`, {
        mapped: { min_credit_score: Number(mapped.min_credit_score || 0), min_monthly_salary: Number(mapped.min_monthly_salary || 0) },
        unmapped: {
          min_credit_score: Number(unmapped.min_credit_score || 0),
          min_monthly_salary: Number(unmapped.min_monthly_salary || 0),
          default_limit: Number(unmapped.default_limit || 0),
        },
        credit_check_valid_days: Number(validDays || 30),
        kyc_valid_days: Number(kycDays || 365),
      });
      const pct = Number(mappedLimits.max_salary_percentage || 0);
      if (pct <= 0 || pct > 100) throw { response: { data: { detail: '% of salary must be between 1 and 100' } } };
      await axios.put(`${BACKEND_URL}/api/admin/platform-settings`, {
        max_salary_percentage: pct,
        max_early_salary_amount: Number(mappedLimits.max_early_salary_amount || 0),
        min_early_salary_amount: Number(mappedLimits.min_early_salary_amount || 0),
        max_withdrawals_per_month: Number(mappedLimits.max_withdrawals_per_month || 0),
      });
      notify('Saved', 'Eligibility rules updated. They apply to every employee straight away.');
      load();
    } catch (e) {
      notify('Could not save', errorText(e, 'Please check the numbers and try again.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <ActivityIndicator style={{ marginTop: 30 }} color={C.teal} />;

  return (
    <View>
      {integration ? (
        <View style={[s.status, { backgroundColor: integration.kyc_service_ready && integration.credit_service_ready ? C.mintLight : C.redLight }]}>
          <Text style={[s.statusText, { color: integration.kyc_service_ready && integration.credit_service_ready ? C.mint : C.red }]}>
            {`KYC checks: ${integration.kyc_service_ready ? `ready (${integration.kyc_service_mode})` : 'not set up'} · Credit check: ${integration.credit_service_ready ? 'ready' : 'not set up'} · Face check: ${integration.face_check || '-'} · SMS OTP: ${integration.sms_ready ? 'ready' : 'not set up'} · Email OTP: ${integration.email_ready ? 'ready' : 'not set up'}`}
          </Text>
        </View>
      ) : null}

      <View style={[s.box, { marginBottom: 16 }]}>
        <Text style={s.cardTitle}>Check anyone's credit score</Text>
        <Text style={s.cardSub}>Fresh pull every time, for anyone. Saved only in this list; it does not change any employee's own eligibility or KYC.</Text>
        <View style={s.grid}>
          <View style={{ flexGrow: 1, flexBasis: 160 }}><TextField label="First name (as on PAN)" value={cc.first_name} onChange={(v) => setCc({ ...cc, first_name: v })} /></View>
          <View style={{ flexGrow: 1, flexBasis: 160 }}><TextField label="Last name" value={cc.last_name} onChange={(v) => setCc({ ...cc, last_name: v })} /></View>
          <View style={{ flexGrow: 1, flexBasis: 160 }}><TextField label="Mobile" value={cc.mobile} onChange={(v) => setCc({ ...cc, mobile: digits(v) })} numeric /></View>
          <View style={{ flexGrow: 1, flexBasis: 160 }}><TextField label="PAN (optional)" value={cc.pan} onChange={(v) => setCc({ ...cc, pan: v.toUpperCase() })} /></View>
        </View>
        {cc.employee_id ? <Text style={s.note}>For employee {cc.employee_id}</Text> : null}
        <Pressable style={[s.save, ccBusy && { opacity: 0.6 }]} onPress={runCreditCheck} disabled={ccBusy}>
          {ccBusy ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Fetch credit score</Text>}
        </Pressable>
        {ccResult ? (
          <View style={[s.status, { marginTop: 12, backgroundColor: C.bg }]}>
            <Text style={s.name}>{ccResult.first_name} {ccResult.last_name} · {ccResult.pan}</Text>
            <Text style={s.tdText}>Credit score: {ccResult.credit_score ?? 'No score found'}</Text>
            <Text style={s.small}>
              Mapped rule ({ccResult.mapped?.min_credit_score}): {ccResult.mapped?.passes_score ? 'passes' : 'does not pass'} · Non-mapped rule ({ccResult.unmapped?.min_credit_score}): {ccResult.unmapped?.passes_score ? 'passes' : 'does not pass'}
            </Text>
            {ccResult.credit_report_link ? (
              <Text style={s.link} onPress={() => (Platform.OS === 'web' ? window.open(ccResult.credit_report_link, '_blank') : Linking.openURL(ccResult.credit_report_link))}>Open credit report</Text>
            ) : null}
          </View>
        ) : null}
        {ccHistory.length ? (
          <View style={{ marginTop: 12 }}>
            <Text style={s.label}>Recent checks by admin</Text>
            {ccHistory.slice(0, 10).map((h, i) => (
              <View key={`${h.id || 'check'}-${i}`} style={s.historyRow}>
                <Text style={[s.tdText, { flex: 1 }]} numberOfLines={1}>{h.first_name} {h.last_name} · {h.pan}</Text>
                <Text style={s.tdText}>{h.credit_score ?? '—'}</Text>
                <Text style={[s.small, { marginLeft: 8 }]}>{h.checked_at ? new Date(h.checked_at).toLocaleDateString('en-IN') : ''}</Text>
                {h.credit_report_link ? (
                  <Text style={[s.link, { marginLeft: 8 }]} onPress={() => (Platform.OS === 'web' ? window.open(h.credit_report_link, '_blank') : Linking.openURL(h.credit_report_link))}>Report</Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <Text style={s.title}>Eligibility rules</Text>
      <Text style={s.sub}>Only admin can change these. After KYC, employees must pass them (credit score + salary) before applying.</Text>

      <View style={s.grid}>
        <View style={[s.card, s.gridItem]}>
          <Text style={s.cardTitle}>Mapped employees</Text>
          <Text style={s.cardSub}>Linked to an employer</Text>
          <Input label="Minimum credit score" value={mapped.min_credit_score} onChange={(v) => setMapped({ ...mapped, min_credit_score: digits(v) })} />
          <Input label="Minimum monthly salary (Rs.)" value={mapped.min_monthly_salary} onChange={(v) => setMapped({ ...mapped, min_monthly_salary: digits(v) })} />
          <Input label="Max % of monthly salary" value={mappedLimits.max_salary_percentage} onChange={(v) => setMappedLimits({ ...mappedLimits, max_salary_percentage: digits(v) })} />
          <Input label="Maximum early salary amount (Rs.)" value={mappedLimits.max_early_salary_amount} onChange={(v) => setMappedLimits({ ...mappedLimits, max_early_salary_amount: digits(v) })} />
          <Input label="Minimum request (Rs.)" value={mappedLimits.min_early_salary_amount} onChange={(v) => setMappedLimits({ ...mappedLimits, min_early_salary_amount: digits(v) })} />
          <Input label="Requests per month" value={mappedLimits.max_withdrawals_per_month} onChange={(v) => setMappedLimits({ ...mappedLimits, max_withdrawals_per_month: digits(v) })} />
          <Text style={s.note}>
            An employee can take the lower of {mappedLimits.max_salary_percentage || 0}% of salary and {rupees(mappedLimits.max_early_salary_amount)}. If you set different limits for one employer in Settings, those apply to that employer.
          </Text>
        </View>

        <View style={[s.card, s.gridItem]}>
          <Text style={s.cardTitle}>Non-mapped employees</Text>
          <Text style={s.cardSub}>Signed up on their own</Text>
          <Input label="Minimum credit score" value={unmapped.min_credit_score} onChange={(v) => setUnmapped({ ...unmapped, min_credit_score: digits(v) })} />
          <Input label="Minimum monthly salary (Rs.)" value={unmapped.min_monthly_salary} onChange={(v) => setUnmapped({ ...unmapped, min_monthly_salary: digits(v) })} />
          <Input label="Maximum early salary (default limit, Rs.)" value={unmapped.default_limit || ''} onChange={(v) => setUnmapped({ ...unmapped, default_limit: digits(v) })} />
          <Text style={s.note}>You can still give one employee a different limit in the KYC tab. Minimum request and requests per month are the same as for mapped employees.</Text>
        </View>
      </View>

      <View style={[s.box, { marginTop: 12 }]}>
        <Input label="Eligibility (credit check) is valid for (days)" value={validDays} onChange={(v) => setValidDays(digits(v))} />
        <Text style={s.note}>After this many days (default 30) the employee has to check eligibility again before the next request. Only an identical repeat within 24 hours reuses the last score.</Text>
        <Input label="KYC is valid for (days)" value={kycDays} onChange={(v) => setKycDays(digits(v))} />
        <Text style={s.note}>After this many days (default 365) the employee has to redo PAN, Aadhaar and selfie. They can also re-verify from Profile any time.</Text>
      </View>

      <Pressable style={[s.save, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Save eligibility rules</Text>}
      </Pressable>

      <ResultsTable title={`Mapped employees (${results.mapped.length})`} rows={results.mapped} onCheck={fillFrom} />
      <ResultsTable title={`Non-mapped employees (${results.unmapped.length})`} rows={results.unmapped} onCheck={fillFrom} />
    </View>
  );
}

function Input({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput style={s.input} value={value} onChangeText={onChange} keyboardType="number-pad" />
    </View>
  );
}

function TextField({ label, value, onChange, numeric }: { label: string; value: string; onChange: (v: string) => void; numeric?: boolean }) {
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput style={s.input} value={value} onChangeText={onChange} keyboardType={numeric ? 'number-pad' : 'default'} autoCapitalize="characters" autoCorrect={false} />
    </View>
  );
}

function ResultsTable({ title, rows, onCheck }: { title: string; rows: any[]; onCheck: (row: any) => void }) {
  return (
    <View style={[s.box, { marginTop: 16 }]}>
      <Text style={s.cardTitle}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ flexGrow: 1 }}>
      <View style={{ minWidth: 720, flex: 1 }}>
      <View style={[s.tr, s.th]}>
        <Text style={[s.td, s.tdName, s.thText]}>Employee</Text>
        <Text style={[s.td, s.thText]}>Salary</Text>
        <Text style={[s.td, s.thText]}>Credit score</Text>
        <Text style={[s.td, s.thText]}>Result</Text>
        <Text style={[s.td, s.thText]}>Checked</Text>
        <Text style={[s.td, s.thText, { flex: 0.8 }]}>Admin</Text>
      </View>
      {rows.length === 0 ? <Text style={s.note}>No employees yet.</Text> : null}
      {rows.map((r, i) => {
        const st = r.state || {};
        const pill = !st.done
          ? { text: 'Not checked', color: C.dim, bg: C.bg }
          : st.passed
            ? { text: 'Passed', color: C.mint, bg: C.mintLight }
            : st.expired
              ? { text: 'Expired', color: C.gold, bg: C.goldLight }
              : { text: 'Not passed', color: C.red, bg: C.redLight };
        const salary = r.salary_on_record || r.check?.declared_salary;
        return (
          <View key={`${r.employee_id || 'row'}-${i}`} style={s.tr}>
            <View style={[s.td, s.tdName]}>
              <Text style={s.name} numberOfLines={1}>{r.name || r.email}</Text>
              <Text style={s.small} numberOfLines={1}>{r.employee_id}{r.employer_name ? ` · ${r.employer_name}` : ''}</Text>
            </View>
            <Text style={s.td}>{salary ? rupees(salary) : '—'}{!r.salary_on_record && r.check?.declared_salary ? ' (entered)' : ''}</Text>
            <View style={s.td}>
              <Text style={s.tdText}>{r.check?.credit_score ?? '—'}</Text>
              {r.credit_report_link ? (
                <Text style={s.link} onPress={() => (Platform.OS === 'web' ? window.open(r.credit_report_link, '_blank') : Linking.openURL(r.credit_report_link))}>Report</Text>
              ) : null}
            </View>
            <View style={s.td}>
              <View style={[s.pill, { backgroundColor: pill.bg }]}><Text style={[s.pillText, { color: pill.color }]}>{pill.text}</Text></View>
              {st.done && !st.passed && st.reason ? <Text style={s.small} numberOfLines={2}>{st.reason}</Text> : null}
            </View>
            <Text style={s.td}>{r.check?.checked_at ? new Date(r.check.checked_at).toLocaleDateString('en-IN') : '—'}</Text>
            <View style={[s.td, { flex: 0.8 }]}>
              <Text style={s.link} onPress={() => onCheck(r)}>Check now ↑</Text>
            </View>
          </View>
        );
      })}
      </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontFamily: FONT.headBold, fontSize: 20, fontWeight: 'normal', color: C.ink },
  sub: { fontFamily: FONT.regular, fontSize: 13, color: C.dim, marginTop: 4, marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  // flexBasis only for the two side-by-side rule cards; elsewhere it would fix the card's height and cause overlap
  gridItem: { flexGrow: 1, flexBasis: 280 },
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14 },
  // full-width boxes stacked down the page (no fixed height, so nothing overlaps)
  box: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14, alignSelf: 'stretch' },
  cardTitle: { fontFamily: FONT.extrabold, fontSize: 16, fontWeight: 'normal', color: C.ink },
  cardSub: { fontFamily: FONT.regular, fontSize: 12, color: C.dim, marginTop: 2 },
  label: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', color: C.dim, marginBottom: 4 },
  input: { fontFamily: FONT.regular, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15, color: C.ink, backgroundColor: C.bg },
  note: { fontFamily: FONT.regular, fontSize: 12, color: C.faint, marginTop: 10, lineHeight: 17 },
  save: { marginTop: 14, height: 46, borderRadius: 12, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 22 },
  saveText: { fontFamily: FONT.extrabold, color: '#fff', fontWeight: 'normal', fontSize: 14 },
  tr: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 8, gap: 8 },
  th: { marginTop: 10 },
  thText: { fontFamily: FONT.extrabold, fontSize: 11, fontWeight: 'normal', color: C.dim, textTransform: 'uppercase' },
  td: { fontFamily: FONT.regular, flex: 1, fontSize: 13, color: C.ink },
  tdText: { fontFamily: FONT.regular, fontSize: 13, color: C.ink },
  tdName: { flex: 2 },
  name: { fontFamily: FONT.bold, fontSize: 13, fontWeight: 'normal', color: C.ink },
  small: { fontFamily: FONT.regular, fontSize: 11, color: C.faint, marginTop: 2 },
  link: { fontFamily: FONT.bold, fontSize: 12, color: C.teal, fontWeight: 'normal', marginTop: 2, textDecorationLine: 'underline' },
  status: { borderRadius: 10, padding: 10, marginBottom: 12 },
  statusText: { fontFamily: FONT.bold, fontSize: 13, fontWeight: 'normal' },
  historyRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontFamily: FONT.extrabold, fontSize: 11, fontWeight: 'normal' },
});