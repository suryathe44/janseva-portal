'use client';

import React, { useCallback, useEffect, useState } from 'react';
import AiAssistantWidget from '@/components/AiAssistantWidget';
import AuthPanel, { AuthUser } from '@/components/AuthPanel';
import CertificateForm, { CertServiceCode } from '@/components/CertificateForm';
import OfficerDashboard from '@/components/OfficerDashboard';
import PublicTracker from '@/components/PublicTracker';
import RationCardForm from '@/components/RationCardForm';
import { apiFetch, setAccessToken } from '@/lib/api';
import { dict, Lang } from '@/lib/i18n';

type ActiveService = null | 'RATION_CARD_NEW' | CertServiceCode;

interface SubmittedApp {
  id: string;
  trackingNumber: string;
  serviceCode: string;
  status: string;
  submittedAt: string;
}

export default function HomePage() {
  const [lang, setLang] = useState<Lang>('en');
  const [lowBandwidth, setLowBandwidth] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeService, setActiveService] = useState<ActiveService>(null);
  const [myApps, setMyApps] = useState<SubmittedApp[]>([]);
  const t = dict[lang];

  useEffect(() => {
    const saved = localStorage.getItem('janseva_low_bw') === 'true';
    setLowBandwidth(saved);
  }, []);

  function toggleLowBandwidth() {
    setLowBandwidth((prev) => {
      const next = !prev;
      localStorage.setItem('janseva_low_bw', String(next));
      return next;
    });
  }

  const loadMyApps = useCallback(() => {
    apiFetch<{ applications: SubmittedApp[] }>('/api/v1/applications/my')
      .then((res) => setMyApps(res.applications))
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiFetch<{ accessToken: string; user: AuthUser }>('/api/v1/auth/refresh', { method: 'POST' }, false)
      .then((res) => {
        setAccessToken(res.accessToken);
        setUser(res.user);
        loadMyApps();
      })
      .catch(() => {
        setAccessToken(null);
      })
      .finally(() => setBooting(false));
  }, [loadMyApps]);

  async function handleLogout() {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
    setActiveService(null);
    setMyApps([]);
  }

  const services: Array<{ code: Exclude<ActiveService, null>; title: string; desc: string; badge: string }> = [
    { code: 'RATION_CARD_NEW', title: t.svcRationTitle, desc: t.svcRationDesc, badge: 'NFSA / FCS' },
    { code: 'INCOME_CERT', title: t.svcIncomeTitle, desc: t.svcIncomeDesc, badge: 'e-Sathi' },
    { code: 'CASTE_CERT', title: t.svcCasteTitle, desc: t.svcCasteDesc, badge: 'e-Sathi' },
    { code: 'DOMICILE_CERT', title: t.svcDomicileTitle, desc: t.svcDomicileDesc, badge: 'e-Sathi' },
  ];

  return (
    <div className={`min-h-screen bg-slate-50 flex flex-col ${lowBandwidth ? 'low-bandwidth' : ''}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-indigo-700 focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        {t.skipToMain}
      </a>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h1 className="text-lg font-bold text-indigo-800">{t.portalTitle}</h1>
            <p className="text-xs text-slate-600">{t.portalSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={lowBandwidth}
              onClick={toggleLowBandwidth}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {lowBandwidth ? t.lowBandwidthOn : t.lowBandwidthOff}
            </button>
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

      <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-8">
        {booting ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading portal...</div>
        ) : !user ? (
          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            <AuthPanel
              lang={lang}
              onAuthenticated={(u) => {
                setUser(u);
                loadMyApps();
              }}
            />
            <PublicTracker lang={lang} />
          </div>
        ) : user.role !== 'citizen' ? (
          <OfficerDashboard role={user.role} />
        ) : activeService ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => {
                setActiveService(null);
                loadMyApps();
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {t.backToDashboard}
            </button>

            {activeService === 'RATION_CARD_NEW' ? (
              <RationCardForm lang={lang} userId={user.id} onSubmitted={loadMyApps} />
            ) : (
              <CertificateForm
                lang={lang}
                userId={user.id}
                serviceCode={activeService}
                onSubmitted={loadMyApps}
              />
            )}
          </div>
        ) : (
          <div className="space-y-8">
            <section>
              <h2 className="mb-3 text-base font-bold text-slate-900">{t.servicesHeading}</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {services.map((svc) => (
                  <div
                    key={svc.code}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                  >
                    <div>
                      <span className="inline-block rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {svc.badge}
                      </span>
                      <h3 className="mt-2 text-base font-bold text-slate-900">{svc.title}</h3>
                      <p className="mt-1 text-xs text-slate-600">{svc.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveService(svc.code)}
                      className="mt-4 w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      {t.applyNow}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h2 className="mb-3 text-sm font-bold text-slate-900">{t.myAppsHeading}</h2>
                {myApps.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.noAppsYet}</p>
                ) : (
                  <div className="space-y-2">
                    {myApps.map((app) => (
                      <div
                        key={app.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-mono font-bold text-indigo-700">{app.trackingNumber}</p>
                          <p className="text-slate-600">{app.serviceCode}</p>
                        </div>
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold uppercase text-emerald-800">
                          {app.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <PublicTracker lang={lang} />
            </section>

            <AiAssistantWidget lang={lang} />
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-600">
        {t.openSourceNotice}
      </footer>
    </div>
  );
}
