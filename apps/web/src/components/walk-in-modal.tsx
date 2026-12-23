'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { QueueListItem, StaffQueueSnapshot } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { Modal, ErrorBanner } from './ui';
import { useToast } from './toast';

interface Props {
  open: boolean;
  onClose: () => void;
  queues: QueueListItem[];
  defaultQueueId?: string;
  onCreated?: (result: { token?: { tokenNumber?: string }; snapshot?: StaffQueueSnapshot }) => void;
}

export function WalkInModal({ open, onClose, queues, defaultQueueId, onCreated }: Props) {
  const qc = useQueryClient();
  const toast = useToast();
  const [queueId, setQueueId] = useState(defaultQueueId ?? queues[0]?.id ?? '');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [priority, setPriority] = useState(false);
  const [priorityReason, setPriorityReason] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const selectedQueue = queues.find((q) => q.id === (queueId || defaultQueueId));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const targetQueue = queueId || defaultQueueId || '';
      const body: Record<string, unknown> = {
        customerName: customerName.trim(),
        idempotencyKey: `walkin-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      };
      if (customerPhone.trim()) body.customerPhone = customerPhone.trim();
      if (customerEmail.trim()) body.customerEmail = customerEmail.trim();
      if (notes.trim()) body.notes = notes.trim();
      if (priority) {
        body.priority = true;
        body.priorityReason = priorityReason.trim() || 'Priority customer';
      }
      const res = await api<{ token?: { tokenNumber?: string }; snapshot?: StaffQueueSnapshot }>(`/queues/${targetQueue}/tokens`, { method: 'POST', body });
      toast.success(`Token ${res.token?.tokenNumber ?? ''} created for ${customerName.trim()}.`);
      await qc.invalidateQueries({ queryKey: ['queues'] });
      await qc.invalidateQueries({ queryKey: ['queue', targetQueue] });
      onCreated?.(res);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setPriority(false);
      setPriorityReason('');
      setNotes('');
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setErrors(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add walk-in customer" description="Create a token on behalf of a customer at the desk.">
      {error && <ErrorBanner message={error} />}
      <form id="walkin-form" onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="wi-queue">Queue</label>
          <select id="wi-queue" className="select" value={queueId || defaultQueueId || ''} onChange={(e) => setQueueId(e.target.value)} disabled={Boolean(defaultQueueId)}>
            {queues.map((q) => (
              <option key={q.id} value={q.id}>{q.serviceName} · {q.branchName} ({q.status})</option>
            ))}
          </select>
          {selectedQueue && selectedQueue.status !== 'OPEN' && <p className="mt-1 text-xs text-amber-600">This queue is {selectedQueue.status.toLowerCase()}. Reopen it before adding walk-ins.</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="wi-name">Customer name</label>
            <input id="wi-name" required minLength={2} className="input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Ramesh Kumar" />
            {errors.customerName && <p className="mt-1 text-xs text-rose-600">{errors.customerName}</p>}
          </div>
          <div>
            <label className="label" htmlFor="wi-phone">Phone (optional)</label>
            <input id="wi-phone" className="input" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="+91 98765 43210" />
            {errors.customerPhone && <p className="mt-1 text-xs text-rose-600">{errors.customerPhone}</p>}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="wi-email">Email (optional)</label>
          <input id="wi-email" type="email" className="input" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="ramesh@example.com" />
          {errors.customerEmail && <p className="mt-1 text-xs text-rose-600">{errors.customerEmail}</p>}
        </div>
        <div>
          <label className="label" htmlFor="wi-notes">Notes (optional)</label>
          <input id="wi-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Follow-up visit" />
        </div>
        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" checked={priority} onChange={(e) => setPriority(e.target.checked)} />
          <span><span className="font-semibold text-ink">Priority customer</span><span className="block text-xs text-slate-500">Priority tokens are called before regular waiting tokens.</span></span>
        </label>
        {priority && (
          <div>
            <label className="label" htmlFor="wi-reason">Priority reason</label>
            <input id="wi-reason" className="input" value={priorityReason} onChange={(e) => setPriorityReason(e.target.value)} placeholder="Senior citizen, emergency, staff..." />
          </div>
        )}
      </form>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" form="walkin-form" disabled={busy || !(queueId || defaultQueueId)} className="btn-primary">{busy ? 'Creating token...' : 'Create token'}</button>
      </div>
    </Modal>
  );
}
