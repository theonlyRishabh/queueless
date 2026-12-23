export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatCurrency(paise: number, precise = false): string {
  const rupees = paise / 100;
  return precise ? inr2.format(rupees) : inr.format(rupees);
}

export function formatDateTime(value: string | Date | null | undefined, timeZone?: string): string {
  if (!value) return '-';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  });
}

export function formatTime(value: string | Date | null | undefined, timeZone?: string): string {
  if (!value) return '-';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', ...(timeZone ? { timeZone } : {}) });
}

export function formatDate(value: string | Date | null | undefined, timeZone?: string): string {
  if (!value) return '-';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(timeZone ? { timeZone } : {}) });
}

export function relativeTime(value: string | Date | null | undefined): string {
  if (!value) return '-';
  const d = typeof value === 'string' ? new Date(value) : value;
  const diff = Date.now() - d.getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return diff > 0 ? `${mins}m ago` : `in ${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return diff > 0 ? `${hours}h ago` : `in ${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 30) return diff > 0 ? `${days}d ago` : `in ${days}d`;
  return formatDate(d);
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}

export function minutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '-';
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

export function todayInputValue(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function pct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  return `${Math.round(value * 1000) / 10}%`;
}

export function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  return Promise.resolve(false);
}

export function saveTicketRef(ref: { publicId: string; key: string; tokenNumber?: string; serviceName?: string; organizationName?: string }): void {
  try {
    const list = listTicketRefs().filter((t) => t.publicId !== ref.publicId);
    list.unshift(ref);
    window.localStorage.setItem('ql_tickets', JSON.stringify(list.slice(0, 30)));
  } catch {
    // storage unavailable (private mode) - ticket still works through the URL key
  }
}

export function listTicketRefs(): Array<{ publicId: string; key: string; tokenNumber?: string; serviceName?: string; organizationName?: string }> {
  try {
    const raw = window.localStorage.getItem('ql_tickets');
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as Array<{ publicId: string; key: string }>) : [];
  } catch {
    return [];
  }
}

export function findTicketKey(publicId: string): string | null {
  return listTicketRefs().find((t) => t.publicId === publicId)?.key ?? null;
}

export function removeTicketRef(publicId: string): void {
  try {
    const list = listTicketRefs().filter((t) => t.publicId !== publicId);
    window.localStorage.setItem('ql_tickets', JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'OPEN':
    case 'ACTIVE':
    case 'COMPLETED':
    case 'PAID':
    case 'RESOLVED':
    case 'SENT':
      return 'badge-green';
    case 'WAITING':
    case 'INVITED':
    case 'PENDING':
    case 'TRIALING':
    case 'WAITING_CUSTOMER':
      return 'badge-amber';
    case 'CALLED':
    case 'SERVING':
    case 'IN_PROGRESS':
    case 'CHECKED_IN':
      return 'badge-sky';
    case 'PAUSED':
    case 'PAST_DUE':
    case 'SIMULATED':
      return 'badge-amber';
    case 'CLOSED':
    case 'CANCELLED':
    case 'SKIPPED':
    case 'NO_SHOW':
    case 'EXPIRED':
    case 'FAILED':
    case 'SUSPENDED':
    case 'URGENT':
      return 'badge-rose';
    default:
      return 'badge-slate';
  }
}
