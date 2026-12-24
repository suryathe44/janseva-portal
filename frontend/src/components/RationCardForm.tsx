'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, newIdempotencyKey } from '@/lib/api';
import { compressImageToLimit, CompressedDocResult } from '@/lib/imageCompress';
import { dict, Lang } from '@/lib/i18n';

interface FamilyMember {
  fullName: string;
  relation: string;
  gender: string;
  dob: string;
  aadhaarLast4: string;
}

interface RationFormState {
  headName: string;
  fatherOrHusbandName: string;
  aadhaarLast4: string;
  district: string;
  tehsil: string;
  address: string;
  bankAccount: string;
  ifsc: string;
  members: FamilyMember[];
  photoDoc?: CompressedDocResult;
  passbookDoc?: CompressedDocResult;
}

const INITIAL_FORM: RationFormState = {
  headName: '',
  fatherOrHusbandName: '',
  aadhaarLast4: '',
  district: 'Lucknow',
  tehsil: '',
  address: '',
  bankAccount: '',
  ifsc: '',
  members: [],
};

const LOCAL_DRAFT_KEY = 'janseva_ration_draft_v1';

export default function RationCardForm({ lang, userId }: { lang: Lang; userId: string }) {
  const t = dict[lang];
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<RationFormState>(INITIAL_FORM);
  const [syncState, setSyncState] = useState<'idle' | 'saving' | 'local' | 'cloud'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<{ trackingNumber: string; submittedAt: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Stable idempotency key per submission attempt so double-clicks never create duplicates
  const submitKeyRef = useRef<string>(newIdempotencyKey());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 1. Hydrate from localStorage + backend DB on mount (survives refresh / browser close)
  useEffect(() => {
    const localRaw = localStorage.getItem(`${LOCAL_DRAFT_KEY}_${userId}`);
    if (localRaw) {
      try {
        const parsed = JSON.parse(localRaw) as { step: number; form: RationFormState };
        if (parsed.form) setForm(parsed.form);
        if (parsed.step) setStep(parsed.step);
        setSyncState('local');
      } catch {
        // Ignore corrupt local draft
      }
    }

    apiFetch<{ draft: { currentStep: number; formData: RationFormState } | null }>(
      '/api/v1/applications/draft?serviceCode=RATION_CARD_NEW'
    )
      .then((res) => {
        if (res.draft?.formData) {
          setForm((prev) => ({ ...prev, ...res.draft!.formData }));
          setStep(res.draft.currentStep || 1);
          setSyncState('cloud');
        }
      })
      .catch(() => {
        // Offline / server busy: local draft remains active
      });
  }, [userId]);

  // 2. Dual Auto-Save: immediate localStorage + debounced backend DB sync
  useEffect(() => {
    if (receipt) return;
    localStorage.setItem(`${LOCAL_DRAFT_KEY}_${userId}`, JSON.stringify({ step, form }));
    setSyncState('saving');

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      apiFetch('/api/v1/applications/draft', {
        method: 'PUT',
        body: JSON.stringify({
          serviceCode: 'RATION_CARD_NEW',
          currentStep: step,
          formData: form,
        }),
      })
        .then(() => setSyncState('cloud'))
        .catch(() => setSyncState('local'));
    }, 700);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [form, step, userId, receipt]);

  async function handleFileSelect(field: 'photoDoc' | 'passbookDoc', maxKb: number, file?: File) {
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressImageToLimit(file, maxKb);
      setForm((prev) => ({ ...prev, [field]: compressed }));
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  }

  async function handleSubmit() {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ trackingNumber: string; submittedAt: string }>(
        '/api/v1/applications/submit',
        {
          method: 'POST',
          headers: { 'Idempotency-Key': submitKeyRef.current },
          body: JSON.stringify({ serviceCode: 'RATION_CARD_NEW', formData: form }),
        }
      );
      localStorage.removeItem(`${LOCAL_DRAFT_KEY}_${userId}`);
      setReceipt(res);
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMsg(lang === 'hi' && apiErr.messageHi ? apiErr.messageHi : apiErr.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (receipt) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
          ✓
        </div>
        <h2 className="text-xl font-bold text-slate-900">{t.submittedTitle}</h2>
        <p className="mt-2 text-sm text-slate-600">
          {t.trackingLabel}: <span className="font-mono text-base font-bold text-indigo-700">{receipt.trackingNumber}</span>
        </p>
        <p className="mt-1 text-xs text-slate-500">{new Date(receipt.submittedAt).toLocaleString()}</p>
      </div>
    );
  }

  const steps = [t.step1, t.step2, t.step3, t.step4, t.step5];

  return (
    <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <h2 className="text-lg font-bold text-slate-900">{t.rationTitle}</h2>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
          {syncState === 'saving'
            ? t.draftSaving
            : syncState === 'cloud'
              ? `☁ ${t.draftSavedCloud}`
              : `💾 ${t.draftSavedLocal}`}
        </span>
      </div>

      {/* Stepper */}
      <div className="mb-6 grid grid-cols-5 gap-1.5 text-center text-xs">
        {steps.map((label, idx) => {
          const num = idx + 1;
          return (
            <button
              key={label}
              type="button"
              onClick={() => setStep(num)}
              className={`rounded-lg px-2 py-2 font-medium transition ${
                step === num
                  ? 'bg-indigo-600 text-white'
                  : step > num
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-500'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium">Head of Family (Female preferred under NFSA)</label>
            <input
              type="text"
              value={form.headName}
              onChange={(e) => setForm({ ...form, headName: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Father / Husband Name</label>
            <input
              type="text"
              value={form.fatherOrHusbandName}
              onChange={(e) => setForm({ ...form, fatherOrHusbandName: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Aadhaar Last 4 Digits</label>
            <input
              type="text"
              maxLength={4}
              value={form.aadhaarLast4}
              onChange={(e) => setForm({ ...form, aadhaarLast4: e.target.value.replace(/\D/g, '') })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="1234"
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium">District</label>
            <input
              type="text"
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Tehsil / Block</label>
            <input
              type="text"
              value={form.tehsil}
              onChange={(e) => setForm({ ...form, tehsil: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-sm font-medium">Full Address</label>
            <textarea
              rows={2}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Bank Account Number</label>
            <input
              type="text"
              value={form.bankAccount}
              onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">IFSC Code</label>
            <input
              type="text"
              value={form.ifsc}
              onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          {form.members.map((m, idx) => (
            <div key={idx} className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-4">
              <input
                placeholder="Member Name"
                value={m.fullName}
                onChange={(e) => {
                  const next = [...form.members];
                  next[idx] = { ...m, fullName: e.target.value };
                  setForm({ ...form, members: next });
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <input
                placeholder="Relation (Son/Spouse)"
                value={m.relation}
                onChange={(e) => {
                  const next = [...form.members];
                  next[idx] = { ...m, relation: e.target.value };
                  setForm({ ...form, members: next });
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <input
                type="date"
                value={m.dob}
                onChange={(e) => {
                  const next = [...form.members];
                  next[idx] = { ...m, dob: e.target.value };
                  setForm({ ...form, members: next });
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setForm({ ...form, members: form.members.filter((_, i) => i !== idx) })}
                className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700"
              >
                {t.remove}
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setForm({
                ...form,
                members: [...form.members, { fullName: '', relation: '', gender: 'F', dob: '', aadhaarLast4: '' }],
              })
            }
            className="rounded-lg border border-dashed border-indigo-400 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            {t.addMember}
          </button>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <p className="rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-800">{t.docNote}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4">
              <label className="mb-2 block text-sm font-medium">Head of Family Photo (Max 50 KB)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleFileSelect('photoDoc', 50, e.target.files?.[0])}
                className="text-xs"
              />
              {form.photoDoc && (
                <p className="mt-2 text-xs text-emerald-700">
                  Compressed: {form.photoDoc.originalKb} KB → <strong>{form.photoDoc.compressedKb} KB</strong>
                </p>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 p-4">
              <label className="mb-2 block text-sm font-medium">Bank Passbook Front Page (Max 200 KB)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleFileSelect('passbookDoc', 200, e.target.files?.[0])}
                className="text-xs"
              />
              {form.passbookDoc && (
                <p className="mt-2 text-xs text-emerald-700">
                  Compressed: {form.passbookDoc.originalKb} KB → <strong>{form.passbookDoc.compressedKb} KB</strong>
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {step === 5 && (
        <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
          <p><strong>Head:</strong> {form.headName || '—'}</p>
          <p><strong>District / Tehsil:</strong> {form.district} / {form.tehsil || '—'}</p>
          <p><strong>Bank / IFSC:</strong> {form.bankAccount || '—'} ({form.ifsc || '—'})</p>
          <p><strong>Family Members Added:</strong> {form.members.length}</p>
          <p><strong>Documents Ready:</strong> {[form.photoDoc && 'Photo', form.passbookDoc && 'Passbook'].filter(Boolean).join(', ') || 'None'}</p>
        </div>
      )}

      <div className="mt-6 flex justify-between border-t border-slate-100 pt-4">
        <button
          type="button"
          disabled={step === 1}
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40"
        >
          {t.prevBtn}
        </button>

        {step < 5 ? (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(5, s + 1))}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            {t.nextBtn}
          </button>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="rounded-lg bg-emerald-600 px-6 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {submitting ? t.submittingBtn : t.submitBtn}
          </button>
        )}
      </div>
    </div>
  );
}
