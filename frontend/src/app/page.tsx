'use client';

import React, { useEffect, useState } from 'react';
import AuthPanel, { AuthUser } from '@/components/AuthPanel';
import RationCardForm from '@/components/RationCardForm';
import { apiFetch, setAccessToken } from '@/lib/api';
import { dict, Lang } from '@/lib/i18n';

export default function HomePage() {
  const [lang, setLang] = useState<Lang>('en');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);
  const t = dict[lang];

  // Silent session restore on page refresh / browser Back-Forward
  useEffect(() => {
    apiFetch<{ accessToken: string; user: AuthUser }>('/api/v1/auth/refresh', { method: 'POST' }, false)
      .then((res) => {
        setAccessToken(res.accessToken);
        setUser(res.user);
      })
      .catch(() => {
        setAccessToken(null);
      })
      .finally(() => setBooting(false));
  }, []);

  async function handleLogout() {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div>
            <h1 className="text-lg font-bold text-indigo-800">{t.portalTitle}</h1>
            <p className="text-xs text-slate-500">{t.portalSubtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {t.switchLang}
            </button>
            {user && (
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {t.logout} ({user.loginId})
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-8">
        {booting ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading portal...</div>
        ) : !user ? (
          <AuthPanel lang={lang} onAuthenticated={setUser} />
        ) : (
          <RationCardForm lang={lang} userId={user.id} />
        )}
      </div>
    </main>
  );
}
