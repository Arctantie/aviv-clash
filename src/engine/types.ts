export type Team = 'player' | 'enemy';

export type Lane = 'left' | 'right';

export type CardArchetype =
  | 'unit'
  | 'swarm'
  | 'ranged'
  | 'flyer'
  | 'building'
  | 'spell';

export type PuppetStyle =
  | 'tank'
  | 'fighter'
  | 'swarm'
  | 'ranged'
  | 'splasher'
  | 'flyer'
  | 'building'
  | 'spell';

export type TargetType = 'all' | 'ground' | 'buildings';

export interface CardDef {
  id: string;
  name: string;
  initials: string;
  cost: number;
  archetype: CardArchetype;
  puppetStyle: PuppetStyle;
  artPath: string;
  color: string;
  accentColor: string;
  gradient: [string, string];
  description: string;
  /** Number of entities spawned on deploy (e.g. 4 for swarm). */
  spawnCount: number;
  /** Spread radius when spawning multiple units. */
  spawnSpread: number;
  hp: number;
  damage: number;
  /** Seconds between attacks. */
  attackCooldown: number;
  /** Attack wind-up duration in seconds before impact. */
  windupTime: number;
  range: number;
  /** World units per second. */
  speed: number;
  radius: number;
  isFlying: boolean;
  isBuilding: boolean;
  targetType: TargetType;
  /** Optional AoE splash radius for splasher / spells. */
  splashRadius?: number;
  /** Optional projectile speed in world units/sec. */
  projectileSpeed?: number;
  /** Optional building lifetime in seconds (HP decays linearly). */
  lifetime?: number;
  /** Optional spell tower damage multiplier (e.g. 0.4 for Meteor). */
  towerDamageMultiplier?: number;
  /** Optional spell telegraph duration in seconds. */
  spellDelay?: number;
  /** Optional aggro / vision range override. */
  aggroRange?: number;
  /** Optional slight knockback impulse on hit. */
  knockback?: number;
}

export interface TowerAnchor {
  x: number;
  y: number;
  radius: number;
}

export interface ArenaTheme {
  id: string;
  name: string;
  /** Optional full-arena background artwork URL. */
  backgroundUrl?: string;
  /** Floor / ground colors. */
  groundBase: string;
  groundAlt: string;
  groundStripe: string;
  laneColor: string;
  laneBorder: string;
  /** Outer wall / border styling. */
  wallColor: string;
  wallTop: string;
  wallOutline: string;
  /** Center divider (river / hallway / courtyard strip). */
  dividerStyle: 'river' | 'hallway' | 'courtyard';
  dividerY: number;
  dividerHeight: number;
  dividerColor: string;
  dividerEdgeColor: string;
  dividerHighlight: string;
  /** Bridge visuals. */
  bridgeXs: [number, number];
  bridgeWidth: number;
  bridgeColor: string;
  bridgePlankColor: string;
  bridgeRailColor: string;
  /** Decorative prop decals around the courtyard edges. */
  props: Array<{
    kind: 'bush' | 'cone' | 'bench' | 'flower' | 'banner';
    x: number;
    y: number;
    scale: number;
    color?: string;
  }>;
  /** Tower anchors & appearance. */
  towerPositions: {
    enemyKing: TowerAnchor;
    enemyLeft: TowerAnchor;
    enemyRight: TowerAnchor;
    playerKing: TowerAnchor;
    playerLeft: TowerAnchor;
    playerRight: TowerAnchor;
  };
  towerColors: {
    playerBase: string;
    playerRoof: string;
    playerAccent: string;
    enemyBase: string;
    enemyRoof: string;
    enemyAccent: string;
    stoneLight: string;
    stoneDark: string;
  };
  /** Optional image sprite overrides for custom landmarks/buildings. */
  towerSprites?: {
    playerSideTower?: string;
    enemySideTower?: string;
    playerKingTower?: string;
    enemyKingTower?: string;
  };
}

export interface Unit {
  id: number;
  team: Team;
  cardId: string;
  puppetStyle: PuppetStyle;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  range: number;
  speed: number;
  attackCooldown: number;
  attackTimer: number;
  windupTime: number;
  /** 0 = idle, 0..1 = attack cycle progress (windup -> swing -> recover). */
  attackProgress: number;
  attackActive: boolean;
  attackDealt: boolean;
  attackTargetId: number | null;
  attackTargetIsTower: boolean;
  isFlying: boolean;
  isBuilding: boolean;
  targetType: TargetType;
  splashRadius: number;
  projectileSpeed: number;
  aggroRange: number;
  knockback: number;
  /** Finite lifetime for buildings. */
  lifetime: number;
  maxLifetime: number;
  facingAngle: number;
  /** Visual horizontal flip (-1 left, 1 right). */
  facingDir: 1 | -1;
  /** Remaining hit flash timer (seconds). */
  hitFlash: number;
  /** Brief knockback tilt timer (seconds). */
  hitTilt: number;
  hitTiltDir: number;
  /** Spawn pop-in timer (counts down from spawnDuration to 0). */
  spawnTimer: number;
  spawnDuration: number;
  /** Per-unit animation phase offset. */
  animPhase: number;
  /** Walk cycle accumulator. */
  walkPhase: number;
  /** Current turret recoil (0..1). */
  recoil: number;
  /** Whether the unit is actively attacking this frame. */
  lastAttackKind: 'melee' | 'ranged' | 'none';
}

export interface Tower {
  id: number;
  team: Team;
  kind: 'king' | 'side';
  lane: Lane | 'center';
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  range: number;
  attackCooldown: number;
  attackTimer: number;
  active: boolean;
  alive: boolean;
  facingAngle: number;
  hitFlash: number;
  recoil: number;
  /** Optional wake-up bounce timer for king tower. */
  wakeTimer: number;
}

export interface Projectile {
  id: number;
  team: Team;
  cardId: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetId: number | null;
  targetIsTower: boolean;
  speed: number;
  damage: number;
  splashRadius: number;
  color: string;
  accentColor: string;
  radius: number;
  isTowerShot: boolean;
  /** 0..1 progress along arc for lobbed splash projectiles. */
  progress: number;
  totalDist: number;
  arcHeight: number;
}

export interface SpellEffect {
  id: number;
  team: Team;
  cardId: string;
  x: number;
  y: number;
  radius: number;
  damage: number;
  towerDamageMultiplier: number;
  delay: number;
  elapsed: number;
  impacted: boolean;
  duration: number;
  color: string;
  accentColor: string;
}

export interface FloatingText {
  id: number;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface VisualBurst {
  id: number;
  kind: 'puff' | 'dust' | 'slash' | 'ring' | 'boom' | 'spark' | 'confetti';
  x: number;
  y: number;
  radius: number;
  color: string;
  accentColor?: string;
  angle?: number;
  life: number;
  maxLife: number;
  team?: Team;
}

export interface DeployEvent {
  tick: number;
  team: Team;
  cardId: string;
  x: number;
  y: number;
}

export type GamePhase = 'title' | 'playing' | 'ended';

export type GameResult = 'player_win' | 'enemy_win' | 'draw' | null;

export interface SimEvent {
  type:
    | 'deploy'
    | 'hit'
    | 'spell_cast'
    | 'spell_impact'
    | 'tower_down'
    | 'king_wake'
    | 'overtime'
    | 'game_end'
    | 'ko';
  team?: Team;
  cardId?: string;
  x?: number;
  y?: number;
  result?: GameResult;
}

export interface TeamHandState {
  deck: string[];
  hand: [string, string, string, string];
  nextCardId: string;
  queue: string[];
  elixir: number;
  maxElixir: number;
}

export interface GameState {
  phase: GamePhase;
  result: GameResult;
  tick: number;
  timeRemaining: number;
  overtime: boolean;
  doubleElixir: boolean;
  elapsed: number;
  seed: number;
  nextEntityId: number;
  player: TeamHandState;
  enemy: TeamHandState;
  units: Unit[];
  towers: Tower[];
  projectiles: Projectile[];
  spells: SpellEffect[];
  floatingTexts: FloatingText[];
  bursts: VisualBurst[];
  screenShake: number;
  screenShakeX: number;
  screenShakeY: number;
  eventLog: DeployEvent[];
  pendingAudioEvents: SimEvent[];
  playerCrowns: number;
  enemyCrowns: number;
  aiThinkTimer: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  result: GameResult;
  timeRemaining: number;
  overtime: boolean;
  doubleElixir: boolean;
  elixir: number;
  maxElixir: number;
  hand: [string, string, string, string];
  nextCardId: string;
  playerCrowns: number;
  enemyCrowns: number;
}
