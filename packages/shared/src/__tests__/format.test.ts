import { describe, expect, it } from 'vitest';
import {
  formatMoney,
  formatMinutes,
  formatTokenNumber,
  maskPhone,
  normalizePhone,
  renderTemplate,
  serviceDateString,
  serviceDateValue,
  slugify,
  toCsv,
  zonedDateTimeToUtc,
} from '../index';

describe('token formatting', () => {
  it('zero-pads sequence numbers with prefix', () => {
    expect(formatTokenNumber('Q', 1)).toBe('Q001');
    expect(formatTokenNumber('d', 12)).toBe('D012');
    expect(formatTokenNumber('Q', 1234)).toBe('Q1234');
    expect(formatTokenNumber('', 5)).toBe('Q005');
  });
});

describe('phone normalisation', () => {
  it('accepts Indian mobile numbers in common formats', () => {
    expect(normalizePhone('9876543210')).toBe('9876543210');
    expect(normalizePhone('+91 98765 43210')).toBe('9876543210');
    expect(normalizePhone('919876543210')).toBe('9876543210');
    expect(normalizePhone('09876543210')).toBe('9876543210');
  });
  it('keeps international numbers in E.164 form', () => {
    expect(normalizePhone('+1 415 555 2671')).toBe('+14155552671');
  });
  it('rejects junk', () => {
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone('abcdefghij')).toBeNull();
  });
  it('masks phones for display', () => {
    expect(maskPhone('9876543210')).toBe('••••••3210');
  });
});

describe('formatting helpers', () => {
  it('formats paise as INR', () => {
    expect(formatMoney(49900)).toBe('₹499');
    expect(formatMoney(149900)).toBe('₹1,499');
    expect(formatMoney(0)).toBe('₹0');
    expect(formatMoney(123456, 'USD')).toBe('$1,234.56');
  });
  it('formats minute durations', () => {
    expect(formatMinutes(25)).toBe('25 min');
    expect(formatMinutes(60)).toBe('1 hr');
    expect(formatMinutes(95)).toBe('1 hr 35 min');
    expect(formatMinutes(null)).toBe('—');
  });
  it('slugs strings', () => {
    expect(slugify('City Care Clinic!!')).toBe('city-care-clinic');
  });
  it('escapes CSV values', () => {
    const csv = toCsv([{ a: 'hello, world', b: 'quote "x"' }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
    expect(csv).toBe('A,B\r\n"hello, world","quote ""x"""');
  });
});

describe('timezone-aware dates', () => {
  it('computes the Indian service date across the UTC boundary', () => {
    // 2026-01-01T20:00:00Z is 2026-01-02 01:30 IST
    const d = new Date('2026-01-01T20:00:00.000Z');
    expect(serviceDateString(d, 'Asia/Kolkata')).toBe('2026-01-02');
    expect(serviceDateValue(d, 'Asia/Kolkata').toISOString()).toBe('2026-01-02T00:00:00.000Z');
  });
  it('converts a local wall-clock time to UTC', () => {
    const utc = zonedDateTimeToUtc('2026-01-02', '09:00', 'Asia/Kolkata');
    expect(utc.toISOString()).toBe('2026-01-02T03:30:00.000Z');
  });
});

describe('template rendering', () => {
  it('replaces variables and leaves unknown ones empty', () => {
    expect(renderTemplate('Hi {{customerName}}, token {{tokenNumber}}{{missing}}', { customerName: 'Asha', tokenNumber: 'Q012' })).toBe('Hi Asha, token Q012');
  });
});
