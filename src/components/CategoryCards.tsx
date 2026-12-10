import { Link } from 'react-router-dom';
import {
  Backpack,
  FileBadge,
  KeyRound,
  Smartphone,
  Wallet,
  Watch,
  type LucideIcon,
} from 'lucide-react';
import type { CategoryCount, CategorySlug } from '../types';

export const CATEGORY_ICON_MAP: Record<CategorySlug, LucideIcon> = {
  electronics: Smartphone,
  wallets: Wallet,
  bags: Backpack,
  documents: FileBadge,
  keys: KeyRound,
  accessories: Watch,
};

interface CategoryCardsProps {
  categories: CategoryCount[];
  loading?: boolean;
}

export function CategoryCards({ categories, loading = false }: CategoryCardsProps) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-32 animate-pulse rounded-2xl border border-slate-200/70 bg-white/60 p-5 dark:border-white/10 dark:bg-white/5"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
      {categories.map((cat) => {
        const Icon = CATEGORY_ICON_MAP[cat.slug];
        return (
          <Link
            key={cat.slug}
            to={`/browse?category=${cat.slug}`}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/75 p-5 shadow-sm backdrop-blur-md transition-all duration-200 hover:-translate-y-1 hover:border-[#4F7CFF]/45 hover:shadow-lg hover:shadow-[#4F7CFF]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:border-white/10 dark:bg-[#131934]/75 dark:hover:border-[#5EEAD4]/45 dark:hover:shadow-[#5EEAD4]/10"
          >
            <div className="flex items-start justify-between gap-3">
              <span
                className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${cat.gradient} text-white shadow-sm transition-transform duration-200 group-hover:scale-105`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
                {cat.count === 0
                  ? 'No items yet'
                  : `${cat.count} ${cat.count === 1 ? 'item' : 'items'}`}
              </span>
            </div>

            <div className="mt-4">
              <h3 className="text-base font-semibold text-slate-900 transition-colors group-hover:text-[#4F7CFF] dark:text-white dark:group-hover:text-[#5EEAD4]">
                {cat.name}
              </h3>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {cat.description}
              </p>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
