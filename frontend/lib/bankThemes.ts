export type BankTheme = {
  key: string;
  name: string;
  background: string;
  gradient: [string, string, string];
  accent: string;
  text: string;
  muted: string;
  button: string;
  buttonText: string;
  border: string;
  pattern: 'wave' | 'diagonal' | 'grid' | 'dots' | 'rings';
  cardImage?: any;
};

const cardImages = {
  hdfc: require('../assets/images/card-designs/hdfc.png'),
  icici: require('../assets/images/card-designs/icici.png'),
  sbi: require('../assets/images/card-designs/sbi.png'),
  axis: require('../assets/images/card-designs/axis.png'),
  kotak: require('../assets/images/card-designs/kotak.png'),
  pnb: require('../assets/images/card-designs/pnb.png'),
  idfc: require('../assets/images/card-designs/idfc.png'),
  indusind: require('../assets/images/card-designs/indusind.png'),
  bob: require('../assets/images/card-designs/bank-of-baroda.png'),
  federal: require('../assets/images/card-designs/federal.png'),
  yes: require('../assets/images/card-designs/yes.png'),
  indian: require('../assets/images/card-designs/indian.png'),
  default: require('../assets/images/card-designs/default.png'),
};

const defaultTheme: BankTheme = {
  key: 'default',
  name: 'Credit Card',
  background: '#1e293b',
  gradient: ['#334155', '#1e293b', '#0f172a'],
  accent: '#38bdf8',
  text: '#f8fafc',
  muted: '#94a3b8',
  button: '#38bdf8',
  buttonText: '#0f172a',
  border: '#e5e7eb',
  pattern: 'wave',
  cardImage: cardImages.default,
};

const themes: Array<BankTheme & { matches: string[] }> = [
  { key: 'hdfc', name: 'HDFC Bank', background: '#092a7a', gradient: ['#063a9c', '#08245f', '#06143a'], accent: '#ef233c', text: '#ffffff', muted: '#bfdbfe', button: '#ef233c', buttonText: '#ffffff', border: '#1554c0', pattern: 'wave', cardImage: cardImages.hdfc, matches: ['hdfc'] },
  { key: 'icici', name: 'ICICI Bank', background: '#7f0909', gradient: ['#9b1010', '#7a0808', '#4a0606'], accent: '#f97316', text: '#fff7ed', muted: '#fed7aa', button: '#f97316', buttonText: '#431407', border: '#b91c1c', pattern: 'diagonal', cardImage: cardImages.icici, matches: ['icici'] },
  { key: 'sbi', name: 'SBI', background: '#64136f', gradient: ['#9f1b96', '#5b1677', '#2e0f54'], accent: '#00aeef', text: '#eff6ff', muted: '#ddd6fe', button: '#00aeef', buttonText: '#082f49', border: '#8b5cf6', pattern: 'rings', cardImage: cardImages.sbi, matches: ['sbi', 'state bank'] },
  { key: 'axis', name: 'Axis Bank', background: '#8d1742', gradient: ['#b5164b', '#84133c', '#4a0b23'], accent: '#ffffff', text: '#fff1f2', muted: '#fecdd3', button: '#ffffff', buttonText: '#7f123c', border: '#be185d', pattern: 'diagonal', cardImage: cardImages.axis, matches: ['axis'] },
  { key: 'kotak', name: 'Kotak Mahindra Bank', background: '#34106c', gradient: ['#4c1d95', '#2e1065', '#160532'], accent: '#f97316', text: '#eff6ff', muted: '#ddd6fe', button: '#f97316', buttonText: '#431407', border: '#6d28d9', pattern: 'dots', cardImage: cardImages.kotak, matches: ['kotak', 'kotak mahindra'] },
  { key: 'pnb', name: 'PNB', background: '#850707', gradient: ['#a20c0c', '#780707', '#3f0505'], accent: '#fbbf24', text: '#fff7ed', muted: '#fed7aa', button: '#fbbf24', buttonText: '#451a03', border: '#b91c1c', pattern: 'wave', cardImage: cardImages.pnb, matches: ['pnb', 'punjab national'] },
  { key: 'idfc', name: 'IDFC First Bank', background: '#072b79', gradient: ['#0b49b8', '#082b78', '#06153f'], accent: '#bfdbfe', text: '#f9fafb', muted: '#bfdbfe', button: '#bfdbfe', buttonText: '#082f49', border: '#2563eb', pattern: 'grid', cardImage: cardImages.idfc, matches: ['idfc'] },
  { key: 'indusind', name: 'IndusInd Bank', background: '#ea580c', gradient: ['#fb6d12', '#ea580c', '#b93806'], accent: '#fde68a', text: '#fffbeb', muted: '#fed7aa', button: '#fde68a', buttonText: '#451a03', border: '#f97316', pattern: 'wave', cardImage: cardImages.indusind, matches: ['indusind', 'indus ind'] },
  { key: 'bob', name: 'Bank of Baroda', background: '#08245f', gradient: ['#123b8f', '#08245f', '#041430'], accent: '#ffffff', text: '#eff6ff', muted: '#bfdbfe', button: '#ffffff', buttonText: '#082f49', border: '#1d4ed8', pattern: 'wave', cardImage: cardImages.bob, matches: ['bank of baroda', 'baroda', 'bob'] },
  { key: 'federal', name: 'Federal Bank', background: '#075423', gradient: ['#137d3a', '#075423', '#032914'], accent: '#86efac', text: '#f0fdf4', muted: '#bbf7d0', button: '#86efac', buttonText: '#052e16', border: '#16a34a', pattern: 'wave', cardImage: cardImages.federal, matches: ['federal'] },
  { key: 'yes', name: 'Yes Bank', background: '#0b45c6', gradient: ['#1167e8', '#0b45c6', '#05266f'], accent: '#dc2626', text: '#eff6ff', muted: '#bfdbfe', button: '#dc2626', buttonText: '#ffffff', border: '#2563eb', pattern: 'grid', cardImage: cardImages.yes, matches: ['yes bank', 'yes'] },
  { key: 'indian', name: 'Indian Bank', background: '#ea580c', gradient: ['#f97316', '#ea580c', '#c2410c'], accent: '#fff7ed', text: '#fff7ed', muted: '#fed7aa', button: '#fff7ed', buttonText: '#9a3412', border: '#f97316', pattern: 'rings', cardImage: cardImages.indian, matches: ['indian bank', 'indian'] },
  { key: 'au', name: 'AU Bank', background: '#0f2a5f', gradient: ['#0f4aa3', '#0f2a5f', '#061633'], accent: '#f97316', text: '#eff6ff', muted: '#bfdbfe', button: '#f97316', buttonText: '#431407', border: '#f97316', pattern: 'diagonal', matches: ['au bank', 'au small', 'aubank'] },
];

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export const getBankTheme = (bankName?: string): BankTheme => {
  const normalized = normalize(bankName || '');
  if (!normalized) return defaultTheme;
  return themes.find((theme) => theme.matches.some((match) => normalized.includes(normalize(match)))) || defaultTheme;
};

export const getDisplayBankName = (bankName?: string) => {
  const theme = getBankTheme(bankName);
  return theme.key === 'default' ? (bankName?.trim() || '') : theme.name;
};
