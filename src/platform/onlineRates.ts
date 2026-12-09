/**
 * THE ONLY NETWORK CODE IN MIZAN.
 *
 * Opt-in exchange-rate download. Disabled by default; runs only when the user
 * has enabled it in Settings AND taps "Update now". The request contains only
 * the base currency code in the URL — no financial data, identifiers or
 * device information. A privacy test enforces that no other file calls the
 * network.
 */
import Decimal from 'decimal.js';
import type { Db } from '../core/db/types';
import { getSettings, setRate } from '../core/engine';
import { today } from '../core/util';

const ENDPOINT = 'https://open.er-api.com/v6/latest/';

export async function updateRatesOnline(db: Db): Promise<number> {
  const s = await getSettings(db);
  if (!s.onlineRatesEnabled) throw new Error('online_rates_disabled');
  const base = s.baseCurrency;
  const res = await fetch(ENDPOINT + encodeURIComponent(base), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('networkError');
  const json = (await res.json()) as { result?: string; rates?: Record<string, number> };
  if (json.result !== 'success' || !json.rates) throw new Error('networkError');
  let n = 0;
  const d = today();
  for (const cur of s.currencies) {
    if (cur === base) continue;
    const r = json.rates[cur];
    if (typeof r !== 'number' || !(r > 0)) continue;
    // Stored as 1 <cur> = x <base>
    await setRate(db, cur, base, new Decimal(1).div(r).toSignificantDigits(12).toFixed(), d, 'online');
    n++;
  }
  return n;
}
