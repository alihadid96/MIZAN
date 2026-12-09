/** Platform-agnostic helpers: randomness, ids, dates. */

type RandomSource = (n: number) => Uint8Array;
let randomSource: RandomSource | null = null;

/** Must be set at startup (expo-crypto in the app, node:crypto in tests). */
export function setRandomSource(fn: RandomSource): void {
  randomSource = fn;
}

export function randomBytes(n: number): Uint8Array {
  if (!randomSource) throw new Error('random_source_not_set');
  const b = randomSource(n);
  if (b.length !== n) throw new Error('random_source_bad_length');
  return b;
}

export function toHex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

export function fromHex(h: string): Uint8Array {
  if (!/^([0-9a-f]{2})*$/i.test(h)) throw new Error('bad_hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

/** RFC 4122 v4 UUID from the secure random source. */
export function uuid(): string {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = toHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Local calendar date as YYYY-MM-DD (financial dates are calendar dates, not instants). */
export function today(now: Date = new Date()): string {
  return fmtDate(now);
}

export function fmtDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDate(s: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error('invalid_date');
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (fmtDate(d) !== s) throw new Error('invalid_date');
  return d;
}

export function isValidDate(s: string): boolean {
  try {
    parseDate(s);
    return true;
  } catch {
    return false;
  }
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate();
}

/** Adds months keeping `anchorDay` (clamped to month length: Jan 31 -> Feb 28/29 -> Mar 31). */
export function addMonths(s: string, n: number, anchorDay?: number): string {
  const d = parseDate(s);
  const anchor = anchorDay ?? d.getDate();
  const total = d.getFullYear() * 12 + d.getMonth() + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  return fmtDate(new Date(y, m, Math.min(anchor, daysInMonth(y, m))));
}

export function diffDays(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
}

export function startOfMonth(s: string): string {
  return s.slice(0, 8) + '01';
}

export function endOfMonth(s: string): string {
  const d = parseDate(s);
  return fmtDate(new Date(d.getFullYear(), d.getMonth(), daysInMonth(d.getFullYear(), d.getMonth())));
}

/** Week starts on Saturday (common in Syria / the Arab world). */
export function startOfWeek(s: string, weekStartsOn = 6): string {
  const d = parseDate(s);
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  return addDays(s, -diff);
}

export function nowIso(): string {
  return new Date().toISOString();
}
