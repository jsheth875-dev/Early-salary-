import React from 'react';
import LegalDoc, { LegalSection } from '../components/claude/LegalDoc';

const SECTIONS: LegalSection[] = [
    { n: '1', title: 'Acceptance of terms', text: 'By accessing and using the Employee Voucher application, you agree to be bound by these Terms and Conditions. If you do not agree with any part of these terms, you may not use the application.', bullets: [] },
    { n: '2', title: 'Early salary service', text: 'The Early Salary feature allows eligible employees to request an advance of up to 50% of their monthly salary. Eligibility requires a minimum of 1 year of service with the employer. A processing fee applies:', bullets: ['₹499 for advances up to ₹25,000', '₹999 for advances up to ₹1,00,000'], footer: 'The advance amount and fee will be deducted from your next month salary.' },
    { n: '3', title: 'User responsibilities', text: 'You are responsible for maintaining the confidentiality of your account credentials. You agree to notify us immediately of any unauthorized use of your account.', bullets: [] },
    { n: '4', title: 'Voucher usage', text: 'Vouchers provided through this application are subject to their individual terms and expiry dates. Unused voucher balances may not be converted to cash unless explicitly stated.', bullets: [] },
    { n: '5', title: 'Limitation of liability', text: 'We shall not be liable for any indirect, incidental, special, consequential, or punitive damages resulting from your use of the application or services.', bullets: [] },
    { n: '6', title: 'Modifications', text: 'We reserve the right to modify these terms at any time. Continued use of the application after changes constitutes acceptance of the modified terms.', bullets: [] },
    { n: '7', title: 'Contact', text: 'For any questions regarding these terms, please contact us at:', bullets: [], contact: 'support@employeevoucher.com' },
  ];

export default function TermsConditions() {
  return <LegalDoc title="Terms and conditions" heroTitle="The fine print, made friendly" updated="March 2025" sections={SECTIONS} />;
}
