import type { Db } from '../db/types';
import { convert, invertRate, isValidCurrency, normalizeRate, type CurrencyTotals } from '../money';
import { isValidDate, nowIso, uuid } from '../util';
import { audit, fail } from './base';

export interface ExchangeRate {
  id: string;
  base: string;
  quote: string;
  /** Units of `quote` per 1 unit of `base`. */
  rate: string;
  date: string;
  source: 'manual' | 'online';
  created_at: string;
}

export async function setRate(
  db: Db,
  base: string,
  quote: string,
  rate: string,
  date: string,
  source: 'manual' | 'online' = 'manual',
): Promise<ExchangeRate> {
  if (!isValidCurrency(base) || !isValidCurrency(quote) || base === quote) fail('invalid_currency_pair');
  if (!isValidDate(date)) fail('invalid_date');
  const r = normalizeRate(rate);
  return db.transaction(async () => {
    const before = await db.first<ExchangeRate>('SELECT * FROM exchange_rates WHERE base=? AND quote=? AND date=?', [base, quote, date]);
    if (before) {
      await db.run('UPDATE exchange_rates SET rate=?, source=? WHERE id=?', [r, source, before.id]);
    } else {
      await db.run('INSERT INTO exchange_rates (id,base,quote,rate,date,source,created_at) VALUES (?,?,?,?,?,?,?)', [
        uuid(), base, quote, r, date, source, nowIso(),
      ]);
    }
    const after = (await db.first<ExchangeRate>('SELECT * FROM exchange_rates WHERE base=? AND quote=? AND date=?', [base, quote, date]))!;
    await audit(db, before ? 'update' : 'create', 'exchange_rate', after.id, before, after);
    return after;
  });
}

export async function deleteRate(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await db.first<ExchangeRate>('SELECT * FROM exchange_rates WHERE id=?', [id]);
    if (!before) fail('rate_not_found');
    await db.run('DELETE FROM exchange_rates WHERE id=?', [id]);
    await audit(db, 'delete', 'exchange_rate', id, before, null);
  });
}

export function listRates(db: Db): Promise<ExchangeRate[]> {
  return db.all<ExchangeRate>('SELECT * FROM exchange_rates ORDER BY date DESC, base, quote');
}

/**
 * Finds the explicit rate from -> to valid on `date` (latest on or before it).
 * Uses a direct pair or its inverse only — never guesses or chains through a
 * third currency, so every conversion is traceable to a rate the user entered.
 */
export async function getRate(db: Db, from: string, to: string, date: string): Promise<string | null> {
  if (from === to) return '1';
  const direct = await db.first<{ rate: string; date: string }>(
    'SELECT rate, date FROM exchange_rates WHERE base=? AND quote=? AND date<=? ORDER BY date DESC LIMIT 1',
    [from, to, date],
  );
  const inverse = await db.first<{ rate: string; date: string }>(
    'SELECT rate, date FROM exchange_rates WHERE base=? AND quote=? AND date<=? ORDER BY date DESC LIMIT 1',
    [to, from, date],
  );
  if (direct && (!inverse || direct.date >= inverse.date)) return direct.rate;
  if (inverse) return invertRate(inverse.rate);
  return null;
}

export interface ConvertedTotal {
  currency: string;
  /** Sum of all amounts that could be converted. */
  total: number;
  /** Currencies with no explicit rate; their amounts are NOT included in `total`. */
  missing: CurrencyTotals;
  complete: boolean;
}

/** Converts per-currency totals into one currency; reports any currency lacking a rate. */
export async function convertTotals(db: Db, totals: CurrencyTotals, to: string, date: string): Promise<ConvertedTotal> {
  let total = 0;
  const missing: CurrencyTotals = {};
  for (const [cur, minor] of Object.entries(totals)) {
    if (minor === 0) continue;
    const rate = await getRate(db, cur, to, date);
    if (rate == null) {
      missing[cur] = minor;
      continue;
    }
    total += convert(minor, cur, to, rate);
  }
  return { currency: to, total, missing, complete: Object.keys(missing).length === 0 };
}
