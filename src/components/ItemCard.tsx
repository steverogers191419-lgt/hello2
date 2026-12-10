import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Sparkles,
} from 'lucide-react';
import { CATEGORIES } from '../data/categories';
import type { FoundItem, ItemStatus } from '../types';
import { CATEGORY_ICON_MAP } from './CategoryCards';

export function StatusBadge({ status }: { status: ItemStatus }) {
  if (status === 'Available') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#2ECC71]/35 bg-[#2ECC71]/12 px-2.5 py-0.5 text-xs font-semibold text-[#15803D] dark:text-[#2ECC71]">
        <Sparkles className="h-3 w-3" aria-hidden="true" />
        <span>Available</span>
      </span>
    );
  }
  if (status === 'Claim in progress') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#4F7CFF]/35 bg-[#4F7CFF]/12 px-2.5 py-0.5 text-xs font-semibold text-[#335CE8] dark:text-[#7FA3FF]">
        <Clock className="h-3 w-3" aria-hidden="true" />
        <span>Claim in progress</span>
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-400/35 bg-slate-500/12 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      <span>Returned</span>
    </span>
  );
}

export function ItemCard({ item }: { item: FoundItem }) {
  const Icon = CATEGORY_ICON_MAP[item.categorySlug];
  const category = CATEGORIES.find((c) => c.slug === item.categorySlug);

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/80 p-5 shadow-sm backdrop-blur-md transition-all duration-200 hover:-translate-y-1 hover:border-[#4F7CFF]/45 hover:shadow-lg hover:shadow-[#4F7CFF]/10 dark:border-white/10 dark:bg-[#131934]/80 dark:hover:border-[#5EEAD4]/40 dark:hover:shadow-[#5EEAD4]/10">
      <div>
        <div className="flex items-start justify-between gap-3">
          <span
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${
              category?.gradient ?? 'from-[#4F7CFF] to-[#5EEAD4]'
            } text-white shadow-sm`}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <StatusBadge status={item.status} />
        </div>

        <h3 className="mt-4 line-clamp-2 text-base font-semibold text-slate-900 dark:text-white">
          {item.title}
        </h3>

        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {item.vagueDescription}
        </p>
      </div>

      <div className="mt-5 border-t border-slate-200/70 pt-3.5 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
            <span>{item.place}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{item.dateDisplay}</span>
          </span>
        </div>

        <Link
          to={`/item/${item.id}`}
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#335CE8] transition-colors hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:text-[#5EEAD4] dark:hover:text-white"
        >
          <span>View Details</span>
          <ArrowRight
            className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>
      </div>
    </article>
  );
}
