export function formatTokenNumber(prefix: string, sequence: number, pad = 3): string {
  const safePrefix = (prefix || 'Q').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'Q';
  return `${safePrefix}${String(sequence).padStart(pad, '0')}`;
}

/**
 * Normalise a phone number. Indian 10-digit numbers (starting 6–9) are stored as
 * 10 digits; numbers with a country code are stored as `+<digits>`.
 */
export function normalizePhone(raw: string | null | undefined, defaultCountryCode = '91'): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = '+' + digits.slice(1).replace(/\D/g, '');
  else digits = digits.replace(/\D/g, '');
  const bare = digits.replace(/^\+/, '');
  if (bare.length === 10 && /^[6-9]/.test(bare)) return bare;
  if (bare.length === 12 && bare.startsWith(defaultCountryCode) && /^[6-9]/.test(bare.slice(2))) {
    return bare.slice(2);
  }
  if (bare.length === 11 && bare.startsWith('0') && /^[6-9]/.test(bare.slice(1))) {
    return bare.slice(1);
  }
  if (bare.length >= 8 && bare.length <= 15) return `+${bare}`;
  return null;
}

export function isValidPhone(raw: string | null | undefined): boolean {
  return normalizePhone(raw) !== null;
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  if (phone.length <= 4) return phone;
  return `${'•'.repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}`;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const visible = local.slice(0, 2);
  return `${visible}${'•'.repeat(Math.max(1, local.length - 2))}@${domain}`;
}

/** Format paise into a readable currency string, e.g. 49900 -> "₹499". */
export function formatMoney(paise: number, currency = 'INR'): string {
  const amount = paise / 100;
  const hasFraction = Math.round(amount * 100) % 100 !== 0;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(hasFraction ? 2 : 0)}`;
  }
}

export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return '—';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—';
  return formatMinutes(seconds / 60);
}

/** "09:30" -> "9:30 AM" */
export function formatClockTime(time: string): string {
  const [hStr, mStr] = time.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return time;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

// ---------------------------------------------------------------------------
// Time-zone aware date helpers (work in Node and the browser, no dependencies)
// ---------------------------------------------------------------------------

export function serviceDateString(date: Date, timeZone = 'Asia/Kolkata'): string {
  // en-CA gives YYYY-MM-DD
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Returns the service date as a UTC-midnight Date (matches Prisma @db.Date). */
export function serviceDateValue(date: Date, timeZone = 'Asia/Kolkata'): Date {
  return new Date(`${serviceDateString(date, timeZone)}T00:00:00.000Z`);
}

export function formatDateLong(value: Date | string, timeZone = 'Asia/Kolkata'): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function formatTimeShort(value: Date | string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  } catch {
    return d.toISOString().slice(11, 16);
  }
}

/** "2 min ago", "in 5 min", falls back to a clock time for older timestamps. */
export function formatRelative(value: Date | string | null | undefined, now: Date = new Date()): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  const diffMs = d.getTime() - now.getTime();
  const absSec = Math.abs(diffMs) / 1000;
  if (absSec < 45) return 'just now';
  const mins = Math.round(absSec / 60);
  if (mins < 60) return diffMs < 0 ? `${mins} min ago` : `in ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return diffMs < 0 ? `${hours} hr ago` : `in ${hours} hr`;
  const days = Math.round(hours / 24);
  return diffMs < 0 ? `${days} d ago` : `in ${days} d`;
}

export function minutesSince(value: Date | string | null | undefined, now: Date = new Date()): number {
  if (!value) return 0;
  const d = typeof value === 'string' ? new Date(value) : value;
  return Math.max(0, (now.getTime() - d.getTime()) / 60_000);
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

export function truncate(value: string, max = 48): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

/** Convert a "HH:mm" string on a service date (in a timezone) to a UTC Date. */
export function zonedDateTimeToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  // Compute the UTC offset for the target timezone at noon on that date, then adjust.
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offset = timeZoneOffsetMinutes(new Date(guess), timeZone);
  return new Date(guess - offset * 60_000);
}

export function timeZoneOffsetMinutes(date: Date, timeZone: string): number {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = dtf.formatToParts(date);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    return Math.round((asUtc - date.getTime()) / 60_000);
  } catch {
    return 0;
  }
}

export function dayOfWeekInTimeZone(date: Date, timeZone: string): number {
  try {
    const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date);
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday);
  } catch {
    return date.getUTCDay();
  }
}

export function toCsv(rows: Array<Record<string, unknown>>, columns: Array<{ key: string; label: string }>): string {
  const escape = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = columns.map((c) => escape(c.label)).join(',');
  const lines = rows.map((row) => columns.map((c) => escape(row[c.key])).join(','));
  return [header, ...lines].join('\r\n');
}

export function toDateInputValue(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
