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
  motherName: string;
  category: 'GEN' | 'OBC' | 'SC' | 'ST';
  aadhaarLast4: string;
  nfsaIncomeEligible: boolean;
  nfsaNoExclusion: boolean;
  areaType: 'RURAL' | 'URBAN';
  district: string;
  tehsil: string;
  blockOrWard: string;
  fpsDealer: string;
  address: string;
  bankAccount: string;
  ifsc: string;
  lpgAgency: string;
  lpgConsumerNo: string;
  incomeCertNo: string;
  members: FamilyMember[];
  photoDoc?: CompressedDocResult;
  passbookDoc?: CompressedDocResult;
}

const INITIAL_FORM: RationFormState = {
  headName: '',
  fatherOrHusbandName: '',
  motherName: '',
  category: 'GEN',
  aadhaarLast4: '',
  nfsaIncomeEligible: true,
  nfsaNoExclusion: true,
  areaType: 'RURAL',
  district: 'Lucknow',
  tehsil: '',
  blockOrWard: '',
  fpsDealer: '',
  address: '',
  bankAccount: '',
  ifsc: '',
  lpgAgency: '',
  lpgConsumerNo: '',
  incomeCertNo: '',
  members: [],
};

const LOCAL_DRAFT_KEY = 'janseva_ration_draft_v2';

export default function RationCardForm({
  lang,
  userId,
  onSubmitted,
}: {
  lang: Lang;
  userId: string;
  onSubmitted?: () => void;
}) {
  const t = dict[lang];
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<RationFormState>(INITIAL_FORM);
  const [syncState, setSyncState] = useState<'idle' | 'saving' | 'local' | 'cloud'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<{ trackingNumber: string; submittedAt: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submitKeyRef = useRef<string>(newIdempotencyKey());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftVersionRef = useRef<number>(0);

  useEffect(() => {
    const localRaw = localStorage.getItem(`${LOCAL_DRAFT_KEY}_${userId}`);
    if (localRaw) {
      try {
        const parsed = JSON.parse(localRaw) as { step: number; form: RationFormState };
        if (parsed.form) setForm({ ...INITIAL_FORM, ...parsed.form });
        if (parsed.step) setStep(parsed.step);
        setSyncState('local');
      } catch {
        // ignore corrupt draft
      }
    }

    apiFetch<{ draft: { currentStep: number; draftVersion: number; formData: RationFormState } | null }>(
      '/api/v1/applications/draft?serviceCode=RATION_CARD_NEW'
    )
      .then((res) => {
        if (res.draft?.formData) {
          draftVersionRef.current = res.draft.draftVersion ?? 0;
          setForm((prev) => ({ ...prev, ...res.draft!.formData }));
          setStep(res.draft.currentStep || 1);
          setSyncState('cloud');
        }
      })
      .catch(() => {});
  }, [userId]);

  useEffect(() => {
    if (receipt) return;
    localStorage.setItem(`${LOCAL_DRAFT_KEY}_${userId}`, JSON.stringify({ step, form }));
    setSyncState('saving');

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      apiFetch<{ draft: { draftVersion: number } }>('/api/v1/applications/draft', {
        method: 'PUT',
        body: JSON.stringify({
          serviceCode: 'RATION_CARD_NEW',
          currentStep: step,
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
      onSubmitted?.();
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
        <button
          type="button"
          onClick={() => window.print()}
          className="mt-5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          {t.printReceipt}
        </button>
      </div>
    );
  }

  const steps = [t.step1, t.step2, t.step3, t.step4, t.step5];

  return (
    <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <h2 className="text-lg font-bold text-slate-900">{t.rationTitle}</h2>
        <span role="status" aria-live="polite" className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800">
          {syncState === 'saving'
            ? t.draftSaving
            : syncState === 'cloud'
              ? `☁ ${t.draftSavedCloud}`
              : `💾 ${t.draftSavedLocal}`}
        </span>
      </div>

      <nav aria-label="Application Steps" className="mb-6 grid grid-cols-5 gap-1.5 text-center text-xs">
        {steps.map((label, idx) => {
          const num = idx + 1;
          return (
            <button
              key={label}
              type="button"
              aria-current={step === num ? 'step' : undefined}
              onClick={() => setStep(num)}
              className={`rounded-lg px-2 py-2 font-medium transition ${
                step === num
                  ? 'bg-indigo-700 text-white'
                  : step > num
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {errorMsg && (
        <div role="alert" aria-live="assertive" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{t.headNameLabel}</label>
              <input
                type="text"
                value={form.headName}
                onChange={(e) => setForm({ ...form, headName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{t.fatherHusbandLabel}</label>
              <input
                type="text"
                value={form.fatherOrHusbandName}
                onChange={(e) => setForm({ ...form, fatherOrHusbandName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{t.motherNameLabel}</label>
              <input
                type="text"
                value={form.motherName}
                onChange={(e) => setForm({ ...form, motherName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">{t.categoryLabel}</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value as RationFormState['category'] })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                >
                  <option value="GEN">General</option>
                  <option value="OBC">OBC</option>
                  <option value="SC">SC</option>
                  <option value="ST">ST</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">{t.aadhaarLast4Label}</label>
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
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-2">
            <p className="font-bold text-amber-900">{t.nfsaCheckTitle}</p>
            <label className="flex items-center gap-2 text-slate-800">
              <input
                type="checkbox"
                checked={form.nfsaIncomeEligible}
                onChange={(e) => setForm({ ...form, nfsaIncomeEligible: e.target.checked })}
              />
              <span>{t.nfsaRule1}</span>
            </label>
            <label className="flex items-center gap-2 text-slate-800">
              <input
                type="checkbox"
                checked={form.nfsaNoExclusion}
                onChange={(e) => setForm({ ...form, nfsaNoExclusion: e.target.checked })}
              />
              <span>{t.nfsaRule2}</span>
            </label>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.areaTypeLabel}</label>
            <select
              value={form.areaType}
              onChange={(e) => setForm({ ...form, areaType: e.target.value as 'RURAL' | 'URBAN' })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="RURAL">{t.rural}</option>
              <option value="URBAN">{t.urban}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.districtLabel}</label>
            <input
              type="text"
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.tehsilLabel}</label>
            <input
              type="text"
              value={form.tehsil}
              onChange={(e) => setForm({ ...form, tehsil: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.blockWardLabel}</label>
            <input
              type="text"
              value={form.blockOrWard}
              onChange={(e) => setForm({ ...form, blockOrWard: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.fpsDealerLabel}</label>
            <input
              type="text"
              value={form.fpsDealer}
              onChange={(e) => setForm({ ...form, fpsDealer: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.incomeCertNoLabel}</label>
            <input
              type="text"
              value={form.incomeCertNo}
              onChange={(e) => setForm({ ...form, incomeCertNo: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="UP-INC-2026-..."
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.addressLabel}</label>
            <textarea
              rows={2}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.bankAccLabel}</label>
            <input
              type="text"
              value={form.bankAccount}
              onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.ifscLabel}</label>
            <input
              type="text"
              value={form.ifsc}
              onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.lpgAgencyLabel}</label>
            <input
              type="text"
              value={form.lpgAgency}
              onChange={(e) => setForm({ ...form, lpgAgency: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Indane / HP / Bharatgas"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t.lpgConsumerLabel}</label>
            <input
              type="text"
              value={form.lpgConsumerNo}
              onChange={(e) => setForm({ ...form, lpgConsumerNo: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          {form.members.map((m, idx) => (
            <div key={idx} className="grid gap-2.5 rounded-xl border border-slate-200 p-3 sm:grid-cols-5">
              <input
                placeholder={t.memberNamePh}
                value={m.fullName}
                onChange={(e) => {
                  const next = [...form.members];
                  next[idx] = { ...m, fullName: e.target.value };
                  setForm({ ...form, members: next });
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm sm:col-span-2"
              />
              <input
                placeholder={t.memberRelPh}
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
              <label className="mb-2 block text-xs font-semibold text-slate-700">{t.photoLabel}</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleFileSelect('photoDoc', 30, e.target.files?.[0])}
                className="text-xs"
              />
              {form.photoDoc && (
                <p className="mt-2 text-xs text-emerald-700">
                  {form.photoDoc.originalKb} KB → <strong>{form.photoDoc.compressedKb} KB</strong>
                </p>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 p-4">
              <label className="mb-2 block text-xs font-semibold text-slate-700">{t.passbookLabel}</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleFileSelect('passbookDoc', 300, e.target.files?.[0])}
                className="text-xs"
              />
              {form.passbookDoc && (
                <p className="mt-2 text-xs text-emerald-700">
                  {form.passbookDoc.originalKb} KB → <strong>{form.passbookDoc.compressedKb} KB</strong>
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {step === 5 && (
        <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
          <p><strong>{t.headNameLabel}:</strong> {form.headName || '—'} ({form.category})</p>
          <p><strong>{t.areaTypeLabel} / {t.districtLabel}:</strong> {form.areaType} • {form.district} / {form.tehsil || '—'}</p>
          <p><strong>{t.fpsDealerLabel}:</strong> {form.fpsDealer || '—'}</p>
          <p><strong>{t.bankAccLabel} / {t.ifscLabel}:</strong> {form.bankAccount || '—'} ({form.ifsc || '—'})</p>
          <p><strong>{t.step3}:</strong> {form.members.length}</p>
          <p><strong>{t.step4}:</strong> {[form.photoDoc && 'Photo', form.passbookDoc && 'Passbook'].filter(Boolean).join(', ') || 'None'}</p>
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
