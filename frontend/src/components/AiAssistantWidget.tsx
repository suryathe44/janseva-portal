'use client';

import React, { useEffect, useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';
import { Lang } from '@/lib/i18n';

interface AiReply {
  answerEn: string;
  answerHi: string;
  officialRulesSummary: string;
  generalGuidance: string;
  citations: Array<{ docId: string; title: string; version: number }>;
  escalatedToHuman: boolean;
  humanEscalationNote: string;
}

export default function AiAssistantWidget({ lang }: { lang: Lang }) {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [reply, setReply] = useState<AiReply | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ enabled: boolean }>('/api/v1/ai-assistant/status', {}, false)
      .then((res) => setEnabled(res.enabled))
      .catch(() => setEnabled(false));
  }, []);

  if (!enabled) return null;

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<AiReply>('/api/v1/ai-assistant/query', {
        method: 'POST',
        body: JSON.stringify({ query }),
      });
      setReply(res);
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorMsg(lang === 'hi' && apiErr.messageHi ? apiErr.messageHi : apiErr.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Citizen AI Assistant" className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-indigo-900">
          {lang === 'hi' ? 'नागरिक सेवा सहायक (AI)' : 'Citizen Service Assistant (AI)'}
        </h2>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="rounded-lg bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700"
        >
          {open ? (lang === 'hi' ? 'बंद करें' : 'Hide') : (lang === 'hi' ? 'सवाल पूछें' : 'Ask a Question')}
        </button>
      </div>

      {open && (
        <div className="mt-3 space-y-3">
          <form onSubmit={handleAsk} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === 'hi' ? 'जैसे: आय प्रमाण पत्र का शुल्क क्या है?' : 'e.g. What is the fee for Income Certificate?'}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
            >
              {loading ? '...' : lang === 'hi' ? 'पूछें' : 'Ask'}
            </button>
          </form>

          {errorMsg && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{errorMsg}</p>
          )}

          {reply && (
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
              <p className="font-medium text-slate-900">{lang === 'hi' ? reply.answerHi : reply.answerEn}</p>
              <p className="text-slate-600"><strong>Official Rule:</strong> {reply.officialRulesSummary}</p>
              <p className="text-slate-600"><strong>Guidance:</strong> {reply.generalGuidance}</p>
              {reply.citations.length > 0 && (
                <p className="text-[11px] text-indigo-700">
                  Sources: {reply.citations.map((c) => `${c.docId} (v${c.version})`).join(', ')}
                </p>
              )}
              <p className="text-[11px] text-slate-500">{reply.humanEscalationNote}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
