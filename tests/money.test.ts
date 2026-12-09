import { convert, formatMoney, impliedRate, MoneyError, normalizeRate, parseAmount, sum, toDecimalString } from '../src/core/money';

describe('money', () => {
  test('parses decimal strings into integer minor units without float error', () => {
    expect(parseAmount('0.1', 'USD') + parseAmount('0.2', 'USD')).toBe(30);
    expect(parseAmount('1,234.56', 'USD')).toBe(123456);
    expect(parseAmount('١٢٣٫٥', 'SYP')).toBe(12350);
    expect(parseAmount('5', 'JPY')).toBe(5);
    expect(parseAmount('1.234', 'KWD')).toBe(1234);
  });

  test('rejects invalid and over-precise amounts', () => {
    expect(() => parseAmount('1.234', 'USD')).toThrow(MoneyError);
    expect(() => parseAmount('-5', 'USD')).toThrow(MoneyError);
    expect(() => parseAmount('abc', 'USD')).toThrow(MoneyError);
    expect(() => parseAmount('1e5', 'USD')).toThrow(MoneyError);
  });

  test('formats with grouping and Arabic digits', () => {
    expect(formatMoney(123456789, 'SYP')).toBe('1,234,567.89 SYP');
    expect(formatMoney(-500, 'USD')).toBe('-5.00 USD');
    expect(formatMoney(150, 'USD', 'ar')).toBe('١٫٥٠ USD');
    expect(toDecimalString(5, 'USD')).toBe('0.05');
  });

  test('converts with explicit rate and banker rounding', () => {
    expect(convert(10000, 'USD', 'SYP', '13000')).toBe(130000000); // 100 USD -> 1,300,000.00 SYP
    expect(convert(1, 'USD', 'EUR', '0.5')).toBe(0); // 0.005 EUR -> half-even -> 0
    expect(convert(3, 'USD', 'EUR', '0.5')).toBe(2); // 0.015 -> 0.02
    expect(() => convert(100, 'USD', 'EUR', '0')).toThrow(MoneyError);
  });

  test('implied rate and normalization', () => {
    expect(impliedRate(10000, 'USD', 130000000, 'SYP')).toBe('13000');
    expect(normalizeRate('13,000.50')).toBe('13000.5');
    expect(() => normalizeRate('-1')).toThrow();
  });

  test('sum protects against overflow and non-integers', () => {
    expect(sum([1, 2, 3])).toBe(6);
    expect(() => sum([0.5])).toThrow(MoneyError);
    expect(() => sum([Number.MAX_SAFE_INTEGER, 1])).toThrow(MoneyError);
  });
});
