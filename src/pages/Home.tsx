import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, PlusCircle, RefreshCw, Search } from 'lucide-react';
import { CategoryCards } from '../components/CategoryCards';
import { ItemCard } from '../components/ItemCard';
import { SearchBar } from '../components/SearchBar';
import { StepsTimeline } from '../components/StepsTimeline';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { getCategoryCounts, getItems } from '../services/api';
import type { CategoryCount, FoundItem } from '../types';

export function Home() {
  const navigate = useNavigate();
  const reducedMotion = useReducedMotion();

  const [categories, setCategories] = useState<CategoryCount[]>([]);
  const [recentItems, setRecentItems] = useState<FoundItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHomeData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cats, items] = await Promise.all([getCategoryCounts(), getItems()]);
      setCategories(cats);
      setRecentItems(items.slice(0, 4));
    } catch {
      setError('Unable to load campus items right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHomeData();
  }, [loadHomeData]);

  const handleHeroSearch = (query: string) => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    navigate(`/browse${params.toString() ? `?${params.toString()}` : ''}`);
  };

  const animClass = reducedMotion ? '' : 'animate-fade-slide-up';

  return (
    <div className="animate-page-enter">
      {/* 1. Hero (min-h 640px; text overlay pointer-events-none except real controls) */}
      <section className="pointer-events-none relative z-10 mx-auto flex min-h-[640px] w-full max-w-6xl flex-col items-center justify-center px-4 py-16 text-center sm:px-6">
        {/* Soft calm-zone radial scrim behind central hero text */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-1/2 -z-10 mx-auto h-[420px] max-w-3xl -translate-y-1/2 rounded-full bg-white/55 blur-3xl dark:bg-[#0B1020]/70"
        />

        <p
          className={`inline-flex items-center rounded-full border border-slate-300/70 bg-white/75 px-4 py-1.5 text-xs font-semibold tracking-wide text-slate-700 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-[#5EEAD4] ${animClass}`}
          style={reducedMotion ? undefined : { animationDelay: '60ms' }}
        >
          Report &rarr; Publish &rarr; Search &rarr; Verify &rarr; Handover
        </p>

        <h1
          className={`mt-6 max-w-3xl text-balance text-4xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-5xl lg:text-6xl ${animClass}`}
          style={reducedMotion ? undefined : { animationDelay: '160ms' }}
        >
          Lost Something?{' '}
          <span className="bg-gradient-to-r from-[#0F766E] via-[#4F7CFF] to-[#7C3AED] bg-clip-text text-transparent dark:from-[#5EEAD4] dark:via-[#4F7CFF] dark:to-[#C084FC]">
            Find It Here.
          </span>
        </h1>

        <p
          className={`mt-5 max-w-2xl text-base leading-relaxed text-slate-700 dark:text-slate-300 sm:text-lg ${animClass}`}
          style={reducedMotion ? undefined : { animationDelay: '260ms' }}
        >
          Search found items on campus and prove ownership safely. Only a vague description is
          ever public.
        </p>

        <div
          className={`pointer-events-auto mt-8 w-full max-w-xl ${animClass}`}
          style={reducedMotion ? undefined : { animationDelay: '360ms' }}
        >
          <SearchBar onSearch={handleHeroSearch} />
        </div>

        <div
          className={`pointer-events-auto mt-6 flex flex-wrap items-center justify-center gap-3.5 ${animClass}`}
          style={reducedMotion ? undefined : { animationDelay: '460ms' }}
        >
          <Link
            to="/browse"
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4F7CFF]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#3F6DF5] hover:shadow-lg hover:shadow-[#4F7CFF]/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF]"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span>Search the Directory</span>
          </Link>

          <Link
            to="/report-found"
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border border-slate-300/80 bg-white/80 px-6 py-2.5 text-sm font-semibold text-slate-800 shadow-sm backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-[#4F7CFF] hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:border-[#5EEAD4] dark:hover:text-[#5EEAD4]"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Report Found Item</span>
          </Link>
        </div>
      </section>

      {error && (
        <section className="relative z-10 mx-auto mb-8 max-w-6xl px-4 sm:px-6">
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#FF6B6B]/40 bg-[#FF6B6B]/12 px-5 py-4 text-sm text-[#B91C1C] backdrop-blur-md dark:text-[#FCA5A5]"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadHomeData()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B6B]/40 bg-white/80 px-4 py-1.5 text-xs font-semibold text-slate-900 hover:bg-white dark:bg-white/10 dark:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        </section>
      )}

      {/* 2. Browse Categories */}
      <section
        aria-labelledby="categories-heading"
        className="relative z-10 mx-auto w-full max-w-6xl px-4 py-10 sm:px-6"
      >
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="categories-heading"
              className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl"
            >
              Browse Categories
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
              Jump directly to active found items across campus by category.
            </p>
          </div>
          <Link
            to="/browse"
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#335CE8] hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:text-[#5EEAD4] dark:hover:text-white"
          >
            <span>All categories</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <CategoryCards categories={categories} loading={loading} />
      </section>

      {/* 3. From found to returned timeline */}
      <StepsTimeline />

      {/* 4. Recently Found */}
      <section
        aria-labelledby="recent-heading"
        className="relative z-10 mx-auto w-full max-w-6xl px-4 py-10 sm:px-6"
      >
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="recent-heading"
              className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl"
            >
              Recently Found
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
              The four latest belongings handed in across campus.
            </p>
          </div>
          <Link
            to="/browse"
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#335CE8] hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:text-[#5EEAD4] dark:hover:text-white"
          >
            <span>Browse all items</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-60 animate-pulse rounded-2xl border border-slate-200/70 bg-white/60 p-5 dark:border-white/10 dark:bg-white/5"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {recentItems.map((item) => (
              <ItemCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
