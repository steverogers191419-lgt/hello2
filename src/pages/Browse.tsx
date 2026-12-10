import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FilterX, PlusCircle, RefreshCw, Search } from 'lucide-react';
import { ItemCard } from '../components/ItemCard';
import {
  CAMPUS_PLACES,
  CATEGORIES,
  isValidCampusPlace,
  isValidCategorySlug,
} from '../data/categories';
import { getItems } from '../services/api';
import type { FoundItem } from '../types';

export function Browse() {
  const [searchParams, setSearchParams] = useSearchParams();

  const rawQ = (searchParams.get('q') ?? '').trim().slice(0, 80);
  const rawCategory = searchParams.get('category') ?? 'all';
  const rawPlace = searchParams.get('place') ?? 'all';

  const activeCategory = isValidCategorySlug(rawCategory) ? rawCategory : 'all';
  const activePlace = isValidCampusPlace(rawPlace) ? rawPlace : 'all';

  const [keywordInput, setKeywordInput] = useState(rawQ);
  const [items, setItems] = useState<FoundItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setKeywordInput(rawQ);
  }, [rawQ]);

  const fetchFiltered = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getItems({
        q: rawQ,
        category: activeCategory,
        place: activePlace,
      });
      setItems(data);
    } catch {
      setError('Could not fetch found items. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [rawQ, activeCategory, activePlace]);

  useEffect(() => {
    void fetchFiltered();
  }, [fetchFiltered]);

  const updateParams = (next: { q?: string; category?: string; place?: string }) => {
    const params = new URLSearchParams();
    const qVal = (next.q !== undefined ? next.q : rawQ).trim().slice(0, 80);
    const catVal = next.category !== undefined ? next.category : activeCategory;
    const placeVal = next.place !== undefined ? next.place : activePlace;

    if (qVal) params.set('q', qVal);
    if (catVal && catVal !== 'all') params.set('category', catVal);
    if (placeVal && placeVal !== 'all') params.set('place', placeVal);

    setSearchParams(params);
  };

  const clearFilters = () => {
    setKeywordInput('');
    setSearchParams(new URLSearchParams());
  };

  const hasActiveFilters = Boolean(rawQ || activeCategory !== 'all' || activePlace !== 'all');

  return (
    <div className="animate-page-enter relative z-10 mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            Browse Found Items
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            Only vague public descriptions are listed. Open an item to verify ownership privately.
          </p>
        </div>
        <span className="text-sm font-medium text-slate-600 tabular-nums dark:text-slate-300">
          {loading ? 'Loading items...' : `${items.length} ${items.length === 1 ? 'item' : 'items'} found`}
        </span>
      </div>

      {/* Filter Bar */}
      <div className="mb-8 rounded-2xl border border-slate-200/80 bg-white/80 p-4 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/80 sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateParams({ q: keywordInput });
            }}
            className="flex items-center gap-2 md:col-span-5"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <label htmlFor="browse-keyword" className="sr-only">
                Search by keyword
              </label>
              <input
                id="browse-keyword"
                type="search"
                maxLength={80}
                value={keywordInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setKeywordInput(val);
                  updateParams({ q: val });
                }}
                placeholder="Search keyword (max 80 chars)..."
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white/90 py-2 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white dark:focus:border-[#5EEAD4]"
              />
            </div>
          </form>

          <div className="md:col-span-3">
            <label htmlFor="browse-place" className="sr-only">
              Filter by campus place
            </label>
            <select
              id="browse-place"
              value={activePlace}
              onChange={(e) => updateParams({ place: e.target.value })}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white/90 px-3.5 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white dark:focus:border-[#5EEAD4]"
            >
              <option value="all">All places</option>
              {CAMPUS_PLACES.map((place) => (
                <option key={place} value={place}>
                  {place}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="browse-category" className="sr-only">
              Filter by category
            </label>
            <select
              id="browse-category"
              value={activeCategory}
              onChange={(e) => updateParams({ category: e.target.value })}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white/90 px-3.5 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white dark:focus:border-[#5EEAD4]"
            >
              <option value="all">All categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center md:col-span-2">
            <button
              type="button"
              onClick={clearFilters}
              disabled={!hasActiveFilters}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300/80 bg-slate-100/80 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-[#4F7CFF] hover:text-[#4F7CFF] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:border-[#5EEAD4] dark:hover:text-[#5EEAD4]"
            >
              <FilterX className="h-4 w-4" aria-hidden="true" />
              <span>Clear filters</span>
            </button>
          </div>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#FF6B6B]/40 bg-[#FF6B6B]/12 px-5 py-4 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchFiltered()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B6B]/40 bg-white/80 px-4 py-1.5 text-xs font-semibold text-slate-900 dark:bg-white/10 dark:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Results grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-60 animate-pulse rounded-2xl border border-slate-200/70 bg-white/60 p-5 dark:border-white/10 dark:bg-white/5"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white/80 px-6 py-14 text-center backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/80">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            No matching found items
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-300">
            Try widening your search keyword, switching campus locations, or clearing active filters.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#4F7CFF] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3F6DF5]"
            >
              <FilterX className="h-4 w-4" aria-hidden="true" />
              <span>Clear filters</span>
            </button>
            <Link
              to="/report-found"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-[#4F7CFF] hover:text-[#4F7CFF] dark:border-white/20 dark:text-white dark:hover:border-[#5EEAD4] dark:hover:text-[#5EEAD4]"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Report a found item</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <ItemCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
