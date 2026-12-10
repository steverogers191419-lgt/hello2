import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { MapPin, Menu, X } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

const PRIMARY_LINKS = [
  { to: '/', label: 'Home', end: true },
  { to: '/browse', label: 'Browse Items', end: false },
  { to: '/report-found', label: 'Report Found', end: false },
  { to: '/claim', label: 'Claim & Verify', end: false },
  { to: '/finder-dashboard', label: 'Finder Dashboard', end: false },
];

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();

  // Close mobile menu on navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Close mobile menu on Escape key
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  return (
    <header className="sticky top-3 z-40 mx-auto w-full max-w-6xl px-3 sm:px-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-2.5 shadow-lg shadow-slate-900/5 backdrop-blur-md transition-colors duration-300 dark:border-white/15 dark:bg-[#11172E]/80 dark:shadow-black/30">
        <div className="flex items-center justify-between gap-3 md:gap-4">
          {/* Left: Brand logo with map-pin icon */}
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2 rounded-xl py-1 pr-2 text-base font-bold tracking-tight text-slate-900 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:text-white"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#4F7CFF] to-[#5EEAD4] text-white shadow-sm">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>Lost &amp; Found</span>
          </Link>

          {/* Center & Action links (Desktop >= 768px) */}
          <nav
            aria-label="Main navigation"
            className="hidden items-center gap-1.5 md:flex lg:gap-3"
          >
            {PRIMARY_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `shrink-0 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] lg:px-2.5 lg:text-sm ${
                    isActive
                      ? 'bg-[#4F7CFF]/12 text-[#335CE8] dark:bg-[#5EEAD4]/15 dark:text-[#5EEAD4]'
                      : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}

            <NavLink
              to="/login"
              className={({ isActive }) =>
                `ml-1 shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] lg:px-4 lg:text-sm ${
                  isActive
                    ? 'border-[#4F7CFF] bg-[#4F7CFF] text-white dark:border-[#5EEAD4] dark:bg-[#5EEAD4] dark:text-[#0B1020]'
                    : 'border-slate-300 text-slate-800 hover:-translate-y-0.5 hover:border-[#4F7CFF] hover:text-[#4F7CFF] dark:border-white/25 dark:text-white dark:hover:border-[#5EEAD4] dark:hover:text-[#5EEAD4]'
                }`
              }
            >
              Login / Profile
            </NavLink>
          </nav>

          {/* Right: Theme toggle + Mobile menu button */}
          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-panel"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-300/70 bg-white/70 text-slate-800 transition-colors hover:border-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:border-white/15 dark:bg-white/10 dark:text-white md:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Slide-down mobile panel (< 768px) */}
        {mobileOpen && (
          <nav
            id="mobile-nav-panel"
            aria-label="Mobile navigation"
            className="mt-3 flex flex-col gap-1 border-t border-slate-200/80 pt-3 dark:border-white/10 md:hidden"
          >
            {PRIMARY_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#4F7CFF]/12 text-[#335CE8] dark:bg-[#5EEAD4]/15 dark:text-[#5EEAD4]'
                      : 'text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-white/10'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <NavLink
              to="/login"
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `mt-1 flex min-h-[44px] items-center justify-center rounded-full border px-4 text-sm font-semibold transition-colors ${
                  isActive
                    ? 'border-[#4F7CFF] bg-[#4F7CFF] text-white dark:border-[#5EEAD4] dark:bg-[#5EEAD4] dark:text-[#0B1020]'
                    : 'border-slate-300 text-slate-800 dark:border-white/25 dark:text-white'
                }`
              }
            >
              Login / Profile
            </NavLink>
          </nav>
        )}
      </div>
    </header>
  );
}
