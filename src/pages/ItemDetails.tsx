import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Lock, MapPin, RefreshCw, ShieldCheck } from 'lucide-react';
import { CATEGORY_ICON_MAP } from '../components/CategoryCards';
import { StatusBadge } from '../components/ItemCard';
import { CATEGORIES } from '../data/categories';
import { getItem } from '../services/api';
import type { FoundItem } from '../types';

export function ItemDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [item, setItem] = useState<FoundItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadItem = useCallback(async () => {
    if (!id) {
      setItem(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const found = await getItem(id);
      setItem(found);
    } catch {
      setError('Unable to load item details. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadItem();
  }, [loadItem]);

  if (loading) {
    return (
      <div className="relative z-10 mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <div className="h-80 animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 p-8 dark:border-white/10 dark:bg-[#131934]/75" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="relative z-10 mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <div
          role="alert"
          className="rounded-2xl border border-[#FF6B6B]/40 bg-white/85 p-8 text-center backdrop-blur-md dark:bg-[#131934]/85"
        >
          <p className="text-base font-medium text-[#B91C1C] dark:text-[#FCA5A5]">{error}</p>
          <button
            type="button"
            onClick={() => void loadItem()}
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
            This found report may have been removed or the link is no longer valid.
          </p>
          <button
            type="button"
            onClick={() => navigate('/browse')}
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3F6DF5]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Browse</span>
          </button>
        </div>
      </div>
    );
  }

  const category = CATEGORIES.find((c) => c.slug === item.categorySlug);
  const Icon = CATEGORY_ICON_MAP[item.categorySlug];
  const isReturned = item.status === 'Returned';

  return (
    <div className="animate-page-enter relative z-10 mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Link
        to="/browse"
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-[#4F7CFF] dark:text-slate-300 dark:hover:text-[#5EEAD4]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Browse Items</span>
      </Link>

      <article className="rounded-2xl border border-slate-200/80 bg-white/85 p-6 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span
              className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${
                category?.gradient ?? 'from-[#4F7CFF] to-[#5EEAD4]'
              } text-white shadow-sm`}
            >
              <Icon className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-wide text-[#4F7CFF] dark:text-[#5EEAD4]">
                {category?.name ?? 'Found Item'}
              </p>
              <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                {item.title}
              </h1>
            </div>
          </div>

          <StatusBadge status={item.status} />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-slate-200/80 py-3.5 text-sm text-slate-600 dark:border-white/10 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-4 w-4 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
            <span>{item.place}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <Calendar className="h-4 w-4 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
            <span>Found {item.dateDisplay}</span>
          </span>
        </div>

        <div className="mt-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Public Description
          </h2>
          <p className="mt-2 text-base leading-relaxed text-slate-800 dark:text-slate-100">
            {item.vagueDescription}
          </p>
        </div>

        <div className="mt-6 flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 text-sm text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
          <p>
            Private details and photos are never shown. Sign in to answer a private verification
            challenge only the owner can pass.
          </p>
        </div>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
          {isReturned ? (
            <>
              <button
                type="button"
                disabled
                className="inline-flex min-h-[44px] cursor-not-allowed items-center justify-center gap-2 rounded-full bg-slate-300 px-6 py-2.5 text-sm font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-400"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Claim this item</span>
              </button>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                This item has already been returned to its owner, so new claims are closed.
              </p>
            </>
          ) : (
            <Link
              to={`/claim/${item.id}`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#4F7CFF] px-7 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4F7CFF]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#3F6DF5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Claim this item</span>
            </Link>
          )}
        </div>
      </article>
    </div>
  );
}
