import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { useNavigate } from 'react-router-dom';
import * as THREE from 'three';
import {
  Backpack,
  BadgeCheck,
  Headphones,
  KeyRound,
  Smartphone,
  Umbrella,
  Wallet,
} from 'lucide-react';
import { ErrorBoundary } from './ErrorBoundary';
import { FloatingItem, type FloatingItemConfig, type HoveredHeroInfo } from './FloatingItem';
import type { ModelKind, ModelPalette } from './ItemModels';
import { useSceneContext } from '../context/SceneContext';
import { useIsTouch } from '../hooks/useIsTouch';
import { isInteractiveDomTarget, usePointerState } from '../hooks/usePointerState';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useScrollState } from '../hooks/useScrollState';
import { useTheme } from '../hooks/useTheme';
import { useWebGLSupport } from '../hooks/useWebGLSupport';
import type { CategorySlug } from '../types';

const VIRTUAL_SPAN = 4.6;

const PALETTES: ModelPalette[] = [
  { primary: '#4F7CFF', secondary: '#1E293B', accent: '#5EEAD4', metal: '#E2E8F0' },
  { primary: '#6366F1', secondary: '#312E81', accent: '#38BDF8', metal: '#CBD5E1' },
  { primary: '#8B5CF6', secondary: '#4C1D95', accent: '#5EEAD4', metal: '#E2E8F0' },
  { primary: '#0EA5E9', secondary: '#0F172A', accent: '#2ECC71', metal: '#F1F5F9' },
  { primary: '#2ECC71', secondary: '#064E3B', accent: '#5EEAD4', metal: '#E2E8F0' },
  { primary: '#F59E0B', secondary: '#78350F', accent: '#FF6B6B', metal: '#FDE68A' },
  { primary: '#38BDF8', secondary: '#1E3A8A', accent: '#A78BFA', metal: '#E2E8F0' },
  { primary: '#EC4899', secondary: '#831843', accent: '#5EEAD4', metal: '#F8FAFC' },
];

const ALL_ITEMS_LAYOUT: Array<{
  kind: ModelKind;
  layer: 'far' | 'mid' | 'near';
  xNorm: number;
  yVirtual: number;
  scale: number;
  paletteIdx: number;
}> = [
  // First viewport (hero framing — leaves central text calm zone clear)
  { kind: 'wallet', layer: 'mid', xNorm: -0.78, yVirtual: 0.25, scale: 0.96, paletteIdx: 2 },
  { kind: 'smartphone', layer: 'near', xNorm: 0.78, yVirtual: 0.22, scale: 1.02, paletteIdx: 0 },
  { kind: 'headphones', layer: 'mid', xNorm: -0.68, yVirtual: 0.72, scale: 0.94, paletteIdx: 6 },
  { kind: 'keyring', layer: 'near', xNorm: 0.7, yVirtual: 0.75, scale: 0.96, paletteIdx: 5 },
  { kind: 'idcard', layer: 'far', xNorm: -0.34, yVirtual: 0.14, scale: 0.72, paletteIdx: 3 },
  { kind: 'backpack', layer: 'far', xNorm: 0.36, yVirtual: 0.84, scale: 0.68, paletteIdx: 1 },
  { kind: 'waterbottle', layer: 'far', xNorm: 0.18, yVirtual: 0.12, scale: 0.66, paletteIdx: 4 },

  // Second viewport (Categories & Steps zone)
  { kind: 'umbrella', layer: 'mid', xNorm: -0.74, yVirtual: 1.24, scale: 0.9, paletteIdx: 7 },
  { kind: 'backpack', layer: 'near', xNorm: 0.76, yVirtual: 1.38, scale: 0.95, paletteIdx: 0 },
  { kind: 'idcard', layer: 'mid', xNorm: -0.42, yVirtual: 1.56, scale: 0.88, paletteIdx: 4 },
  { kind: 'smartphone', layer: 'far', xNorm: 0.42, yVirtual: 1.72, scale: 0.68, paletteIdx: 1 },
  { kind: 'wallet', layer: 'far', xNorm: -0.82, yVirtual: 1.88, scale: 0.7, paletteIdx: 5 },

  // Third viewport
  { kind: 'headphones', layer: 'near', xNorm: 0.72, yVirtual: 2.22, scale: 1.0, paletteIdx: 2 },
  { kind: 'waterbottle', layer: 'mid', xNorm: -0.72, yVirtual: 2.38, scale: 0.9, paletteIdx: 3 },
  { kind: 'keyring', layer: 'mid', xNorm: 0.28, yVirtual: 2.6, scale: 0.86, paletteIdx: 5 },
  { kind: 'umbrella', layer: 'far', xNorm: -0.34, yVirtual: 2.78, scale: 0.66, paletteIdx: 0 },
  { kind: 'backpack', layer: 'far', xNorm: 0.8, yVirtual: 2.95, scale: 0.68, paletteIdx: 4 },

  // Fourth & Fifth viewport
  { kind: 'idcard', layer: 'near', xNorm: -0.76, yVirtual: 3.3, scale: 0.96, paletteIdx: 6 },
  { kind: 'wallet', layer: 'mid', xNorm: 0.68, yVirtual: 3.48, scale: 0.92, paletteIdx: 1 },
  { kind: 'smartphone', layer: 'mid', xNorm: -0.28, yVirtual: 3.74, scale: 0.88, paletteIdx: 3 },
  { kind: 'waterbottle', layer: 'near', xNorm: 0.74, yVirtual: 3.98, scale: 0.94, paletteIdx: 2 },
  { kind: 'keyring', layer: 'far', xNorm: -0.66, yVirtual: 4.22, scale: 0.72, paletteIdx: 7 },
];

function buildItemConfigs(isLowPower: boolean): FloatingItemConfig[] {
  const source = isLowPower
    ? ALL_ITEMS_LAYOUT.filter((_, idx) => idx % 2 === 0 || idx < 4).slice(0, 12)
    : ALL_ITEMS_LAYOUT;

  return source.map((entry, i) => {
    const zBase =
      entry.layer === 'far'
        ? -9.5 - (i % 3) * 0.8
        : entry.layer === 'mid'
          ? -4.6 - (i % 3) * 0.5
          : -1.6 - (i % 2) * 0.4;

    return {
      id: `float-${i}-${entry.kind}`,
      kind: entry.kind,
      palette: PALETTES[entry.paletteIdx % PALETTES.length],
      layer: entry.layer,
      xNorm: entry.xNorm,
      yVirtual: entry.yVirtual,
      z: zBase,
      baseScale: entry.scale,
      rotSpeed: [
        ((i % 2 === 0 ? 1 : -1) * (0.14 + (i % 4) * 0.04)),
        ((i % 3 === 0 ? -1 : 1) * (0.2 + (i % 5) * 0.04)),
        ((i % 2 === 0 ? -1 : 1) * 0.08),
      ],
      floatSpeed: 0.55 + (i % 5) * 0.14,
      floatAmp: 0.18 + (i % 3) * 0.07,
      phase: i * 1.17,
      initialRot: [0.22 * (i % 4), 0.55 * (i % 5), 0.14 * ((i % 3) - 1)],
    };
  });
}

function StarField({
  count,
  isDark,
  reducedMotion,
}: {
  count: number;
  isDark: boolean;
  reducedMotion: boolean;
}) {
  const pointsRef = useRef<THREE.Points>(null);

  const { geometry, material } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random spread for zero flicker across theme toggles
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin(i * 78.233) * 43758.5453;
      const s3 = Math.sin(i * 45.164) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const r3 = s3 - Math.floor(s3);

      positions[i * 3] = (r1 - 0.5) * 42;
      positions[i * 3 + 1] = (r2 - 0.5) * 28;
      positions[i * 3 + 2] = -14 - r3 * 6;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      size: isDark ? 0.085 : 0.065,
      color: isDark ? '#CBD5FF' : '#94A3B8',
      transparent: true,
      opacity: isDark ? 0.72 : 0.32,
      sizeAttenuation: true,
      depthWrite: false,
    });
    return { geometry: geo, material: mat };
  }, [count, isDark]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((state) => {
    if (reducedMotion || !pointsRef.current) return;
    const t = state.clock.elapsedTime;
    material.opacity = (isDark ? 0.62 : 0.28) + Math.sin(t * 1.4) * 0.1;
  });

  return <points ref={pointsRef} geometry={geometry} material={material} />;
}

interface RegisteredHeroTarget {
  id: string;
  getWorldPos: () => THREE.Vector3 | null;
  slug: CategorySlug;
  label: string;
}

const _projVec = new THREE.Vector3();

function SceneRig({
  isDark,
  isLowPower,
  reducedMotion,
  isHome,
  isTouch,
  targetIntensityRef,
  pointerRef,
  scrollRef,
  onHoverChange,
  onItemClicked,
}: {
  isDark: boolean;
  isLowPower: boolean;
  reducedMotion: boolean;
  isHome: boolean;
  isTouch: boolean;
  targetIntensityRef: React.MutableRefObject<number>;
  pointerRef: React.MutableRefObject<ReturnType<typeof usePointerState>['current']>;
  scrollRef: React.MutableRefObject<ReturnType<typeof useScrollState>['current']>;
  onHoverChange: (info: HoveredHeroInfo | null) => void;
  onItemClicked: (slug: CategorySlug, label: string, id: string, screenX: number, screenY: number) => void;
}) {
  const { scene, camera, size } = useThree();
  const intensityRef = useRef(targetIntensityRef.current);
  const hoveredIdRef = useRef<string | null>(null);
  const lastEmittedHoverRef = useRef<string | null>(null);
  const pulsedIdRef = useRef<{ id: string; until: number } | null>(null);
  const targetsMapRef = useRef<Map<string, RegisteredHeroTarget>>(new Map());
  const fogColorRef = useRef(new THREE.Color(isDark ? '#0B1020' : '#EEF2FF'));

  const itemConfigs = useMemo(() => buildItemConfigs(isLowPower), [isLowPower]);

  const registerItem = useCallback(
    (id: string, getWorldPos: () => THREE.Vector3 | null, slug: CategorySlug, label: string) => {
      targetsMapRef.current.set(id, { id, getWorldPos, slug, label });
    },
    []
  );

  const unregisterItem = useCallback((id: string) => {
    targetsMapRef.current.delete(id);
  }, []);

  // Theme fog smoothly blended without remounting
  const targetFogHex = isDark ? '#0B1020' : '#EEF2FF';

  // Handle click & touch tap in Home hero
  useEffect(() => {
    if (!isHome) {
      hoveredIdRef.current = null;
      if (lastEmittedHoverRef.current !== null) {
        lastEmittedHoverRef.current = null;
        onHoverChange(null);
      }
      return;
    }

    const findNearestScreenItem = (clientX: number, clientY: number) => {
      let best: { target: RegisteredHeroTarget; dist: number; sx: number; sy: number } | null = null;
      const maxPixelRadius = isTouch ? 86 : 74;

      targetsMapRef.current.forEach((target) => {
        const wp = target.getWorldPos();
        if (!wp) return;
        _projVec.copy(wp).project(camera);
        if (_projVec.z > 1) return;
        const sx = ((_projVec.x + 1) * 0.5) * size.width;
        const sy = ((-_projVec.y + 1) * 0.5) * size.height;
        const d = Math.hypot(sx - clientX, sy - clientY);
        if (d < maxPixelRadius && (!best || d < best.dist)) {
          best = { target, dist: d, sx, sy };
        }
      });

      return best as { target: RegisteredHeroTarget; dist: number; sx: number; sy: number } | null;
    };

    const handleClick = (e: MouseEvent) => {
      if (isTouch) return;
      if (!scrollRef.current.isInHero) return;
      if (isInteractiveDomTarget(document.elementFromPoint(e.clientX, e.clientY) ?? e.target)) {
        return;
      }
      const nearest = findNearestScreenItem(e.clientX, e.clientY);
      if (nearest) {
        pulsedIdRef.current = { id: nearest.target.id, until: performance.now() + 200 };
        onItemClicked(
          nearest.target.slug,
          nearest.target.label,
          nearest.target.id,
          nearest.sx,
          nearest.sy
        );
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (!isTouch || !scrollRef.current.isInHero || e.touches.length === 0) return;
      const touch = e.touches[0];
      if (
        isInteractiveDomTarget(
          document.elementFromPoint(touch.clientX, touch.clientY) ?? e.target
        )
      ) {
        return;
      }
      const nearest = findNearestScreenItem(touch.clientX, touch.clientY);
      if (nearest) {
        hoveredIdRef.current = nearest.target.id;
        pulsedIdRef.current = { id: nearest.target.id, until: performance.now() + 200 };
        onItemClicked(
          nearest.target.slug,
          nearest.target.label,
          nearest.target.id,
          nearest.sx,
          nearest.sy
        );
      } else {
        hoveredIdRef.current = null;
        lastEmittedHoverRef.current = null;
        onHoverChange(null);
      }
    };

    window.addEventListener('click', handleClick);
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('touchstart', handleTouchStart);
    };
  }, [camera, isHome, isTouch, onHoverChange, onItemClicked, scrollRef, size.height, size.width]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    // Smooth ~600ms route/section intensity transition
    intensityRef.current = THREE.MathUtils.damp(
      intensityRef.current,
      targetIntensityRef.current,
      6.5,
      delta
    );

    // Smooth theme fog color transition (300ms feel)
    fogColorRef.current.lerp(new THREE.Color(targetFogHex), Math.min(1, delta * 9));
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(fogColorRef.current);
    }

    // Hero hover proximity detection (desktop mouse only; touch handled in touchstart)
    if (!isTouch) {
      const p = pointerRef.current;
      const canHover = isHome && scrollRef.current.isInHero && p.active && !p.isOverDomControl;

      if (!canHover) {
        hoveredIdRef.current = null;
        if (lastEmittedHoverRef.current !== null) {
          lastEmittedHoverRef.current = null;
          onHoverChange(null);
        }
      } else {
        let bestId: string | null = null;
        let bestDist = 76;
        let bestSlug: CategorySlug = 'electronics';
        let bestLabel = 'Electronics';
        let bestX = 0;
        let bestY = 0;

        targetsMapRef.current.forEach((target) => {
          const wp = target.getWorldPos();
          if (!wp) return;
          _projVec.copy(wp).project(camera);
          if (_projVec.z > 1) return;
          const sx = ((_projVec.x + 1) * 0.5) * size.width;
          const sy = ((-_projVec.y + 1) * 0.5) * size.height;
          const d = Math.hypot(sx - p.clientX, sy - p.clientY);
          if (d < bestDist) {
            bestDist = d;
            bestId = target.id;
            bestSlug = target.slug;
            bestLabel = target.label;
            bestX = sx;
            bestY = sy;
          }
        });

        hoveredIdRef.current = bestId;
        if (bestId !== lastEmittedHoverRef.current) {
          lastEmittedHoverRef.current = bestId;
          if (bestId) {
            onHoverChange({
              id: bestId,
              categorySlug: bestSlug,
              categoryLabel: bestLabel,
              screenX: bestX,
              screenY: bestY,
            });
          } else {
            onHoverChange(null);
          }
        }
      }
    }
  });

  return (
    <>
      <fog attach="fog" args={[targetFogHex, 14, 29]} />
      <ambientLight intensity={isDark ? 0.45 : 0.72} color={isDark ? '#CBD5FF' : '#FFFFFF'} />
      <hemisphereLight
        args={[isDark ? '#818CF8' : '#E0E7FF', isDark ? '#0F172A' : '#CBD5E1', isDark ? 0.55 : 0.7]}
      />
      <directionalLight
        position={[6, 8, 7]}
        intensity={isDark ? 1.15 : 1.35}
        color={isDark ? '#F8FAFC' : '#FFF7ED'}
      />
      <directionalLight
        position={[-7, -4, -3]}
        intensity={isDark ? 0.55 : 0.35}
        color="#5EEAD4"
      />

      {/* Procedural studio reflections via drei Lightformer (zero external HDR URLs) */}
      <Environment resolution={128}>
        <Lightformer
          form="rect"
          intensity={isDark ? 1.8 : 2.4}
          position={[0, 6, 4]}
          scale={[12, 4, 1]}
          color="#FFFFFF"
        />
        <Lightformer
          form="circle"
          intensity={1.4}
          position={[-6, 2, 2]}
          scale={5}
          color="#5EEAD4"
        />
        <Lightformer
          form="rect"
          intensity={1.2}
          position={[6, -3, 2]}
          scale={[6, 6, 1]}
          color="#4F7CFF"
        />
      </Environment>

      <StarField
        count={isLowPower ? 40 : 120}
        isDark={isDark}
        reducedMotion={reducedMotion}
      />

      {itemConfigs.map((cfg) => (
        <FloatingItem
          key={cfg.id}
          config={cfg}
          virtualSpan={VIRTUAL_SPAN}
          pointerRef={pointerRef}
          scrollRef={scrollRef}
          intensityRef={intensityRef}
          hoveredIdRef={hoveredIdRef}
          pulsedIdRef={pulsedIdRef}
          isLowPower={isLowPower}
          reducedMotion={reducedMotion}
          isHome={isHome}
          onRegisterItem={registerItem}
          onUnregisterItem={unregisterItem}
        />
      ))}
    </>
  );
}

function NoWebGLFallback({
  isDark,
  reducedMotion,
}: {
  isDark: boolean;
  reducedMotion: boolean;
}) {
  const icons = [
    { Icon: Smartphone, top: '14%', left: '10%', delay: '0s' },
    { Icon: Wallet, top: '22%', left: '84%', delay: '1.1s' },
    { Icon: Headphones, top: '58%', left: '8%', delay: '2.2s' },
    { Icon: KeyRound, top: '65%', left: '86%', delay: '0.7s' },
    { Icon: BadgeCheck, top: '38%', left: '90%', delay: '1.8s' },
    { Icon: Backpack, top: '80%', left: '15%', delay: '2.8s' },
    { Icon: Umbrella, top: '44%', left: '5%', delay: '1.5s' },
  ];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-colors duration-300"
      style={{
        background: isDark
          ? 'radial-gradient(circle at 20% 18%, rgba(79, 124, 255, 0.16), transparent 45%), radial-gradient(circle at 80% 78%, rgba(94, 234, 212, 0.1), transparent 48%), linear-gradient(160deg, #0B1020 0%, #1B1B3A 100%)'
          : 'radial-gradient(circle at 20% 18%, rgba(79, 124, 255, 0.12), transparent 48%), radial-gradient(circle at 80% 78%, rgba(139, 92, 246, 0.1), transparent 48%), linear-gradient(160deg, #F6F8FC 0%, #EAEFFE 100%)',
      }}
    >
      {icons.map(({ Icon, top, left, delay }, idx) => (
        <div
          key={idx}
          className={`absolute rounded-2xl border p-3.5 ${
            reducedMotion ? '' : 'animate-float-slow'
          } ${
            isDark
              ? 'border-white/10 bg-white/5 text-[#5EEAD4]/40'
              : 'border-slate-300/60 bg-white/50 text-[#4F7CFF]/45'
          }`}
          style={{ top, left, animationDelay: delay }}
        >
          <Icon className="h-7 w-7" />
        </div>
      ))}
    </div>
  );
}

export function FloatingScene() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const webgl = useWebGLSupport();
  const reducedMotion = useReducedMotion();
  const isTouch = useIsTouch();
  const pointerRef = usePointerState();
  const scrollRef = useScrollState();
  const { isHome, sceneMode, targetIntensityRef, categoryCounts } = useSceneContext();
  const navigate = useNavigate();

  const [contextLost, setContextLost] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [tabHidden, setTabHidden] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [hoveredInfo, setHoveredInfo] = useState<HoveredHeroInfo | null>(null);

  const touchTapRef = useRef<{ id: string; timer: number } | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      setTabHidden(document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    return () => {
      if (touchTapRef.current) {
        window.clearTimeout(touchTapRef.current.timer);
      }
    };
  }, []);

  const handleItemClicked = useCallback(
    (slug: CategorySlug, label: string, id: string, screenX: number, screenY: number) => {
      if (isTouch) {
        // First tap shows label for 2s; second tap on same object navigates
        if (touchTapRef.current && touchTapRef.current.id === id) {
          window.clearTimeout(touchTapRef.current.timer);
          touchTapRef.current = null;
          setHoveredInfo(null);
          navigate(`/browse?category=${slug}`);
          return;
        }
        if (touchTapRef.current) {
          window.clearTimeout(touchTapRef.current.timer);
        }
        setHoveredInfo({ id, categorySlug: slug, categoryLabel: label, screenX, screenY });
        const timer = window.setTimeout(() => {
          setHoveredInfo(null);
          touchTapRef.current = null;
        }, 2000);
        touchTapRef.current = { id, timer };
      } else {
        window.setTimeout(() => {
          navigate(`/browse?category=${slug}`);
        }, 160);
      }
    },
    [isTouch, navigate]
  );

  // Update body cursor cleanly when hovering a hero 3D object
  useEffect(() => {
    if (!isTouch && hoveredInfo) {
      document.body.style.cursor = 'pointer';
      return () => {
        document.body.style.cursor = '';
      };
    }
    return undefined;
  }, [hoveredInfo, isTouch]);

  const fallback = <NoWebGLFallback isDark={isDark} reducedMotion={reducedMotion} />;
  const showFallback = !webgl.supported || contextLost;

  const hoverCount = hoveredInfo ? categoryCounts[hoveredInfo.categorySlug] ?? 0 : 0;

  return (
    <>
      {/* Base atmospheric gradient backdrop (always present behind canvas and during suspense) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-colors duration-300"
        style={{
          background: isDark
            ? 'radial-gradient(circle at 22% 16%, rgba(79, 124, 255, 0.2), transparent 46%), radial-gradient(circle at 82% 76%, rgba(94, 234, 212, 0.1), transparent 48%), linear-gradient(155deg, #0B1020 0%, #131633 52%, #1B1B3A 100%)'
            : 'radial-gradient(circle at 22% 16%, rgba(79, 124, 255, 0.14), transparent 46%), radial-gradient(circle at 82% 76%, rgba(139, 92, 246, 0.1), transparent 48%), linear-gradient(155deg, #F6F8FC 0%, #EDF1FC 55%, #E6EBFA 100%)',
        }}
      />

      {showFallback ? (
        fallback
      ) : (
        <ErrorBoundary fallback={fallback}>
          <div
            aria-hidden="true"
            className={`pointer-events-none fixed inset-0 z-0 transition-opacity duration-700 ${
              canvasReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <Suspense fallback={null}>
              <Canvas
                dpr={[1, 1.5]}
                frameloop={tabHidden ? 'never' : 'always'}
                camera={{ position: [0, 0, 10], fov: 45, near: 0.1, far: 60 }}
                gl={{
                  antialias: !webgl.isSoftwareGl,
                  alpha: true,
                  powerPreference: 'high-performance',
                }}
                onCreated={({ gl }) => {
                  setCanvasReady(true);
                  const dom = gl.domElement;
                  dom.addEventListener('webglcontextlost', (e) => {
                    e.preventDefault();
                    setContextLost(true);
                  });
                  dom.addEventListener('webglcontextrestored', () => {
                    setContextLost(false);
                  });
                }}
              >
                <SceneRig
                  isDark={isDark}
                  isLowPower={webgl.isLowPower}
                  reducedMotion={reducedMotion}
                  isHome={isHome}
                  isTouch={isTouch}
                  targetIntensityRef={targetIntensityRef}
                  pointerRef={pointerRef}
                  scrollRef={scrollRef}
                  onHoverChange={setHoveredInfo}
                  onItemClicked={handleItemClicked}
                />
              </Canvas>
            </Suspense>
          </div>
        </ErrorBoundary>
      )}

      {/* Calm-zone & dense-page scrim (transitions smoothly over 600ms on route/section change) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[1] transition-opacity duration-600 ${
          sceneMode === 'dense'
            ? isDark
              ? 'bg-[#0B1020]/60 opacity-100'
              : 'bg-[#F6F8FC]/65 opacity-100'
            : sceneMode === 'steps'
              ? isDark
                ? 'bg-[#0B1020]/35 opacity-100'
                : 'bg-[#F6F8FC]/40 opacity-100'
              : 'opacity-0'
        }`}
      />

      {/* Frosted glass hover/tap label pill for interactive Home hero objects */}
      {hoveredInfo && isHome && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-20 -translate-x-1/2 -translate-y-full pb-3 transition-opacity duration-150"
          style={{
            left: `${Math.min(Math.max(hoveredInfo.screenX, 95), (typeof window !== 'undefined' ? window.innerWidth : 1200) - 95)}px`,
            top: `${Math.max(88, hoveredInfo.screenY - 26)}px`,
          }}
        >
          <div className="flex items-center gap-2 rounded-full border border-slate-200/80 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-slate-900 shadow-lg backdrop-blur-md dark:border-white/20 dark:bg-[#141A36]/88 dark:text-white">
            <span className="h-2 w-2 rounded-full bg-[#5EEAD4]" />
            <span className="whitespace-nowrap">
              {hoveredInfo.categoryLabel} ·{' '}
              <span className="tabular-nums">
                {hoverCount === 0 ? 'No items yet' : `${hoverCount} ${hoverCount === 1 ? 'item' : 'items'}`}
              </span>
            </span>
          </div>
        </div>
      )}
    </>
  );
}
