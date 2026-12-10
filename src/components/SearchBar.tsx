import { useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';

interface SearchBarProps {
  initialValue?: string;
  placeholder?: string;
  onSearch: (query: string) => void;
  buttonLabel?: string;
  className?: string;
}

export function SearchBar({
  initialValue = '',
  placeholder = 'Search by item, keyword or campus spot (e.g. Library, wallet)...',
  onSearch,
  buttonLabel = 'Search',
  className = '',
}: SearchBarProps) {
  const [value, setValue] = useState(initialValue);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSearch(value.trim().slice(0, 80));
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`pointer-events-auto flex w-full items-center gap-2 rounded-full border border-slate-200/80 bg-white/85 p-1.5 shadow-lg shadow-slate-900/5 backdrop-blur-md transition-colors duration-200 focus-within:border-[#4F7CFF] dark:border-white/15 dark:bg-[#141B35]/85 dark:shadow-black/30 dark:focus-within:border-[#5EEAD4] ${className}`}
    >
      <label htmlFor="hero-search-input" className="sr-only">
        Search found items
      </label>
      <Search
        className="ml-3.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-400"
        aria-hidden="true"
      />
      <input
        id="hero-search-input"
        type="search"
        maxLength={80}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-400"
      />
      <button
        type="submit"
        className="shrink-0 whitespace-nowrap rounded-full bg-[#4F7CFF] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#3F6DF5] hover:shadow-md hover:shadow-[#4F7CFF]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF]"
      >
        {buttonLabel}
      </button>
    </form>
  );
}
