'use client';

import React, { useEffect, useState } from 'react';
import { ApiError, apiFetch, setAccessToken } from '@/lib/api';
import { dict, Lang } from '@/lib/i18n';

export interface AuthUser {
  id: string;
  loginId: string;
  fullName: string;
  mobileMasked: string;
  role: string;
  preferredLang: Lang;
}

interface AuthPanelProps {
  lang: Lang;
  onAuthenticated: (user: AuthUser) => void;
}

export default function AuthPanel({ lang, onAuthenticated }: AuthPanelProps) {
  const t = dict[lang];
  const [tab, setTab] = useState<'login' | 'register' | 'recover'>('login');
  const [identifier, setIdentifier] = useState('');
  const [loginId, setLoginId] = useState('');
  const [mobile, setMobile] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleApiError = (err: unknown) => {
    const apiErr = err as ApiError;
    const msg = lang === 'hi' && apiErr.messageHi ? apiErr.messageHi : apiErr.message;
    setErrorMsg(msg || 'Request failed. Please check your input.');
    if (apiErr.waitSeconds) setCooldown(apiErr.waitSeconds);
  };

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAccessToken(res.accessToken);
      onAuthenticated(res.user);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({ loginId, mobile, fullName, password, preferredLang: lang }),
      });
      setAccessToken(res.accessToken);
      onAuthenticated(res.user);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleSendOtp() {
    if (cooldown > 0 || loading) return;
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch<{ resendAfterSeconds: number; devOtpPreview?: string }>(
        '/api/v1/auth/otp/request',
        {
          method: 'POST',
          body: JSON.stringify({ mobile, purpose: 'recover' }),
        }
      );
      setOtpSent(true);
      setCooldown(res.resendAfterSeconds);
      setDevOtpHint(res.devOtpPreview ?? null);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleRecover(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ loginId: string; message: string }>('/api/v1/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          mobile,
          purpose: 'recover',
          otp,
          newPassword: password || undefined,
        }),
      });
      setInfoMsg(`${res.message} (User ID: ${res.loginId})`);
      setTab('login');
      setIdentifier(res.loginId);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex gap-1 rounded-xl bg-slate-100 p-1 text-sm font-medium">
        {(['login', 'register', 'recover'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setTab(k);
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`flex-1 rounded-lg px-2 py-2 transition ${
              tab === k ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {k === 'login' ? t.loginTab : k === 'register' ? t.registerTab : t.recoverTab}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div role="alert" aria-live="assertive" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {errorMsg}
        </div>
      )}
      {infoMsg && (
        <div role="status" aria-live="polite" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {infoMsg}
        </div>
      )}

      {tab === 'login' && (
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">{t.identifierLabel}</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              placeholder="e.g. ramesh_up or 9876543210"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">{t.passwordLabel}</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-16 text-sm focus:border-indigo-500 focus:outline-none"
                placeholder="e.g. UP@2026$#Sec!"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-indigo-600"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading ? '...' : t.signInBtn}
          </button>
        </form>
      )}

      {tab === 'register' && (
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">{t.fullNameLabel}</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">{t.loginIdLabel}</label>
            <input
              type="text"
              required
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="ramesh_up99"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">{t.mobileLabel}</label>
            <input
              type="tel"
              required
              pattern="[6-9][0-9]{9}"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="9876543210"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">{t.passwordLabel}</label>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Any UTF-8 / $ % ^ & @ # allowed"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading ? '...' : t.registerBtn}
          </button>
        </form>
      )}

      {tab === 'recover' && (
        <form onSubmit={handleRecover} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">{t.mobileLabel}</label>
            <div className="flex gap-2">
              <input
                type="tel"
                required
                pattern="[6-9][0-9]{9}"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={handleSendOtp}
                disabled={cooldown > 0 || !/^[6-9]\d{9}$/.test(mobile)}
                className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {cooldown > 0 ? `${t.resendIn} ${cooldown}s` : t.sendOtp}
              </button>
            </div>
            {devOtpHint && (
              <p className="mt-1 text-xs text-amber-700">Dev OTP Preview: <strong>{devOtpHint}</strong></p>
            )}
          </div>
          {otpSent && (
            <>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">{t.otpLabel}</label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">{t.newPasswordLabel}</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {loading ? '...' : t.recoverBtn}
              </button>
            </>
          )}
        </form>
      )}
    </div>
  );
}
