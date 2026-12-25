'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, newIdempotencyKey } from '@/lib/api';
import { dict, Lang } from '@/lib/i18n';

export type CertServiceCode = 'INCOME_CERT' | 'CASTE_CERT' | 'DOMICILE_CERT';

interface CertFormState {
  applicantName: string;
  fatherOrHusbandName: string;
  district: string;
  tehsil: string;
  address: string;
  annualIncome: string;
  casteCategory: string;
  yearsInUp: string;
  selfDeclaration: boolean;
}

const INITIAL_CERT: CertFormState = {
  applicantName: '',
  fatherOrHusbandName: '',
  district: 'Lucknow',
  tehsil: '',
  address: '',
  annualIncome: '',
  casteCategory: 'OBC',
  yearsInUp: '10',
  selfDeclaration: true,
};

export default function CertificateForm({
  lang,
  userId,
  serviceCode,
  onSubmitted,
}: {
  lang: Lang;
  userId: string;
  serviceCode: CertServiceCode;
  onSubmitted: () => void;
}) {
  const t = dict[lang];
  const [form, setForm] = useState<CertFormState>(INITIAL_CERT);
  const [syncState, setSyncState] = useState<'idle' | 'saving' | 'local' | 'cloud'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<{ trackingNumber: string; submittedAt: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const submitKeyRef = useRef<string>(newIdempotencyKey());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftVersionRef = useRef<number>(0);

  const localKey = `janseva_cert_${serviceCode}_${userId}`;

  useEffect(() => {
    const raw = localStorage.getItem(localKey);
    if (raw) {
      try {
        setForm({ ...INITIAL_CERT, ...JSON.parse(raw) });
        setSyncState('local');
      } catch {
        // ignore
      }
    }
    apiFetch<{ draft: { draftVersion: number; formData: CertFormState } | null }>(
      `/api/v1/applications/draft?serviceCode=${serviceCode}`
    )
      .then((res) => {
        if (res.draft?.formData) {
          draftVersionRef.current = res.draft.draftVersion ?? 0;
          setForm((p) => ({ ...p, ...res.draft!.formData }));
          setSyncState('cloud');
        }
      })
      .catch(() => {});
  }, [localKey, serviceCode]);

  useEffect(() => {
    if (receipt) return;
    localStorage.setItem(localKey, JSON.stringify(form));
    setSyncState('saving');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      apiFetch<{ draft: { draftVersion: number } }>('/api/v1/applications/draft', {
        method: 'PUT',
        body: JSON.stringify({
          serviceCode,
          currentStep: 1,
          expectedVersion: draftVersionRef.current,
          formData: form,
        }),
      })
        .then((res) => {
          draftVersionRef.current = res.draft.draftVersion;
          setSyncState('cloud');
        })
        .catch(() => setSyncState('local'));
    }, 700);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [form, localKey, receipt, serviceCode]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ trackingNumber: string; submittedAt: string }>(
        '/api/v1/applications/submit',
        {
          method: 'POST',
          headers: { 'Idempotency-Key': submitKeyRef.current },
          body: JSON.stringify({ serviceCode, formData: form }),
        }
      );
      localStorage.removeItem(localKey);
      setReceipt(res);
      onSubmitted();
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMsg(lang === 'hi' && apiErr.messageHi ? apiErr.messageHi : apiErr.message);
    } finally {
      setSubmitting(false);
    }
  }

  const title =
    serviceCode === 'INCOME_CERT'
      ? t.svcIncomeTitle
      : serviceCode === 'CASTE_CERT'
        ? t.svcCasteTitle
        : t.svcDomicileTitle;

  if (receipt) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">✓</div>
        <h2 className="text-xl font-bold text-slate-900">{t.submittedTitle}</h2>
        <p className="mt-2 text-sm text-slate-600">
          {t.trackingLabel}: <span className="font-mono font-bold text-indigo-700">{receipt.trackingNumber}</span>
        </p>
        <button
          type="button"
          onClick={() => window.print()}
          className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
        >
          {t.printReceipt}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
          {syncState === 'saving' ? t.draftSaving : syncState === 'cloud' ? `☁ ${t.draftSavedCloud}` : `💾 ${t.draftSavedLocal}`}
        </span>
      </div>

      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">{t.certFeeNote}</p>
      {errorMsg && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{errorMsg}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">{t.applicantNameLabel}</label>
          <input required value={form.applicantName} onChange={(e) => setForm({ ...form, applicantName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">{t.fatherHusbandLabel}</label>
          <input required value={form.fatherOrHusbandName} onChange={(e) => setForm({ ...form, fatherOrHusbandName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">{t.districtLabel}</label>
          <input required value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">{t.tehsilLabel}</label>
          <input required value={form.tehsil} onChange={(e) => setForm({ ...form, tehsil: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        {serviceCode === 'INCOME_CERT' && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.annualIncomeLabel}</label>
            <input required type="number" value={form.annualIncome} onChange={(e) => setForm({ ...form, annualIncome: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        )}
        {serviceCode === 'CASTE_CERT' && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.casteSubLabel}</label>
            <input required value={form.casteCategory} onChange={(e) => setForm({ ...form, casteCategory: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        )}
        {serviceCode === 'DOMICILE_CERT' && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.yearsInUpLabel}</label>
            <input required type="number" value={form.yearsInUp} onChange={(e) => setForm({ ...form, yearsInUp: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        )}
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-slate-700">{t.addressLabel}</label>
          <textarea required rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
      </div>

      <label className="flex items-start gap-2 text-xs text-slate-700">
        <input type="checkbox" required checked={form.selfDeclaration} onChange={(e) => setForm({ ...form, selfDeclaration: e.target.checked })} className="mt-0.5" />
        <span>{t.selfDeclLabel}</span>
      </label>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
      >
        {submitting ? t.submittingBtn : t.submitBtn}
      </button>
    </form>
  );
}
