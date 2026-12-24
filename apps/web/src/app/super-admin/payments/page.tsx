'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import type { PaymentDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { PlatformPage } from '@/lib/platform';
import { EmptyState, ErrorBanner, PageHeader, Pagination, SkeletonRows, StatusPill } from '@/components/ui';

const STATUSES = ['CREATED', 'PAID', 'FAILED', 'REFUNDED'];

export default function SuperAdminPaymentsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');

  const params = new URLSearchParams({ page: String(page), pageSize: '20' });
  if (status) params.set('status', status);

  const query = useQuery({
    queryKey: ['sa-payments', page, status],
    queryFn: () => api<PlatformPage<PaymentDto>>(`/super-admin/payments?${params.toString()}`),
  });
  const data = query.data;

  return (
    <div>
      <PageHeader title="Payments" subtitle="All subscription payments processed through the platform." />

      <div className="mb-4 flex flex-wrap gap-1.5">
        <button onClick={() => { setStatus(''); setPage(1); }} className={`rounded-full px-3 py-1 text-xs font-semibold ${status === '' ? 'bg-brand-500 text-white' : 'bg-panel text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>All</button>
        {STATUSES.map((s) => (
          <button key={s} onClick={() => { setStatus(s); setPage(1); }} className={`rounded-full px-3 py-1 text-xs font-semibold ${status === s ? 'bg-brand-500 text-white' : 'bg-panel text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>{s}</button>
        ))}
      </div>

      {query.isError && <ErrorBanner message={errorMessage(query.error)} onRetry={() => query.refetch()} />}

      <div className="card overflow-hidden">
        {query.isLoading ? (
          <SkeletonRows rows={7} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<Receipt className="h-5 w-5" />} title="No payments found" description="Payments appear here after a checkout is created - including test-mode payments." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table !min-w-[900px]">
                <thead><tr><th>Date</th><th>Organization</th><th>Provider</th><th>Amount</th><th>Status</th><th>Method</th><th>Reference</th></tr></thead>
                <tbody>
                  {data.items.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(p.createdAt)}</td>
                      <td className="font-medium text-ink">{p.organizationName ?? '-'}</td>
                      <td className="text-xs font-semibold uppercase text-slate-600">{p.provider}</td>
                      <td className="font-semibold text-ink">{formatCurrency(p.amountInPaise, true)}</td>
                      <td><StatusPill status={p.status} /></td>
                      <td className="text-xs">{p.method ?? '-'}</td>
                      <td className="font-mono text-[11px] text-slate-500">{p.providerPaymentId ?? p.providerOrderId ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
