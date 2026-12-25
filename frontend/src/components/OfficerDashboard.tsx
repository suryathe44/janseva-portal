'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';

interface QueueItem {
  id: string;
  trackingNumber: string | null;
  serviceCode: string;
  status: string;
  formData: Record<string, unknown>;
  updatedAt: string;
}

interface AnalyticsSummary {
  total: number;
  submitted: number;
  underReview: number;
  documentsRequired: number;
  approved: number;
  rejected: number;
}

export default function OfficerDashboard({ role, departmentCode }: { role: string; departmentCode?: string | null }) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(() => {
    apiFetch<{ queue: QueueItem[] }>('/api/v1/officers/queue')
      .then((res) => setQueue(res.queue))
      .catch(() => {});
    apiFetch<{ summary: AnalyticsSummary }>('/api/v1/officers/analytics')
      .then((res) => setAnalytics(res.summary))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleReview(id: string, toStatus: string) {
    setBusyId(id);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/v1/officers/applications/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ toStatus, reason: reason || undefined }),
      });
      setReason('');
      loadData();
    } catch (err) {
      setErrorMsg((err as ApiError).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
        <h2 className="text-base font-bold text-indigo-900">
          Department Officer & Verifier Portal ({role.toUpperCase()} • {departmentCode ?? 'ALL'})
        </h2>
        {analytics && (
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-6">
            <div className="rounded-lg bg-white p-2"><strong>{analytics.total}</strong><div>Total</div></div>
            <div className="rounded-lg bg-white p-2"><strong>{analytics.submitted}</strong><div>Submitted</div></div>
            <div className="rounded-lg bg-white p-2"><strong>{analytics.underReview}</strong><div>Reviewing</div></div>
            <div className="rounded-lg bg-white p-2"><strong>{analytics.documentsRequired}</strong><div>Docs Req</div></div>
            <div className="rounded-lg bg-white p-2 text-emerald-700"><strong>{analytics.approved}</strong><div>Approved</div></div>
            <div className="rounded-lg bg-white p-2 text-red-700"><strong>{analytics.rejected}</strong><div>Rejected</div></div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{errorMsg}</div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Assigned Application Queue</h3>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Remarks / Reason (required for Reject or Docs Req)"
            className="w-full max-w-sm rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
        </div>

        {queue.length === 0 ? (
          <p className="text-xs text-slate-500">No applications in your department queue.</p>
        ) : (
          <div className="space-y-2">
            {queue.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
              >
                <div>
                  <p className="font-mono font-bold text-indigo-700">{item.trackingNumber ?? item.id}</p>
                  <p className="text-slate-600">
                    {item.serviceCode} • Status: <strong>{item.status}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {item.status === 'SUBMITTED' && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleReview(item.id, 'UNDER_REVIEW')}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white"
                    >
                      Start Review
                    </button>
                  )}
                  {(item.status === 'UNDER_REVIEW' || item.status === 'DOCUMENTS_REQUIRED') && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleReview(item.id, 'APPROVED')}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleReview(item.id, 'DOCUMENTS_REQUIRED')}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Request Docs
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleReview(item.id, 'REJECTED')}
                        className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
