import * as THREE from 'three';
import type { ArenaTheme, CardDef, Team, Tower, Unit } from './types';

export interface UnitRig3D {
  cardId: string;
  team: Team;
  transformed: boolean;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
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
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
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
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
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
  sphereMed: new THREE.SphereGeometry(0.5, 14, 12),
  cyl8: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cyl12: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  cone8: new THREE.ConeGeometry(0.5, 1, 8),
  ring: new THREE.RingGeometry(0.38, 0.5, 20),
  plane: new THREE.PlaneGeometry(1, 1),
  dodeca: new THREE.DodecahedronGeometry(0.5, 0),
};

// ---------------------------------------------------------------------------
// Face texture cache
// ---------------------------------------------------------------------------
const textureLoader = new THREE.TextureLoader();
const faceTextureCache = new Map<string, THREE.Texture>();
const faceTextureLoading = new Set<string>();

export function preloadCardTextures(cards: CardDef[]): void {
  for (const card of cards) {
    loadCardTexture(card.artPath);
    if (card.phaseTransform?.artPath) {
      loadCardTexture(card.phaseTransform.artPath);
    }
  }
}

export function loadCardTexture(path: string): THREE.Texture | null {
  if (!path) return null;
  const cached = faceTextureCache.get(path);
  if (cached) return cached;
  if (faceTextureLoading.has(path)) return null;

  faceTextureLoading.add(path);
  textureLoader.load(
    path,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      faceTextureCache.set(path, tex);
      faceTextureLoading.delete(path);
    },
    undefined,
    () => {
      faceTextureLoading.delete(path);
    }
  );
  return null;
}

export function getLoadedCardTexture(path?: string): THREE.Texture | null {
  if (!path) return null;
  return faceTextureCache.get(path) ?? null;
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
      hp: 0x38bdf8,
    };
  }
  return {
    primary: 0xdc2626,
    bright: 0xf87171,
    dark: 0x991b1b,
    accent: 0xfde047,
    hp: 0xef4444,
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
    side?: THREE.Side;
    map?: THREE.Texture | null;
  }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.65,
    metalness: opts?.metalness ?? 0.08,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 1,
    flatShading: opts?.flatShading ?? true,
    side: opts?.side ?? THREE.FrontSide,
    map: opts?.map ?? null,
  });
  flashList.push(mat);
  emissiveList.push(mat.emissive.clone());
  return mat;
}

function addShadowMesh(
  parent: THREE.Object3D,
  geom: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[],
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

function createHpBar(team: Team, width: number, height: number): { group: THREE.Group; fill: THREE.Mesh } {
  const group = new THREE.Group();
  const bgMat = new THREE.MeshBasicMaterial({ color: 0x0f172a, depthTest: false, transparent: true, opacity: 0.9 });
  const bg = new THREE.Mesh(GEOM.plane, bgMat);
  bg.scale.set(width + 0.08, height + 0.06, 1);
  bg.renderOrder = 10;
  group.add(bg);

  const fillMat = new THREE.MeshBasicMaterial({
    color: team === 'player' ? 0x38bdf8 : 0xf43f5e,
    depthTest: false,
  });
  const fill = new THREE.Mesh(GEOM.plane, fillMat);
  fill.scale.set(width, height, 1);
  fill.position.z = 0.01;
  fill.renderOrder = 11;
  group.add(fill);
  group.userData.barWidth = width;
  return { group, fill };
}

/**
 * Creates a stylized chunky 3D head with the card's portrait mapped cleanly
 * onto the front face (and fallback stylized face/skin if texture isn't loaded).
 */
function buildHeadWithFace(
  card: CardDef,
  artPath: string,
  size: number,
  skinColor: THREE.ColorRepresentation,
  flashList: THREE.MeshStandardMaterial[],
  emissiveList: THREE.Color[]
): THREE.Group {
  const headGroup = new THREE.Group();
  const sideMat = makeMat(skinColor, flashList, emissiveList, { roughness: 0.6 });
  const tex = getLoadedCardTexture(artPath) ?? getLoadedCardTexture(card.artPath);

  // BoxGeometry material order: +x, -x, +y, -y, +z (front), -z (back)
  const frontMat = makeMat(tex ? 0xffffff : card.accentColor, flashList, emissiveList, {
    roughness: 0.45,
    metalness: 0.0,
    flatShading: false,
    map: tex,
  });
  frontMat.userData.faceArtPath = artPath || card.artPath;

  const headMesh = addShadowMesh(
    headGroup,
    GEOM.box,
    [sideMat, sideMat, sideMat, sideMat, frontMat, sideMat],
    [0, 0, 0],
    [size, size, size]
  );
  headMesh.userData.isFaceMesh = true;

  // Also add a subtle top-angled portrait badge on the front-upper edge so
  // even from a high 55° camera angle the face reads clearly.
  if (!tex) {
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    addShadowMesh(headGroup, GEOM.box, eyeMat, [-size * 0.2, size * 0.05, size * 0.51], [size * 0.14, size * 0.14, 0.02], undefined, false);
    addShadowMesh(headGroup, GEOM.box, eyeMat, [size * 0.2, size * 0.05, size * 0.51], [size * 0.14, size * 0.14, 0.02], undefined, false);
  }

  return headGroup;
}

export function refreshRigFaceTextures(rig: UnitRig3D, artPath: string): void {
  const tex = getLoadedCardTexture(artPath);
  if (!tex) return;
  rig.headGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.userData.isFaceMesh && Array.isArray(obj.material)) {
      const frontMat = obj.material[4] as THREE.MeshStandardMaterial | undefined;
      if (frontMat && !frontMat.map) {
        frontMat.map = tex;
        frontMat.color.setHex(0xffffff);
        frontMat.needsUpdate = true;
      }
    }
  });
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
  const artPath = unit.artPathOverride ?? card.artPath;

  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  let headGroup = new THREE.Group();
  let mountGroup: THREE.Group | undefined;
  let mountLegs: [THREE.Group, THREE.Group, THREE.Group, THREE.Group] | undefined;
  let weaponGroup: THREE.Group | undefined;
  let cape: THREE.Mesh | undefined;
  let staffOrb: THREE.Mesh | undefined;
  let muzzleFlash: THREE.Mesh | undefined;
  let chargeLines: THREE.Group | undefined;
  let baseScale = 1.0;
  let hpHeight = 1.75;
  let hpWidth = 0.85;

  // Ground contact shadow disc (subtle dark oval under feet)
  const contactMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const contactDisc = new THREE.Mesh(GEOM.cyl12, contactMat);
  contactDisc.scale.set(unit.radius * 1.9, 0.02, unit.radius * 1.9);
  contactDisc.position.y = 0.02;
  root.add(contactDisc);

  if (unit.cardId === 'eitan') {
    // --- 1. EITAN (Prince): Armored 3D knight on a 3D horse with cape & jousting lance ---
    hpHeight = 2.45;
    hpWidth = 1.05;
    const horseMat = makeMat(0x8b5a2b, flashMaterials, baseEmissive, { roughness: 0.72 });
    const horseDark = makeMat(0x4a2c11, flashMaterials, baseEmissive, { roughness: 0.8 });
    const armorMat = makeMat(0xcbd5e1, flashMaterials, baseEmissive, { roughness: 0.3, metalness: 0.55 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.5 });
    const goldMat = makeMat(pal.accent, flashMaterials, baseEmissive, { roughness: 0.3, metalness: 0.6 });

    mountGroup = new THREE.Group();
    bodyGroup.add(mountGroup);

    // Horse barrel + barding
    addShadowMesh(mountGroup, GEOM.box, horseMat, [0, 0.78, 0], [0.56, 0.46, 1.12]);
    addShadowMesh(mountGroup, GEOM.box, teamMat, [0, 0.76, 0.02], [0.6, 0.32, 0.72]);
    // Horse neck & head
    addShadowMesh(mountGroup, GEOM.box, horseMat, [0, 1.08, 0.52], [0.28, 0.44, 0.32], [0.35, 0, 0]);
    addShadowMesh(mountGroup, GEOM.box, horseMat, [0, 1.24, 0.74], [0.26, 0.24, 0.44], [0.15, 0, 0]);
    addShadowMesh(mountGroup, GEOM.box, horseDark, [0, 1.18, 0.42], [0.1, 0.38, 0.14], [0.3, 0, 0]);
    // Horse tail
    addShadowMesh(mountGroup, GEOM.box, horseDark, [0, 0.76, -0.62], [0.12, 0.36, 0.12], [-0.4, 0, 0]);

    // 4 Articulated horse legs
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

    // Knight rider on saddle
    addShadowMesh(bodyGroup, GEOM.box, armorMat, [0, 1.28, -0.02], [0.46, 0.48, 0.34]);
    addShadowMesh(bodyGroup, GEOM.box, goldMat, [0, 1.32, 0.16], [0.3, 0.22, 0.06]);
    // Pauldrons
    addShadowMesh(bodyGroup, GEOM.sphereLow, armorMat, [-0.3, 1.44, -0.02], [0.24, 0.22, 0.24]);
    addShadowMesh(bodyGroup, GEOM.sphereLow, armorMat, [0.3, 1.44, -0.02], [0.24, 0.22, 0.24]);

    // Flowing team cape
    cape = addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.22, -0.26], [0.44, 0.62, 0.05], [0.28, 0, 0]);

    // Knight head with face texture + gold plume
    headGroup = buildHeadWithFace(card, artPath, 0.44, 0xfde68a, flashMaterials, baseEmissive);
    headGroup.position.set(0, 1.76, 0.0);
    addShadowMesh(headGroup, GEOM.box, armorMat, [0, 0.22, -0.02], [0.48, 0.12, 0.48]);
    addShadowMesh(headGroup, GEOM.cone8, goldMat, [0, 0.38, -0.05], [0.16, 0.28, 0.28], [-0.3, 0, 0]);
    bodyGroup.add(headGroup);

    // Left arm (shield) & Right arm (long jousting lance)
    leftArm.position.set(-0.32, 1.42, 0.02);
    addShadowMesh(leftArm, GEOM.box, armorMat, [0, -0.18, 0.06], [0.14, 0.36, 0.14]);
    addShadowMesh(leftArm, GEOM.box, teamMat, [-0.08, -0.22, 0.2], [0.1, 0.42, 0.36]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.32, 1.42, 0.02);
    addShadowMesh(rightArm, GEOM.box, armorMat, [0, -0.16, 0.08], [0.14, 0.36, 0.14]);
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.04, -0.22, 0.18);
    // Jousting lance (cone pointing forward +Z)
    addShadowMesh(weaponGroup, GEOM.cone8, goldMat, [0, 0, 0.72], [0.22, 1.55, 0.22], [Math.PI / 2, 0, 0]);
    addShadowMesh(weaponGroup, GEOM.cyl8, teamMat, [0, 0, 0.15], [0.26, 0.22, 0.26], [Math.PI / 2, 0, 0]);
    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);

    // Charge speed lines (shown when unit.isCharging)
    chargeLines = new THREE.Group();
    const streakMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.85,
    });
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(GEOM.box, streakMat);
      s.position.set((i - 1) * 0.42, 0.65 + (i % 2) * 0.4, -0.9 - i * 0.18);
      s.scale.set(0.05, 0.05, 0.9);
      chargeLines.add(s);
    }
    chargeLines.visible = false;
    bodyGroup.add(chargeLines);
  } else if (unit.cardId === 'mantsour') {
    // --- 2. MANTSOUR (Hog Rider): 3D rider on a charging 3D hog with heavy hammer ---
    hpHeight = 2.15;
    hpWidth = 0.95;
    const hogMat = makeMat(0xc48b6b, flashMaterials, baseEmissive, { roughness: 0.75 });
    const hogDark = makeMat(0x5c3a21, flashMaterials, baseEmissive, { roughness: 0.85 });
    const tuskMat = makeMat(0xfefce8, flashMaterials, baseEmissive, { roughness: 0.4 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.55 });
    const skinMat = makeMat(0xc68642, flashMaterials, baseEmissive, { roughness: 0.65 });
    const ironMat = makeMat(0x475569, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.5 });

    mountGroup = new THREE.Group();
    bodyGroup.add(mountGroup);

    // Chunky hog body
    addShadowMesh(mountGroup, GEOM.box, hogMat, [0, 0.52, 0], [0.62, 0.48, 0.92]);
    // Snout & tusks
    addShadowMesh(mountGroup, GEOM.box, hogMat, [0, 0.46, 0.54], [0.34, 0.24, 0.24]);
    addShadowMesh(mountGroup, GEOM.cone8, tuskMat, [-0.18, 0.52, 0.58], [0.09, 0.24, 0.09], [0.45, 0, 0.3]);
    addShadowMesh(mountGroup, GEOM.cone8, tuskMat, [0.18, 0.52, 0.58], [0.09, 0.24, 0.09], [0.45, 0, -0.3]);
    // Ears & saddle strap
    addShadowMesh(mountGroup, GEOM.box, hogDark, [-0.28, 0.76, 0.32], [0.12, 0.14, 0.14]);
    addShadowMesh(mountGroup, GEOM.box, hogDark, [0.28, 0.76, 0.32], [0.12, 0.14, 0.14]);
    addShadowMesh(mountGroup, GEOM.box, teamMat, [0, 0.54, -0.02], [0.66, 0.22, 0.34]);

    // 4 hog legs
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

    // Rider torso & head
    addShadowMesh(bodyGroup, GEOM.box, skinMat, [0, 1.0, -0.04], [0.44, 0.44, 0.3]);
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 0.88, -0.04], [0.46, 0.18, 0.32]);
    headGroup = buildHeadWithFace(card, artPath, 0.42, 0xc68642, flashMaterials, baseEmissive);
    headGroup.position.set(0, 1.44, -0.02);
    // Mohawk crest
    addShadowMesh(headGroup, GEOM.box, hogDark, [0, 0.28, 0], [0.1, 0.18, 0.38]);
    bodyGroup.add(headGroup);

    // Arms + heavy hammer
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
    hpHeight = 2.85;
    hpWidth = 1.25;
    const tunicMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.65 });
    const coatMat = makeMat(0x92400e, flashMaterials, baseEmissive, { roughness: 0.75 });
    const skinMat = makeMat(0xf5c6a5, flashMaterials, baseEmissive, { roughness: 0.65 });
    const bootMat = makeMat(0x451a03, flashMaterials, baseEmissive, { roughness: 0.8 });
    const goldMat = makeMat(0xfacc15, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.5 });

    // Heavy boots & legs
    leftLeg.position.set(-0.28, 0.72, 0);
    addShadowMesh(leftLeg, GEOM.box, coatMat, [0, -0.28, 0], [0.34, 0.52, 0.34]);
    addShadowMesh(leftLeg, GEOM.box, bootMat, [0, -0.58, 0.05], [0.38, 0.24, 0.46]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.28, 0.72, 0);
    addShadowMesh(rightLeg, GEOM.box, coatMat, [0, -0.28, 0], [0.34, 0.52, 0.34]);
    addShadowMesh(rightLeg, GEOM.box, bootMat, [0, -0.58, 0.05], [0.38, 0.24, 0.46]);
    bodyGroup.add(rightLeg);

    // Massive broad torso
    addShadowMesh(bodyGroup, GEOM.box, coatMat, [0, 1.26, 0], [1.08, 1.02, 0.72]);
    addShadowMesh(bodyGroup, GEOM.box, tunicMat, [0, 1.32, 0.02], [0.76, 0.86, 0.75]);
    addShadowMesh(bodyGroup, GEOM.box, bootMat, [0, 0.88, 0], [1.12, 0.18, 0.76]);
    addShadowMesh(bodyGroup, GEOM.box, goldMat, [0, 0.88, 0.39], [0.26, 0.22, 0.08]);

    // Giant head
    headGroup = buildHeadWithFace(card, artPath, 0.64, 0xf5c6a5, flashMaterials, baseEmissive);
    headGroup.position.set(0, 2.1, 0.06);
    bodyGroup.add(headGroup);

    // Huge swinging arms + hammer fists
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
    hpHeight = 2.0;
    hpWidth = 0.85;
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

    // Flared cloak body
    addShadowMesh(bodyGroup, GEOM.cone8, robeMat, [0, 0.62, 0], [0.76, 1.22, 0.72]);
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.02, 0], [0.56, 0.24, 0.44]);

    // Hidden mini legs for bobbing
    leftLeg.position.set(-0.14, 0.3, 0);
    rightLeg.position.set(0.14, 0.3, 0);
    bodyGroup.add(leftLeg, rightLeg);

    // Head with wizard hood rim
    headGroup = buildHeadWithFace(card, artPath, 0.44, 0xfde68a, flashMaterials, baseEmissive);
    headGroup.position.set(0, 1.42, 0.02);
    addShadowMesh(headGroup, GEOM.cone8, robeMat, [0, 0.32, -0.04], [0.58, 0.42, 0.58], [-0.15, 0, 0]);
    bodyGroup.add(headGroup);

    // Left arm
    leftArm.position.set(-0.34, 1.06, 0.02);
    addShadowMesh(leftArm, GEOM.box, robeMat, [0, -0.18, 0.08], [0.16, 0.38, 0.18]);
    bodyGroup.add(leftArm);

    // Right arm holding glowing magic staff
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
    hpHeight = 1.2;
    hpWidth = 0.55;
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

    headGroup = buildHeadWithFace(card, artPath, 0.26, 0xfde68a, flashMaterials, baseEmissive);
    headGroup.position.set(0, 0.74, 0);
    bodyGroup.add(headGroup);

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
    hpHeight = 1.15;
    hpWidth = 0.52;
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

    headGroup = buildHeadWithFace(card, artPath, 0.28, 0xfde68a, flashMaterials, baseEmissive);
    headGroup.position.set(0, 0.72, 0);
    addShadowMesh(headGroup, GEOM.box, steelMat, [0, 0.15, 0], [0.3, 0.08, 0.3]);
    bodyGroup.add(headGroup);

    // Shield on left arm
    leftArm.position.set(-0.19, 0.48, 0.02);
    addShadowMesh(leftArm, GEOM.box, tunicMat, [0, -0.09, 0], [0.08, 0.2, 0.08]);
    addShadowMesh(leftArm, GEOM.cyl8, shieldMat, [-0.07, -0.1, 0.1], [0.24, 0.06, 0.24], [Math.PI / 2, 0, 0]);
    bodyGroup.add(leftArm);

    // Mini sword on right arm
    rightArm.position.set(0.19, 0.48, 0.02);
    addShadowMesh(rightArm, GEOM.box, tunicMat, [0, -0.09, 0], [0.08, 0.2, 0.08]);
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.02, -0.14, 0.1);
    addShadowMesh(weaponGroup, GEOM.box, steelMat, [0, 0.14, 0.12], [0.06, 0.36, 0.08], [0.6, 0, 0]);
    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'yoni') {
    // --- 6. YONI (Ranged M-16): Tactical 3D soldier with detailed M-16 rifle & muzzle flash ---
    hpHeight = 1.95;
    hpWidth = 0.85;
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

    // Tactical vest & torso
    addShadowMesh(bodyGroup, GEOM.box, camoMat, [0, 0.82, 0], [0.46, 0.54, 0.3]);
    addShadowMesh(bodyGroup, GEOM.box, vestMat, [0, 0.84, 0], [0.5, 0.4, 0.34]);

    // Head with tactical helmet
    headGroup = buildHeadWithFace(card, artPath, 0.42, 0xf5c6a5, flashMaterials, baseEmissive);
    headGroup.position.set(0, 1.32, 0.02);
    addShadowMesh(headGroup, GEOM.box, camoMat, [0, 0.2, -0.02], [0.48, 0.16, 0.48]);
    bodyGroup.add(headGroup);

    // Arms holding M-16
    leftArm.position.set(-0.28, 0.96, 0.06);
    addShadowMesh(leftArm, GEOM.box, camoMat, [0.06, -0.1, 0.18], [0.14, 0.16, 0.38]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.28, 0.96, 0.06);
    addShadowMesh(rightArm, GEOM.box, camoMat, [-0.04, -0.1, 0.14], [0.14, 0.16, 0.34]);

    // Detailed 3D M-16 rifle
    weaponGroup = new THREE.Group();
    weaponGroup.position.set(-0.08, -0.1, 0.28);
    // Stock
    addShadowMesh(weaponGroup, GEOM.box, gunMat, [0, 0, -0.22], [0.08, 0.14, 0.28]);
    // Receiver
    addShadowMesh(weaponGroup, GEOM.box, gunMetal, [0, 0.02, 0.06], [0.1, 0.13, 0.32]);
    // Carry handle
    addShadowMesh(weaponGroup, GEOM.box, gunMat, [0, 0.11, 0.06], [0.06, 0.06, 0.2]);
    // Angled magazine
    addShadowMesh(weaponGroup, GEOM.box, gunMat, [0, -0.12, 0.12], [0.06, 0.2, 0.09], [0.25, 0, 0]);
    // Long barrel + handguard
    addShadowMesh(weaponGroup, GEOM.cyl8, gunMat, [0, 0.03, 0.38], [0.08, 0.38, 0.08], [Math.PI / 2, 0, 0]);
    addShadowMesh(weaponGroup, GEOM.cyl8, gunMetal, [0, 0.03, 0.66], [0.045, 0.3, 0.045], [Math.PI / 2, 0, 0]);

    // Muzzle flash star
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
    });
    muzzleFlash = new THREE.Mesh(GEOM.dodeca, flashMat);
    muzzleFlash.position.set(0, 0.03, 0.88);
    muzzleFlash.scale.set(0.28, 0.28, 0.42);
    muzzleFlash.visible = false;
    weaponGroup.add(muzzleFlash);

    rightArm.add(weaponGroup);
    bodyGroup.add(rightArm);
  } else if (unit.cardId === 'shaked' && unit.transformed) {
    // --- 8b. SHAKED (Transformed 3D Ape): Bulkier, hunched, long swinging arms ---
    hpHeight = 2.85;
    hpWidth = 1.3;
    const furMat = makeMat(0x5c2d0c, flashMaterials, baseEmissive, { roughness: 0.85 });
    const chestMat = makeMat(0x9a5b2c, flashMaterials, baseEmissive, { roughness: 0.78 });
    const teamMat = makeMat(pal.primary, flashMaterials, baseEmissive, { roughness: 0.5 });
    const goldMat = makeMat(0xfbbf24, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.5 });

    // Stocky ape legs
    leftLeg.position.set(-0.34, 0.58, -0.06);
    addShadowMesh(leftLeg, GEOM.box, furMat, [0, -0.28, 0], [0.34, 0.58, 0.36]);
    bodyGroup.add(leftLeg);

    rightLeg.position.set(0.34, 0.58, -0.06);
    addShadowMesh(rightLeg, GEOM.box, furMat, [0, -0.28, 0], [0.34, 0.58, 0.36]);
    bodyGroup.add(rightLeg);

    // Hunched massive ape torso + broad shoulders
    addShadowMesh(bodyGroup, GEOM.box, furMat, [0, 1.18, 0.04], [1.28, 1.02, 0.88], [0.22, 0, 0]);
    addShadowMesh(bodyGroup, GEOM.box, chestMat, [0, 1.12, 0.42], [0.84, 0.72, 0.18], [0.22, 0, 0]);
    // Team harness & gold rage collar
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.56, 0.14], [1.32, 0.2, 0.6], [0.22, 0, 0]);
    addShadowMesh(bodyGroup, GEOM.box, goldMat, [0, 1.44, 0.48], [0.36, 0.2, 0.12]);

    // Fierce Ape head
    headGroup = buildHeadWithFace(card, artPath, 0.66, 0x5c2d0c, flashMaterials, baseEmissive);
    headGroup.position.set(0, 1.92, 0.28);
    // Ape brow & ears
    addShadowMesh(headGroup, GEOM.box, furMat, [0, 0.24, 0.24], [0.7, 0.16, 0.24]);
    addShadowMesh(headGroup, GEOM.box, chestMat, [-0.38, 0.02, 0], [0.14, 0.22, 0.16]);
    addShadowMesh(headGroup, GEOM.box, chestMat, [0.38, 0.02, 0], [0.14, 0.22, 0.16]);
    bodyGroup.add(headGroup);

    // Huge long swinging ape arms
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
    hpHeight = 2.75;
    hpWidth = 1.25;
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

    // Massive armored stone torso
    addShadowMesh(bodyGroup, GEOM.box, stoneMat, [0, 1.28, 0], [1.18, 1.04, 0.82]);
    addShadowMesh(bodyGroup, GEOM.box, teamMat, [0, 1.46, 0], [1.26, 0.28, 0.86]);
    addShadowMesh(bodyGroup, GEOM.dodeca, coreMat, [0, 1.24, 0.42], [0.34, 0.34, 0.2]);

    // Armored pauldrons
    addShadowMesh(bodyGroup, GEOM.dodeca, armorDark, [-0.74, 1.66, 0], [0.54, 0.48, 0.54]);
    addShadowMesh(bodyGroup, GEOM.dodeca, armorDark, [0.74, 1.66, 0], [0.54, 0.48, 0.54]);

    headGroup = buildHeadWithFace(card, artPath, 0.6, 0x475569, flashMaterials, baseEmissive);
    headGroup.position.set(0, 2.08, 0.06);
    bodyGroup.add(headGroup);

    // Heavy stone gauntlet arms
    leftArm.position.set(-0.78, 1.54, 0);
    addShadowMesh(leftArm, GEOM.box, stoneMat, [0, -0.36, 0], [0.38, 0.72, 0.38]);
    addShadowMesh(leftArm, GEOM.box, armorDark, [0, -0.78, 0.06], [0.46, 0.42, 0.46]);
    bodyGroup.add(leftArm);

    rightArm.position.set(0.78, 1.54, 0);
    addShadowMesh(rightArm, GEOM.box, stoneMat, [0, -0.36, 0], [0.38, 0.72, 0.38]);
    addShadowMesh(rightArm, GEOM.box, armorDark, [0, -0.78, 0.06], [0.46, 0.42, 0.46]);
    bodyGroup.add(rightArm);
  }

  // World-space HP bar above head
  const hpBar = createHpBar(unit.team, hpWidth, 0.13);
  hpBar.group.position.set(0, hpHeight, 0);
  hpBar.group.visible = false;
  root.add(hpBar.group);

  return {
    cardId: unit.cardId,
    team: unit.team,
    transformed: unit.transformed,
    root,
    bodyGroup,
    headGroup,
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
    hpBarGroup: hpBar.group,
    hpFill: hpBar.fill,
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

  // Stone foundation plinth
  addShadowMesh(intactGroup, GEOM.box, stoneDark, [0, 0.25, 0], [w + 0.36, 0.5, w + 0.36]);
  // Main stone tower body
  addShadowMesh(intactGroup, GEOM.box, stoneLight, [0, 0.5 + h * 0.5, 0], [w, h, w]);
  // Team-colored trim band
  addShadowMesh(intactGroup, GEOM.box, teamBaseMat, [0, 0.5 + h * 0.72, 0], [w + 0.14, 0.42, w + 0.14]);
  // Wooden parapet deck
  addShadowMesh(intactGroup, GEOM.box, woodMat, [0, 0.5 + h + 0.08, 0], [w + 0.12, 0.16, w + 0.12]);

  // Battlements / merlons around top rim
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

  // Hanging team banners on front & back faces
  const frontZ = isPlayer ? -w * 0.53 : w * 0.53;
  addShadowMesh(intactGroup, GEOM.box, teamRoofMat, [0, 0.5 + h * 0.46, frontZ], [0.76, 1.12, 0.08]);
  addShadowMesh(intactGroup, GEOM.box, goldMat, [0, 0.5 + h * 0.52, frontZ + (isPlayer ? -0.05 : 0.05)], [0.32, 0.32, 0.04]);

  if (isKing) {
    // King Tower: corner turrets, golden crown emblem, waving flag, and pop-up cannon
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addShadowMesh(intactGroup, GEOM.cyl8, stoneDark, [sx * w * 0.52, 0.5 + h * 0.52, sz * w * 0.52], [0.58, h + 0.2, 0.58]);
        addShadowMesh(intactGroup, GEOM.cone8, teamRoofMat, [sx * w * 0.52, 0.5 + h + 0.42, sz * w * 0.52], [0.74, 0.68, 0.74]);
      }
    }

    // Golden crown accent on front
    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0.5 + h + 0.45, frontZ * 0.98);
    addShadowMesh(crownGroup, GEOM.box, goldMat, [0, 0, 0], [0.88, 0.28, 0.16]);
    addShadowMesh(crownGroup, GEOM.cone8, goldMat, [-0.28, 0.24, 0], [0.22, 0.32, 0.16]);
    addShadowMesh(crownGroup, GEOM.cone8, goldMat, [0, 0.3, 0], [0.24, 0.42, 0.16]);
    addShadowMesh(crownGroup, GEOM.cone8, goldMat, [0.28, 0.24, 0], [0.22, 0.32, 0.16]);
    intactGroup.add(crownGroup);

    // Tall flagpole + waving team flag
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

    // Pop-up King Cannon (rises when tower.active is true)
    cannonGroup = new THREE.Group();
    cannonGroup.position.set(0, 0.5 + h + 0.15, 0);
    const ironMat = makeMat(0x1e293b, flashMaterials, baseEmissive, { roughness: 0.35, metalness: 0.65 });
    // Hatch rim
    addShadowMesh(cannonGroup, GEOM.cyl12, woodMat, [0, 0.05, 0], [1.18, 0.2, 1.18]);
    // Rotating barrel mount
    defenderGroup.position.set(0, 0.36, 0);
    addShadowMesh(defenderGroup, GEOM.box, woodMat, [0, -0.04, 0], [0.64, 0.34, 0.72]);
    addShadowMesh(defenderGroup, GEOM.cyl12, ironMat, [0, 0.16, 0.32], [0.36, 1.25, 0.36], [Math.PI / 2, 0, 0]);
    addShadowMesh(defenderGroup, GEOM.cyl12, goldMat, [0, 0.16, 0.88], [0.42, 0.14, 0.42], [Math.PI / 2, 0, 0]);
    cannonGroup.add(defenderGroup);
    intactGroup.add(cannonGroup);
  } else {
    // Side Tower: rotating 3D archer/defender on top
    defenderGroup.position.set(0, 0.5 + h + 0.45, 0);
    const skinMat = makeMat(0xfde68a, flashMaterials, baseEmissive, { roughness: 0.6 });
    addShadowMesh(defenderGroup, GEOM.box, teamBaseMat, [0, 0.05, 0], [0.44, 0.48, 0.32]);
    addShadowMesh(defenderGroup, GEOM.box, skinMat, [0, 0.46, 0], [0.36, 0.36, 0.36]);
    addShadowMesh(defenderGroup, GEOM.cone8, teamRoofMat, [0, 0.74, 0], [0.48, 0.34, 0.48]);
    // Mini bow pointing forward (+Z)
    addShadowMesh(defenderGroup, GEOM.box, woodMat, [0, 0.16, 0.34], [0.56, 0.08, 0.08]);
    addShadowMesh(defenderGroup, GEOM.box, goldMat, [0, 0.16, 0.38], [0.06, 0.06, 0.44]);
    intactGroup.add(defenderGroup);
  }

  // Ruined rubble group (shown once tower is destroyed)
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

  // World-space Tower HP bar
  const hpBar = createHpBar(tower.team, isKing ? 1.85 : 1.45, 0.2);
  hpBar.group.position.set(0, 0.5 + h + (isKing ? 2.1 : 1.45), 0);
  root.add(hpBar.group);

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
    hpBarGroup: hpBar.group,
    hpFill: hpBar.fill,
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
