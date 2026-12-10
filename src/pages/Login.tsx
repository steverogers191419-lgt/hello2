import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogIn, LogOut, UserCheck } from 'lucide-react';
import {
  getCurrentUser,
  logout,
  requestLoginOtp,
  subscribeAuth,
  verifyLoginOtp,
} from '../services/api';
import type { MockUser } from '../types';

export function Login() {
  const navigate = useNavigate();
  const [user, setUser] = useState<MockUser | null>(() => getCurrentUser());
  const [identifier, setIdentifier] = useState('');
  const [otp, setOtp] = useState('');
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [otpRequested, setOtpRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => subscribeAuth(setUser), []);

  const handleRequestOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const result = await requestLoginOtp(identifier.trim());
      setOtpPreview(result.preview ?? null);
      setOtpRequested(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to send an OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await verifyLoginOtp(identifier.trim(), otp.trim());
      navigate('/finder-dashboard');
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : 'Unable to verify the OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await logout();
      setOtp('');
      setOtpRequested(false);
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : 'Unable to log out.');
    } finally {
      setSubmitting(false);
    }
  };

  if (user) {
    return (
      <div className="animate-page-enter relative z-10 mx-auto max-w-md px-4 py-14 sm:px-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-8 text-center shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85">
          <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#2ECC71]/15 text-[#15803D] dark:text-[#2ECC71]">
            <UserCheck className="h-7 w-7" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">{user.name}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{user.email}</p>
          {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
          <div className="mt-7 flex flex-col gap-3">
            <Link
              to="/finder-dashboard"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3F6DF5]"
            >
              Open Finder Dashboard
            </Link>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-slate-300 px-6 py-2.5 text-sm font-semibold text-slate-700 hover:border-[#FF6B6B] hover:text-[#B91C1C] disabled:opacity-60 dark:border-white/20 dark:text-slate-200"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Logging out...' : 'Log out'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-page-enter relative z-10 mx-auto max-w-md px-4 py-14 sm:px-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-6 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85 sm:p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Campus Login</h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
            Sign in with your college email or USN. We will send a one-time verification code.
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-[#FF6B6B]/40 bg-[#FF6B6B]/10 px-4 py-3 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
            {error}
          </div>
        )}

        {!otpRequested ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <label htmlFor="login-identifier" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              College email or USN
            </label>
            <input
              id="login-identifier"
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="name@dsce.edu.in or your USN"
              className="min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3.5 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Sending code...' : 'Send verification code'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Enter the one-time code for <strong>{identifier}</strong>.
            </p>
            {otpPreview && (
              <p className="rounded-xl border border-amber-400/40 bg-amber-50 p-3 text-sm text-amber-900">
                Local development code: <strong className="font-mono">{otpPreview}</strong>
              </p>
            )}
            <label htmlFor="login-otp" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              Six-digit code
            </label>
            <input
              id="login-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))}
              placeholder="123456"
              className="min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3.5 py-2 text-sm tracking-[0.3em] text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
            />
            <button
              type="submit"
              disabled={submitting || otp.length !== 6}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Verifying...' : 'Verify and sign in'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOtpRequested(false);
                setOtpPreview(null);
                setOtp('');
                setError(null);
              }}
              className="w-full py-2 text-sm font-medium text-slate-600 hover:text-[#4F7CFF] dark:text-slate-300"
            >
              Use a different identifier
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
