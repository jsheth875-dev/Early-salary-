import React from 'react';
import LegalDoc, { LegalSection } from '../components/claude/LegalDoc';

const SECTIONS: LegalSection[] = [
    { n: '1', title: 'Information we collect', text: 'We collect information you provide directly to us, including:', bullets: ['Personal information (name, email, phone number)', 'Employment details (employer, salary, joining date)', 'Bank account information for disbursements', 'Transaction history within the app'] },
    { n: '2', title: 'How we use your information', text: 'We use the collected information to:', bullets: ['Process early salary requests and disbursements', 'Manage your vouchers and benefits', 'Send transaction alerts and notifications', 'Improve our services and user experience', 'Comply with legal obligations'] },
    { n: '3', title: 'Data security', text: 'We implement industry-standard security measures to protect your personal information. Your data is encrypted in transit and at rest. We regularly audit our security practices to ensure your information remains protected.', bullets: [] },
    { n: '4', title: 'Information sharing', text: 'We do not sell your personal information. We may share your information with:', bullets: ['Your employer (for salary advance verification)', 'Banking partners (for fund transfers)', 'Service providers who assist our operations', 'Legal authorities when required by law'] },
    { n: '5', title: 'Your rights', text: 'You have the right to:', bullets: ['Access your personal data', 'Request correction of inaccurate data', 'Request deletion of your data', 'Opt-out of marketing communications'] },
    { n: '6', title: 'Contact us', text: 'For privacy-related inquiries, please contact our Data Protection Officer:', bullets: [], contact: 'privacy@employeevoucher.com' },
  ];

export default function PrivacyPolicy() {
  return <LegalDoc title="Privacy policy" heroTitle="We keep your data safe" updated="March 2025" sections={SECTIONS} />;
}
