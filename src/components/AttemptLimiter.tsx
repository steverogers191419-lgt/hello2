import { AlertTriangle, Lock, ShieldCheck } from 'lucide-react';

interface AttemptLimiterProps {
  maxAttempts?: number;
  attemptsRemaining: number;
  locked: boolean;
  feedbackMessage: string | null;
}

export function AttemptLimiter({
  maxAttempts = 3,
  attemptsRemaining,
  locked,
  feedbackMessage,
}: AttemptLimiterProps) {
  const used = maxAttempts - attemptsRemaining;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 text-sm dark:border-white/10 dark:bg-white/5">
        <div className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
          {locked ? (
            <Lock className="h-4 w-4 text-[#FF6B6B]" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
          )}
          <span>Verification attempts remaining</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: maxAttempts }).map((_, idx) => {
              const isSpent = idx < used;
              return (
                <span
                  key={idx}
                  className={`h-2.5 w-6 rounded-full transition-colors ${
                    isSpent
                      ? 'bg-[#FF6B6B]'
                      : 'bg-[#2ECC71]/75 dark:bg-[#5EEAD4]/75'
                  }`}
                />
              );
            })}
          </div>
          <span className="text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-200">
            {attemptsRemaining} / {maxAttempts}
          </span>
        </div>
      </div>

      {feedbackMessage && (
        <div
          role="alert"
          aria-live="polite"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
            locked
              ? 'border-[#FF6B6B]/45 bg-[#FF6B6B]/12 text-[#B91C1C] dark:text-[#FF8E8E]'
              : 'border-[#FF6B6B]/35 bg-[#FF6B6B]/10 text-[#B91C1C] dark:text-[#FCA5A5]'
          }`}
        >
          {locked ? (
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedbackMessage}</span>
        </div>
      )}
    </div>
  );
}
