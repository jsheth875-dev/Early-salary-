import React, { useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAppTheme } from '../theme';

type FilingStatus = 'single' | 'married';

type RegimeType = 'old' | 'new';

interface TaxInputs {
  annualIncome: string;
  otherIncome: string;
  professionalTax: string;
  section80C: string;
  section80D: string;
  hraExemption: string;
  homeLoanInterest: string;
  npsDeduction: string;
  standardDeduction: string;
  filingStatus: FilingStatus;
}

interface TaxBreakdown {
  regime: RegimeType;
  taxableIncome: number;
  deductionTotal: number;
  exemptionLimit: number;
  taxBeforeCess: number;
  cess: number;
  totalTax: number;
  slabSummary: string[];
}

interface DetailedTaxResult {
  oldRegime: TaxBreakdown;
  newRegime: TaxBreakdown;
  recommendedRegime: RegimeType;
  summaryLines: string[];
}

const calculateTaxForRegime = (
  taxableIncome: number,
  exemptionLimit: number,
  regime: RegimeType,
): TaxBreakdown => {
  const taxableAfterExemption = Math.max(0, taxableIncome - exemptionLimit);
  let tax = 0;
  let previousLimit = 0;
  const slabs = [
    { limit: 300000, rate: 0 },
    { limit: 600000, rate: 0.05 },
    { limit: 900000, rate: 0.1 },
    { limit: 1200000, rate: 0.15 },
    { limit: 1500000, rate: 0.2 },
    { limit: Number.POSITIVE_INFINITY, rate: 0.3 },
  ];

  for (const slab of slabs) {
    const slabUpper = Math.min(slab.limit, taxableAfterExemption);
    if (slabUpper > previousLimit) {
      tax += (slabUpper - previousLimit) * slab.rate;
      previousLimit = slabUpper;
    }
    if (slabUpper >= taxableAfterExemption) break;
  }

  const cess = Math.round(tax * 0.04);
  const totalTax = tax + cess;

  return {
    regime,
    taxableIncome,
    deductionTotal: Math.max(0, taxableIncome - taxableAfterExemption - exemptionLimit),
    exemptionLimit,
    taxBeforeCess: tax,
    cess,
    totalTax,
    slabSummary: [
      `Taxable income: ₹${taxableIncome.toLocaleString('en-IN')}`,
      `Basic exemption: ₹${exemptionLimit.toLocaleString('en-IN')}`,
      `Tax before cess: ₹${tax.toLocaleString('en-IN')}`,
      `Health and education cess: ₹${cess.toLocaleString('en-IN')}`,
      `Estimated tax payable: ₹${totalTax.toLocaleString('en-IN')}`,
    ],
  };
};

const calculateTax = ({ annualIncome, otherIncome, professionalTax, section80C, section80D, hraExemption, homeLoanInterest, npsDeduction, standardDeduction, filingStatus }: TaxInputs): DetailedTaxResult => {
  const grossIncome = Number(annualIncome || 0) + Number(otherIncome || 0);
  const oldRegimeDeductions = Number(section80C || 0) + Number(section80D || 0) + Number(hraExemption || 0) + Number(homeLoanInterest || 0) + Number(npsDeduction || 0) + Number(professionalTax || 0);
  const newRegimeDeductions = Number(standardDeduction || 0) + Number(professionalTax || 0);
  const oldTaxableIncome = Math.max(0, grossIncome - oldRegimeDeductions);
  const newTaxableIncome = Math.max(0, grossIncome - newRegimeDeductions);

  const oldExemption = filingStatus === 'married' ? 500000 : 250000;
  const newExemption = filingStatus === 'married' ? 300000 : 300000;

  const oldRegime = calculateTaxForRegime(oldTaxableIncome, oldExemption, 'old');
  const newRegime = calculateTaxForRegime(newTaxableIncome, newExemption, 'new');
  const recommendedRegime = oldRegime.totalTax <= newRegime.totalTax ? 'old' : 'new';

  return {
    oldRegime,
    newRegime,
    recommendedRegime,
    summaryLines: [
      `Gross income: ₹${grossIncome.toLocaleString('en-IN')}`,
      `Old regime deductions: ₹${oldRegimeDeductions.toLocaleString('en-IN')}`,
      `New regime deductions: ₹${newRegimeDeductions.toLocaleString('en-IN')}`,
      `Old regime taxable income: ₹${oldRegime.taxableIncome.toLocaleString('en-IN')}`,
      `New regime taxable income: ₹${newRegime.taxableIncome.toLocaleString('en-IN')}`,
      `Recommended regime: ${recommendedRegime === 'old' ? 'Old regime' : 'New regime'}`,
    ],
  };
};

export default function TaxCalculatorPage() {
  const { colors } = useAppTheme();
  const [annualIncome, setAnnualIncome] = useState('1200000');
  const [otherIncome, setOtherIncome] = useState('0');
  const [professionalTax, setProfessionalTax] = useState('0');
  const [section80C, setSection80C] = useState('150000');
  const [section80D, setSection80D] = useState('25000');
  const [hraExemption, setHraExemption] = useState('60000');
  const [homeLoanInterest, setHomeLoanInterest] = useState('50000');
  const [npsDeduction, setNpsDeduction] = useState('50000');
  const [standardDeduction, setStandardDeduction] = useState('50000');
  const [filingStatus, setFilingStatus] = useState<FilingStatus>('single');
  const [result, setResult] = useState<DetailedTaxResult | null>(null);

  const breakdown = useMemo(() => calculateTax({
    annualIncome,
    otherIncome,
    professionalTax,
    section80C,
    section80D,
    hraExemption,
    homeLoanInterest,
    npsDeduction,
    standardDeduction,
    filingStatus,
  }), [annualIncome, otherIncome, professionalTax, section80C, section80D, hraExemption, homeLoanInterest, npsDeduction, standardDeduction, filingStatus]);

  const handleCalculate = () => {
    setResult(breakdown);
    Alert.alert('Tax estimate ready', 'Your old and new regime comparison is now available.');
  };

  const handleDownload = () => {
    if (!result) {
      Alert.alert('Calculate first', 'Please calculate your tax estimate before downloading the report.');
      return;
    }

    const reportLines = [
      'Tax Report',
      '-----------',
      `Annual income: ₹${Number(annualIncome || 0).toLocaleString('en-IN')}`,
      `Other income: ₹${Number(otherIncome || 0).toLocaleString('en-IN')}`,
      `Filing status: ${filingStatus === 'married' ? 'Married' : 'Single'}`,
      '',
      'Old regime',
      ...result.oldRegime.slabSummary,
      '',
      'New regime',
      ...result.newRegime.slabSummary,
      '',
      ...result.summaryLines,
    ];

    const reportText = reportLines.join('\n');

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      const printWindow = window.open('', '_blank');
      if (printWindow) {
        printWindow.document.write(`<!DOCTYPE html><html><head><title>Tax Report</title><style>body{font-family:Arial,sans-serif;padding:24px;}h1{font-size:22px;font-weight:400;margin-bottom:12px;}pre{white-space:pre-wrap;font-size:15px;font-weight:400;line-height:1.6;}</style></head><body><h1>Tax Report</h1><pre>${reportText}</pre></body></html>`);
        printWindow.document.close();
        printWindow.focus();
        printWindow.print();
        Alert.alert('Download ready', 'Your PDF preview is ready. Use the browser print option to save it as PDF.');
        return;
      }
    }

    Alert.alert('Report ready', 'The detailed report is ready for PDF export on supported devices.');
  };

  return (
    <MobileSafeScreen style={[styles.container, { backgroundColor: colors.background }]}> 
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}> 
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Tax Calculator</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}> 
        <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
          <View style={styles.heroIcon}>
            <MaterialCommunityIcons name="calculator-variant" size={28} color="#fff" />
          </View>
          <Text style={[styles.heroTitle, { color: colors.text }]}>Detailed old and new regime comparison</Text>
          <Text style={[styles.heroText, { color: colors.textSecondary }]}>Add your major deductions and compare the old regime with the new regime before downloading a detailed report.</Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Income details</Text>
          <Text style={[styles.label, { color: colors.text }]}>Annual income</Text>
          <TextInput value={annualIncome} onChangeText={setAnnualIncome} keyboardType="numeric" placeholder="Enter annual income" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />

          <Text style={[styles.label, { color: colors.text }]}>Other income</Text>
          <TextInput value={otherIncome} onChangeText={setOtherIncome} keyboardType="numeric" placeholder="Enter other income" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />

          <Text style={[styles.label, { color: colors.text }]}>Professional tax</Text>
          <TextInput value={professionalTax} onChangeText={setProfessionalTax} keyboardType="numeric" placeholder="Enter professional tax" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />

          <Text style={[styles.label, { color: colors.text }]}>Filing status</Text>
          <View style={styles.toggleRow}>
            {(['single', 'married'] as FilingStatus[]).map(option => {
              const active = filingStatus === option;
              return (
                <TouchableOpacity key={option} onPress={() => setFilingStatus(option)} style={[styles.toggleOption, active && { backgroundColor: colors.primary }]}> 
                  <Text style={[styles.toggleText, active && { color: '#fff' }]}>{option === 'single' ? 'Single' : 'Married'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Old regime deductions</Text>
          <Text style={[styles.label, { color: colors.text }]}>Section 80C</Text>
          <TextInput value={section80C} onChangeText={setSection80C} keyboardType="numeric" placeholder="80C deduction" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />

          <Text style={[styles.label, { color: colors.text }]}>Section 80D</Text>
          <TextInput value={section80D} onChangeText={setSection80D} keyboardType="numeric" placeholder="80D deduction" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />

          <Text style={[styles.label, { color: colors.text }]}>HRA exemption</Text>
          <TextInput value={hraExemption} onChangeText={setHraExemption} keyboardType="numeric" placeholder="HRA exemption" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />

          <Text style={[styles.label, { color: colors.text }]}>Home loan interest</Text>
          <TextInput value={homeLoanInterest} onChangeText={setHomeLoanInterest} keyboardType="numeric" placeholder="Home loan interest" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />

          <Text style={[styles.label, { color: colors.text }]}>NPS deduction</Text>
          <TextInput value={npsDeduction} onChangeText={setNpsDeduction} keyboardType="numeric" placeholder="NPS deduction" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
          <Text style={[styles.sectionTitle, { color: colors.text }]}>New regime details</Text>
          <Text style={[styles.label, { color: colors.text }]}>Standard deduction</Text>
          <TextInput value={standardDeduction} onChangeText={setStandardDeduction} keyboardType="numeric" placeholder="Standard deduction" style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]} />
        </View>

        <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: colors.primary }]} onPress={handleCalculate}>
          <Text style={styles.primaryBtnText}>Calculate now</Text>
        </TouchableOpacity>

        {result && (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Comparison summary</Text>
            {result.summaryLines.map(item => (
              <View key={item} style={styles.summaryRow}>
                <Text style={[styles.summaryText, { color: colors.text }]}>{item}</Text>
              </View>
            ))}

            <View style={styles.compareBox}>
              <Text style={[styles.compareTitle, { color: colors.text }]}>Old regime</Text>
              {result.oldRegime.slabSummary.map(item => (
                <Text key={item} style={[styles.compareText, { color: colors.textSecondary }]}>{item}</Text>
              ))}
            </View>

            <View style={styles.compareBox}>
              <Text style={[styles.compareTitle, { color: colors.text }]}>New regime</Text>
              {result.newRegime.slabSummary.map(item => (
                <Text key={item} style={[styles.compareText, { color: colors.textSecondary }]}>{item}</Text>
              ))}
            </View>

            <TouchableOpacity style={[styles.secondaryBtn, { borderColor: colors.primary }]} onPress={handleDownload}>
              <MaterialCommunityIcons name="download" size={18} color={colors.primary} />
              <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>Download detailed tax report</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
  backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '400' },
  content: { flex: 1, padding: 16 },
  hero: { borderRadius: 18, padding: 18, borderWidth: 1, marginBottom: 16 },
  heroIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#2563eb', justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  heroTitle: { fontSize: 18, fontWeight: '400', marginBottom: 6 },
  heroText: { fontSize: 13, lineHeight: 20 },
  card: { borderRadius: 18, padding: 16, borderWidth: 1, marginBottom: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '400', marginBottom: 12 },
  label: { fontSize: 13, fontWeight: '400', marginBottom: 6, marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  toggleRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  toggleOption: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: '#cbd5e1' },
  toggleText: { fontSize: 13, fontWeight: '400', color: '#334155' },
  primaryBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center', marginTop: 8, marginBottom: 8 },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '400' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 12, borderWidth: 1, marginTop: 12 },
  secondaryBtnText: { fontSize: 14, fontWeight: '400' },
  summaryRow: { paddingVertical: 6 },
  summaryText: { fontSize: 14, lineHeight: 20 },
  compareBox: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 12, marginTop: 12 },
  compareTitle: { fontSize: 14, fontWeight: '400', marginBottom: 8 },
  compareText: { fontSize: 13, lineHeight: 20, marginBottom: 4 },
});

