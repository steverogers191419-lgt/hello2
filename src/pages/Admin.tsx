import { Link } from 'react-router-dom';
import { Shield } from 'lucide-react';

export function Admin() {
  return (
    <div className="animate-page-enter relative z-10 mx-auto max-w-lg px-4 py-16 text-center sm:px-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-10 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85">
        <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#4F7CFF]/15 text-[#4F7CFF] dark:text-[#5EEAD4]">
          <Shield className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-2xl font-bold text-slate-900 dark:text-white">
          Administrators only
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Campus moderation and audit tools are restricted to authorized administrators.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3F6DF5]"
        >
          Back to Home
        </Link>
      </div>
    </div>
  );
}
