'use client';

import React, { useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';
import { dict, Lang } from '@/lib/i18n';

interface TrackResult {
  trackingNumber: string;
  serviceCode: string;
  status: string;
  district: string;
  tehsil: string;
  applicantMasked: string;
  submittedAt: string;
  slaDays: number;
}

interface VerifyResult {
  verified: boolean;
  trackingNumber: string;
  serviceCode: string;
  holderName: string;
  district: string;
  tehsil: string;
  issuedAt: string;
  issuingAuthority: string;
}

export default function PublicTracker({ lang }: { lang: Lang }) {
  const t = dict[lang];
  const [mode, setMode] = useState<'track' | 'verify'>('track');
  const [query, setQuery] = useState('UP-INC-2026-00000001');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [trackData, setTrackData] = useState<TrackResult | null>(null);
  const [verifyData, setVerifyData] = useState<VerifyResult | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    setTrackData(null);
    setVerifyData(null);

    try {
      if (mode === 'track') {
        const res = await apiFetch<TrackResult>(
          `/api/v1/applications/track/${encodeURIComponent(query.trim())}`,
          {},
          false
        );
        setTrackData(res);
      } else {
        const res = await apiFetch<VerifyResult>(
          `/api/v1/applications/verify/${encodeURIComponent(query.trim())}`,
          {},
          false
        );
        setVerifyData(res);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMsg(lang === 'hi' && apiErr.messageHi ? apiErr.messageHi : apiErr.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex gap-2 border-b border-slate-100 pb-3">
        <button
          type="button"
          onClick={() => {
            setMode('track');
            setErrorMsg(null);
            setVerifyData(null);
          }}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            mode === 'track' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {t.trackTab}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('verify');
            setErrorMsg(null);
            setTrackData(null);
          }}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            mode === 'verify' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {t.verifyTab}
        </button>
      </div>

      <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.trackPlaceholder}
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {loading ? '...' : mode === 'track' ? t.trackBtn : t.verifyBtn}
        </button>
      </form>

      {errorMsg && (
        <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{errorMsg}</p>
      )}

      {trackData && (
        <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono font-bold text-indigo-800">{trackData.trackingNumber}</span>
            <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 font-semibold uppercase text-white">
              {trackData.status}
            </span>
          </div>
          <p><strong>Service:</strong> {trackData.serviceCode} • <strong>Applicant:</strong> {trackData.applicantMasked}</p>
          <p><strong>District / Tehsil:</strong> {trackData.district} / {trackData.tehsil}</p>
          <p><strong>Janhit Guarantee SLA:</strong> {trackData.slaDays} working days</p>
        </div>
      )}

      {verifyData && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs space-y-1">
          <p className="font-bold text-emerald-800">✓ Authentic Digital Certificate Verified</p>
          <p><strong>Holder:</strong> {verifyData.holderName} • <strong>No:</strong> {verifyData.trackingNumber}</p>
          <p><strong>Location:</strong> {verifyData.district}, {verifyData.tehsil}</p>
          <p><strong>Authority:</strong> {verifyData.issuingAuthority}</p>
        </div>
      )}
    </div>
  );
}
