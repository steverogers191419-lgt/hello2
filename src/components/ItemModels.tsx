import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { CategorySlug } from '../types';

export type ModelKind =
  | 'smartphone'
  | 'wallet'
  | 'backpack'
  | 'idcard'
  | 'keyring'
  | 'headphones'
  | 'waterbottle'
  | 'umbrella';

export interface ModelPalette {
  primary: string;
  secondary: string;
  accent: string;
  metal?: string;
}

export const MODEL_CATEGORY_MAP: Record<ModelKind, { slug: CategorySlug; label: string }> = {
  smartphone: { slug: 'electronics', label: 'Electronics' },
  headphones: { slug: 'electronics', label: 'Electronics' },
  wallet: { slug: 'wallets', label: 'Wallets' },
  backpack: { slug: 'bags', label: 'Bags' },
  idcard: { slug: 'documents', label: 'Documents' },
  keyring: { slug: 'keys', label: 'Keys' },
  waterbottle: { slug: 'accessories', label: 'Accessories' },
  umbrella: { slug: 'accessories', label: 'Accessories' },
};

// Shared geometry cache so all ~22 instances reuse the exact same BufferGeometries
interface SharedGeometries {
  // Smartphone
  phoneBody: THREE.BufferGeometry;
  phoneScreen: THREE.BufferGeometry;
  phoneCamBump: THREE.BufferGeometry;
  phoneLens: THREE.BufferGeometry;
  // Wallet
  walletHalf: THREE.BufferGeometry;
  walletSpine: THREE.BufferGeometry;
  walletCard: THREE.BufferGeometry;
  walletSnap: THREE.BufferGeometry;
  // Backpack
  packBody: THREE.BufferGeometry;
  packPocket: THREE.BufferGeometry;
  packHandle: THREE.BufferGeometry;
  packStrap: THREE.BufferGeometry;
  packZipper: THREE.BufferGeometry;
  // ID Card & Lanyard
  idCardPlate: THREE.BufferGeometry;
  idCardPhoto: THREE.BufferGeometry;
  idCardBar: THREE.BufferGeometry;
  idClip: THREE.BufferGeometry;
  idLanyard: THREE.BufferGeometry;
  // Keyring
  keyRingTorus: THREE.BufferGeometry;
  keyBow: THREE.BufferGeometry;
  keyShaft: THREE.BufferGeometry;
  keyTooth: THREE.BufferGeometry;
  keyTag: THREE.BufferGeometry;
  keyGrommet: THREE.BufferGeometry;
  // Headphones
  hpBand: THREE.BufferGeometry;
  hpArm: THREE.BufferGeometry;
  hpCup: THREE.BufferGeometry;
  hpCushion: THREE.BufferGeometry;
  hpCap: THREE.BufferGeometry;
  // Water bottle
  bottleBody: THREE.BufferGeometry;
  bottleNeck: THREE.BufferGeometry;
  bottleCap: THREE.BufferGeometry;
  bottleLoop: THREE.BufferGeometry;
  bottleBand: THREE.BufferGeometry;
  // Umbrella
  umbCanopy: THREE.BufferGeometry;
  umbTip: THREE.BufferGeometry;
  umbStrap: THREE.BufferGeometry;
  umbShaft: THREE.BufferGeometry;
  umbHook: THREE.BufferGeometry;
}

function createRoundedBoxGeo(
  width: number,
  height: number,
  depth: number,
  radius: number,
  smoothness = 2
): THREE.ExtrudeGeometry {
  const w = width - radius * 2;
  const h = height - radius * 2;
  const x = -w / 2;
  const y = -h / 2;

  const shape = new THREE.Shape();
  shape.moveTo(x, y - radius);
  shape.lineTo(x + w, y - radius);
  shape.quadraticCurveTo(x + w + radius, y - radius, x + w + radius, y);
  shape.lineTo(x + w + radius, y + h);
  shape.quadraticCurveTo(x + w + radius, y + h + radius, x + w, y + h + radius);
  shape.lineTo(x, y + h + radius);
  shape.quadraticCurveTo(x - radius, y + h + radius, x - radius, y + h);
  shape.lineTo(x - radius, y);
  shape.quadraticCurveTo(x - radius, y - radius, x, y - radius);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depth - radius * 2,
    bevelEnabled: true,
    bevelSegments: smoothness,
    steps: 1,
    bevelSize: radius,
    bevelThickness: radius,
  });
  geo.center();
  return geo;
}

let cachedGeos: SharedGeometries | null = null;

export function getSharedGeometries(): SharedGeometries {
  if (cachedGeos) return cachedGeos;

  cachedGeos = {
    // Smartphone (~320 tris total)
    phoneBody: createRoundedBoxGeo(0.72, 1.42, 0.11, 0.05, 2),
    phoneScreen: createRoundedBoxGeo(0.64, 1.31, 0.02, 0.025, 1),
    phoneCamBump: createRoundedBoxGeo(0.24, 0.28, 0.04, 0.02, 1),
    phoneLens: new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14),

    // Wallet (~420 tris total)
    walletHalf: createRoundedBoxGeo(1.06, 0.78, 0.11, 0.035, 2),
    walletSpine: new THREE.CylinderGeometry(0.11, 0.11, 0.78, 12, 1, false, 0, Math.PI),
    walletCard: createRoundedBoxGeo(0.72, 0.42, 0.03, 0.015, 1),
    walletSnap: new THREE.CylinderGeometry(0.06, 0.06, 0.04, 14),

    // Backpack (~680 tris total)
    packBody: createRoundedBoxGeo(1.02, 1.24, 0.48, 0.12, 2),
    packPocket: createRoundedBoxGeo(0.76, 0.62, 0.22, 0.08, 2),
    packHandle: new THREE.TorusGeometry(0.17, 0.04, 8, 16, Math.PI),
    packStrap: new THREE.TorusGeometry(0.42, 0.048, 8, 18, Math.PI * 0.92),
    packZipper: new THREE.BoxGeometry(0.14, 0.04, 0.04),

    // ID Card & Lanyard (~460 tris total)
    idCardPlate: createRoundedBoxGeo(0.76, 1.08, 0.05, 0.04, 2),
    idCardPhoto: createRoundedBoxGeo(0.28, 0.34, 0.02, 0.015, 1),
    idCardBar: new THREE.BoxGeometry(0.46, 0.06, 0.02),
    idClip: new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12),
    idLanyard: new THREE.TorusGeometry(0.48, 0.036, 8, 24, Math.PI * 1.18),

    // Key ring with tag (~580 tris total)
    keyRingTorus: new THREE.TorusGeometry(0.24, 0.032, 10, 22),
    keyBow: new THREE.CylinderGeometry(0.15, 0.15, 0.045, 16),
    keyShaft: new THREE.BoxGeometry(0.09, 0.44, 0.03),
    keyTooth: new THREE.BoxGeometry(0.07, 0.14, 0.03),
    keyTag: createRoundedBoxGeo(0.38, 0.62, 0.07, 0.035, 2),
    keyGrommet: new THREE.TorusGeometry(0.045, 0.016, 8, 14),

    // Headphones (~760 tris total)
    hpBand: new THREE.TorusGeometry(0.58, 0.055, 10, 24, Math.PI * 1.08),
    hpArm: new THREE.CylinderGeometry(0.03, 0.03, 0.28, 10),
    hpCup: new THREE.CylinderGeometry(0.27, 0.25, 0.18, 20),
    hpCushion: new THREE.TorusGeometry(0.24, 0.068, 10, 20),
    hpCap: new THREE.CylinderGeometry(0.21, 0.21, 0.04, 18),

    // Water bottle (~480 tris total)
    bottleBody: new THREE.CylinderGeometry(0.28, 0.28, 1.05, 20),
    bottleNeck: new THREE.CylinderGeometry(0.16, 0.26, 0.18, 20),
    bottleCap: new THREE.CylinderGeometry(0.18, 0.18, 0.17, 18),
    bottleLoop: new THREE.TorusGeometry(0.12, 0.025, 8, 16),
    bottleBand: new THREE.CylinderGeometry(0.292, 0.292, 0.18, 20),

    // Umbrella (~440 tris total)
    umbCanopy: new THREE.ConeGeometry(0.24, 1.05, 8),
    umbTip: new THREE.CylinderGeometry(0.024, 0.035, 0.18, 10),
    umbStrap: new THREE.CylinderGeometry(0.17, 0.17, 0.09, 14),
    umbShaft: new THREE.CylinderGeometry(0.03, 0.03, 0.34, 10),
    umbHook: new THREE.TorusGeometry(0.13, 0.038, 10, 16, Math.PI),
  };

  return cachedGeos;
}

export interface ItemMaterialSet {
  primary: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  secondary: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  accent: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  darkScreen: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createItemMaterials(
  palette: ModelPalette,
  isLowPower: boolean,
  initialOpacity: number
): ItemMaterialSet {
  const makeCeramic = (color: string, roughnessOffset = 0) => {
    if (isLowPower) {
      return new THREE.MeshStandardMaterial({
        color,
        roughness: Math.min(0.85, 0.58 + roughnessOffset),
        metalness: 0.06,
        transparent: true,
        opacity: initialOpacity,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: Math.min(0.65, 0.25 + roughnessOffset),
      metalness: 0.06,
      clearcoat: 0.7,
      clearcoatRoughness: 0.16,
      transparent: true,
      opacity: initialOpacity,
    });
  };

  const primary = makeCeramic(palette.primary, 0);
  const secondary = makeCeramic(palette.secondary, 0.08);
  const accent = makeCeramic(palette.accent, -0.04);
  const metal = new THREE.MeshStandardMaterial({
    color: palette.metal ?? '#CBD5E1',
    roughness: isLowPower ? 0.45 : 0.24,
    metalness: 0.82,
    transparent: true,
    opacity: initialOpacity,
  });
  const darkScreen = new THREE.MeshStandardMaterial({
    color: '#0F172A',
    roughness: isLowPower ? 0.35 : 0.12,
    metalness: 0.15,
    transparent: true,
    opacity: initialOpacity,
  });

  return {
    primary,
    secondary,
    accent,
    metal,
    darkScreen,
    dispose: () => {
      primary.dispose();
      secondary.dispose();
      accent.dispose();
      metal.dispose();
      darkScreen.dispose();
    },
  };
}

interface ItemModelProps {
  kind: ModelKind;
  palette: ModelPalette;
  isLowPower: boolean;
  initialOpacity: number;
  onMaterialsReady?: (mats: ItemMaterialSet) => void;
}

export function ItemModel({
  kind,
  palette,
  isLowPower,
  initialOpacity,
  onMaterialsReady,
}: ItemModelProps) {
  const geos = useMemo(() => getSharedGeometries(), []);

  const mats = useMemo(
    () => createItemMaterials(palette, isLowPower, initialOpacity),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [palette.primary, palette.secondary, palette.accent, palette.metal, isLowPower]
  );

  useEffect(() => {
    onMaterialsReady?.(mats);
    return () => {
      mats.dispose();
    };
  }, [mats, onMaterialsReady]);

  switch (kind) {
    case 'smartphone':
      return (
        <group>
          <mesh geometry={geos.phoneBody} material={mats.primary} />
          <mesh
            geometry={geos.phoneScreen}
            material={mats.darkScreen}
            position={[0, 0, 0.056]}
          />
          <mesh
            geometry={geos.phoneCamBump}
            material={mats.secondary}
            position={[-0.17, 0.46, -0.068]}
          />
          <mesh
            geometry={geos.phoneLens}
            material={mats.metal}
            rotation={[Math.PI / 2, 0, 0]}
            position={[-0.22, 0.52, -0.088]}
          />
          <mesh
            geometry={geos.phoneLens}
            material={mats.metal}
            rotation={[Math.PI / 2, 0, 0]}
            position={[-0.12, 0.41, -0.088]}
          />
        </group>
      );

    case 'wallet':
      return (
        <group rotation={[0.15, -0.2, 0]}>
          <mesh
            geometry={geos.walletHalf}
            material={mats.primary}
            position={[0, 0, 0.075]}
            rotation={[-0.08, 0, 0]}
          />
          <mesh
            geometry={geos.walletHalf}
            material={mats.secondary}
            position={[0, 0, -0.075]}
            rotation={[0.08, 0, 0]}
          />
          <mesh
            geometry={geos.walletSpine}
            material={mats.primary}
            position={[-0.52, 0, 0]}
            rotation={[0, -Math.PI / 2, 0]}
          />
          <mesh
            geometry={geos.walletCard}
            material={mats.accent}
            position={[0.05, 0.25, 0]}
          />
          <mesh
            geometry={geos.walletSnap}
            material={mats.metal}
            rotation={[Math.PI / 2, 0, 0]}
            position={[0.38, 0, 0.14]}
          />
        </group>
      );

    case 'backpack':
      return (
        <group>
          <mesh geometry={geos.packBody} material={mats.primary} />
          <mesh
            geometry={geos.packPocket}
            material={mats.secondary}
            position={[0, -0.22, 0.25]}
          />
          <mesh
            geometry={geos.packZipper}
            material={mats.accent}
            position={[0, 0.1, 0.36]}
          />
          <mesh
            geometry={geos.packHandle}
            material={mats.accent}
            position={[0, 0.62, -0.04]}
          />
          <mesh
            geometry={geos.packStrap}
            material={mats.secondary}
            position={[-0.26, -0.05, -0.22]}
            rotation={[0, Math.PI / 2, -Math.PI / 2]}
          />
          <mesh
            geometry={geos.packStrap}
            material={mats.secondary}
            position={[0.26, -0.05, -0.22]}
            rotation={[0, Math.PI / 2, -Math.PI / 2]}
          />
        </group>
      );

    case 'idcard':
      return (
        <group>
          <mesh geometry={geos.idCardPlate} material={mats.primary} />
          <mesh
            geometry={geos.idCardPhoto}
            material={mats.accent}
            position={[-0.16, 0.14, 0.032]}
          />
          <mesh
            geometry={geos.idCardBar}
            material={mats.secondary}
            position={[0, -0.22, 0.032]}
          />
          <mesh
            geometry={geos.idCardBar}
            material={mats.secondary}
            position={[0, -0.35, 0.032]}
            scale={[0.72, 0.85, 1]}
          />
          <mesh
            geometry={geos.idClip}
            material={mats.metal}
            position={[0, 0.59, 0]}
            rotation={[0, 0, Math.PI / 2]}
          />
          <mesh
            geometry={geos.idLanyard}
            material={mats.accent}
            position={[0, 0.96, 0]}
            rotation={[0, 0, -Math.PI * 0.09]}
          />
        </group>
      );

    case 'keyring':
      return (
        <group>
          <mesh
            geometry={geos.keyRingTorus}
            material={mats.metal}
            position={[0, 0.32, 0]}
          />
          {/* Primary brass/metal key */}
          <group position={[-0.16, -0.05, 0.04]} rotation={[0, 0, -0.32]}>
            <mesh
              geometry={geos.keyBow}
              material={mats.metal}
              rotation={[Math.PI / 2, 0, 0]}
              position={[0, 0.2, 0]}
            />
            <mesh
              geometry={geos.keyShaft}
              material={mats.metal}
              position={[0, -0.1, 0]}
            />
            <mesh
              geometry={geos.keyTooth}
              material={mats.metal}
              position={[0.06, -0.22, 0]}
            />
          </group>
          {/* Tag fob */}
          <group position={[0.18, -0.12, -0.03]} rotation={[0, 0.18, 0.28]}>
            <mesh geometry={geos.keyTag} material={mats.primary} />
            <mesh
              geometry={geos.keyGrommet}
              material={mats.metal}
              position={[0, 0.22, 0.038]}
            />
            <mesh
              geometry={geos.idCardBar}
              material={mats.accent}
              position={[0, -0.05, 0.038]}
              scale={[0.52, 0.9, 1]}
            />
          </group>
        </group>
      );

    case 'headphones':
      return (
        <group>
          <mesh
            geometry={geos.hpBand}
            material={mats.primary}
            position={[0, 0.08, 0]}
            rotation={[0, 0, -Math.PI * 0.04]}
          />
          {/* Left arm & earcup */}
          <mesh
            geometry={geos.hpArm}
            material={mats.metal}
            position={[-0.58, -0.04, 0]}
            rotation={[0, 0, 0.08]}
          />
          <group position={[-0.56, -0.26, 0]} rotation={[0, 0, Math.PI / 2]}>
            <mesh geometry={geos.hpCup} material={mats.secondary} />
            <mesh
              geometry={geos.hpCushion}
              material={mats.darkScreen}
              rotation={[Math.PI / 2, 0, 0]}
              position={[0, -0.08, 0]}
            />
            <mesh
              geometry={geos.hpCap}
              material={mats.accent}
              position={[0, 0.1, 0]}
            />
          </group>
          {/* Right arm & earcup */}
          <mesh
            geometry={geos.hpArm}
            material={mats.metal}
            position={[0.58, -0.04, 0]}
            rotation={[0, 0, -0.08]}
          />
          <group position={[0.56, -0.26, 0]} rotation={[0, 0, -Math.PI / 2]}>
            <mesh geometry={geos.hpCup} material={mats.secondary} />
            <mesh
              geometry={geos.hpCushion}
              material={mats.darkScreen}
              rotation={[Math.PI / 2, 0, 0]}
              position={[0, -0.08, 0]}
            />
            <mesh
              geometry={geos.hpCap}
              material={mats.accent}
              position={[0, 0.1, 0]}
            />
          </group>
        </group>
      );

    case 'waterbottle':
      return (
        <group>
          <mesh geometry={geos.bottleBody} material={mats.primary} position={[0, -0.1, 0]} />
          <mesh geometry={geos.bottleBand} material={mats.accent} position={[0, -0.45, 0]} />
          <mesh geometry={geos.bottleNeck} material={mats.metal} position={[0, 0.51, 0]} />
          <mesh geometry={geos.bottleCap} material={mats.secondary} position={[0, 0.67, 0]} />
          <mesh
            geometry={geos.bottleLoop}
            material={mats.accent}
            position={[0, 0.81, 0]}
            rotation={[0, Math.PI / 2, 0]}
          />
        </group>
      );

    case 'umbrella':
      return (
        <group rotation={[0, 0, 0.15]}>
          <mesh geometry={geos.umbCanopy} material={mats.primary} position={[0, 0.22, 0]} />
          <mesh geometry={geos.umbStrap} material={mats.accent} position={[0, 0.04, 0]} />
          <mesh geometry={geos.umbTip} material={mats.metal} position={[0, 0.82, 0]} />
          <mesh geometry={geos.umbShaft} material={mats.metal} position={[0, -0.4, 0]} />
          <mesh
            geometry={geos.umbHook}
            material={mats.secondary}
            position={[0.13, -0.57, 0]}
            rotation={[0, 0, Math.PI]}
          />
        </group>
      );
  }
}
