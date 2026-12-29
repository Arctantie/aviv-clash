import * as THREE from 'three';
import type { ArenaTheme, CardDef, FaceCrop, Team, Tower, Unit } from './types';

export interface UnitRig3D {
  cardId: string;
  team: Team;
  transformed: boolean;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  headMedallion: THREE.Group;
  faceMat: THREE.MeshBasicMaterial;
  faceCacheKey: string;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  mountGroup?: THREE.Group;
  mountLegs?: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  weaponGroup?: THREE.Group;
  cape?: THREE.Mesh;
  staffOrb?: THREE.Mesh;
  muzzleFlash?: THREE.Mesh;
  chargeLines?: THREE.Group;
  hpAnchorY: number;
  flashMaterials: THREE.MeshStandardMaterial[];
  baseEmissive: THREE.Color[];
  baseScale: number;
}

export interface TowerRig3D {
  towerId: number;
  kind: 'king' | 'side';
  team: Team;
  root: THREE.Group;
  intactGroup: THREE.Group;
  rubbleGroup: THREE.Group;
  defenderGroup: THREE.Group;
  cannonGroup?: THREE.Group;
  flagMesh?: THREE.Mesh;
  hpAnchorY: number;
  flashMaterials: THREE.MeshStandardMaterial[];
  baseEmissive: THREE.Color[];
  wasAlive: boolean;
}

// ---------------------------------------------------------------------------
// Shared geometry cache (minimizes GPU buffer allocations on mobile)
// ---------------------------------------------------------------------------
const GEOM = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphereLow: new THREE.SphereGeometry(0.5, 10, 8),
  cyl8: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cyl12: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  cone8: new THREE.ConeGeometry(0.5, 1, 8),
  circle24: new THREE.CircleGeometry(1, 24),
  dodeca: new THREE.DodecahedronGeometry(0.5, 0),
};

// ---------------------------------------------------------------------------
// Cropped Unlit Face Texture Cache + Raw Card Texture Cache (for Fuel sphere)
// ---------------------------------------------------------------------------
const textureLoader = new THREE.TextureLoader();
const rawTextureCache = new Map<string, THREE.Texture>();
const rawTextureLoading = new Set<string>();

const imageCache = new Map<string, HTMLImageElement>();
const imageFailed = new Set<string>();
const imageLoading = new Set<string>();
const croppedFaceTextureCache = new Map<string, THREE.CanvasTexture>();

function loadHtmlImage(url: string): HTMLImageElement | null {
  if (!url) return null;
  const cached = imageCache.get(url);
  if (cached) return cached;
  if (imageFailed.has(url) || imageLoading.has(url)) return null;

  imageLoading.add(url);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    imageCache.set(url, img);
    imageLoading.delete(url);
  };
  img.onerror = () => {
    imageFailed.add(url);
    imageLoading.delete(url);
  };
  img.src = url;
  return null;
}

export function preloadCardTextures(cards: CardDef[]): void {
  for (const card of cards) {
    loadHtmlImage(card.artPath);
    if (card.faceUrl) loadHtmlImage(card.faceUrl);
    if (card.phaseTransform?.artPath) loadHtmlImage(card.phaseTransform.artPath);

    // Also load raw Three.js texture for Fuel's 3D foam sphere
    if (card.id === 'fuel') {
      loadRawCardTexture(card.artPath);
    }
  }
}

function loadRawCardTexture(path: string): THREE.Texture | null {
  if (!path) return null;
  const cached = rawTextureCache.get(path);
  if (cached) return cached;
  if (rawTextureLoading.has(path)) return null;
  rawTextureLoading.add(path);
  textureLoader.load(
    path,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      rawTextureCache.set(path, tex);
      rawTextureLoading.delete(path);
    },
    undefined,
    () => {
      rawTextureLoading.delete(path);
    }
  );
  return null;
}

export function getLoadedCardTexture(path?: string): THREE.Texture | null {
  if (!path) return null;
  return rawTextureCache.get(path) ?? null;
}

function resolveFaceSource(
  card: CardDef,
  transformed: boolean
): { img: HTMLImageElement | null; crop: FaceCrop; key: string } {
  const defaultCrop: FaceCrop = { zoom: 1.9, offsetX: 0, offsetY: -0.14 };

  if (transformed && card.phaseTransform) {
    const trArt = card.phaseTransform.artPath;
    if (trArt) {
      const trImg = loadHtmlImage(trArt);
      if (trImg) {
        return {
          img: trImg,
          crop: { zoom: 1.3, offsetX: 0, offsetY: -0.05 },
          key: `${card.id}|tr|${trArt}`,
        };
      }
    }
    // Fallback to base card art with phaseTransform.faceCrop (e.g. Shaked's roaring gorilla!)
    const baseImg = loadHtmlImage(card.artPath);
    if (baseImg) {
      const crop = card.phaseTransform.faceCrop ?? card.faceCrop ?? defaultCrop;
      return {
        img: baseImg,
        crop,
        key: `${card.id}|tr_base|${crop.zoom}|${crop.offsetX}|${crop.offsetY}`,
      };
    }
  }

  if (card.faceUrl) {
    const faceImg = loadHtmlImage(card.faceUrl);
    if (faceImg) {
      const crop = card.faceCrop ?? { zoom: 1.15, offsetX: 0, offsetY: 0 };
      return {
        img: faceImg,
        crop,
        key: `${card.id}|faceUrl|${card.faceUrl}`,
      };
    }
  }

  const artImg = loadHtmlImage(card.artPath);
  const crop = card.faceCrop ?? defaultCrop;
  if (artImg) {
    return {
      img: artImg,
      crop,
      key: `${card.id}|art|${crop.zoom}|${crop.offsetX}|${crop.offsetY}`,
    };
  }

  return { img: null, crop, key: `${card.id}|fallback` };
}

function buildCroppedFaceTexture(
  card: CardDef,
  img: HTMLImageElement | null,
  crop: FaceCrop,
  cacheKey: string
): THREE.CanvasTexture {
  const existing = croppedFaceTextureCache.get(cacheKey);
  if (existing) return existing;

  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const baseSide = Math.min(iw, ih);
    const cropSide = baseSide / Math.max(1, crop.zoom);
    const cx = iw * (0.5 + crop.offsetX);
    const cy = ih * (0.5 + crop.offsetY);
    const sx = Math.max(0, Math.min(iw - cropSide, cx - cropSide / 2));
    const sy = Math.max(0, Math.min(ih - cropSide, cy - cropSide / 2));
    ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, size, size);
  } else {
    // Crisp cartoony fallback medallion with gradient + initials
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, card.gradient[0]);
    grad.addColorStop(1, card.gradient[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.font = '900 108px "Lilita One", "Fredoka", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#0f172a';
    ctx.strokeText(card.initials, size / 2, size / 2 + 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(card.initials, size / 2, size / 2 + 6);
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  // Only cache real image crops or fallback
  croppedFaceTextureCache.set(cacheKey, tex);
  return tex;
}

export function refreshRigFaceTextures(rig: UnitRig3D, card: CardDef): void {
  const { img, crop, key } = resolveFaceSource(card, rig.transformed);
  if (key === rig.faceCacheKey) return;
  const tex = buildCroppedFaceTexture(card, img, crop, key);
  rig.faceMat.map = tex;
  rig.faceMat.needsUpdate = true;
  rig.faceCacheKey = key;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function teamPalette(team: Team) {
  if (team === 'player') {
    return {
      primary: 0x2563eb,
      bright: 0x60a5fa,
      dark: 0x1d4ed8,
      accent: 0xfacc15,
    };
  }
  return {
    primary: 0xdc2626,
    bright: 0xf87171,
    dark: 0x991b1b,
    accent: 0xfde047,
  };
}

function makeMat(
  color: THREE.ColorRepresentation,
  flashList: THREE.MeshStandardMaterial[],
  emissiveList: THREE.Color[],
  opts?: {
    roughness?: number;
    metalness?: number;
    emissive?: THREE.ColorRepresentation;
    emissiveIntensity?: number;
    flatShading?: boolean;
  }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.65,
    metalness: opts?.metalness ?? 0.08,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 1,
    flatShading: opts?.flatShading ?? true,
  });
  flashList.push(mat);
  emissiveList.push(mat.emissive.clone());
  return mat;
}

function addShadowMesh(
  parent: THREE.Object3D,
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: [number, number, number],
  scale: [number, number, number],
  rot?: [number, number, number],
  castShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Builds an unlit, camera-facing circular portrait medallion with a bold comic
 * dark outline and subtle team-colored ring, mounted cleanly onto the 3D neck.
 */
function buildHeadMedallion(
  card: CardDef,
  team: Team,
  transformed: boolean,
  radius: number
): {
  headGroup: THREE.Group;
  headMedallion: THREE.Group;
  faceMat: THREE.MeshBasicMaterial;
  faceCacheKey: string;
} {
  const headGroup = new THREE.Group();
  const headMedallion = new THREE.Group();
  headGroup.add(headMedallion);

  const pal = teamPalette(team);
  const { img, crop, key } = resolveFaceSource(card, transformed);
  const tex = buildCroppedFaceTexture(card, img, crop, key);

  // Outer bold comic dark outline ring
  const outlineMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    toneMapped: false,
  });
  const outline = new THREE.Mesh(GEOM.circle24, outlineMat);
  outline.scale.setScalar(radius * 1.18);
  outline.position.z = -0.025;
  headMedallion.add(outline);

  // Team-colored collar/rim ring for instant blue vs red team readability
  const rimMat = new THREE.MeshBasicMaterial({
    color: pal.bright,
    toneMapped: false,
  });
  const rim = new THREE.Mesh(GEOM.circle24, rimMat);
  rim.scale.setScalar(radius * 1.07);
  rim.position.z = -0.012;
  headMedallion.add(rim);

  // Crisp unlit portrait face disc (SRGBColorSpace, toneMapped: false)
  const faceMat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffffff,
    toneMapped: false,
  });
  const faceDisc = new THREE.Mesh(GEOM.circle24, faceMat);
  faceDisc.scale.setScalar(radius);
  faceDisc.position.z = 0.0;
  headMedallion.add(faceDisc);

  return { headGroup, headMedallion, faceMat, faceCacheKey: key };
}

// ---------------------------------------------------------------------------
// Articulated 3D Unit Builders (All 8 Cards + Kaplan Protestor Token)
// ---------------------------------------------------------------------------
export function createUnitRig3D(unit: Unit, card: CardDef): UnitRig3D {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const flashMaterials: THREE.MeshStandardMaterial[] = [];
  const baseEmissive: THREE.Color[] = [];
  const pal = teamPalette(unit.team);

  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  let mountGroup: THREE.Group | undefined;
  let mountLegs: [THREE.Group, THREE.Group, THREE.Group, THREE.Group] | undefined;
  let weaponGroup: THREE.Group | undefined;
  let cape: THREE.Mesh | undefined;
  let staffOrb: THREE.Mesh | undefined;
  let muzzleFlash: THREE.Mesh | undefined;
  let chargeLines: THREE.Group | undefined;
  const baseScale = 1.0;

  let headRadius = 0.44;
  let headPos: [number, number, number] = [0, 1.5, 0];
  let hpAnchorY = 2.0;

  // Ground contact shadow disc
  const contactMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
  });
  const contactDisc = new THREE.Mesh(GEOM.cyl12, contactMat);
  contactDisc.scale.set(unit.radius * 1.9, 0.02, unit.radius * 1.9);
  contactDisc.position.y = 0.02;
  root.add(contactDisc);

  if (unit.cardId === 'eitan') {
    // --- 1. EITAN (Prince): Armored 3D knight on a 3D horse with cape & lance ---
    headRadius = 0.46;
    headPos = [0, 1.88, 0.02];
    hpAnchorY = 2.65;
    const horseMat = makeMat(0x8b5a2b, flashMaterials, baseEmissive, { roughness: 0.72 });
    const horseDark = makeMat(0x4a2c11, flashMaterials, baseEmissive, { roughness: 0.8 });
    const armorMat = makeMat(0xcbd5e1, flashMaterials, baseEmissive, { roughness: 0.3, metalness: 0.55 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.5 });
    const goldMat = makeMat(pal.accent, flashMaterials, baseEmissive, { roughness: 0.3, metalness: 0.6 });

    mountGroup = new THREE.Group();
    bodyGroup.add(mountGroup);

    addShadowMesh(mountGroup, GEOM.box, horseMat, [0, 0.78, 0], [0.56, 0.46, 1.12]);
    addShadowMesh(mountGroup, GEOM.box, teamMat, [0, 0.76, 0.02], [0.6, 0.32, 0.72]);
    addShadowMesh(mountGroup, GEOM.box, horseMat, [0, 1.08, 0.52], [0.28, 0.44, 0.32], [0.35, 0, 0]);
    addShadowMesh(mountGroup, GEOM.box, horseMat, [0, 1.24, 0.74], [0.26, 0.24, 0.44], [0.15, 0, 0]);
    addShadowMesh(mountGroup, GEOM.box, horseDark, [0, 1.18, 0.42], [0.1, 0.38, 0.14], [0.3, 0, 0]);
    addShadowMesh(mountGroup, GEOM.box, horseDark, [0, 0.76, -0.62], [0.12, 0.36, 0.12], [-0.4, 0, 0]);

    const legPositions: Array<[number, number, number]> = [
      [-0.2, 0.55, 0.38],
      [0.2, 0.55, 0.38],
      [-0.2, 0.55, -0.38],
      [0.2, 0.55, -0.38],
    ];
    const mLegs: THREE.Group[] = [];
    for (const lp of legPositions) {
      const g = new THREE.Group();
      g.position.set(lp[0], lp[1], lp[2]);
      addShadowMesh(g, GEOM.box, horseMat, [0, -0.25, 0], [0.13, 0.48, 0.14]);
      addShadowMesh(g, GEOM.box, horseDark, [0, -0.5, 0], [0.14, 0.1, 0.16]);
      mountGroup.add(g);
      mLegs.push(g);
    }
    mountLegs = mLegs as [THREE.Group, THREE.Group, THREE.Group, THREE.Group];

    addShadowMesh(bodyGroup, GEOM.box, armorMat, [0, 1.28, -0.02], [0.46, 0.48, 0.34]);
    addShadowMesh(bodyGroup, GEOM.box, goldMat, [0, 1.32, 0.16], [0.3, 0.22, 0.06]);
    addShadowMesh(bodyGroup, GEOM.sphereLow, armorMat, [-0.3, 1.44, -0.02], [0.24, 0.22, 0.24]);
    addShadowMesh(bodyGroup, GEOM.sphereLow, armorMat, [0.3, 1.44, -0.02], [0.24, 0.22, 0.24]);
    cape = addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.22, -0.26], [0.44, 0.62, 0.05], [0.28, 0, 0]);

    leftArm.position.set(-0.32, 1.42, 0.02);
    addShadowMesh(leftArm, GEOM.box, armorMat, [0, -0.18, 0.06], [0.14, 0.36, 0.14]);
    addShadowMesh(leftArm, GEOM.box, teamMat, [-0.08, -0.22, 0.2], [0.1, 0.42, 0.36]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.32, 1.42, 0.02);
    addShadowMesh(rightArm, GEOM.box, armorMat, [0, -0.16, 0.08], [0.14, 0.36, 0.14]);
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.04, -0.22, 0.18);
    addShadowMesh(weaponGroup, GEOM.cone8, goldMat, [0, 0, 0.72], [0.22, 1.55, 0.22], [Math.PI / 2, 0, 0]);
    addShadowMesh(weaponGroup, GEOM.cyl8, teamMat, [0, 0, 0.15], [0.26, 0.22, 0.26], [Math.PI / 2, 0, 0]);
    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);

    chargeLines = new THREE.Group();
    const streakMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(GEOM.box, streakMat);
      s.position.set((i - 1) * 0.42, 0.65 + (i % 2) * 0.4, -0.9 - i * 0.18);
      s.scale.set(0.05, 0.05, 0.9);
      chargeLines.add(s);
    }
    chargeLines.visible = false;
    bodyGroup.add(chargeLines);
  } else if (unit.cardId === 'mantsour') {
    // --- 2. MANTSOUR (Hog Rider): 3D rider on charging 3D hog with heavy hammer ---
    headRadius = 0.44;
    headPos = [0, 1.54, 0.0];
    hpAnchorY = 2.3;
    const hogMat = makeMat(0xc48b6b, flashMaterials, baseEmissive, { roughness: 0.75 });
    const hogDark = makeMat(0x5c3a21, flashMaterials, baseEmissive, { roughness: 0.85 });
    const tuskMat = makeMat(0xfefce8, flashMaterials, baseEmissive, { roughness: 0.4 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.55 });
    const skinMat = makeMat(0xc68642, flashMaterials, baseEmissive, { roughness: 0.65 });
    const ironMat = makeMat(0x475569, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.5 });

    mountGroup = new THREE.Group();
    bodyGroup.add(mountGroup);

    addShadowMesh(mountGroup, GEOM.box, hogMat, [0, 0.52, 0], [0.62, 0.48, 0.92]);
    addShadowMesh(mountGroup, GEOM.box, hogMat, [0, 0.46, 0.54], [0.34, 0.24, 0.24]);
    addShadowMesh(mountGroup, GEOM.cone8, tuskMat, [-0.18, 0.52, 0.58], [0.09, 0.24, 0.09], [0.45, 0, 0.3]);
    addShadowMesh(mountGroup, GEOM.cone8, tuskMat, [0.18, 0.52, 0.58], [0.09, 0.24, 0.09], [0.45, 0, -0.3]);
    addShadowMesh(mountGroup, GEOM.box, hogDark, [-0.28, 0.76, 0.32], [0.12, 0.14, 0.14]);
    addShadowMesh(mountGroup, GEOM.box, hogDark, [0.28, 0.76, 0.32], [0.12, 0.14, 0.14]);
    addShadowMesh(mountGroup, GEOM.box, teamMat, [0, 0.54, -0.02], [0.66, 0.22, 0.34]);

    const legPositions: Array<[number, number, number]> = [
      [-0.22, 0.32, 0.3],
      [0.22, 0.32, 0.3],
      [-0.22, 0.32, -0.3],
      [0.22, 0.32, -0.3],
    ];
    const mLegs: THREE.Group[] = [];
    for (const lp of legPositions) {
      const g = new THREE.Group();
      g.position.set(lp[0], lp[1], lp[2]);
      addShadowMesh(g, GEOM.box, hogDark, [0, -0.15, 0], [0.14, 0.32, 0.14]);
      mountGroup.add(g);
      mLegs.push(g);
    }
    mountLegs = mLegs as [THREE.Group, THREE.Group, THREE.Group, THREE.Group];

    addShadowMesh(bodyGroup, GEOM.box, skinMat, [0, 1.0, -0.04], [0.44, 0.44, 0.3]);
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 0.88, -0.04], [0.46, 0.18, 0.32]);

    leftArm.position.set(-0.28, 1.12, 0.02);
    addShadowMesh(leftArm, GEOM.box, skinMat, [0, -0.16, 0.1], [0.14, 0.34, 0.14], [-0.4, 0, 0]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.28, 1.14, 0.02);
    addShadowMesh(rightArm, GEOM.box, skinMat, [0, -0.14, 0.08], [0.15, 0.36, 0.15]);
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.04, -0.26, 0.16);
    addShadowMesh(weaponGroup, GEOM.cyl8, hogDark, [0, 0.14, 0.14], [0.08, 0.65, 0.08], [0.55, 0, 0]);
    addShadowMesh(weaponGroup, GEOM.box, ironMat, [0, 0.36, 0.32], [0.28, 0.26, 0.42], [0.55, 0, 0]);
    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'peleg') {
    // --- 3. PELEG (Giant): Towering ~2x brawler with broad shoulders & hammer fists ---
    headRadius = 0.6;
    headPos = [0, 2.26, 0.06];
    hpAnchorY = 3.15;
    const tunicMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.65 });
    const coatMat = makeMat(0x92400e, flashMaterials, baseEmissive, { roughness: 0.75 });
    const skinMat = makeMat(0xf5c6a5, flashMaterials, baseEmissive, { roughness: 0.65 });
    const bootMat = makeMat(0x451a03, flashMaterials, baseEmissive, { roughness: 0.8 });
    const goldMat = makeMat(0xfacc15, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.5 });

    leftLeg.position.set(-0.28, 0.72, 0);
    addShadowMesh(leftLeg, GEOM.box, coatMat, [0, -0.28, 0], [0.34, 0.52, 0.34]);
    addShadowMesh(leftLeg, GEOM.box, bootMat, [0, -0.58, 0.05], [0.38, 0.24, 0.46]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.28, 0.72, 0);
    addShadowMesh(rightLeg, GEOM.box, coatMat, [0, -0.28, 0], [0.34, 0.52, 0.34]);
    addShadowMesh(rightLeg, GEOM.box, bootMat, [0, -0.58, 0.05], [0.38, 0.24, 0.46]);
    bodyGroup.add(rightLeg);

    addShadowMesh(bodyGroup, GEOM.box, coatMat, [0, 1.26, 0], [1.08, 1.02, 0.72]);
    addShadowMesh(bodyGroup, GEOM.box, tunicMat, [0, 1.32, 0.02], [0.76, 0.86, 0.75]);
    addShadowMesh(bodyGroup, GEOM.box, bootMat, [0, 0.88, 0], [1.12, 0.18, 0.76]);
    addShadowMesh(bodyGroup, GEOM.box, goldMat, [0, 0.88, 0.39], [0.26, 0.22, 0.08]);

    leftArm.position.set(-0.72, 1.62, 0);
    addShadowMesh(leftArm, GEOM.box, coatMat, [0, -0.28, 0], [0.34, 0.56, 0.34]);
    addShadowMesh(leftArm, GEOM.box, skinMat, [0, -0.68, 0.06], [0.4, 0.42, 0.4]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.72, 1.62, 0);
    addShadowMesh(rightArm, GEOM.box, coatMat, [0, -0.28, 0], [0.34, 0.56, 0.34]);
    addShadowMesh(rightArm, GEOM.box, skinMat, [0, -0.68, 0.06], [0.4, 0.42, 0.4]);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'ziv_guy') {
    // --- 4. ZIV GUY (Witch): Cloaked 3D summoner with glowing crystal staff ---
    headRadius = 0.45;
    headPos = [0, 1.54, 0.02];
    hpAnchorY = 2.25;
    const robeMat = makeMat(0x5b21b6, flashMaterials, baseEmissive, { roughness: 0.7 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.55 });
    const staffMat = makeMat(0x78350f, flashMaterials, baseEmissive, { roughness: 0.75 });
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.4,
      roughness: 0.15,
    });
    flashMaterials.push(orbMat);
    baseEmissive.push(orbMat.emissive.clone());

    addShadowMesh(bodyGroup, GEOM.cone8, robeMat, [0, 0.62, 0], [0.76, 1.22, 0.72]);
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.02, 0], [0.56, 0.24, 0.44]);

    leftLeg.position.set(-0.14, 0.3, 0);
    rightLeg.position.set(0.14, 0.3, 0);
    bodyGroup.add(leftLeg, rightLeg);

    leftArm.position.set(-0.34, 1.06, 0.02);
    addShadowMesh(leftArm, GEOM.box, robeMat, [0, -0.18, 0.08], [0.16, 0.38, 0.18]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.34, 1.06, 0.04);
    addShadowMesh(rightArm, GEOM.box, robeMat, [0, -0.16, 0.08], [0.16, 0.36, 0.18]);
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.06, -0.18, 0.22);
    addShadowMesh(weaponGroup, GEOM.cyl8, staffMat, [0, 0.2, 0], [0.08, 1.35, 0.08]);
    staffOrb = addShadowMesh(weaponGroup, GEOM.dodeca, orbMat, [0, 0.94, 0], [0.28, 0.28, 0.28], undefined, false);
    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'kaplan_protestor') {
    // --- TOKEN: Mini 3D Kaplan Protestor holding a tiny protest sign ---
    headRadius = 0.26;
    headPos = [0, 0.82, 0];
    hpAnchorY = 1.35;
    const shirtMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.65 });
    const pantsMat = makeMat(0x334155, flashMaterials, baseEmissive, { roughness: 0.8 });
    const stickMat = makeMat(0xb45309, flashMaterials, baseEmissive, { roughness: 0.8 });
    const signMat = makeMat(0xffffff, flashMaterials, baseEmissive, { roughness: 0.5 });
    const stripeMat = makeMat(pal.bright, flashMaterials, baseEmissive, { roughness: 0.5 });

    leftLeg.position.set(-0.09, 0.26, 0);
    addShadowMesh(leftLeg, GEOM.box, pantsMat, [0, -0.13, 0], [0.11, 0.26, 0.11]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.09, 0.26, 0);
    addShadowMesh(rightLeg, GEOM.box, pantsMat, [0, -0.13, 0], [0.11, 0.26, 0.11]);
    bodyGroup.add(rightLeg);

    addShadowMesh(bodyGroup, GEOM.box, shirtMat, [0, 0.44, 0], [0.28, 0.34, 0.2]);

    leftArm.position.set(-0.18, 0.52, 0);
    addShadowMesh(leftArm, GEOM.box, shirtMat, [0, -0.1, 0], [0.09, 0.22, 0.09]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.18, 0.54, 0.04);
    addShadowMesh(rightArm, GEOM.box, shirtMat, [0, -0.06, 0.06], [0.09, 0.22, 0.09]);
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.04, 0.08, 0.1);
    addShadowMesh(weaponGroup, GEOM.cyl8, stickMat, [0, 0.22, 0], [0.04, 0.56, 0.04]);
    addShadowMesh(weaponGroup, GEOM.box, signMat, [0, 0.52, 0], [0.42, 0.26, 0.04]);
    addShadowMesh(weaponGroup, GEOM.box, stripeMat, [0, 0.55, 0.025], [0.34, 0.05, 0.01], undefined, false);
    addShadowMesh(weaponGroup, GEOM.box, stripeMat, [0, 0.46, 0.025], [0.26, 0.04, 0.01], undefined, false);
    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'yael_army') {
    // --- 5. YAEL ARMY (Swarm): Tiny animated 3D soldiers with mini swords & shields ---
    headRadius = 0.29;
    headPos = [0, 0.82, 0];
    hpAnchorY = 1.32;
    const tunicMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.6 });
    const steelMat = makeMat(0xe2e8f0, flashMaterials, baseEmissive, { roughness: 0.3, metalness: 0.55 });
    const shieldMat = makeMat(pal.accent, flashMaterials, baseEmissive, { roughness: 0.45 });
    const bootMat = makeMat(0x334155, flashMaterials, baseEmissive, { roughness: 0.8 });

    leftLeg.position.set(-0.09, 0.24, 0);
    addShadowMesh(leftLeg, GEOM.box, bootMat, [0, -0.12, 0], [0.1, 0.24, 0.1]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.09, 0.24, 0);
    addShadowMesh(rightLeg, GEOM.box, bootMat, [0, -0.12, 0], [0.1, 0.24, 0.1]);
    bodyGroup.add(rightLeg);

    addShadowMesh(bodyGroup, GEOM.box, tunicMat, [0, 0.42, 0], [0.28, 0.32, 0.2]);

    leftArm.position.set(-0.19, 0.48, 0.02);
    addShadowMesh(leftArm, GEOM.box, tunicMat, [0, -0.09, 0], [0.08, 0.2, 0.08]);
    addShadowMesh(leftArm, GEOM.cyl8, shieldMat, [-0.07, -0.1, 0.1], [0.24, 0.06, 0.24], [Math.PI / 2, 0, 0]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.19, 0.48, 0.02);
    addShadowMesh(rightArm, GEOM.box, tunicMat, [0, -0.09, 0], [0.08, 0.2, 0.08]);
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.02, -0.14, 0.1);
    addShadowMesh(weaponGroup, GEOM.box, steelMat, [0, 0.14, 0.12], [0.06, 0.36, 0.08], [0.6, 0, 0]);
    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'yoni') {
    // --- 6. YONI (Ranged M-16): Tactical 3D soldier with detailed M-16 rifle & muzzle flash ---
    headRadius = 0.44;
    headPos = [0, 1.44, 0.02];
    hpAnchorY = 2.15;
    const camoMat = makeMat(0x3f6212, flashMaterials, baseEmissive, { roughness: 0.75 });
    const vestMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.55 });
    const bootMat = makeMat(0x1e293b, flashMaterials, baseEmissive, { roughness: 0.85 });
    const gunMat = makeMat(0x1e293b, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.6 });
    const gunMetal = makeMat(0x475569, flashMaterials, baseEmissive, { roughness: 0.3, metalness: 0.7 });

    leftLeg.position.set(-0.15, 0.48, 0);
    addShadowMesh(leftLeg, GEOM.box, camoMat, [0, -0.2, 0], [0.18, 0.38, 0.18]);
    addShadowMesh(leftLeg, GEOM.box, bootMat, [0, -0.42, 0.03], [0.2, 0.14, 0.24]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.15, 0.48, 0);
    addShadowMesh(rightLeg, GEOM.box, camoMat, [0, -0.2, 0], [0.18, 0.38, 0.18]);
    addShadowMesh(rightLeg, GEOM.box, bootMat, [0, -0.42, 0.03], [0.2, 0.14, 0.24]);
    bodyGroup.add(rightLeg);

    addShadowMesh(bodyGroup, GEOM.box, camoMat, [0, 0.82, 0], [0.46, 0.54, 0.3]);
    addShadowMesh(bodyGroup, GEOM.box, vestMat, [0, 0.84, 0], [0.5, 0.4, 0.34]);

    leftArm.position.set(-0.28, 0.96, 0.06);
    addShadowMesh(leftArm, GEOM.box, camoMat, [0.06, -0.1, 0.18], [0.14, 0.16, 0.38]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.28, 0.96, 0.06);
    addShadowMesh(rightArm, GEOM.box, camoMat, [-0.04, -0.1, 0.14], [0.14, 0.16, 0.34]);

    weaponGroup = new THREE.Group();
    weaponGroup.position.set(-0.08, -0.1, 0.28);
    addShadowMesh(weaponGroup, GEOM.box, gunMat, [0, 0, -0.22], [0.08, 0.14, 0.28]);
    addShadowMesh(weaponGroup, GEOM.box, gunMetal, [0, 0.02, 0.06], [0.1, 0.13, 0.32]);
    addShadowMesh(weaponGroup, GEOM.box, gunMat, [0, 0.11, 0.06], [0.06, 0.06, 0.2]);
    addShadowMesh(weaponGroup, GEOM.box, gunMat, [0, -0.12, 0.12], [0.06, 0.2, 0.09], [0.25, 0, 0]);
    addShadowMesh(weaponGroup, GEOM.cyl8, gunMat, [0, 0.03, 0.38], [0.08, 0.38, 0.08], [Math.PI / 2, 0, 0]);
    addShadowMesh(weaponGroup, GEOM.cyl8, gunMetal, [0, 0.03, 0.66], [0.045, 0.3, 0.045], [Math.PI / 2, 0, 0]);

    const flashMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 });
    muzzleFlash = new THREE.Mesh(GEOM.dodeca, flashMat);
    muzzleFlash.position.set(0, 0.03, 0.88);
    muzzleFlash.scale.set(0.28, 0.28, 0.42);
    muzzleFlash.visible = false;
    weaponGroup.add(muzzleFlash);

    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'shaked' && unit.transformed) {
    // --- 8b. SHAKED (Transformed 3D Ape): Bulkier, hunched, long swinging arms ---
    headRadius = 0.64;
    headPos = [0, 2.08, 0.26];
    hpAnchorY = 3.05;
    const furMat = makeMat(0x5c2d0c, flashMaterials, baseEmissive, { roughness: 0.85 });
    const chestMat = makeMat(0x9a5b2c, flashMaterials, baseEmissive, { roughness: 0.78 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.5 });
    const goldMat = makeMat(0xfbbf24, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.5 });

    leftLeg.position.set(-0.34, 0.58, -0.06);
    addShadowMesh(leftLeg, GEOM.box, furMat, [0, -0.28, 0], [0.34, 0.58, 0.36]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.34, 0.58, -0.06);
    addShadowMesh(rightLeg, GEOM.box, furMat, [0, -0.28, 0], [0.34, 0.58, 0.36]);
    bodyGroup.add(rightLeg);

    addShadowMesh(bodyGroup, GEOM.box, furMat, [0, 1.18, 0.04], [1.28, 1.02, 0.88], [0.22, 0, 0]);
    addShadowMesh(bodyGroup, GEOM.box, chestMat, [0, 1.12, 0.42], [0.84, 0.72, 0.18], [0.22, 0, 0]);
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.56, 0.14], [1.32, 0.2, 0.6], [0.22, 0, 0]);
    addShadowMesh(bodyGroup, GEOM.box, goldMat, [0, 1.44, 0.48], [0.36, 0.2, 0.12]);

    leftArm.position.set(-0.82, 1.46, 0.1);
    addShadowMesh(leftArm, GEOM.box, furMat, [0, -0.45, 0.08], [0.38, 0.92, 0.38]);
    addShadowMesh(leftArm, GEOM.box, chestMat, [0, -0.95, 0.14], [0.46, 0.38, 0.44]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.82, 1.46, 0.1);
    addShadowMesh(rightArm, GEOM.box, furMat, [0, -0.45, 0.08], [0.38, 0.92, 0.38]);
    addShadowMesh(rightArm, GEOM.box, chestMat, [0, -0.95, 0.14], [0.46, 0.38, 0.44]);
    bodyGroup.add(rightArm);
  } else {
    // --- 8a. SHAKED (Golem base form) & generic fallback ---
    headRadius = 0.58;
    headPos = [0, 2.22, 0.06];
    hpAnchorY = 3.05;
    const stoneMat = makeMat(0x334155, flashMaterials, baseEmissive, { roughness: 0.78, metalness: 0.2 });
    const armorDark = makeMat(0x1e293b, flashMaterials, baseEmissive, { roughness: 0.65, metalness: 0.35 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.5 });
    const coreMat = makeMat(0xfbbf24, flashMaterials, baseEmissive, {
      roughness: 0.25,
      emissive: 0xd97706,
      emissiveIntensity: 0.7,
    });

    leftLeg.position.set(-0.34, 0.68, 0);
    addShadowMesh(leftLeg, GEOM.box, armorDark, [0, -0.34, 0], [0.38, 0.68, 0.42]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.34, 0.68, 0);
    addShadowMesh(rightLeg, GEOM.box, armorDark, [0, -0.34, 0], [0.38, 0.68, 0.42]);
    bodyGroup.add(rightLeg);

    addShadowMesh(bodyGroup, GEOM.box, stoneMat, [0, 1.28, 0], [1.18, 1.04, 0.82]);
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.46, 0], [1.26, 0.28, 0.86]);
    addShadowMesh(bodyGroup, GEOM.dodeca, coreMat, [0, 1.24, 0.42], [0.34, 0.34, 0.2]);

    addShadowMesh(bodyGroup, GEOM.dodeca, armorDark, [-0.74, 1.66, 0], [0.54, 0.48, 0.54]);
    addShadowMesh(bodyGroup, GEOM.dodeca, armorDark, [0.74, 1.66, 0], [0.54, 0.48, 0.54]);

    leftArm.position.set(-0.78, 1.54, 0);
    addShadowMesh(leftArm, GEOM.box, stoneMat, [0, -0.36, 0], [0.38, 0.72, 0.38]);
    addShadowMesh(leftArm, GEOM.box, armorDark, [0, -0.78, 0.06], [0.46, 0.42, 0.46]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.78, 1.54, 0);
    addShadowMesh(rightArm, GEOM.box, stoneMat, [0, -0.36, 0], [0.38, 0.72, 0.38]);
    addShadowMesh(rightArm, GEOM.box, armorDark, [0, -0.78, 0.06], [0.46, 0.42, 0.46]);
    bodyGroup.add(rightArm);
  }

  // Mount camera-facing circular portrait head medallion cleanly onto the 3D neck
  const { headGroup, headMedallion, faceMat, faceCacheKey } = buildHeadMedallion(
    card,
    unit.team,
    unit.transformed,
    headRadius
  );
  headGroup.position.set(headPos[0], headPos[1], headPos[2]);
  bodyGroup.add(headGroup);

  return {
    cardId: unit.cardId,
    team: unit.team,
    transformed: unit.transformed,
    root,
    bodyGroup,
    headGroup,
    headMedallion,
    faceMat,
    faceCacheKey,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    mountGroup,
    mountLegs,
    weaponGroup,
    cape,
    staffOrb,
    muzzleFlash,
    chargeLines,
    hpAnchorY,
    flashMaterials,
    baseEmissive,
    baseScale,
  };
}

// ---------------------------------------------------------------------------
// 3D Tower Builder (Side Towers + King Towers + Rubble Collapse State)
// ---------------------------------------------------------------------------
export function createTowerRig3D(tower: Tower, arena: ArenaTheme): TowerRig3D {
  const root = new THREE.Group();
  const intactGroup = new THREE.Group();
  const rubbleGroup = new THREE.Group();
  root.add(intactGroup, rubbleGroup);
  rubbleGroup.visible = false;

  const flashMaterials: THREE.MeshStandardMaterial[] = [];
  const baseEmissive: THREE.Color[] = [];

  const isPlayer = tower.team === 'player';
  const baseHex = isPlayer ? arena.towerColors.playerBase : arena.towerColors.enemyBase;
  const roofHex = isPlayer ? arena.towerColors.playerRoof : arena.towerColors.enemyRoof;
  const accentHex = isPlayer ? arena.towerColors.playerAccent : arena.towerColors.enemyAccent;

  const stoneLight = makeMat(arena.towerColors.stoneLight, flashMaterials, baseEmissive, { roughness: 0.78 });
  const stoneDark = makeMat(arena.towerColors.stoneDark, flashMaterials, baseEmissive, { roughness: 0.82 });
  const teamBaseMat = makeMat(baseHex, flashMaterials, baseEmissive, { roughness: 0.52 });
  const teamRoofMat = makeMat(roofHex, flashMaterials, baseEmissive, { roughness: 0.48 });
  const goldMat = makeMat(accentHex, flashMaterials, baseEmissive, { roughness: 0.3, metalness: 0.55 });
  const woodMat = makeMat(0x7c4a21, flashMaterials, baseEmissive, { roughness: 0.82 });

  const defenderGroup = new THREE.Group();
  let cannonGroup: THREE.Group | undefined;
  let flagMesh: THREE.Mesh | undefined;

  const isKing = tower.kind === 'king';
  const w = isKing ? 2.55 : 1.95;
  const h = isKing ? 2.65 : 2.15;

  addShadowMesh(intactGroup, GEOM.box, stoneDark, [0, 0.25, 0], [w + 0.36, 0.5, w + 0.36]);
  addShadowMesh(intactGroup, GEOM.box, stoneLight, [0, 0.5 + h * 0.5, 0], [w, h, w]);
  addShadowMesh(intactGroup, GEOM.box, teamBaseMat, [0, 0.5 + h * 0.72, 0], [w + 0.14, 0.42, w + 0.14]);
  addShadowMesh(intactGroup, GEOM.box, woodMat, [0, 0.5 + h + 0.08, 0], [w + 0.12, 0.16, w + 0.12]);

  const merlonY = 0.5 + h + 0.32;
  const merlonOffset = w * 0.48;
  const merlonCoords: Array<[number, number]> = [
    [-merlonOffset, -merlonOffset],
    [0, -merlonOffset],
    [merlonOffset, -merlonOffset],
    [-merlonOffset, merlonOffset],
    [0, merlonOffset],
    [merlonOffset, merlonOffset],
    [-merlonOffset, 0],
    [merlonOffset, 0],
  ];
  for (const [mx, mz] of merlonCoords) {
    addShadowMesh(intactGroup, GEOM.box, stoneLight, [mx, merlonY, mz], [0.44, 0.38, 0.44]);
  }

  const frontZ = isPlayer ? -w * 0.53 : w * 0.53;
  addShadowMesh(intactGroup, GEOM.box, teamRoofMat, [0, 0.5 + h * 0.46, frontZ], [0.76, 1.12, 0.08]);
  addShadowMesh(intactGroup, GEOM.box, goldMat, [0, 0.5 + h * 0.52, frontZ + (isPlayer ? -0.05 : 0.05)], [0.32, 0.32, 0.04]);

  if (isKing) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addShadowMesh(intactGroup, GEOM.cyl8, stoneDark, [sx * w * 0.52, 0.5 + h * 0.52, sz * w * 0.52], [0.58, h + 0.2, 0.58]);
        addShadowMesh(intactGroup, GEOM.cone8, teamRoofMat, [sx * w * 0.52, 0.5 + h + 0.42, sz * w * 0.52], [0.74, 0.68, 0.74]);
      }
    }

    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0.5 + h + 0.45, frontZ * 0.98);
    addShadowMesh(crownGroup, GEOM.box, goldMat, [0, 0, 0], [0.88, 0.28, 0.16]);
    addShadowMesh(crownGroup, GEOM.cone8, goldMat, [-0.28, 0.24, 0], [0.22, 0.32, 0.16]);
    addShadowMesh(crownGroup, GEOM.cone8, goldMat, [0, 0.3, 0], [0.24, 0.42, 0.16]);
    addShadowMesh(crownGroup, GEOM.cone8, goldMat, [0.28, 0.24, 0], [0.22, 0.32, 0.16]);
    intactGroup.add(crownGroup);

    const poleX = isPlayer ? w * 0.38 : -w * 0.38;
    const poleZ = isPlayer ? w * 0.38 : -w * 0.38;
    addShadowMesh(intactGroup, GEOM.cyl8, woodMat, [poleX, 0.5 + h + 1.05, poleZ], [0.09, 1.9, 0.09]);
    flagMesh = addShadowMesh(
      intactGroup,
      GEOM.box,
      teamRoofMat,
      [poleX + 0.44, 0.5 + h + 1.68, poleZ],
      [0.86, 0.46, 0.05],
      undefined,
      false
    );

    cannonGroup = new THREE.Group();
    cannonGroup.position.set(0, 0.5 + h + 0.15, 0);
    const ironMat = makeMat(0x1e293b, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.65 });
    addShadowMesh(cannonGroup, GEOM.cyl12, woodMat, [0, 0.05, 0], [1.18, 0.2, 1.18]);
    defenderGroup.position.set(0, 0.36, 0);
    addShadowMesh(defenderGroup, GEOM.box, woodMat, [0, -0.04, 0], [0.64, 0.34, 0.72]);
    addShadowMesh(defenderGroup, GEOM.cyl12, ironMat, [0, 0.16, 0.32], [0.36, 1.25, 0.36], [Math.PI / 2, 0, 0]);
    addShadowMesh(defenderGroup, GEOM.cyl12, goldMat, [0, 0.16, 0.88], [0.42, 0.14, 0.42], [Math.PI / 2, 0, 0]);
    cannonGroup.add(defenderGroup);
    intactGroup.add(cannonGroup);
  } else {
    defenderGroup.position.set(0, 0.5 + h + 0.45, 0);
    const skinMat = makeMat(0xfde68a, flashMaterials, baseEmissive, { roughness: 0.6 });
    addShadowMesh(defenderGroup, GEOM.box, teamBaseMat, [0, 0.05, 0], [0.44, 0.48, 0.32]);
    addShadowMesh(defenderGroup, GEOM.box, skinMat, [0, 0.46, 0], [0.36, 0.36, 0.36]);
    addShadowMesh(defenderGroup, GEOM.cone8, teamRoofMat, [0, 0.74, 0], [0.48, 0.34, 0.48]);
    addShadowMesh(defenderGroup, GEOM.box, woodMat, [0, 0.16, 0.34], [0.56, 0.08, 0.08]);
    addShadowMesh(defenderGroup, GEOM.box, goldMat, [0, 0.16, 0.38], [0.06, 0.06, 0.44]);
    intactGroup.add(defenderGroup);
  }

  const scorchMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.65 });
  const scorch = new THREE.Mesh(GEOM.cyl12, scorchMat);
  scorch.scale.set(w * 1.15, 0.04, w * 1.15);
  scorch.position.y = 0.03;
  rubbleGroup.add(scorch);

  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + 0.3;
    const dist = (i % 2 === 0 ? 0.42 : 0.75) * (w * 0.45);
    const sz = 0.38 + (i % 3) * 0.16;
    addShadowMesh(
      rubbleGroup,
      GEOM.dodeca,
      i % 2 === 0 ? stoneDark : stoneLight,
      [Math.cos(angle) * dist, sz * 0.4, Math.sin(angle) * dist],
      [sz, sz * 0.75, sz],
      [i * 0.7, i * 1.1, i * 0.5]
    );
  }

  return {
    towerId: tower.id,
    kind: tower.kind,
    team: tower.team,
    root,
    intactGroup,
    rubbleGroup,
    defenderGroup,
    cannonGroup,
    flagMesh,
    hpAnchorY: 0.5 + h + (isKing ? 2.15 : 1.55),
    flashMaterials,
    baseEmissive,
    wasAlive: tower.alive,
  };
}

export function disposeObjectMaterials(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      if (Array.isArray(child.material)) {
        for (const m of child.material) m.dispose();
      } else if (child.material) {
        child.material.dispose();
      }
    }
  });
}
