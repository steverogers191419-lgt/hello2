import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import { getCategoryCounts, getCategoryCountsSync, subscribeItems } from '../services/api';
import type { CategoryCount, CategorySlug } from '../types';

export type SceneMode = 'hero' | 'steps' | 'dense';

interface SceneContextValue {
  isHome: boolean;
  isDenseRoute: boolean;
  stepsInView: boolean;
  setStepsInView: (inView: boolean) => void;
  targetIntensityRef: MutableRefObject<number>;
  sceneMode: SceneMode;
  categoryCounts: Record<CategorySlug, number>;
}

const SceneContext = createContext<SceneContextValue | null>(null);

const DENSE_ROUTE_PREFIXES = ['/browse', '/report-found', '/claim', '/finder-dashboard', '/item'];

function mapCounts(list: CategoryCount[]): Record<CategorySlug, number> {
  const result: Record<CategorySlug, number> = {
    electronics: 0,
    wallets: 0,
    bags: 0,
    documents: 0,
    keys: 0,
    accessories: 0,
  };
  for (const entry of list) {
    result[entry.slug] = entry.count;
  }
  return result;
}

export function SceneProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [stepsInView, setStepsInView] = useState(false);
  const [categoryCounts, setCategoryCounts] = useState<Record<CategorySlug, number>>(() =>
    mapCounts(getCategoryCountsSync())
  );

  const isHome = pathname === '/';
  const isDenseRoute = useMemo(
    () => DENSE_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix)),
    [pathname]
  );

  // Reset stepsInView when leaving Home
  useEffect(() => {
    if (!isHome) {
      setStepsInView(false);
    }
  }, [isHome]);

  // Keep 3D hero label item counts synced with in-memory item store
  useEffect(() => {
    const sync = () => setCategoryCounts(mapCounts(getCategoryCountsSync()));
    void getCategoryCounts().catch((error: unknown) => {
      console.error('Unable to load category counts.', error);
    });
    sync();
    return subscribeItems(sync);
  }, []);

  const sceneMode: SceneMode = isDenseRoute
    ? 'dense'
    : isHome && stepsInView
      ? 'steps'
      : 'hero';

  // Target intensity: 1.0 full sky, 0.55 on Home StepsTimeline, 0.35 on dense routes
  const targetIntensity = sceneMode === 'dense' ? 0.35 : sceneMode === 'steps' ? 0.55 : 1.0;
  const targetIntensityRef = useRef<number>(targetIntensity);
  targetIntensityRef.current = targetIntensity;

  const handleSetStepsInView = useCallback((inView: boolean) => {
    setStepsInView(inView);
  }, []);

  return (
    <SceneContext.Provider
      value={{
        isHome,
        isDenseRoute,
        stepsInView,
        setStepsInView: handleSetStepsInView,
        targetIntensityRef,
        sceneMode,
        categoryCounts,
      }}
    >
      {children}
    </SceneContext.Provider>
  );
}

export function useSceneContext(): SceneContextValue {
  const ctx = useContext(SceneContext);
  if (!ctx) {
    throw new Error('useSceneContext must be used within a SceneProvider');
  }
  return ctx;
}
