/**
 * Pure EMI and SIP maths (V2). No UI, no network: easy to test and reuse.
 * Results are estimates; SIP returns are illustrative and never guaranteed.
 */

export type EmiResult = {
  emi: number;
  totalPayment: number;
  totalInterest: number;
  yearly: { year: number; principal: number; interest: number; balance: number }[];
};

/** Standard reducing-balance EMI: P·r·(1+r)^n / ((1+r)^n − 1), r = monthly rate. */
export function calculateEmi(principal: number, annualRatePct: number, months: number): EmiResult {
  const P = Math.max(0, principal);
  const n = Math.max(1, Math.round(months));
  const r = Math.max(0, annualRatePct) / 12 / 100;
  const emi = r === 0 ? P / n : (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const yearly: EmiResult['yearly'] = [];
  let balance = P;
  let yPrincipal = 0;
  let yInterest = 0;
  for (let m = 1; m <= n; m += 1) {
    const interest = balance * r;
    const principalPart = Math.min(balance, emi - interest);
    balance = Math.max(0, balance - principalPart);
    yPrincipal += principalPart;
    yInterest += interest;
    if (m % 12 === 0 || m === n) {
      yearly.push({ year: Math.ceil(m / 12), principal: yPrincipal, interest: yInterest, balance });
      yPrincipal = 0;
      yInterest = 0;
    }
  }
  const totalPayment = emi * n;
  return { emi, totalPayment, totalInterest: totalPayment - P, yearly };
}

export type SipResult = {
  invested: number;
  futureValue: number;
  gains: number;
  yearly: { year: number; invested: number; value: number }[];
};

/**
 * Monthly SIP, invested at the start of each month, compounded monthly at annual/12.
 * stepUpPct raises the monthly amount once a year (0 = flat SIP).
 */
export function calculateSip(monthly: number, annualReturnPct: number, years: number, stepUpPct = 0): SipResult {
  const i = Math.max(0, annualReturnPct) / 12 / 100;
  const months = Math.max(1, Math.round(years * 12));
  let amount = Math.max(0, monthly);
  let value = 0;
  let invested = 0;
  const yearly: SipResult['yearly'] = [];
  for (let m = 1; m <= months; m += 1) {
    value = (value + amount) * (1 + i);
    invested += amount;
    if (m % 12 === 0 || m === months) {
      yearly.push({ year: Math.ceil(m / 12), invested, value });
      amount *= 1 + Math.max(0, stepUpPct) / 100;
    }
  }
  return { invested, futureValue: value, gains: value - invested, yearly };
}
