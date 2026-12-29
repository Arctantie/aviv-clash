import * as THREE from 'three';
import { CARD_MAP } from '../data/cards';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../data/arenas';
import { canDeployAt, getDeployBounds } from './sim';
import type {
  ArenaTheme,
  CardDef,
  FloatingText,
  GameState,
  Projectile,
  SpellEffect,
  VisualBurst,
} from './types';
import {
  createTowerRig3D,
  createUnitRig3D,
  disposeObjectMaterials,
  getLoadedCardTexture,
  preloadCardTextures,
  refreshRigFaceTextures,
  type TowerRig3D,
  type UnitRig3D,
} from './models3d';

export interface PlacementPreview {
  cardId: string | null;
  x: number;
  y: number;
  active: boolean;
}

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  vrx: number;
  vry: number;
  scale: number;
  life: number;
  maxLife: number;
  gravity: number;
  color: THREE.Color;
}

interface PointFlash {
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  peakIntensity: number;
}

interface ExpandingRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface KoGhost {
  rig: UnitRig3D;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface SpellVisual {
  group: THREE.Group;
  ball: THREE.Mesh;
  ballMat: THREE.MeshStandardMaterial;
  targetRing: THREE.Mesh;
  targetRingMat: THREE.MeshBasicMaterial;
  innerDisc: THREE.Mesh;
  innerDiscMat: THREE.MeshBasicMaterial;
  impactHandled: boolean;
}

const HALF_W = WORLD_WIDTH / 2; // 9
const HALF_H = WORLD_HEIGHT / 2; // 16
const MAX_PARTICLES = 200;

function toWorldX(simX: number): number {
  return simX - HALF_W;
}

function toWorldZ(simY: number): number {
  return simY - HALF_H;
}

function toSimX(worldX: number): number {
  return worldX + HALF_W;
}

function toSimY(worldZ: number): number {
  return worldZ + HALF_H;
}

function simAngleToYaw(facingAngle: number): number {
  // Sim: 0 = +X, +PI/2 = +Z (south), -PI/2 = -Z (north).
  // Three.js model faces +Z by default, so yaw = PI/2 - facingAngle.
  return Math.PI / 2 - facingAngle;
}

function createCheckerGrassTexture(baseHex: string, altHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  const cols = 18;
  const rows = 32;
  const tw = c.width / cols;
  const th = c.height / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? baseHex : altHex;
      ctx.fillRect(col * tw, r * th, tw + 0.5, th + 0.5);
    }
  }
  // Subtle sunlit mowing bands
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  for (let r = 0; r < rows; r += 2) {
    ctx.fillRect(0, r * th, c.width, th);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createWaterTexture(baseHex: string, highlightHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = highlightHex;
  ctx.lineCap = 'round';
  for (let i = 0; i < 24; i++) {
    const x = ((i * 47) % 240) + 8;
    const y = ((i * 29) % 108) + 10;
    ctx.lineWidth = 3 + (i % 3);
    ctx.globalAlpha = 0.25 + (i % 4) * 0.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 16, y - 5, x + 32, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

function createFloatingLabelTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.font = '900 44px "Lilita One", "Fredoka", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#0f172a';
  ctx.strokeText(text, c.width / 2, c.height / 2);
  ctx.fillStyle = color;
  ctx.fillText(text, c.width / 2, c.height / 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class ArenaRenderer3D {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private rayHit = new THREE.Vector3();
  private ndc = new THREE.Vector2();

  private cameraBasePos = new THREE.Vector3(0, 26, 20);
  private cameraLookAt = new THREE.Vector3(0, 0.2, 0.7);
  private lastWidth = 0;
  private lastHeight = 0;

  private waterTexture: THREE.CanvasTexture | null = null;
  private towerRigs = new Map<number, TowerRig3D>();
  private unitRigs = new Map<number, UnitRig3D>();
  private unitPrevJump = new Map<number, boolean>();
  private koGhosts: KoGhost[] = [];

  private projectileMeshes = new Map<number, THREE.Mesh>();
  private spellVisuals = new Map<number, SpellVisual>();
  private floatingSprites = new Map<number, THREE.Sprite>();
  private floatingTexCache = new Map<string, THREE.CanvasTexture>();
  private seenBurstIds = new Set<number>();

  // Pooled particles (single InstancedMesh draw call for smooth mobile FPS)
  private particleMesh: THREE.InstancedMesh;
  private particles: PooledParticle[] = [];
  private dummyObj = new THREE.Object3D();

  // Pooled brief point-light flashes
  private pointFlashes: PointFlash[] = [];
  private expandingRings: ExpandingRing[] = [];

  // 3D Placement preview group
  private previewGroup = new THREE.Group();
  private previewRing: THREE.Mesh;
  private previewRingMat: THREE.MeshBasicMaterial;
  private previewDisc: THREE.Mesh;
  private previewDiscMat: THREE.MeshBasicMaterial;
  private previewRangeRing: THREE.Mesh;
  private previewRangeMat: THREE.MeshBasicMaterial;
  private invalidZoneLeft: THREE.Mesh;
  private invalidZoneRight: THREE.Mesh;

  // Shared projectile geometries
  private orbGeom = new THREE.SphereGeometry(0.24, 10, 8);
  private tracerGeom = new THREE.BoxGeometry(0.11, 0.11, 0.95);
  private arrowGeom = new THREE.ConeGeometry(0.12, 0.62, 6);
  private ringGeom = new THREE.RingGeometry(0.84, 1.0, 28);
  private discGeom = new THREE.CircleGeometry(1.0, 28);
  private foamBallGeom = new THREE.SphereGeometry(1.0, 18, 14);

  private timeAcc = 0;

  constructor(canvas: HTMLCanvasElement, arena: ArenaTheme, cards: CardDef[]) {
    this.canvas = canvas;
    preloadCardTextures(cards);

    // 1. Mobile-optimized WebGLRenderer
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    // 2. Scene & Lighting
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x4d923f);
    this.scene.fog = new THREE.Fog(0x4d923f, 95, 150);

    this.camera = new THREE.PerspectiveCamera(38, 9 / 16, 0.5, 140);

    // Warm directional sun light casting soft shadows
    const sun = new THREE.DirectionalLight(0xfff5dc, 1.65);
    sun.position.set(13, 28, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 65;
    sun.shadow.camera.left = -13;
    sun.shadow.camera.right = 13;
    sun.shadow.camera.top = 21;
    sun.shadow.camera.bottom = -21;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);

    // Ambient + Hemisphere fill light for vivid cartoony readability
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x3f6212, 0.78);
    this.scene.add(hemi);
    const ambient = new THREE.AmbientLight(0xffffff, 0.25);
    this.scene.add(ambient);

    // 4 pooled point-light flashes for spells, explosions, gunfire
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xfef08a, 0, 12, 1.8);
      light.position.set(0, -10, 0);
      this.scene.add(light);
      this.pointFlashes.push({ light, life: 0, maxLife: 0.2, peakIntensity: 0 });
    }

    // 3. Build 3D Arena
    this.buildArena(arena);

    // 4. Pooled 3D particle InstancedMesh
    const pGeom = new THREE.DodecahedronGeometry(0.22, 0);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      flatShading: true,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeom, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -20,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        vrx: 0,
        vry: 0,
        scale: 0,
        life: 0,
        maxLife: 1,
        gravity: 9.8,
        color: new THREE.Color(0xffffff),
      });
      this.dummyObj.position.set(0, -20, 0);
      this.dummyObj.scale.set(0, 0, 0);
      this.dummyObj.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummyObj.matrix);
      this.particleMesh.setColorAt(i, this.particles[i].color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    // 5. Placement preview meshes
    this.previewRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.previewRing = new THREE.Mesh(this.ringGeom, this.previewRingMat);
    this.previewRing.rotation.x = -Math.PI / 2;
    this.previewRing.position.y = 0.08;

    this.previewDiscMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.previewDisc = new THREE.Mesh(this.discGeom, this.previewDiscMat);
    this.previewDisc.rotation.x = -Math.PI / 2;
    this.previewDisc.position.y = 0.06;

    this.previewRangeMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.previewRangeRing = new THREE.Mesh(this.ringGeom, this.previewRangeMat);
    this.previewRangeRing.rotation.x = -Math.PI / 2;
    this.previewRangeRing.position.y = 0.07;

    this.previewGroup.add(this.previewDisc, this.previewRing, this.previewRangeRing);
    this.previewGroup.visible = false;
    this.scene.add(this.previewGroup);

    // Subtle red invalid-zone overlays for enemy half when placing non-spell cards
    const invalidMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    this.invalidZoneLeft = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W - 0.3, 1), invalidMat);
    this.invalidZoneLeft.rotation.x = -Math.PI / 2;
    this.invalidZoneLeft.position.y = 0.04;
    this.invalidZoneLeft.visible = false;

    this.invalidZoneRight = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W - 0.3, 1), invalidMat);
    this.invalidZoneRight.rotation.x = -Math.PI / 2;
    this.invalidZoneRight.position.y = 0.04;
    this.invalidZoneRight.visible = false;

    this.scene.add(this.invalidZoneLeft, this.invalidZoneRight);
  }

  // -------------------------------------------------------------------------
  // Arena Construction (Config-driven from ArenaTheme)
  // -------------------------------------------------------------------------
  private buildArena(arena: ArenaTheme): void {
    const arenaGroup = new THREE.Group();
    this.scene.add(arenaGroup);

    // Outer grass apron placed well below riverbed so recessed river water is never occluded
    const apronColor = arena.surroundings?.apronColor ?? '#3a7a30';
    const outerGrass = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 100),
      new THREE.MeshStandardMaterial({ color: apronColor, roughness: 0.96 })
    );
    outerGrass.rotation.x = -Math.PI / 2;
    outerGrass.position.y = -0.75;
    outerGrass.receiveShadow = true;
    arenaGroup.add(outerGrass);

    // Subtle stone path apron hugging the outside of the arena walls
    const borderPathColor = arena.surroundings?.borderPathColor ?? '#a8a29e';
    const borderPathMat = new THREE.MeshStandardMaterial({ color: borderPathColor, roughness: 0.9 });
    const addOuterPath = (cx: number, cz: number, w: number, d: number) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), borderPathMat);
      p.position.set(cx, -0.68, cz);
      p.receiveShadow = true;
      arenaGroup.add(p);
    };
    addOuterPath(0, -HALF_H - 1.55, WORLD_WIDTH + 5.2, 2.2);
    addOuterPath(0, HALF_H + 1.55, WORLD_WIDTH + 5.2, 2.2);
    addOuterPath(-HALF_W - 1.55, -HALF_H / 2 - 0.6, 2.0, HALF_H - 0.2);
    addOuterPath(HALF_W + 1.55, -HALF_H / 2 - 0.6, 2.0, HALF_H - 0.2);
    addOuterPath(-HALF_W - 1.55, HALF_H / 2 + 0.6, 2.0, HALF_H - 0.2);
    addOuterPath(HALF_W + 1.55, HALF_H / 2 + 0.6, 2.0, HALF_H - 0.2);

    // Lush checkerboard grass ground mesh (split north & south of the recessed river)
    const grassTex = createCheckerGrassTexture(arena.groundBase, arena.groundAlt);
    const grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.88,
      metalness: 0.0,
    });
    const riverHalf = arena.dividerHeight / 2;
    const northLen = arena.dividerY - riverHalf;
    const southLen = WORLD_HEIGHT - (arena.dividerY + riverHalf);

    const northGround = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_WIDTH, northLen), grassMat);
    northGround.rotation.x = -Math.PI / 2;
    northGround.position.set(0, 0, toWorldZ(northLen / 2));
    northGround.receiveShadow = true;
    arenaGroup.add(northGround);

    const southGround = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_WIDTH, southLen), grassMat);
    southGround.rotation.x = -Math.PI / 2;
    southGround.position.set(0, 0, toWorldZ(arena.dividerY + riverHalf + southLen / 2));
    southGround.receiveShadow = true;
    arenaGroup.add(southGround);

    // Recessed dirt lanes leading to both bridges
    const laneMat = new THREE.MeshStandardMaterial({ color: arena.laneColor, roughness: 0.92 });
    const laneBorderMat = new THREE.MeshStandardMaterial({ color: arena.laneBorder, roughness: 0.95 });

    const addLaneStrip = (x1: number, y1: number, x2: number, y2: number, width: number) => {
      const cx = toWorldX((x1 + x2) / 2);
      const cz = toWorldZ((y1 + y2) / 2);
      const len = Math.hypot(x2 - x1, y2 - y1);
      const angle = Math.atan2(x2 - x1, y2 - y1);

      const border = new THREE.Mesh(new THREE.BoxGeometry(width + 0.32, 0.05, len + 0.25), laneBorderMat);
      border.position.set(cx, 0.005, cz);
      border.rotation.y = angle;
      border.receiveShadow = true;
      arenaGroup.add(border);

      const path = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, len), laneMat);
      path.position.set(cx, 0.012, cz);
      path.rotation.y = angle;
      path.receiveShadow = true;
      arenaGroup.add(path);
    };

    const [leftBX, rightBX] = arena.bridgeXs;
    // Vertical lane roads on both north & south halves
    addLaneStrip(leftBX, 5.2, leftBX, arena.dividerY - riverHalf, 2.25);
    addLaneStrip(rightBX, 5.2, rightBX, arena.dividerY - riverHalf, 2.25);
    addLaneStrip(leftBX, arena.dividerY + riverHalf, leftBX, WORLD_HEIGHT - 5.2, 2.25);
    addLaneStrip(rightBX, arena.dividerY + riverHalf, rightBX, WORLD_HEIGHT - 5.2, 2.25);
    // Cross-lanes connecting Side Towers to King Towers
    addLaneStrip(leftBX, 5.8, rightBX, 5.8, 1.9);
    addLaneStrip(leftBX, WORLD_HEIGHT - 5.8, rightBX, WORLD_HEIGHT - 5.8, 1.9);
    addLaneStrip(9.0, 3.0, 9.0, 6.2, 2.1);
    addLaneStrip(9.0, WORLD_HEIGHT - 6.2, 9.0, WORLD_HEIGHT - 3.0, 2.1);

    // Recessed 3D River Strip with animated translucent water
    const riverZ = toWorldZ(arena.dividerY);
    const riverbedMat = new THREE.MeshStandardMaterial({ color: 0x075985, roughness: 0.9 });
    const riverbed = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_WIDTH + 4.0, arena.dividerHeight + 0.5),
      riverbedMat
    );
    riverbed.rotation.x = -Math.PI / 2;
    riverbed.position.set(0, -0.52, riverZ);
    riverbed.receiveShadow = true;
    arenaGroup.add(riverbed);

    // Stone / dirt river banks + subtle white foam strips
    const bankMat = new THREE.MeshStandardMaterial({ color: arena.dividerEdgeColor, roughness: 0.88 });
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.55 });
    for (const side of [-1, 1]) {
      const bank = new THREE.Mesh(new THREE.BoxGeometry(WORLD_WIDTH + 1.8, 0.54, 0.42), bankMat);
      bank.position.set(0, -0.24, riverZ + side * (riverHalf + 0.08));
      bank.receiveShadow = true;
      bank.castShadow = true;
      arenaGroup.add(bank);

      const foam = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_WIDTH + 1.4, 0.16), foamMat);
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(0, -0.14, riverZ + side * (riverHalf - 0.18));
      arenaGroup.add(foam);
    }

    // Animated translucent water surface
    this.waterTexture = createWaterTexture(arena.dividerColor, arena.dividerHighlight);
    const waterMat = new THREE.MeshStandardMaterial({
      map: this.waterTexture,
      color: 0xffffff,
      roughness: 0.15,
      metalness: 0.1,
      transparent: true,
      opacity: 0.88,
    });
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_WIDTH + 2.2, arena.dividerHeight + 0.05),
      waterMat
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.16, riverZ);
    water.receiveShadow = true;
    arenaGroup.add(water);

    // Two Modeled 3D Wooden Bridges (planks, posts, side rails)
    const plankMat = new THREE.MeshStandardMaterial({ color: arena.bridgeColor, roughness: 0.82 });
    const plankAltMat = new THREE.MeshStandardMaterial({ color: arena.bridgePlankColor, roughness: 0.85 });
    const railMat = new THREE.MeshStandardMaterial({ color: arena.bridgeRailColor, roughness: 0.72 });

    for (const bx of arena.bridgeXs) {
      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.set(toWorldX(bx), 0, riverZ);
      const bw = arena.bridgeWidth;
      const bl = arena.dividerHeight + 0.9;

      // Support beams underneath
      for (const sx of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, bl), plankAltMat);
        beam.position.set(sx * (bw * 0.4), -0.08, 0);
        beam.castShadow = true;
        bridgeGroup.add(beam);
      }

      // Individual wooden planks
      const plankCount = 7;
      const step = bl / plankCount;
      for (let i = 0; i < plankCount; i++) {
        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(bw, 0.12, step * 0.82),
          i % 2 === 0 ? plankMat : plankAltMat
        );
        plank.position.set(0, 0.05, -bl / 2 + step * (i + 0.5));
        plank.castShadow = true;
        plank.receiveShadow = true;
        bridgeGroup.add(plank);
      }

      // Corner posts + side rails
      for (const sx of [-1, 1]) {
        const rx = sx * (bw / 2 + 0.06);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, bl + 0.1), railMat);
        rail.position.set(rx, 0.46, 0);
        rail.castShadow = true;
        bridgeGroup.add(rail);

        for (const sz of [-1, 0, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.58, 0.2), plankAltMat);
          post.position.set(rx, 0.24, sz * (bl * 0.45));
          post.castShadow = true;
          bridgeGroup.add(post);
        }
      }
      arenaGroup.add(bridgeGroup);
    }

    // Chunky Stone Border Walls framing the arena edges
    const wallMat = new THREE.MeshStandardMaterial({ color: arena.wallColor, roughness: 0.8 });
    const wallTopMat = new THREE.MeshStandardMaterial({ color: arena.wallTop, roughness: 0.7 });

    const addWall = (cx: number, cz: number, w: number, d: number) => {
      const base = new THREE.Mesh(new THREE.BoxGeometry(w, 1.05, d), wallMat);
      base.position.set(cx, 0.42, cz);
      base.castShadow = true;
      base.receiveShadow = true;
      arenaGroup.add(base);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.22, d + 0.14), wallTopMat);
      cap.position.set(cx, 0.98, cz);
      cap.castShadow = true;
      cap.receiveShadow = true;
      arenaGroup.add(cap);
    };

    const wallThick = 0.9;
    // Left & right walls (split around river)
    const sideSegmentNorth = northLen + 0.6;
    const sideSegmentSouth = southLen + 0.6;
    for (const sx of [-1, 1]) {
      const wx = sx * (HALF_W + wallThick / 2);
      addWall(wx, toWorldZ(northLen / 2 - 0.3), wallThick, sideSegmentNorth);
      addWall(wx, toWorldZ(arena.dividerY + riverHalf + southLen / 2 + 0.3), wallThick, sideSegmentSouth);
    }
    // North & south end walls
    addWall(0, -HALF_H - wallThick / 2, WORLD_WIDTH + wallThick * 2, wallThick);
    addWall(0, HALF_H + wallThick / 2, WORLD_WIDTH + wallThick * 2, wallThick);

    // Corner pillars
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.65, 1.45), wallTopMat);
        pillar.position.set(sx * (HALF_W + 0.45), 0.72, sz * (HALF_H + 0.45));
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        arenaGroup.add(pillar);
      }
    }

    // Config-driven 3D Props from arena.props
    this.buildArenaProps(arenaGroup, arena);

    // Config-driven low-poly Outer Surroundings outside the arena walls
    this.buildOuterSurroundings(arenaGroup, arena);
  }

  private buildOuterSurroundings(parent: THREE.Group, arena: ArenaTheme): void {
    const items = arena.surroundings?.items;
    if (!items || items.length === 0) return;

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.9 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: arena.wallColor, roughness: 0.85, flatShading: true });
    const stoneTopMat = new THREE.MeshStandardMaterial({ color: arena.wallTop, roughness: 0.75, flatShading: true });
    const trunkGeom = new THREE.CylinderGeometry(0.18, 0.26, 1.1, 7);
    const canopyGeom = new THREE.DodecahedronGeometry(0.85, 0);
    const pineGeom = new THREE.ConeGeometry(0.85, 1.8, 7);
    const rockGeom = new THREE.DodecahedronGeometry(0.55, 0);

    for (const item of items) {
      const wx = toWorldX(item.x);
      const wz = toWorldZ(item.y);
      const s = item.scale;
      const baseY = -0.68;

      if (item.kind === 'tree') {
        const g = new THREE.Group();
        g.position.set(wx, baseY, wz);
        const trunk = new THREE.Mesh(trunkGeom, trunkMat);
        trunk.position.y = 0.55 * s;
        trunk.scale.setScalar(s);
        trunk.castShadow = true;
        const leafMat = new THREE.MeshStandardMaterial({
          color: item.color ?? '#22c55e',
          roughness: 0.82,
          flatShading: true,
        });
        const crown = new THREE.Mesh(canopyGeom, leafMat);
        crown.position.y = 1.45 * s;
        crown.scale.set(s * 1.1, s * 0.95, s * 1.1);
        crown.castShadow = true;
        crown.receiveShadow = true;
        g.add(trunk, crown);
        parent.add(g);
      } else if (item.kind === 'pine') {
        const g = new THREE.Group();
        g.position.set(wx, baseY, wz);
        const trunk = new THREE.Mesh(trunkGeom, trunkMat);
        trunk.position.y = 0.45 * s;
        trunk.scale.set(s * 0.85, s * 0.85, s * 0.85);
        trunk.castShadow = true;
        const leafMat = new THREE.MeshStandardMaterial({
          color: item.color ?? '#15803d',
          roughness: 0.85,
          flatShading: true,
        });
        const c1 = new THREE.Mesh(pineGeom, leafMat);
        c1.position.y = 1.35 * s;
        c1.scale.setScalar(s);
        c1.castShadow = true;
        const c2 = new THREE.Mesh(pineGeom, leafMat);
        c2.position.y = 2.15 * s;
        c2.scale.setScalar(s * 0.72);
        c2.castShadow = true;
        g.add(trunk, c1, c2);
        parent.add(g);
      } else if (item.kind === 'bush_cluster') {
        const leafMat = new THREE.MeshStandardMaterial({
          color: item.color ?? '#16a34a',
          roughness: 0.86,
          flatShading: true,
        });
        const g = new THREE.Group();
        g.position.set(wx, baseY, wz);
        const offsets: Array<[number, number, number, number]> = [
          [0, 0.42, 0, 0.75],
          [-0.52, 0.32, 0.15, 0.56],
          [0.5, 0.3, -0.1, 0.54],
        ];
        for (const [ox, oy, oz, r] of offsets) {
          const b = new THREE.Mesh(canopyGeom, leafMat);
          b.position.set(ox * s, oy * s, oz * s);
          b.scale.setScalar(r * s);
          b.castShadow = true;
          b.receiveShadow = true;
          g.add(b);
        }
        parent.add(g);
      } else if (item.kind === 'rock') {
        const r = new THREE.Mesh(rockGeom, stoneMat);
        r.position.set(wx, baseY + 0.32 * s, wz);
        r.scale.set(s * 1.15, s * 0.75, s);
        r.rotation.set(0.3, wx * 0.5, 0.2);
        r.castShadow = true;
        r.receiveShadow = true;
        parent.add(r);
      } else if (item.kind === 'pillar') {
        const g = new THREE.Group();
        g.position.set(wx, baseY, wz);
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.75 * s, 1.45 * s, 0.75 * s), stoneMat);
        col.position.y = 0.72 * s;
        col.castShadow = true;
        col.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.95 * s, 0.26 * s, 0.95 * s), stoneTopMat);
        cap.position.y = 1.52 * s;
        cap.castShadow = true;
        g.add(col, cap);
        parent.add(g);
      } else if (item.kind === 'banner_post') {
        const g = new THREE.Group();
        g.position.set(wx, baseY, wz);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * s, 0.09 * s, 2.3 * s, 6), trunkMat);
        pole.position.y = 1.15 * s;
        pole.castShadow = true;
        const flagMat = new THREE.MeshStandardMaterial({ color: item.color ?? '#ef4444', roughness: 0.5 });
        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.95 * s, 0.55 * s, 0.06), flagMat);
        flag.position.set(0.45 * s, 1.9 * s, 0);
        flag.castShadow = true;
        g.add(pole, flag);
        parent.add(g);
      }
    }
  }

  private buildArenaProps(parent: THREE.Group, arena: ArenaTheme): void {
    const bushGeom = new THREE.DodecahedronGeometry(0.45, 0);
    const coneGeom = new THREE.ConeGeometry(0.24, 0.62, 8);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 });

    for (const prop of arena.props) {
      const px = toWorldX(prop.x);
      const pz = toWorldZ(prop.y);
      const s = prop.scale;

      if (prop.kind === 'bush') {
        const mat = new THREE.MeshStandardMaterial({
          color: prop.color ?? '#22c55e',
          roughness: 0.85,
          flatShading: true,
        });
        const g = new THREE.Group();
        g.position.set(px, 0, pz);
        const m1 = new THREE.Mesh(bushGeom, mat);
        m1.position.set(0, 0.34 * s, 0);
        m1.scale.setScalar(s);
        m1.castShadow = true;
        m1.receiveShadow = true;
        const m2 = new THREE.Mesh(bushGeom, mat);
        m2.position.set(0.32 * s, 0.24 * s, 0.1 * s);
        m2.scale.setScalar(s * 0.7);
        m2.castShadow = true;
        g.add(m1, m2);
        parent.add(g);
      } else if (prop.kind === 'flower') {
        const mat = new THREE.MeshStandardMaterial({ color: prop.color ?? '#fde047', roughness: 0.6 });
        const f = new THREE.Mesh(bushGeom, mat);
        f.position.set(px, 0.14 * s, pz);
        f.scale.setScalar(0.32 * s);
        parent.add(f);
      } else if (prop.kind === 'cone') {
        const mat = new THREE.MeshStandardMaterial({ color: prop.color ?? '#f97316', roughness: 0.55 });
        const c = new THREE.Mesh(coneGeom, mat);
        c.position.set(px, 0.31 * s, pz);
        c.scale.setScalar(s);
        c.castShadow = true;
        parent.add(c);
      } else if (prop.kind === 'bench') {
        const b = new THREE.Mesh(new THREE.BoxGeometry(1.4 * s, 0.28 * s, 0.45 * s), woodMat);
        b.position.set(px, 0.2 * s, pz);
        b.castShadow = true;
        b.receiveShadow = true;
        parent.add(b);
      } else if (prop.kind === 'banner') {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8 * s, 6), woodMat);
        pole.position.set(px, 0.9 * s, pz);
        pole.castShadow = true;
        const flagMat = new THREE.MeshStandardMaterial({ color: prop.color ?? '#3b82f6', roughness: 0.5 });
        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.65 * s, 0.45 * s, 0.06), flagMat);
        flag.position.set(px + 0.32 * s, 1.5 * s, pz);
        parent.add(pole, flag);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Responsive Portrait ~55° Camera Framing (closes top void cleanly)
  // -------------------------------------------------------------------------
  public resize(cssWidth: number, cssHeight: number): void {
    const w = Math.max(1, Math.round(cssWidth));
    const h = Math.max(1, Math.round(cssHeight));
    if (w === this.lastWidth && h === this.lastHeight) return;
    this.lastWidth = w;
    this.lastHeight = h;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);

    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = 39;
    this.camera.updateProjectionMatrix();

    // Frame tightly at ~54° elevation looking north so the north wall sits close
    // to the top HUD while both King Towers & the bottom wall stay comfortably visible.
    const tiltRad = THREE.MathUtils.degToRad(54);
    const dirY = Math.sin(tiltRad);
    const dirZ = Math.cos(tiltRad);

    const corners = [
      new THREE.Vector3(-9.55, 0, -16.5),
      new THREE.Vector3(9.55, 0, -16.5),
      new THREE.Vector3(-9.55, 0, 16.4),
      new THREE.Vector3(9.55, 0, 16.4),
      new THREE.Vector3(-9.2, 3.6, -14.2),
      new THREE.Vector3(9.2, 3.6, -14.2),
      new THREE.Vector3(-9.2, 3.6, 14.2),
      new THREE.Vector3(9.2, 3.6, 14.2),
    ];

    // 1. Find tightest distance D where horizontal width & vertical span fit
    let lookZ = 1.4;
    let lo = 20;
    let hi = 68;
    for (let iter = 0; iter < 18; iter++) {
      const mid = (lo + hi) * 0.5;
      this.camera.position.set(0, 0.25 + mid * dirY, lookZ + mid * dirZ);
      this.camera.lookAt(0, 0.25, lookZ);
      this.camera.updateMatrixWorld();

      let maxAbsX = 0;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of corners) {
        const p = c.clone().project(this.camera);
        maxAbsX = Math.max(maxAbsX, Math.abs(p.x));
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      if (maxAbsX <= 0.975 && maxY - minY <= 1.82) {
        hi = mid;
      } else {
        lo = mid;
      }
    }

    const finalDist = hi;

    // 2. Shift lookZ so the top of the enemy King Tower / north wall lands near
    //    NDC y = +0.86 (closing the top dead strip) while bottom wall stays >= -0.94.
    let zLo = -4.0;
    let zHi = 7.0;
    for (let iter = 0; iter < 16; iter++) {
      const zMid = (zLo + zHi) * 0.5;
      this.camera.position.set(0, 0.25 + finalDist * dirY, zMid + finalDist * dirZ);
      this.camera.lookAt(0, 0.25, zMid);
      this.camera.updateMatrixWorld();

      let maxY = -Infinity;
      let minY = Infinity;
      for (const c of corners) {
        const p = c.clone().project(this.camera);
        maxY = Math.max(maxY, p.y);
        minY = Math.min(minY, p.y);
      }
      // Target maxY ≈ 0.85, never pushing bottom below -0.95
      if (maxY < 0.85 && minY > -0.94) {
        zLo = zMid;
      } else {
        zHi = zMid;
      }
    }

    lookZ = zLo;
    this.cameraLookAt.set(0, 0.25, lookZ);
    this.cameraBasePos.set(
      this.cameraLookAt.x,
      this.cameraLookAt.y + finalDist * dirY,
      this.cameraLookAt.z + finalDist * dirZ
    );
    this.camera.position.copy(this.cameraBasePos);
    this.camera.lookAt(this.cameraLookAt);
  }

  // -------------------------------------------------------------------------
  // Touch / Pointer Raycasting onto 3D Ground Plane
  // -------------------------------------------------------------------------
  public screenToWorld(clientX: number, clientY: number): { x: number; y: number; inside: boolean } {
    const rect = this.canvas.getBoundingClientRect();
    const insideCanvas =
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom;

    if (!insideCanvas || rect.width <= 0 || rect.height <= 0) {
      return { x: HALF_W, y: HALF_H, inside: false };
    }

    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHit);
    if (!hit) {
      return { x: HALF_W, y: HALF_H, inside: false };
    }

    const simX = toSimX(this.rayHit.x);
    const simY = toSimY(this.rayHit.z);
    const inArena = simX >= 0 && simX <= WORLD_WIDTH && simY >= 0 && simY <= WORLD_HEIGHT;
    return {
      x: Math.max(0.5, Math.min(WORLD_WIDTH - 0.5, simX)),
      y: Math.max(0.5, Math.min(WORLD_HEIGHT - 0.5, simY)),
      inside: inArena,
    };
  }

  // -------------------------------------------------------------------------
  // Pooled FX Helpers
  // -------------------------------------------------------------------------
  private spawnParticles(
    wx: number,
    wy: number,
    wz: number,
    count: number,
    colorHex: THREE.ColorRepresentation,
    opts?: {
      speed?: number;
      upSpeed?: number;
      scale?: number;
      life?: number;
      gravity?: number;
      spread?: number;
    }
  ): void {
    const speed = opts?.speed ?? 3.5;
    const upSpeed = opts?.upSpeed ?? 4.2;
    const scale = opts?.scale ?? 1.0;
    const life = opts?.life ?? 0.55;
    const gravity = opts?.gravity ?? 12;
    const spread = opts?.spread ?? 0.35;

    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.8);
      p.active = true;
      p.x = wx + (Math.random() - 0.5) * spread;
      p.y = wy + Math.random() * 0.25;
      p.z = wz + (Math.random() - 0.5) * spread;
      p.vx = Math.cos(ang) * spd;
      p.vy = upSpeed * (0.55 + Math.random() * 0.75);
      p.vz = Math.sin(ang) * spd;
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      p.vrx = (Math.random() - 0.5) * 9;
      p.vry = (Math.random() - 0.5) * 9;
      p.scale = scale * (0.7 + Math.random() * 0.65);
      p.life = life * (0.75 + Math.random() * 0.45);
      p.maxLife = p.life;
      p.gravity = gravity;
      p.color.set(colorHex);
      spawned++;
    }
  }

  private triggerFlash(wx: number, wy: number, wz: number, colorHex: THREE.ColorRepresentation, intensity = 5, duration = 0.22): void {
    let target = this.pointFlashes[0];
    for (const f of this.pointFlashes) {
      if (f.life <= 0) {
        target = f;
        break;
      }
      if (f.life < target.life) target = f;
    }
    target.light.color.set(colorHex);
    target.light.position.set(wx, wy, wz);
    target.light.intensity = intensity;
    target.peakIntensity = intensity;
    target.life = duration;
    target.maxLife = duration;
  }

  private spawnRing(
    wx: number,
    wz: number,
    colorHex: THREE.ColorRepresentation,
    startScale: number,
    endScale: number,
    duration = 0.42
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeom, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(wx, 0.09, wz);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.expandingRings.push({
      mesh,
      mat,
      life: duration,
      maxLife: duration,
      startScale,
      endScale,
    });
  }

  // -------------------------------------------------------------------------
  // Main Frame Render
  // -------------------------------------------------------------------------
  public render(state: GameState, arena: ArenaTheme, preview: PlacementPreview, dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.timeAcc += safeDt;

    // 1. Animate river water shimmer
    if (this.waterTexture) {
      this.waterTexture.offset.x = (this.timeAcc * 0.14) % 1;
      this.waterTexture.offset.y = Math.sin(this.timeAcc * 1.4) * 0.04;
    }

    // 2. Sync Towers
    this.syncTowers(state, arena, safeDt);

    // 3. Sync Units & KO Tumbles
    this.syncUnits(state, safeDt);

    // 4. Sync Projectiles
    this.syncProjectiles(state);

    // 5. Sync Spells (Fuel falling 3D foam ball)
    this.syncSpells(state);

    // 6. Sync Sim Bursts into Pooled 3D Particles & Rings
    this.syncBursts(state);

    // 7. Sync Floating Damage Pops
    this.syncFloatingTexts(state);

    // 8. Update Pooled Particles, Point Flashes, Expanding Rings
    this.updateParticles(safeDt);
    this.updateFlashesAndRings(safeDt);

    // 9. Update 3D Placement Preview
    this.updatePlacementPreview(state, arena, preview);

    // 10. Camera Shake
    const shakeScale = 0.055;
    this.camera.position.set(
      this.cameraBasePos.x + state.screenShakeX * shakeScale,
      this.cameraBasePos.y + state.screenShakeY * shakeScale * 0.5,
      this.cameraBasePos.z
    );
    this.camera.lookAt(
      this.cameraLookAt.x + state.screenShakeX * shakeScale * 0.5,
      this.cameraLookAt.y,
      this.cameraLookAt.z + state.screenShakeY * shakeScale * 0.5
    );
    this.camera.updateMatrixWorld();

    // 11. Keep every unit's unlit circular portrait head facing the camera cleanly
    for (const rig of this.unitRigs.values()) {
      rig.root.updateMatrixWorld(true);
      rig.headMedallion.lookAt(this.camera.position);
    }

    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Projects 3D world coordinates to CSS pixel coordinates on the arena canvas
   * and draws crisp, clamped HP bars above all 6 towers & damaged units plus
   * an animated Zzz sleeping crown badge above inactive King Towers.
   */
  public renderOverlay(
    ctx: CanvasRenderingContext2D,
    cssWidth: number,
    cssHeight: number,
    state: GameState
  ): void {
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    if (state.phase === 'title') return;

    const proj = new THREE.Vector3();
    const project = (wx: number, wy: number, wz: number): { x: number; y: number; visible: boolean } => {
      proj.set(wx, wy, wz).project(this.camera);
      const visible = proj.z >= -1 && proj.z <= 1;
      return {
        x: (proj.x * 0.5 + 0.5) * cssWidth,
        y: (-proj.y * 0.5 + 0.5) * cssHeight,
        visible,
      };
    };

    const drawBar = (
      cx: number,
      cy: number,
      w: number,
      h: number,
      ratio: number,
      isPlayer: boolean,
      hpText?: string
    ) => {
      const clampedX = Math.max(w / 2 + 6, Math.min(cssWidth - w / 2 - 6, cx));
      const clampedY = Math.max(20, Math.min(cssHeight - 12, cy));
      const x = clampedX - w / 2;
      const y = clampedY - h / 2;
      const r = h / 2;

      ctx.save();
      // Dark comic pill track
      ctx.beginPath();
      ctx.roundRect(x - 1.5, y - 1.5, w + 3, h + 3, r + 1.5);
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      // Inner dark background
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = '#1e293b';
      ctx.fill();

      // Glossy team fill
      const fillW = Math.max(0, w * Math.max(0, Math.min(1, ratio)));
      if (fillW > 0.5) {
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        if (isPlayer) {
          grad.addColorStop(0, '#60a5fa');
          grad.addColorStop(1, '#2563eb');
        } else {
          grad.addColorStop(0, '#f87171');
          grad.addColorStop(1, '#dc2626');
        }
        ctx.beginPath();
        ctx.roundRect(x, y, fillW, h, r);
        ctx.fillStyle = grad;
        ctx.fill();

        // Top gloss highlight
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 0.5, Math.max(0, fillW - 2), h * 0.42, r);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.fill();
      }

      if (hpText) {
        ctx.font = '800 9.5px "Fredoka", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = '#0f172a';
        ctx.strokeText(hpText, clampedX, clampedY + 0.5);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(hpText, clampedX, clampedY + 0.5);
      }
      ctx.restore();
    };

    // 1. All 6 Towers (blue for player, red for enemy) + Zzz badge on inactive King Towers
    for (const tower of state.towers) {
      if (!tower.alive) continue;
      const rig = this.towerRigs.get(tower.id);
      const anchorY = rig ? rig.hpAnchorY : tower.kind === 'king' ? 5.2 : 4.2;
      const pt = project(toWorldX(tower.x), anchorY, toWorldZ(tower.y));
      if (!pt.visible) continue;

      const isKing = tower.kind === 'king';
      const barW = isKing ? 58 : 46;
      const barH = isKing ? 11 : 9.5;
      const ratio = tower.hp / Math.max(1, tower.maxHp);
      drawBar(pt.x, pt.y, barW, barH, ratio, tower.team === 'player', `${Math.ceil(tower.hp)}`);

      // Sleeping Zzz + crown badge above inactive King Towers
      if (isKing && !tower.active) {
        const bob = Math.sin(this.timeAcc * 3.2 + tower.id) * 2.5;
        const badgeX = pt.x + barW / 2 + 16;
        const badgeY = Math.max(18, pt.y - 4 + bob);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(badgeX - 18, badgeY - 9, 36, 17, 8);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#facc15';
        ctx.stroke();

        ctx.font = '800 9.5px "Fredoka", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fde047';
        ctx.fillText('👑Zzz', badgeX, badgeY);
        ctx.restore();
      }
    }

    // 2. Damaged 3D Units
    for (const unit of state.units) {
      if (unit.hp >= unit.maxHp || unit.hp <= 0) continue;
      const rig = this.unitRigs.get(unit.id);
      const scale = (unit.scaleMultiplier || 1) * (rig?.baseScale ?? 1);
      const jumpY = unit.isJumpingRiver ? unit.jumpHeight * 1.45 : 0;
      const anchorY = (rig ? rig.hpAnchorY : 2.0) * scale + jumpY;
      const pt = project(toWorldX(unit.x), anchorY, toWorldZ(unit.y));
      if (!pt.visible) continue;

      const isBig = unit.cardId === 'peleg' || unit.cardId === 'shaked';
      const isSwarm = unit.cardId === 'yael_army' || unit.cardId === 'kaplan_protestor';
      const barW = isBig ? 42 : isSwarm ? 20 : 30;
      const barH = isBig ? 7.5 : isSwarm ? 5 : 6;
      drawBar(pt.x, pt.y, barW, barH, unit.hp / Math.max(1, unit.maxHp), unit.team === 'player');
    }
  }

  private syncTowers(state: GameState, arena: ArenaTheme, dt: number): void {
    const activeIds = new Set<number>();

    for (const tower of state.towers) {
      activeIds.add(tower.id);
      let rig = this.towerRigs.get(tower.id);
      if (!rig) {
        rig = createTowerRig3D(tower, arena);
        rig.root.position.set(toWorldX(tower.x), 0, toWorldZ(tower.y));
        this.scene.add(rig.root);
        this.towerRigs.set(tower.id, rig);
      }

      // Collapse transition FX: crumbling 3D stone chunk burst + dust cloud + flash
      if (rig.wasAlive && !tower.alive) {
        rig.wasAlive = false;
        const wx = toWorldX(tower.x);
        const wz = toWorldZ(tower.y);
        this.spawnParticles(wx, 1.5, wz, 28, arena.towerColors.stoneLight, {
          speed: 6.2,
          upSpeed: 7.5,
          scale: 1.9,
          life: 0.95,
          gravity: 16,
          spread: 1.6,
        });
        this.spawnParticles(wx, 0.8, wz, 18, 0xe2e8f0, {
          speed: 4.5,
          upSpeed: 3.2,
          scale: 2.2,
          life: 0.75,
          gravity: 3,
          spread: 1.8,
        });
        this.spawnRing(wx, wz, 0xfef08a, 0.8, 3.6, 0.5);
        this.triggerFlash(wx, 2.2, wz, 0xf97316, 8, 0.35);
      } else if (!rig.wasAlive && tower.alive) {
        rig.wasAlive = true;
      }

      rig.intactGroup.visible = tower.alive;
      rig.rubbleGroup.visible = !tower.alive;

      if (!tower.alive) continue;

      // Defender rotation + recoil
      rig.defenderGroup.rotation.y = simAngleToYaw(tower.facingAngle);
      rig.defenderGroup.position.z = -tower.recoil * 0.25;

      // King tower pop-up cannon & waving flag
      if (rig.cannonGroup) {
        const targetY = tower.active ? 3.3 : 2.55;
        rig.cannonGroup.position.y += (targetY - rig.cannonGroup.position.y) * Math.min(1, dt * 10);
        rig.cannonGroup.visible = tower.active || tower.wakeTimer > 0;
        if (tower.wakeTimer > 0) {
          const bounce = 1 + Math.sin(tower.wakeTimer * 24) * 0.12;
          rig.cannonGroup.scale.setScalar(bounce);
        } else {
          rig.cannonGroup.scale.setScalar(1);
        }
      }

      if (rig.flagMesh) {
        rig.flagMesh.rotation.y = Math.sin(this.timeAcc * 5.2 + tower.id) * 0.28;
      }

      // Hit flash
      const flash = tower.hitFlash > 0 ? Math.min(1, tower.hitFlash * 8) : 0;
      for (let i = 0; i < rig.flashMaterials.length; i++) {
        const mat = rig.flashMaterials[i];
        if (flash > 0.01) {
          mat.emissive.setHex(0xffffff);
          mat.emissiveIntensity = flash * 0.75;
        } else {
          mat.emissive.copy(rig.baseEmissive[i]);
          mat.emissiveIntensity = 1;
        }
      }
    }

    // Cleanup stale towers if match restarted
    for (const [id, rig] of this.towerRigs) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        disposeObjectMaterials(rig.root);
        this.towerRigs.delete(id);
      }
    }
  }

  private syncUnits(state: GameState, dt: number): void {
    const aliveIds = new Set<number>();

    for (const unit of state.units) {
      aliveIds.add(unit.id);
      const card = CARD_MAP[unit.cardId];
      if (!card) continue;

      let rig = this.unitRigs.get(unit.id);

      // Rebuild rig if Shaked just transformed into 3D Ape!
      if (rig && rig.transformed !== unit.transformed) {
        this.scene.remove(rig.root);
        disposeObjectMaterials(rig.root);
        rig = undefined;
        const wx = toWorldX(unit.x);
        const wz = toWorldZ(unit.y);
        this.spawnParticles(wx, 1.1, wz, 22, 0xfef3c7, {
          speed: 5.2,
          upSpeed: 4.5,
          scale: 2.0,
          life: 0.7,
          gravity: 4,
          spread: 1.1,
        });
        this.spawnRing(wx, wz, 0xfbbf24, 0.5, 2.8, 0.48);
        this.triggerFlash(wx, 1.5, wz, 0xfbbf24, 6, 0.3);
      }

      if (!rig) {
        rig = createUnitRig3D(unit, card);
        this.scene.add(rig.root);
        this.unitRigs.set(unit.id, rig);
      }

      // Apply loaded face texture if it arrived asynchronously
      refreshRigFaceTextures(rig, card);

      // Detect Mantsour landing from river leap -> spawn landing dust ring!
      const wasJumping = this.unitPrevJump.get(unit.id) ?? false;
      if (wasJumping && !unit.isJumpingRiver) {
        const wx = toWorldX(unit.x);
        const wz = toWorldZ(unit.y);
        this.spawnRing(wx, wz, 0xfef08a, 0.35, 1.75, 0.38);
        this.spawnParticles(wx, 0.2, wz, 10, 0xe7d4b5, {
          speed: 3.4,
          upSpeed: 2.6,
          scale: 1.0,
          life: 0.45,
          gravity: 8,
        });
      }
      this.unitPrevJump.set(unit.id, unit.isJumpingRiver);

      // Position & jump arc
      const wx = toWorldX(unit.x);
      const wz = toWorldZ(unit.y);
      const jumpY = unit.isJumpingRiver ? unit.jumpHeight * 1.45 : 0;
      rig.root.position.set(wx, 0, wz);

      // Facing yaw
      const targetYaw = simAngleToYaw(unit.facingAngle);
      rig.bodyGroup.rotation.y = targetYaw;

      // Spawn pop-in scale + transform pulse
      let popScale = unit.scaleMultiplier || 1;
      if (unit.spawnTimer > 0 && unit.spawnDuration > 0) {
        const p = 1 - unit.spawnTimer / unit.spawnDuration;
        popScale *= 0.25 + Math.sin(Math.min(1, p) * Math.PI * 0.65) * 0.85;
      }
      if (unit.transformTimer > 0) {
        popScale *= 1 + Math.sin(unit.transformTimer * 24) * 0.14;
      }
      rig.bodyGroup.scale.setScalar(popScale * rig.baseScale);

      // Movement & Animation cycles
      const moveSpeed = Math.hypot(unit.vx, unit.vy);
      const isMoving = moveSpeed > 0.2;
      const walk = unit.walkPhase;
      const bob = isMoving ? Math.abs(Math.sin(walk)) * (unit.isCharging ? 0.18 : 0.1) : Math.sin(this.timeAcc * 3 + unit.animPhase) * 0.03;

      rig.bodyGroup.position.y = jumpY + bob;

      // Torso forward lean when moving / charging / jumping
      let leanX = isMoving ? (unit.isCharging ? 0.26 : 0.12) : 0;
      if (unit.isJumpingRiver) {
        leanX = (0.5 - unit.jumpProgress) * 0.7;
      }
      // Hit knockback tilt
      const tiltZ = unit.hitTilt > 0 ? Math.sin(unit.hitTilt * 28) * 0.22 * unit.hitTiltDir : 0;
      rig.bodyGroup.rotation.x = leanX;
      rig.bodyGroup.rotation.z = tiltZ;

      // Head bob
      rig.headGroup.rotation.z = isMoving ? Math.sin(walk) * 0.08 : 0;

      // Leg / Mount Gallop cycles
      if (rig.mountLegs) {
        const freq = unit.isCharging ? 1.55 : 1.15;
        const amp = isMoving ? (unit.isCharging ? 0.85 : 0.62) : 0.05;
        const g1 = Math.sin(walk * freq) * amp;
        const g2 = Math.sin(walk * freq + 0.5) * amp;
        rig.mountLegs[0].rotation.x = g1;
        rig.mountLegs[1].rotation.x = g2;
        rig.mountLegs[2].rotation.x = -g1;
        rig.mountLegs[3].rotation.x = -g2;
        if (rig.cape) {
          rig.cape.rotation.x = 0.25 + (unit.isCharging ? 0.75 : isMoving ? 0.42 : 0.08) + Math.sin(this.timeAcc * 14) * 0.12;
        }
        if (rig.chargeLines) {
          rig.chargeLines.visible = unit.isCharging;
          if (unit.isCharging && Math.random() < 0.35) {
            this.spawnParticles(wx, 0.2, wz, 1, 0xfef08a, { speed: 1.4, upSpeed: 1.2, scale: 0.55, life: 0.25, gravity: 3 });
          }
        }
      } else {
        const legAmp = isMoving ? 0.68 : 0;
        rig.leftLeg.rotation.x = Math.sin(walk) * legAmp;
        rig.rightLeg.rotation.x = -Math.sin(walk) * legAmp;
      }

      // Attack / Summon / Idle Arm Animations
      let lArmX = isMoving ? -Math.sin(walk) * 0.52 : 0;
      let rArmX = isMoving ? Math.sin(walk) * 0.52 : 0;

      if (unit.cardId === 'eitan' && unit.isCharging) {
        // Prince tilts lance straight forward while charging
        rArmX = -0.32;
      } else if (unit.summonAnimTimer > 0 && unit.cardId === 'ziv_guy') {
        // Ziv Guy raises glowing staff high to summon Kaplan protestors
        rArmX = -2.25;
        lArmX = -1.4;
        if (rig.staffOrb) {
          rig.staffOrb.scale.setScalar(0.38 + Math.sin(this.timeAcc * 30) * 0.08);
        }
      } else if (unit.attackActive) {
        // Windup (0..0.45) -> Swing/Punch/Fire (0.45..0.75) -> Recover (0.75..1.0)
        const p = unit.attackProgress;
        const swing = p < 0.45
          ? -(p / 0.45) * 1.45
          : p < 0.72
            ? -1.45 + ((p - 0.45) / 0.27) * 2.55
            : 1.1 * (1 - (p - 0.72) / 0.28);

        if (unit.cardId === 'peleg' || unit.cardId === 'shaked') {
          // Alternating heavy hammer-fist punches!
          const alt = (Math.floor(state.tick / 30) + unit.id) % 2 === 0;
          if (alt) {
            rArmX = swing;
            lArmX = -swing * 0.35;
          } else {
            lArmX = swing;
            rArmX = -swing * 0.35;
          }
        } else if (unit.cardId === 'yoni') {
          // Snappy rifle recoil
          rArmX = -0.15 - unit.recoil * 0.32;
          lArmX = -0.15 - unit.recoil * 0.22;
        } else {
          rArmX = swing;
        }
      } else if (rig.staffOrb) {
        rig.staffOrb.scale.setScalar(0.28 + Math.sin(this.timeAcc * 6) * 0.03);
      }

      rig.leftArm.rotation.x = lArmX;
      rig.rightArm.rotation.x = rArmX;

      // Yoni M-16 muzzle flash + brief point light
      if (rig.muzzleFlash) {
        const showFlash = unit.recoil > 0.45;
        rig.muzzleFlash.visible = showFlash;
        if (showFlash) {
          rig.muzzleFlash.rotation.z = Math.random() * Math.PI;
          if (unit.recoil > 0.82) {
            this.triggerFlash(wx, 1.1, wz, 0xfef08a, 3.2, 0.09);
          }
        }
      }

      // Brief white emissive flash on hit
      const flash = unit.hitFlash > 0 ? Math.min(1, unit.hitFlash * 8) : 0;
      for (let i = 0; i < rig.flashMaterials.length; i++) {
        const mat = rig.flashMaterials[i];
        if (flash > 0.01) {
          mat.emissive.setHex(0xffffff);
          mat.emissiveIntensity = flash * 0.8;
        } else {
          mat.emissive.copy(rig.baseEmissive[i]);
          mat.emissiveIntensity = 1;
        }
      }
    }

    // Handle KO units -> quick tumble/poof animation!
    for (const [id, rig] of this.unitRigs) {
      if (!aliveIds.has(id)) {
        this.unitRigs.delete(id);
        this.unitPrevJump.delete(id);
        this.spawnParticles(rig.root.position.x, 0.6, rig.root.position.z, 7, 0xf8fafc, {
          speed: 2.8,
          upSpeed: 2.8,
          scale: 0.9,
          life: 0.35,
          gravity: 5,
        });
        this.koGhosts.push({
          rig,
          vx: (Math.random() - 0.5) * 3.2,
          vy: 3.6,
          vz: (Math.random() - 0.5) * 3.2,
          life: 0.36,
          maxLife: 0.36,
        });
      }
    }

    // Update KO tumble ghosts
    for (let i = this.koGhosts.length - 1; i >= 0; i--) {
      const g = this.koGhosts[i];
      g.life -= dt;
      if (g.life <= 0) {
        this.scene.remove(g.rig.root);
        disposeObjectMaterials(g.rig.root);
        this.koGhosts.splice(i, 1);
        continue;
      }
      g.vy -= 14 * dt;
      g.rig.root.position.x += g.vx * dt;
      g.rig.root.position.y = Math.max(0, g.rig.root.position.y + g.vy * dt);
      g.rig.root.position.z += g.vz * dt;
      g.rig.bodyGroup.rotation.x += 10 * dt;
      g.rig.bodyGroup.rotation.z += 7 * dt;
      const t = g.life / g.maxLife;
      g.rig.bodyGroup.scale.setScalar(t * g.rig.baseScale);
    }
  }

  private syncProjectiles(state: GameState): void {
    const activeIds = new Set<number>();

    for (const p of state.projectiles) {
      activeIds.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        mesh = this.createProjectileMesh(p);
        this.scene.add(mesh);
        this.projectileMeshes.set(p.id, mesh);
      }

      const wx = toWorldX(p.x);
      const wz = toWorldZ(p.y);
      const arcY = Math.sin(p.progress * Math.PI) * (p.arcHeight * 1.45);
      const baseH = p.isTowerShot ? 2.4 * (1 - p.progress) + 0.65 * p.progress : 1.05;
      mesh.position.set(wx, baseH + arcY, wz);

      // Orient along travel vector
      const dx = p.targetX - p.startX;
      const dy = p.targetY - p.startY;
      if (Math.hypot(dx, dy) > 0.01) {
        mesh.rotation.y = Math.atan2(dx, dy);
      }

      // Magic orb sparkle trail
      if (p.style === 'lob' && Math.random() < 0.45) {
        this.spawnParticles(wx, baseH + arcY, wz, 1, p.accentColor, {
          speed: 0.7,
          upSpeed: 0.6,
          scale: 0.5,
          life: 0.22,
          gravity: 1,
        });
      }
    }

    for (const [id, mesh] of this.projectileMeshes) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        (mesh.material as THREE.Material).dispose();
        this.projectileMeshes.delete(id);
      }
    }
  }

  private createProjectileMesh(p: Projectile): THREE.Mesh {
    if (p.style === 'tracer') {
      const mat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      const m = new THREE.Mesh(this.tracerGeom, mat);
      return m;
    }
    if (p.isTowerShot) {
      const mat = new THREE.MeshStandardMaterial({
        color: p.team === 'player' ? 0x60a5fa : 0xf87171,
        emissive: p.team === 'player' ? 0x2563eb : 0xdc2626,
        emissiveIntensity: 0.6,
      });
      const m = new THREE.Mesh(this.arrowGeom, mat);
      m.rotation.x = Math.PI / 2;
      return m;
    }
    // Ziv Guy splash magic orb
    const mat = new THREE.MeshStandardMaterial({
      color: p.accentColor,
      emissive: p.color,
      emissiveIntensity: 1.1,
      roughness: 0.2,
    });
    const m = new THREE.Mesh(this.orbGeom, mat);
    m.scale.setScalar(1.35);
    return m;
  }

  private syncSpells(state: GameState): void {
    const activeIds = new Set<number>();

    for (const s of state.spells) {
      activeIds.add(s.id);
      let vis = this.spellVisuals.get(s.id);
      if (!vis) {
        vis = this.createSpellVisual(s);
        this.scene.add(vis.group);
        this.spellVisuals.set(s.id, vis);
      }

      const wx = toWorldX(s.x);
      const wz = toWorldZ(s.y);
      vis.group.position.set(wx, 0, wz);

      // Update foam ball texture if fuel.png finished loading
      const fuelTex = getLoadedCardTexture('/cards/fuel.png');
      if (fuelTex && !vis.ballMat.map) {
        vis.ballMat.map = fuelTex;
        vis.ballMat.needsUpdate = true;
      }

      if (!s.impacted) {
        // Falling giant textured 3D foam sphere onto shrinking ground target ring
        const t = Math.min(1, s.elapsed / Math.max(0.01, s.delay));
        const easeIn = t * t;
        const height = (1 - easeIn) * 18.5 + 1.1;
        vis.ball.visible = true;
        vis.ball.position.set(0, height, 0);
        vis.ball.rotation.x += 0.14;
        vis.ball.rotation.z += 0.1;
        vis.ball.scale.set(1.35, 1.35 + easeIn * 0.22, 1.35);

        // Shrinking ground target ring
        vis.targetRing.visible = true;
        vis.innerDisc.visible = true;
        const ringScale = s.radius * (1.28 - t * 0.28);
        vis.targetRing.scale.setScalar(ringScale);
        vis.innerDisc.scale.setScalar(s.radius * t);
        vis.targetRingMat.opacity = 0.55 + t * 0.4;
        vis.innerDiscMat.opacity = 0.12 + t * 0.2;

        // Fiery trail particles
        if (Math.random() < 0.7) {
          this.spawnParticles(wx, height + 0.5, wz, 1, 0xf97316, {
            speed: 1.4,
            upSpeed: 2.0,
            scale: 1.2,
            life: 0.3,
            gravity: -2,
          });
        }
      } else {
        // Impacted: squash-and-bounce impact, shockwave, point-light flash & debris!
        if (!vis.impactHandled) {
          vis.impactHandled = true;
          this.spawnRing(wx, wz, 0xfacc15, 0.4, s.radius * 1.18, 0.45);
          this.spawnRing(wx, wz, 0xf97316, 0.2, s.radius * 0.9, 0.32);
          this.spawnParticles(wx, 0.6, wz, 26, 0xf97316, {
            speed: 7.2,
            upSpeed: 6.5,
            scale: 1.5,
            life: 0.65,
            gravity: 14,
            spread: 1.2,
          });
          this.spawnParticles(wx, 0.4, wz, 16, 0xfef08a, {
            speed: 5.5,
            upSpeed: 5.0,
            scale: 1.1,
            life: 0.5,
            gravity: 10,
            spread: 0.9,
          });
          this.triggerFlash(wx, 2.2, wz, 0xf97316, 9, 0.32);
        }

        const post = Math.min(1, (s.elapsed - s.delay) / Math.max(0.01, s.duration));
        // Squash-and-bounce curve
        const bounceH = Math.abs(Math.sin(post * Math.PI * 1.5)) * 2.4 * (1 - post);
        const squash = post < 0.18 ? 1.55 : 1 + (1 - post) * 0.25;
        const stretchY = post < 0.18 ? 0.52 : 1.0;
        const fade = Math.max(0.001, 1 - post);

        vis.ball.visible = post < 0.85;
        vis.ball.position.set(0, 0.75 + bounceH, 0);
        vis.ball.scale.set(1.25 * squash * fade, 1.25 * stretchY * fade, 1.25 * squash * fade);
        vis.targetRing.visible = false;
        vis.innerDisc.visible = false;
      }
    }

    for (const [id, vis] of this.spellVisuals) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.group);
        vis.ballMat.dispose();
        vis.targetRingMat.dispose();
        vis.innerDiscMat.dispose();
        this.spellVisuals.delete(id);
      }
    }
  }

  private createSpellVisual(s: SpellEffect): SpellVisual {
    const group = new THREE.Group();
    const fuelTex = getLoadedCardTexture('/cards/fuel.png');

    const ballMat = new THREE.MeshStandardMaterial({
      color: fuelTex ? 0xffffff : s.color,
      map: fuelTex,
      emissive: s.accentColor,
      emissiveIntensity: 0.35,
      roughness: 0.55,
    });
    const ball = new THREE.Mesh(this.foamBallGeom, ballMat);
    ball.castShadow = true;
    group.add(ball);

    const targetRingMat = new THREE.MeshBasicMaterial({
      color: s.accentColor,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const targetRing = new THREE.Mesh(this.ringGeom, targetRingMat);
    targetRing.rotation.x = -Math.PI / 2;
    targetRing.position.y = 0.08;
    group.add(targetRing);

    const innerDiscMat = new THREE.MeshBasicMaterial({
      color: s.color,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerDisc = new THREE.Mesh(this.discGeom, innerDiscMat);
    innerDisc.rotation.x = -Math.PI / 2;
    innerDisc.position.y = 0.06;
    group.add(innerDisc);

    return {
      group,
      ball,
      ballMat,
      targetRing,
      targetRingMat,
      innerDisc,
      innerDiscMat,
      impactHandled: false,
    };
  }

  private syncBursts(state: GameState): void {
    for (const b of state.bursts) {
      if (this.seenBurstIds.has(b.id)) continue;
      this.seenBurstIds.add(b.id);
      this.handleNewBurst(b);
    }
    if (this.seenBurstIds.size > 400) {
      const currentIds = new Set(state.bursts.map((b) => b.id));
      for (const id of this.seenBurstIds) {
        if (!currentIds.has(id)) this.seenBurstIds.delete(id);
      }
    }
  }

  private handleNewBurst(b: VisualBurst): void {
    const wx = toWorldX(b.x);
    const wz = toWorldZ(b.y);

    if (b.kind === 'ring' || b.kind === 'bounce_ring' || b.kind === 'shockwave') {
      this.spawnRing(wx, wz, b.color, 0.25, Math.max(0.8, b.radius), b.maxLife);
    } else if (b.kind === 'boom') {
      this.spawnParticles(wx, 0.5, wz, 14, b.color, { speed: 5.2, upSpeed: 4.8, scale: 1.25, life: 0.5 });
      this.triggerFlash(wx, 1.4, wz, b.color, 5, 0.2);
    } else if (b.kind === 'puff' || b.kind === 'dust') {
      this.spawnParticles(wx, 0.35, wz, 8, b.color, { speed: 2.8, upSpeed: 2.6, scale: 1.0, life: 0.42, gravity: 4 });
    } else if (b.kind === 'spark' || b.kind === 'slash') {
      this.spawnParticles(wx, 0.9, wz, 6, b.color, { speed: 4.0, upSpeed: 3.0, scale: 0.6, life: 0.28, gravity: 9 });
    } else if (b.kind === 'confetti') {
      this.spawnParticles(wx, 1.2, wz, 16, b.color, { speed: 4.5, upSpeed: 6.5, scale: 0.85, life: 0.9, gravity: 6 });
    }
  }

  private syncFloatingTexts(state: GameState): void {
    const activeIds = new Set<number>();

    for (const ft of state.floatingTexts) {
      activeIds.add(ft.id);
      let sprite = this.floatingSprites.get(ft.id);
      if (!sprite) {
        sprite = this.createFloatingSprite(ft);
        this.scene.add(sprite);
        this.floatingSprites.set(ft.id, sprite);
      }

      const progress = 1 - ft.life / Math.max(0.01, ft.maxLife);
      sprite.position.set(toWorldX(ft.x), 1.85 + progress * 1.45, toWorldZ(ft.y));
      const baseScale = ft.scale * 2.1;
      sprite.scale.set(baseScale, baseScale * 0.38, 1);
      (sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, (ft.life / Math.max(0.01, ft.maxLife)) * 2.2);
    }

    for (const [id, sprite] of this.floatingSprites) {
      if (!activeIds.has(id)) {
        this.scene.remove(sprite);
        (sprite.material as THREE.SpriteMaterial).dispose();
        this.floatingSprites.delete(id);
      }
    }
  }

  private createFloatingSprite(ft: FloatingText): THREE.Sprite {
    const key = `${ft.text}|${ft.color}`;
    let tex = this.floatingTexCache.get(key);
    if (!tex) {
      if (this.floatingTexCache.size > 80) {
        const firstKey = this.floatingTexCache.keys().next().value;
        if (firstKey) {
          this.floatingTexCache.get(firstKey)?.dispose();
          this.floatingTexCache.delete(firstKey);
        }
      }
      tex = createFloatingLabelTexture(ft.text, ft.color);
      this.floatingTexCache.set(key, tex);
    }
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 20;
    return sprite;
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.dummyObj.position.set(0, -20, 0);
        this.dummyObj.scale.set(0, 0, 0);
        this.dummyObj.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummyObj.matrix);
        continue;
      }

      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.08) {
        p.y = 0.08;
        p.vy *= -0.35;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;

      const t = p.life / p.maxLife;
      this.dummyObj.position.set(p.x, p.y, p.z);
      this.dummyObj.rotation.set(p.rx, p.ry, 0);
      this.dummyObj.scale.setScalar(p.scale * t);
      this.dummyObj.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummyObj.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }

    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateFlashesAndRings(dt: number): void {
    for (const f of this.pointFlashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.light.intensity = 0;
      } else {
        f.light.intensity = f.peakIntensity * (f.life / f.maxLife);
      }
    }

    for (let i = this.expandingRings.length - 1; i >= 0; i--) {
      const r = this.expandingRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.expandingRings.splice(i, 1);
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      const s = r.startScale + (r.endScale - r.startScale) * p;
      r.mesh.scale.setScalar(s);
      r.mat.opacity = (1 - p) * 0.85;
    }
  }

  // -------------------------------------------------------------------------
  // 3D Placement Preview + Valid / Invalid Zone Highlight
  // -------------------------------------------------------------------------
  private updatePlacementPreview(state: GameState, arena: ArenaTheme, preview: PlacementPreview): void {
    const card = preview.cardId ? CARD_MAP[preview.cardId] : null;
    const showZones = Boolean(card && state.phase === 'playing' && card.archetype !== 'spell');

    if (showZones) {
      const bounds = getDeployBounds(state, arena);
      const leftH = bounds.playerLeftExpanded ? bounds.playerExpandedMinY : bounds.playerBaseMinY;
      const rightH = bounds.playerRightExpanded ? bounds.playerExpandedMinY : bounds.playerBaseMinY;

      this.invalidZoneLeft.visible = true;
      this.invalidZoneLeft.scale.set(1, leftH, 1);
      this.invalidZoneLeft.position.set(-HALF_W / 2, 0.04, toWorldZ(leftH / 2));

      this.invalidZoneRight.visible = true;
      this.invalidZoneRight.scale.set(1, rightH, 1);
      this.invalidZoneRight.position.set(HALF_W / 2, 0.04, toWorldZ(rightH / 2));
    } else {
      this.invalidZoneLeft.visible = false;
      this.invalidZoneRight.visible = false;
    }

    if (!card || !preview.active || state.phase !== 'playing') {
      this.previewGroup.visible = false;
      return;
    }

    const valid = canDeployAt(state, 'player', card.id, preview.x, preview.y, arena);
    this.previewGroup.visible = true;
    this.previewGroup.position.set(toWorldX(preview.x), 0, toWorldZ(preview.y));

    const pulse = 1 + Math.sin(this.timeAcc * 8) * 0.05;
    const baseRadius = card.archetype === 'spell' ? (card.splashRadius ?? card.radius) : Math.max(0.85, card.radius * 1.45);
    this.previewRing.scale.setScalar(baseRadius * pulse);
    this.previewDisc.scale.setScalar(baseRadius);

    const colorHex = valid ? (card.archetype === 'spell' ? 0xfacc15 : 0x22c55e) : 0xef4444;
    this.previewRingMat.color.setHex(colorHex);
    this.previewDiscMat.color.setHex(colorHex);
    this.previewDiscMat.opacity = valid ? 0.24 : 0.3;

    // Show attack range ring for ranged units (and splash ring for spell)
    if (card.archetype === 'ranged' && card.range > 1.5) {
      this.previewRangeRing.visible = true;
      this.previewRangeRing.scale.setScalar(card.range);
      this.previewRangeMat.color.setHex(valid ? 0xfef08a : 0xef4444);
      this.previewRangeMat.opacity = valid ? 0.5 : 0.25;
    } else {
      this.previewRangeRing.visible = false;
    }
  }

  public dispose(): void {
    for (const rig of this.towerRigs.values()) {
      disposeObjectMaterials(rig.root);
    }
    for (const rig of this.unitRigs.values()) {
      disposeObjectMaterials(rig.root);
    }
    for (const g of this.koGhosts) {
      disposeObjectMaterials(g.rig.root);
    }
    for (const tex of this.floatingTexCache.values()) {
      tex.dispose();
    }
    this.waterTexture?.dispose();
    this.renderer.dispose();
  }
}
