/**
 * Decimal-safe money handling.
 *
 * All amounts are stored and computed as INTEGER minor units (e.g. cents).
 * Conversions between currencies use decimal.js with banker's rounding and
 * always require an explicit exchange rate.
 */
import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });

/** ISO-4217 minor-unit exponents for common currencies. Default is 2. */
const MINOR_UNITS: Record<string, number> = {
  SYP: 2, USD: 2, EUR: 2, GBP: 2, TRY: 2, AED: 2, SAR: 2, QAR: 2, EGP: 2,
  LBP: 2, JOD: 3, KWD: 3, BHD: 3, OMR: 3, IQD: 3, TND: 3, LYD: 3,
  JPY: 0, KRW: 0, CHF: 2, CAD: 2, AUD: 2, CNY: 2, RUB: 2, SEK: 2, NOK: 2, DKK: 2,
  XAU: 3, // gold, grams with 3 decimals
};

export const DEFAULT_CURRENCIES = ['SYP', 'USD', 'EUR'] as const;

export function isValidCurrency(code: string): boolean {
  return /^[A-Z]{3}$/.test(code);
}

export function minorUnits(currency: string): number {
  return MINOR_UNITS[currency] ?? 2;
}

export class MoneyError extends Error {}

/** Parses a user-entered decimal string ("1,234.50", "١٢٣٫٥") into minor units. */
export function parseAmount(input: string, currency: string): number {
  const normalized = normalizeDigits(input).replace(/[\s,_]/g, '').replace('٫', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) throw new MoneyError('invalid_amount');
  const d = new Decimal(normalized);
  const exp = minorUnits(currency);
  const scaled = d.mul(new Decimal(10).pow(exp));
  if (!scaled.isInteger()) throw new MoneyError('too_many_decimals');
  if (scaled.gt(Number.MAX_SAFE_INTEGER)) throw new MoneyError('amount_too_large');
  return scaled.toNumber();
}

/** Converts Arabic-Indic and Eastern Arabic-Indic digits to ASCII. */
export function normalizeDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

/** Minor units -> plain decimal string ("1234.50"). */
export function toDecimalString(minor: number, currency: string): string {
  assertInt(minor);
  return new Decimal(minor).div(new Decimal(10).pow(minorUnits(currency))).toFixed(minorUnits(currency));
}

/** Minor units -> localized display string with grouping. */
export function formatMoney(minor: number, currency: string, locale = 'en'): string {
  const exp = minorUnits(currency);
  const neg = minor < 0;
  const [intPart, frac] = toDecimalString(Math.abs(minor), currency).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let out = exp > 0 ? `${grouped}.${frac}` : grouped;
  if (locale.startsWith('ar')) out = out.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]).replace(/,/g, '٬').replace('.', '٫');
  return `${neg ? '-' : ''}${out} ${currency}`;
}

export function assertInt(n: number): void {
  if (!Number.isSafeInteger(n)) throw new MoneyError('amount_not_integer');
}

/** Sum of integer minor units with overflow protection. */
export function sum(values: number[]): number {
  let total = 0;
  for (const v of values) {
    assertInt(v);
    total += v;
    if (!Number.isSafeInteger(total)) throw new MoneyError('overflow');
  }
  return total;
}

/**
 * Converts minor units from one currency to another using an explicit rate,
 * where `rate` = units of `to` per 1 unit of `from` (decimal string).
 */
export function convert(minor: number, from: string, to: string, rate: string): number {
  assertInt(minor);
  if (from === to) return minor;
  const r = new Decimal(rate);
  if (!r.isFinite() || r.lte(0)) throw new MoneyError('invalid_rate');
  const major = new Decimal(minor).div(new Decimal(10).pow(minorUnits(from)));
  const out = major.mul(r).mul(new Decimal(10).pow(minorUnits(to)));
  return out.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toNumber();
}

/** Validates and normalizes an exchange-rate decimal string. */
export function normalizeRate(rate: string): string {
  const n = normalizeDigits(rate).replace(/[\s,]/g, '').replace('٫', '.');
  if (!/^\d+(\.\d+)?$/.test(n)) throw new MoneyError('invalid_rate');
  const d = new Decimal(n);
  if (d.lte(0)) throw new MoneyError('invalid_rate');
  return d.toString();
}

export function invertRate(rate: string): string {
  return new Decimal(1).div(new Decimal(rate)).toSignificantDigits(18).toString();
}

/** Rate implied by two amounts: `toMinor` (in `to`) per 1 unit of `from`. */
export function impliedRate(fromMinor: number, from: string, toMinor: number, to: string): string {
  const a = new Decimal(fromMinor).div(new Decimal(10).pow(minorUnits(from)));
  const b = new Decimal(toMinor).div(new Decimal(10).pow(minorUnits(to)));
  return b.div(a).toSignificantDigits(18).toString();
}

/** A set of totals keyed by currency — never silently merged. */
export type CurrencyTotals = Record<string, number>;

export function addTo(totals: CurrencyTotals, currency: string, minor: number): void {
  totals[currency] = sum([totals[currency] ?? 0, minor]);
}
