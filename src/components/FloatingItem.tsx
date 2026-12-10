import { useCallback, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ItemModel,
  MODEL_CATEGORY_MAP,
  type ItemMaterialSet,
  type ModelKind,
  type ModelPalette,
} from './ItemModels';
import type { PointerStateRef } from '../hooks/usePointerState';
import type { ScrollStateRef } from '../hooks/useScrollState';
import type { CategorySlug } from '../types';

export type DepthLayer = 'far' | 'mid' | 'near';

export interface FloatingItemConfig {
  id: string;
  kind: ModelKind;
  palette: ModelPalette;
  layer: DepthLayer;
  xNorm: number; // -1..1 horizontal spread across viewport
  yVirtual: number; // 0..VIRTUAL_SPAN vertical position across 4.6 screen heights
  z: number;
  baseScale: number;
  rotSpeed: [number, number, number];
  floatSpeed: number;
  floatAmp: number;
  phase: number;
  initialRot: [number, number, number];
}

export interface HoveredHeroInfo {
  id: string;
  categorySlug: CategorySlug;
  categoryLabel: string;
  screenX: number;
  screenY: number;
}

interface FloatingItemProps {
  config: FloatingItemConfig;
  virtualSpan: number;
  pointerRef: MutableRefObject<PointerStateRef>;
  scrollRef: MutableRefObject<ScrollStateRef>;
  intensityRef: MutableRefObject<number>;
  hoveredIdRef: MutableRefObject<string | null>;
  pulsedIdRef: MutableRefObject<{ id: string; until: number } | null>;
  isLowPower: boolean;
  reducedMotion: boolean;
  isHome: boolean;
  onRegisterItem: (id: string, getWorldPos: () => THREE.Vector3 | null, slug: CategorySlug, label: string) => void;
  onUnregisterItem: (id: string) => void;
}

const LAYER_CONFIG: Record<
  DepthLayer,
  { opacity: number; parallaxX: number; parallaxY: number; scrollRate: number }
> = {
  far: { opacity: 0.66, parallaxX: 0.25, parallaxY: 0.18, scrollRate: 0.42 },
  mid: { opacity: 0.9, parallaxX: 0.55, parallaxY: 0.4, scrollRate: 0.85 },
  near: { opacity: 0.78, parallaxX: 0.9, parallaxY: 0.65, scrollRate: 1.24 },
};

// Pre-allocated math helpers at module scope (zero GC inside useFrame)
const _emissiveCyan = new THREE.Color('#5EEAD4');
const _emissiveZero = new THREE.Color('#000000');
const _worldPos = new THREE.Vector3();

// Shared dotted orbit ring geometry (built once for hover highlight only)
let sharedOrbitGeo: THREE.BufferGeometry | null = null;
function getSharedOrbitGeo(): THREE.BufferGeometry {
  if (sharedOrbitGeo) return sharedOrbitGeo;
  const pts: THREE.Vector3[] = [];
  const segments = 48;
  const r = 1.05;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
  }
  sharedOrbitGeo = new THREE.BufferGeometry().setFromPoints(pts);
  return sharedOrbitGeo;
}

export function FloatingItem({
  config,
  virtualSpan,
  pointerRef,
  scrollRef,
  intensityRef,
  hoveredIdRef,
  pulsedIdRef,
  isLowPower,
  reducedMotion,
  isHome,
  onRegisterItem,
  onUnregisterItem,
}: FloatingItemProps) {
  const groupRef = useRef<THREE.Group>(null);
  const innerRef = useRef<THREE.Group>(null);
  const orbitRef = useRef<THREE.Line>(null);
  const materialsRef = useRef<ItemMaterialSet | null>(null);

  // Per-instance smooth state refs (zero React re-renders)
  const spawnScaleRef = useRef(reducedMotion ? 1 : 0.001);
  const repelXRef = useRef(0);
  const repelYRef = useRef(0);
  const tiltXRef = useRef(0);
  const tiltYRef = useRef(0);
  const scrollSpinRef = useRef(0);
  const hoverAmountRef = useRef(0);
  const baseRotRef = useRef<[number, number, number]>([...config.initialRot]);

  const { camera, size } = useThree();
  const layerCfg = LAYER_CONFIG[config.layer];
  const meta = MODEL_CATEGORY_MAP[config.kind];

  const orbitMaterial = useMemo(
    () =>
      new THREE.LineDashedMaterial({
        color: '#5EEAD4',
        dashSize: 0.14,
        gapSize: 0.1,
        transparent: true,
        opacity: 0,
      }),
    []
  );

  const orbitLine = useMemo(() => {
    const geo = getSharedOrbitGeo();
    const line = new THREE.Line(geo, orbitMaterial);
    line.computeLineDistances();
    return line;
  }, [orbitMaterial]);

  const handleMaterialsReady = useCallback(
    (mats: ItemMaterialSet) => {
      materialsRef.current = mats;
      onRegisterItem(
        config.id,
        () => {
          if (!groupRef.current) return null;
          groupRef.current.getWorldPosition(_worldPos);
          return _worldPos.clone();
        },
        meta.slug,
        meta.label
      );
    },
    [config.id, meta.label, meta.slug, onRegisterItem]
  );

  // Unregister and dispose per-instance orbit material cleanly on unmount
  useEffect(() => {
    return () => {
      onUnregisterItem(config.id);
      orbitMaterial.dispose();
    };
  }, [config.id, onUnregisterItem, orbitMaterial]);

  useFrame((state, rawDelta) => {
    const group = groupRef.current;
    const inner = innerRef.current;
    if (!group || !inner) return;

    const delta = Math.min(rawDelta, 0.05);
    const elapsed = state.clock.elapsedTime;
    const perspCam = camera as THREE.PerspectiveCamera;
    const fovRad = (perspCam.fov * Math.PI) / 180;
    const dist = Math.max(2, perspCam.position.z - config.z);
    const visibleH = 2 * dist * Math.tan(fovRad / 2);
    const visibleW = visibleH * (size.width / Math.max(1, size.height));

    const pointer = pointerRef.current;
    const scroll = scrollRef.current;
    const intensity = intensityRef.current; // 1.0 hero, 0.55 steps, 0.35 dense

    // Check pointer activity (ease back to neutral after 3s idle or pointerleave)
    const nowMs = performance.now();
    const pointerIdle = !pointer.active || nowMs - pointer.lastMoveTime > 3000;
    const activePointer = !reducedMotion && !pointerIdle;

    // 1. Scroll parallax & vertical wrapping across 4.6 viewport heights
    const screenHeightPx = Math.max(480, scroll.viewportHeight);
    const scrollScreens = scroll.scrollY / screenHeightPx;
    const shiftedVirtualY = config.yVirtual - scrollScreens * layerCfg.scrollRate;
    // Wrap smoothly within [-0.45, virtualSpan - 0.45]
    const wrappedVirtualY =
      ((((shiftedVirtualY + 0.45) % virtualSpan) + virtualSpan) % virtualSpan) - 0.45;
    // Map wrappedVirtualY (0 = center of first viewport, +up, -down)
    // Wait: yVirtual = 0 is top of hero, negative goes down; let's map 0..1 to +0.5*visibleH .. -0.5*visibleH
    const baseY = (0.5 - wrappedVirtualY) * visibleH;
    const baseX = config.xNorm * (visibleW * 0.44);

    // 2. Float bobbing (disabled under prefers-reduced-motion)
    const motionScale = reducedMotion ? 0 : 0.4 + 0.6 * intensity;
    const floatY = reducedMotion
      ? 0
      : Math.sin(elapsed * config.floatSpeed + config.phase) * config.floatAmp * motionScale;
    const floatX = reducedMotion
      ? 0
      : Math.cos(elapsed * config.floatSpeed * 0.65 + config.phase) *
        (config.floatAmp * 0.45) *
        motionScale;

    // 3. Cursor world coordinates at this object's depth + repulsion + parallax
    const pointerWorldX = pointer.ndcX * (visibleW * 0.5);
    const pointerWorldY = pointer.ndcY * (visibleH * 0.5);

    const parallaxOffsetX = activePointer ? -pointer.ndcX * layerCfg.parallaxX : 0;
    const parallaxOffsetY = activePointer ? -pointer.ndcY * layerCfg.parallaxY : 0;

    let targetRepelX = 0;
    let targetRepelY = 0;
    let targetTiltX = 0;
    let targetTiltY = 0;

    if (activePointer) {
      const dx = baseX - pointerWorldX;
      const dy = baseY - pointerWorldY;
      const dSq = dx * dx + dy * dy;
      const repelRadius = 3.2;
      if (dSq < repelRadius * repelRadius && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const strength = (1 - d / repelRadius) * 0.95;
        targetRepelX = (dx / d) * strength;
        targetRepelY = (dy / d) * strength;
        // Gently tilt toward cursor
        targetTiltY = -dx * 0.12;
        targetTiltX = dy * 0.12;
      }
    }

    repelXRef.current = THREE.MathUtils.damp(repelXRef.current, targetRepelX, 6, delta);
    repelYRef.current = THREE.MathUtils.damp(repelYRef.current, targetRepelY, 6, delta);
    tiltXRef.current = THREE.MathUtils.damp(tiltXRef.current, targetTiltX, 6, delta);
    tiltYRef.current = THREE.MathUtils.damp(tiltYRef.current, targetTiltY, 6, delta);

    // Cap displacement so items never collide with navbar or flee viewport
    const maxOffset = Math.min(1.4, visibleW * 0.14);
    const clampedRepelX = THREE.MathUtils.clamp(repelXRef.current + parallaxOffsetX, -maxOffset, maxOffset);
    const clampedRepelY = THREE.MathUtils.clamp(repelYRef.current + parallaxOffsetY, -maxOffset, maxOffset);

    let finalY = baseY + floatY + clampedRepelY;
    // Keep clear of sticky top navbar on near/mid layers
    const topNavSafeY = visibleH * 0.42;
    if (finalY > topNavSafeY && finalY < visibleH * 0.58 && config.layer !== 'far') {
      finalY = THREE.MathUtils.lerp(finalY, topNavSafeY, 0.25);
    }

    group.position.set(baseX + floatX + clampedRepelX, finalY, config.z);

    // 4. Hover highlight & click pulse (Hero only)
    const isHovered = isHome && scroll.isInHero && hoveredIdRef.current === config.id;
    hoverAmountRef.current = THREE.MathUtils.damp(
      hoverAmountRef.current,
      isHovered ? 1 : 0,
      10,
      delta
    );

    const pulseActive =
      pulsedIdRef.current &&
      pulsedIdRef.current.id === config.id &&
      nowMs < pulsedIdRef.current.until;
    const pulseBoost = pulseActive ? 0.14 : 0;

    // 5. Scroll velocity spin & tilt (decays smoothly)
    const scrollVel = reducedMotion ? 0 : scroll.velocity;
    scrollSpinRef.current = THREE.MathUtils.damp(
      scrollSpinRef.current,
      scrollVel * 0.045,
      7,
      delta
    );
    // Decay raw velocity ref gently so it doesn't stick after wheel stop
    scroll.velocity = THREE.MathUtils.damp(scroll.velocity, 0, 8, delta);

    // 6. Rotation
    const hoverSlowFactor = 1 - hoverAmountRef.current * 0.72;
    if (!reducedMotion) {
      const speedMult = (0.35 + 0.65 * intensity) * hoverSlowFactor;
      baseRotRef.current[0] += config.rotSpeed[0] * delta * speedMult;
      baseRotRef.current[1] += config.rotSpeed[1] * delta * speedMult;
      baseRotRef.current[2] += config.rotSpeed[2] * delta * speedMult;
    }

    inner.rotation.set(
      baseRotRef.current[0] + tiltXRef.current + scrollSpinRef.current * 0.35,
      baseRotRef.current[1] + tiltYRef.current + scrollSpinRef.current * 0.55,
      baseRotRef.current[2] + scrollSpinRef.current * 0.18
    );

    // 7. Scale ease-in (0 -> 1) + hover 1.15 + click pulse
    spawnScaleRef.current = THREE.MathUtils.damp(spawnScaleRef.current, 1, 5.5, delta);
    const hoverScale = 1 + hoverAmountRef.current * 0.15 + pulseBoost;
    const s = config.baseScale * spawnScaleRef.current * hoverScale;
    group.scale.setScalar(s);

    // 8. Opacity & Calm-zone dimming + cyan hover emissive
    const mats = materialsRef.current;
    if (mats) {
      // Calm zone behind central hero/form text
      const ndcApproxX = Math.abs(group.position.x / Math.max(1, visibleW * 0.5));
      const ndcApproxY = Math.abs(group.position.y / Math.max(1, visibleH * 0.5));
      const inCalmCenter = ndcApproxX < 0.45 && ndcApproxY < 0.42;
      const calmDim = inCalmCenter ? 0.62 : 1.0;

      // Scale opacity smoothly with route intensity (1.0 -> 0.55 -> 0.35)
      const intensityOpacity = 0.25 + 0.75 * intensity;
      const targetOpacity = THREE.MathUtils.clamp(
        layerCfg.opacity * calmDim * intensityOpacity + hoverAmountRef.current * 0.25,
        0.1,
        1
      );

      mats.primary.opacity = targetOpacity;
      mats.secondary.opacity = targetOpacity;
      mats.accent.opacity = targetOpacity;
      mats.metal.opacity = targetOpacity;
      mats.darkScreen.opacity = targetOpacity;

      // Cyan #5EEAD4 emissive glow on hover
      const emissiveFactor = hoverAmountRef.current * 0.48;
      mats.primary.emissive.copy(_emissiveCyan).multiplyScalar(emissiveFactor);
      mats.accent.emissive.copy(_emissiveCyan).multiplyScalar(emissiveFactor * 0.8);
      if (emissiveFactor < 0.005) {
        mats.primary.emissive.copy(_emissiveZero);
        mats.accent.emissive.copy(_emissiveZero);
      }
    }

    // 9. Thin dotted orbit ring around hovered object only (disabled on low-power)
    if (orbitRef.current) {
      const showOrbit = !isLowPower && hoverAmountRef.current > 0.02;
      orbitRef.current.visible = showOrbit;
      if (showOrbit) {
        orbitMaterial.opacity = hoverAmountRef.current * 0.75;
        orbitRef.current.rotation.z = elapsed * 0.45;
        orbitRef.current.rotation.x = Math.sin(elapsed * 0.3) * 0.25;
      }
    }
  });

  return (
    <group ref={groupRef}>
      <group ref={innerRef}>
        <ItemModel
          kind={config.kind}
          palette={config.palette}
          isLowPower={isLowPower}
          initialOpacity={layerCfg.opacity}
          onMaterialsReady={handleMaterialsReady}
        />
      </group>
      {!isLowPower && (
        <primitive
          object={orbitLine}
          ref={orbitRef}
          visible={false}
        />
      )}
    </group>
  );
}
