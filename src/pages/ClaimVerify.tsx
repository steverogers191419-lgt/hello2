import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { AttemptLimiter } from '../components/AttemptLimiter';
import { ApiError, getQuestions, submitClaim } from '../services/api';
import type { ClaimQuestion, ClaimSubmitResult, FoundItem } from '../types';

export function ClaimVerify() {
  const { id } = useParams<{ id: string }>();

  const [item, setItem] = useState<FoundItem | null>(null);
  const [questions, setQuestions] = useState<ClaimQuestion[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [attemptsRemaining, setAttemptsRemaining] = useState(3);
  const [locked, setLocked] = useState(false);
  const [verifiedResult, setVerifiedResult] = useState<ClaimSubmitResult | null>(null);

  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadQuestions = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setAuthRequired(false);
    try {
      const res = await getQuestions(id);
      if (!res) {
        setItem(null);
        setQuestions([]);
      } else {
        setItem(res.item);
        setQuestions(res.questions);
        setAnswers(res.questions.map(() => ''));
        setAttemptsRemaining(Math.max(0, 3 - res.attemptState.attemptsUsed));
        setLocked(res.attemptState.locked);
        if (res.attemptState.locked) {
          setFeedbackMessage('No attempts remain. Please wait for the temporary lockout to expire.');
        }
        if (res.attemptState.verified) {
          setVerifiedResult({
            verified: true,
            attemptsUsed: res.attemptState.attemptsUsed,
            attemptsRemaining: Math.max(0, 3 - res.attemptState.attemptsUsed),
            locked: false,
            message: 'Ownership verified. The item is now in handover.',
          });
        }
      }
    } catch (loadError) {
      setAuthRequired(loadError instanceof ApiError && loadError.status === 401);
      setError(loadError instanceof Error ? loadError.message : 'Unable to load verification questions.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  // Landing mode when /claim is opened directly from Navbar
  if (!id) {
    return (
      <div className="animate-page-enter relative z-10 mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-8 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85 sm:p-10">
          <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#4F7CFF]/15 text-[#4F7CFF] dark:text-[#5EEAD4]">
            <ShieldCheck className="h-7 w-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
            Claim &amp; Verify Ownership
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Pick an item from Browse, then click{' '}
            <span className="font-semibold text-slate-900 dark:text-white">Claim this item</span>{' '}
            to answer its private verification questions.
          </p>
          <Link
            to="/browse"
            className="mt-7 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4F7CFF]/25 transition-all hover:-translate-y-0.5 hover:bg-[#3F6DF5]"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span>Browse Found Items</span>
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="h-80 animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 p-8 dark:border-white/10 dark:bg-[#131934]/75" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div
          role="alert"
          className="rounded-2xl border border-[#FF6B6B]/40 bg-white/85 p-8 text-center backdrop-blur-md dark:bg-[#131934]/85"
        >
          <p className="text-base font-medium text-[#B91C1C] dark:text-[#FCA5A5]">{error}</p>
          {authRequired && (
            <Link
              to="/login"
              className="mt-4 inline-flex min-h-[42px] items-center rounded-full bg-[#4F7CFF] px-5 py-2 text-sm font-semibold text-white"
            >
              Sign in to verify ownership
            </Link>
          )}
          <button
            type="button"
            onClick={() => void loadQuestions()}
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#4F7CFF] px-5 py-2.5 text-sm font-semibold text-white"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  if (!item) {
    return (
      <div className="animate-page-enter relative z-10 mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-10 backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Item not found</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            We could not find a found report matching that identifier.
          </p>
          <Link
            to="/browse"
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Browse</span>
          </Link>
        </div>
      </div>
    );
  }

  if (item.status === 'Returned' && !verifiedResult) {
    return (
      <div className="animate-page-enter relative z-10 mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-10 backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Already Returned
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            "{item.title}" has already been returned to its owner. Verification is closed.
          </p>
          <Link
            to="/browse"
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Browse other items</span>
          </Link>
        </div>
      </div>
    );
  }

  if (verifiedResult) {
    return (
      <div className="animate-page-enter relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-[#2ECC71]/40 bg-white/90 p-8 text-center shadow-sm backdrop-blur-md dark:bg-[#131934]/90">
          <div className="mx-auto inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#2ECC71]/15 text-[#15803D] dark:text-[#2ECC71]">
            <CheckCircle2 className="h-9 w-9 animate-pop-check" aria-hidden="true" />
          </div>

          <h1 className="mt-4 text-3xl font-bold text-slate-900 dark:text-white">Verified</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Ownership was verified for <span className="font-semibold">{item.title}</span>. The
            listing is now in the anonymous handover process.
          </p>

          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              to="/browse"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3F6DF5]"
            >
              Back to Browse
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || locked || verifiedResult) return;

    const hasEmpty = answers.some((a) => !a.trim());
    if (hasEmpty) {
      setInlineError('Please answer every verification question before submitting.');
      return;
    }

    setInlineError(null);
    setSubmitting(true);

    try {
      const result = await submitClaim(item.id, answers);
      setAttemptsRemaining(result.attemptsRemaining);
      setLocked(result.locked);

      if (result.verified) {
        setVerifiedResult(result);
        setFeedbackMessage(null);
      } else {
        setFeedbackMessage(result.message);
        if (result.questions) {
          setQuestions(result.questions);
          setAnswers(result.questions.map(() => ''));
        }
      }
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to verify claim right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="animate-page-enter relative z-10 mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <Link
        to={`/item/${item.id}`}
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-[#4F7CFF] dark:text-slate-300 dark:hover:text-[#5EEAD4]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Item Details</span>
      </Link>

      <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-6 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85 sm:p-8">
        <div className="border-b border-slate-200/80 pb-5 dark:border-white/10">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#4F7CFF] dark:text-[#5EEAD4]">
            Ownership Verification
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {item.title}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{item.vagueDescription}</p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
            <span>
              Answers are checked privately and are never shown to the finder.
            </span>
          </div>

          <AttemptLimiter
            attemptsRemaining={attemptsRemaining}
            locked={locked}
            feedbackMessage={feedbackMessage}
          />

          {inlineError && (
            <div
              role="alert"
              aria-live="polite"
              className="rounded-xl border border-[#FF6B6B]/40 bg-[#FF6B6B]/10 px-4 py-3 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
            >
              {inlineError}
            </div>
          )}

          <div className="space-y-4">
            {questions.map((question, idx) => (
              <div key={idx}>
                <label
                  htmlFor={`claim-answer-${idx}`}
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  {idx + 1}. {question.prompt}
                </label>
                {question.type === 'MCQ' ? (
                  <select
                    id={`claim-answer-${idx}`}
                    disabled={locked || submitting}
                    value={answers[idx] ?? ''}
                    onChange={(event) => {
                      const value = event.target.value;
                      setAnswers((previous) => previous.map((answer, answerIndex) => answerIndex === idx ? value : answer));
                      if (inlineError) setInlineError(null);
                    }}
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3.5 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
                  >
                    <option value="">Choose an answer...</option>
                    {question.options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                ) : (
                  <input
                    id={`claim-answer-${idx}`}
                    type="text"
                    maxLength={100}
                    disabled={locked || submitting}
                    value={answers[idx] ?? ''}
                    onChange={(event) => {
                      const value = event.target.value;
                      setAnswers((previous) => previous.map((answer, answerIndex) => answerIndex === idx ? value : answer));
                      if (inlineError) setInlineError(null);
                    }}
                    placeholder="Type your answer..."
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3.5 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white dark:focus:border-[#5EEAD4]"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={locked || submitting}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4F7CFF]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#3F6DF5] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Verifying answers...' : 'Verify Ownership'}</span>
            </button>
          </div>
        </form>

      </div>
    </div>
  );
}
