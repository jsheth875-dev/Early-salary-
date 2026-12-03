/**
 * HDFC Bank PIXEL credit card facts, copied from the Claude prototype's CFG.
 * Source: HDFC Bank official PIXEL page (checked 28 Nov 2026), cross-checked with Paisabazaar.
 * Product facts live here, never inside screens. Re-check against the issuer before release.
 * Model: referral. Advance Money is NOT the issuer; HDFC Bank decides every application.
 */
import type { Glyph, Tone } from '../components/claude/icons';

export const PIXEL = {
  issuer: 'HDFC Bank Limited',
  brand: 'HDFC Bank PIXEL Credit Card',
  verifiedOn: '28 Nov 2026',
  official: 'https://v.hdfc.bank.in/pixel-credit-card/index.html',
  partnership: 'No referral or sourcing agreement is connected yet. Applying happens on HDFC Bank’s own website.',
  conflicts: [
    'Dineout offer: the official page shows both "up to 10%" and "up to 20%" for PIXEL Go, and the offer is dated to 31 Dec 2025. Not shown as a benefit.',
    'Maximum age: the official page shows 60 in one place and 65 in another for self-employed. The stricter 60 is used.',
    'Some third-party sites list a Rs 500 joining fee for PIXEL Play. The official page says lifetime free. The official page is used.',
    'Whether the Rs 500 per month cashback cap applies per pack or in total is not stated clearly. Confirm in the issuer terms.',
  ],
  products: [
    {
      id: 'play' as const, name: 'PIXEL Play', tag: 'Brand packs and flat cashback', colors: ['#9333EA', '#00B97B', '#12091F'] as [string, string, string],
      networks: ['RuPay', 'Visa'],
      joining: 'Nil. Lifetime free.', annual: 'Nil. Lifetime free.', waiver: 'Not applicable, no joining or renewal fee',
      rewards: ['5% on any 2 chosen brand packs', '3% on 1 chosen e-commerce merchant (PayZapp, Amazon or Flipkart)', '5% on SmartBuy spends', '1% unlimited on all other spends'],
      limits: 'Pack and merchant cashback capped at Rs 500 per month (see terms). Packs and merchant can be changed once every three months.',
      upi: 'RuPay variant only: 1% on UPI spends, capped at 500 CashPoints per month.',
      redeem: 'Minimum 1,000 CashPoints to redeem, through PayZapp. CashPoints expire after 2 years.',
      elig: { minAge: 21, maxAge: 60, salaried: 25000, selfItr: 600000, note: 'Net monthly income above Rs 25,000 if salaried. ITR above Rs 6 lakh a year if self-employed.' },
      spendFit: 'Spending concentrated in the chosen brand packs or SmartBuy',
    },
    {
      id: 'go' as const, name: 'PIXEL Go', tag: 'Simple flat cashback', colors: ['#00A8CC', '#2F6BEA', '#07141C'] as [string, string, string],
      networks: ['RuPay', 'Visa'],
      joining: 'Rs 250 plus taxes. Waived on Rs 10,000 spend in first 90 days.', annual: 'Rs 250 plus taxes.', waiver: 'Waived on Rs 50,000 or more spend in the preceding 12 months',
      rewards: ['Unlimited 1% cashback on all spends', '5% on SmartBuy spends (listed in the official comparison table)'],
      limits: 'Fuel, rent, wallet and voucher loads, government payments and EMI transactions are excluded. See the exclusions list.',
      upi: 'RuPay variant only: 1% on UPI spends, capped at 500 CashPoints per month.',
      redeem: 'Minimum 500 CashPoints to redeem, through PayZapp. CashPoints expire after 2 years.',
      elig: { minAge: 21, maxAge: 60, salaried: 12000, selfItr: 600000, note: 'Net monthly income above Rs 12,000 if salaried. ITR above Rs 6 lakh a year if self-employed.' },
      spendFit: 'Everyday spends spread across many merchants',
    },
  ],
  common: {
    fuel: '1% fuel surcharge waiver, transactions Rs 400 to Rs 5,000, up to Rs 250 per statement cycle (official page, Go terms; check Play terms)',
    exclusions: 'CashPoints are not earned on fuel, rent, wallet, gift, prepaid or voucher loads, government payments, EMI transactions, cash advances and balance or fee payments. Insurance spends earn up to 2,000 CashPoints a day.',
    pip: 'Pay in Parts converts a balance or transactions to EMI. Gold and jewellery are excluded and CashPoints on converted transactions are reversed.',
    charges: 'Forex markup, finance charges and late fees apply. Read the issuer’s Most Important Terms and Conditions before applying.',
    indian: 'Indian nationals only.',
  },
  categories: [
    { id: 'shop', name: 'Shopping', glyph: 'bag', tone: 'pink', pts: '5% on Fashion or Electronics packs if chosen. 3% on one chosen e-commerce merchant.', lim: 'Subject to monthly caps and exclusions.' },
    { id: 'dine', name: 'Dining', glyph: 'cup', tone: 'gold', pts: '5% on the Dining and Entertainment pack (Zomato) if chosen.', lim: 'Only if the pack is chosen.' },
    { id: 'ent', name: 'Entertainment', glyph: 'film', tone: 'purple', pts: '5% on the Dining and Entertainment pack (BookMyShow) if chosen.', lim: 'Only if the pack is chosen.' },
    { id: 'online', name: 'Online payments', glyph: 'globe', tone: 'cyan', pts: '5% on SmartBuy. 3% on PayZapp, Amazon or Flipkart if chosen.', lim: 'Wallet loads and vouchers excluded.' },
    { id: 'travel', name: 'Travel', glyph: 'plane', tone: 'sapphire', pts: '5% on the Travel pack (MakeMyTrip, Uber) if chosen.', lim: 'Only if the pack is chosen. Lounge access is not confirmed by the issuer page and is not shown.' },
    { id: 'cash', name: 'Cashback', glyph: 'coin', tone: 'emerald', pts: '1% unlimited on other spends. Redeem through PayZapp.', lim: 'Minimum redemption and expiry apply.' },
    { id: 'upi', name: 'UPI payments', glyph: 'upi', tone: 'titanium', pts: '1% on UPI spends, RuPay variant only.', lim: 'Capped at 500 CashPoints a month.' },
  ] as { id: string; name: string; glyph: Glyph; tone: Tone; pts: string; lim: string }[],
  statuses: [
    ['initiated', 'Referral started'], ['submitted', 'Application submitted'], ['verification', 'Verification pending'],
    ['review', 'Under review'], ['info', 'More information needed'], ['approved', 'Approved'], ['declined', 'Declined'],
    ['dispatched', 'Card dispatched'], ['delivered', 'Card delivered'],
  ] as [string, string][],
  sources: [
    ['HDFC Bank PIXEL page (official, checked 28 Nov 2026)', 'https://v.hdfc.bank.in/pixel-credit-card/index.html'],
    ['Paisabazaar, secondary cross-check', 'https://www.paisabazaar.com/hdfc-bank/pixel-credit-cards/'],
  ] as [string, string][],
};

export type PixelProduct = (typeof PIXEL.products)[number];
export const pixelProduct = (id?: string): PixelProduct => PIXEL.products.find((p) => p.id === id) || PIXEL.products[0];

/** Indicative check against the PUBLISHED criteria only. HDFC Bank decides; this is never an approval. */
export function indicativeEligibility(p: PixelProduct, age: number, employment: 'salaried' | 'self', income: number): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!Number.isFinite(age) || age < p.elig.minAge || age > p.elig.maxAge) reasons.push(`Age must be between ${p.elig.minAge} and ${p.elig.maxAge}.`);
  if (employment === 'salaried' && !(income > p.elig.salaried)) reasons.push(`Net monthly income must be above Rs ${p.elig.salaried.toLocaleString('en-IN')}.`);
  if (employment === 'self' && !(income > p.elig.selfItr)) reasons.push(`Yearly ITR income must be above Rs ${p.elig.selfItr.toLocaleString('en-IN')}.`);
  return { ok: reasons.length === 0, reasons };
}
