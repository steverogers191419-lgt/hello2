import { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useSceneContext } from '../context/SceneContext';
import { useReducedMotion } from '../hooks/useReducedMotion';

const STEPS = [
  {
    number: '01',
    title: 'Report',
    description: 'Finder adds the item and 2 to 3 private questions',
  },
  {
    number: '02',
    title: 'Publish',
    description: 'Only the vague description is public',
  },
  {
    number: '03',
    title: 'Search',
    description: 'Owner browses by keyword, place or category',
  },
  {
    number: '04',
    title: 'Verify',
    description: 'Every answer must match the stored hash',
  },
  {
    number: '05',
    title: 'Handover',
    description: 'Finder is notified; contact is released',
  },
];

export function StepsTimeline() {
  const sectionRef = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const [revealed, setRevealed] = useState(reducedMotion);
  const { setStepsInView } = useSceneContext();

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setStepsInView(entry.isIntersecting);
          if (entry.isIntersecting) {
            setRevealed(true);
          }
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      setStepsInView(false);
    };
  }, [setStepsInView]);

  return (
    <section
      ref={sectionRef}
      aria-labelledby="steps-heading"
      className="relative z-10 mx-auto w-full max-w-6xl px-4 py-12 sm:px-6"
    >
      <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-6 shadow-sm backdrop-blur-md transition-colors duration-300 dark:border-white/10 dark:bg-[#11172E]/82 sm:p-8">
        <div className="mb-7 max-w-xl">
          <h2
            id="steps-heading"
            className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl"
          >
            From found to returned
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Five privacy-safe steps designed so belongings return only to their rightful owner.
          </p>
        </div>

        {/* Horizontal chevron row on desktop, vertical list on mobile */}
        <ol className="flex flex-col gap-3 lg:flex-row lg:items-stretch lg:gap-2">
          {STEPS.map((step, idx) => (
            <li
              key={step.number}
              className="flex flex-1 flex-col lg:flex-row lg:items-center"
              style={
                reducedMotion
                  ? undefined
                  : {
                      opacity: revealed ? 1 : 0,
                      transform: revealed ? 'translateY(0)' : 'translateY(14px)',
                      transition: `opacity 450ms ease ${idx * 85}ms, transform 450ms cubic-bezier(0.16, 1, 0.3, 1) ${
                        idx * 85
                      }ms`,
                    }
              }
            >
              <div className="flex flex-1 flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/85 p-4 dark:border-white/10 dark:bg-white/5">
                <span className="text-xs font-bold tracking-wider text-[#4F7CFF] tabular-nums dark:text-[#5EEAD4]">
                  {step.number}
                </span>
                <div className="mt-2">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {step.description}
                  </p>
                </div>
              </div>

              {idx < STEPS.length - 1 && (
                <div
                  aria-hidden="true"
                  className="hidden shrink-0 items-center justify-center px-0.5 text-slate-400 dark:text-slate-500 lg:flex"
                >
                  <ChevronRight className="h-5 w-5" />
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
