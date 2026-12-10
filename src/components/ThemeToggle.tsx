import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-300/70 bg-white/70 text-slate-700 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#4F7CFF]/50 hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:border-[#5EEAD4]/50 dark:hover:text-[#5EEAD4]"
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
