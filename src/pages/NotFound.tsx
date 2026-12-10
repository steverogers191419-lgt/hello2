import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export function NotFound() {
  return (
    <div className="animate-page-enter relative z-10 mx-auto max-w-lg px-4 py-16 text-center sm:px-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-10 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85">
        <p className="text-sm font-bold tracking-wider text-[#4F7CFF] tabular-nums dark:text-[#5EEAD4]">
          404
        </p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          The page you are looking for does not exist or may have been moved.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3F6DF5]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
      </div>
    </div>
  );
}
