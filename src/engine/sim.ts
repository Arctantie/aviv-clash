import { CARD_MAP, DEFAULT_DECK } from '../data/cards';
import { DEFAULT_ARENA, WORLD_HEIGHT, WORLD_WIDTH } from '../data/arenas';
import type {
  ArenaTheme,
  CardDef,
  DeployEvent,
  GameState,
  HudSnapshot,
  Lane,
  Team,
  TeamHandState,
  Tower,
  Unit,
} from './types';

export const FIXED_DT = 1 / 60;
export const REGULATION_TIME = 120;
export const OVERTIME_DURATION = 60;
export const DOUBLE_ELIXIR_THRESHOLD = 60;
export const START_ELIXIR = 5;
export const MAX_ELIXIR = 10;
export const BASE_ELIXIR_RATE = 1 / 2.6; // ~0.385 elixir/sec (x2 = ~0.77/sec)

export const SIDE_TOWER_HP = 1400;
export const SIDE_TOWER_DAMAGE = 76;
export const SIDE_TOWER_RANGE = 6.2;
export const SIDE_TOWER_COOLDOWN = 0.85;

export const KING_TOWER_HP = 2400;
export const KING_TOWER_DAMAGE = 96;
export const KING_TOWER_RANGE = 6.6;
export const KING_TOWER_COOLDOWN = 0.95;

/** Deterministic seeded PRNG (LCG -> [0, 1)). */
function nextRand(state: GameState): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

function shuffleWithSeed(items: string[], state: GameState): string[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand(state) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeHandState(deck: string[], state: GameState): TeamHandState {
  const shuffled = shuffleWithSeed(deck, state);
  return {
    deck: [...deck],
    hand: [shuffled[0], shuffled[1], shuffled[2], shuffled[3]],
    nextCardId: shuffled[4],
    queue: shuffled.slice(5),
    elixir: START_ELIXIR,
    maxElixir: MAX_ELIXIR,
  };
}

function createTowers(arena: ArenaTheme, nextId: () => number): Tower[] {
  const pos = arena.towerPositions;
  return [
    {
      id: nextId(),
      team: 'enemy',
      kind: 'king',
      lane: 'center',
      x: pos.enemyKing.x,
      y: pos.enemyKing.y,
      radius: pos.enemyKing.radius,
      hp: KING_TOWER_HP,
      maxHp: KING_TOWER_HP,
      damage: KING_TOWER_DAMAGE,
      range: KING_TOWER_RANGE,
      attackCooldown: KING_TOWER_COOLDOWN,
      attackTimer: 0,
      active: false,
      alive: true,
      facingAngle: Math.PI / 2,
      hitFlash: 0,
      recoil: 0,
      wakeTimer: 0,
    },
    {
      id: nextId(),
      team: 'enemy',
      kind: 'side',
      lane: 'left',
      x: pos.enemyLeft.x,
      y: pos.enemyLeft.y,
      radius: pos.enemyLeft.radius,
      hp: SIDE_TOWER_HP,
      maxHp: SIDE_TOWER_HP,
      damage: SIDE_TOWER_DAMAGE,
      range: SIDE_TOWER_RANGE,
      attackCooldown: SIDE_TOWER_COOLDOWN,
      attackTimer: 0,
      active: true,
      alive: true,
      facingAngle: Math.PI / 2,
      hitFlash: 0,
      recoil: 0,
      wakeTimer: 0,
    },
    {
      id: nextId(),
      team: 'enemy',
      kind: 'side',
      lane: 'right',
      x: pos.enemyRight.x,
      y: pos.enemyRight.y,
      radius: pos.enemyRight.radius,
      hp: SIDE_TOWER_HP,
      maxHp: SIDE_TOWER_HP,
      damage: SIDE_TOWER_DAMAGE,
      range: SIDE_TOWER_RANGE,
      attackCooldown: SIDE_TOWER_COOLDOWN,
      attackTimer: 0,
      active: true,
      alive: true,
      facingAngle: Math.PI / 2,
      hitFlash: 0,
      recoil: 0,
      wakeTimer: 0,
    },
    {
      id: nextId(),
      team: 'player',
      kind: 'king',
      lane: 'center',
      x: pos.playerKing.x,
      y: pos.playerKing.y,
      radius: pos.playerKing.radius,
      hp: KING_TOWER_HP,
      maxHp: KING_TOWER_HP,
      damage: KING_TOWER_DAMAGE,
      range: KING_TOWER_RANGE,
      attackCooldown: KING_TOWER_COOLDOWN,
      attackTimer: 0,
      active: false,
      alive: true,
      facingAngle: -Math.PI / 2,
      hitFlash: 0,
      recoil: 0,
      wakeTimer: 0,
    },
    {
      id: nextId(),
      team: 'player',
      kind: 'side',
      lane: 'left',
      x: pos.playerLeft.x,
      y: pos.playerLeft.y,
      radius: pos.playerLeft.radius,
      hp: SIDE_TOWER_HP,
      maxHp: SIDE_TOWER_HP,
      damage: SIDE_TOWER_DAMAGE,
      range: SIDE_TOWER_RANGE,
      attackCooldown: SIDE_TOWER_COOLDOWN,
      attackTimer: 0,
      active: true,
      alive: true,
      facingAngle: -Math.PI / 2,
      hitFlash: 0,
      recoil: 0,
      wakeTimer: 0,
    },
    {
      id: nextId(),
      team: 'player',
      kind: 'side',
      lane: 'right',
      x: pos.playerRight.x,
      y: pos.playerRight.y,
      radius: pos.playerRight.radius,
      hp: SIDE_TOWER_HP,
      maxHp: SIDE_TOWER_HP,
      damage: SIDE_TOWER_DAMAGE,
      range: SIDE_TOWER_RANGE,
      attackCooldown: SIDE_TOWER_COOLDOWN,
      attackTimer: 0,
      active: true,
      alive: true,
      facingAngle: -Math.PI / 2,
      hitFlash: 0,
      recoil: 0,
      wakeTimer: 0,
    },
  ];
}

export function createInitialState(
  seed = 1337,
  arena: ArenaTheme = DEFAULT_ARENA
): GameState {
  const state: GameState = {
    phase: 'title',
    result: null,
    tick: 0,
    timeRemaining: REGULATION_TIME,
    overtime: false,
    doubleElixir: false,
    elapsed: 0,
    seed: seed >>> 0,
    nextEntityId: 1,
    player: {
      deck: [...DEFAULT_DECK],
      hand: ['eitan', 'mantsour', 'yoni', 'fuel'],
      nextCardId: 'peleg',
      queue: [],
      elixir: START_ELIXIR,
      maxElixir: MAX_ELIXIR,
    },
    enemy: {
      deck: [...DEFAULT_DECK],
      hand: ['eitan', 'mantsour', 'yoni', 'fuel'],
      nextCardId: 'peleg',
      queue: [],
      elixir: START_ELIXIR,
      maxElixir: MAX_ELIXIR,
    },
    units: [],
    towers: [],
    projectiles: [],
    spells: [],
    floatingTexts: [],
    bursts: [],
    screenShake: 0,
    screenShakeX: 0,
    screenShakeY: 0,
    eventLog: [],
    pendingAudioEvents: [],
    playerCrowns: 0,
    enemyCrowns: 0,
    aiThinkTimer: 1.6,
  };

  state.player = makeHandState(DEFAULT_DECK, state);
  state.enemy = makeHandState(DEFAULT_DECK, state);
  state.towers = createTowers(arena, () => state.nextEntityId++);
  return state;
}

export function startMatch(
  state: GameState,
  seed?: number,
  arena: ArenaTheme = DEFAULT_ARENA
): GameState {
  const next = createInitialState(
    seed ?? ((state.seed + 7919) >>> 0),
    arena
  );
  next.phase = 'playing';
  return next;
}

export function getHudSnapshot(state: GameState): HudSnapshot {
  return {
    phase: state.phase,
    result: state.result,
    timeRemaining: Math.max(0, state.timeRemaining),
    overtime: state.overtime,
    doubleElixir: state.doubleElixir,
    elixir: state.player.elixir,
    maxElixir: state.player.maxElixir,
    hand: [...state.player.hand] as [string, string, string, string],
    nextCardId: state.player.nextCardId,
    playerCrowns: state.playerCrowns,
    enemyCrowns: state.enemyCrowns,
  };
}

export function isSideTowerDown(state: GameState, team: Team, lane: Lane): boolean {
  const tower = state.towers.find(
    (t) => t.team === team && t.kind === 'side' && t.lane === lane
  );
  return !tower || !tower.alive;
}

export interface DeployBounds {
  /** Base minY (player) or maxY (enemy). */
  playerBaseMinY: number;
  playerLeftExpanded: boolean;
  playerRightExpanded: boolean;
  playerExpandedMinY: number;
  enemyBaseMaxY: number;
  enemyLeftExpanded: boolean;
  enemyRightExpanded: boolean;
  enemyExpandedMaxY: number;
}

export function getDeployBounds(
  state: GameState,
  arena: ArenaTheme = DEFAULT_ARENA
): DeployBounds {
  const riverTop = arena.dividerY - arena.dividerHeight / 2;
  const riverBottom = arena.dividerY + arena.dividerHeight / 2;
  return {
    playerBaseMinY: riverBottom + 0.35,
    playerLeftExpanded: isSideTowerDown(state, 'enemy', 'left'),
    playerRightExpanded: isSideTowerDown(state, 'enemy', 'right'),
    playerExpandedMinY: 9.8,
    enemyBaseMaxY: riverTop - 0.35,
    enemyLeftExpanded: isSideTowerDown(state, 'player', 'left'),
    enemyRightExpanded: isSideTowerDown(state, 'player', 'right'),
    enemyExpandedMaxY: WORLD_HEIGHT - 9.8,
  };
}

export function canDeployAt(
  state: GameState,
  team: Team,
  cardId: string,
  x: number,
  y: number,
  arena: ArenaTheme = DEFAULT_ARENA
): boolean {
  if (state.phase !== 'playing') return false;
  const card = CARD_MAP[cardId];
  if (!card) return false;

  const teamState = team === 'player' ? state.player : state.enemy;
  if (!teamState.hand.includes(cardId)) return false;
  if (teamState.elixir < card.cost) return false;

  const margin = 0.7;
  if (x < margin || x > WORLD_WIDTH - margin || y < 1.1 || y > WORLD_HEIGHT - 1.1) {
    return false;
  }

  // Spells can be cast anywhere.
  if (card.archetype === 'spell') {
    return true;
  }

  const bounds = getDeployBounds(state, arena);
  const midX = WORLD_WIDTH / 2;

  if (team === 'player') {
    const inOwnHalf = y >= bounds.playerBaseMinY;
    const inLeftExpanded =
      bounds.playerLeftExpanded && x <= midX && y >= bounds.playerExpandedMinY;
    const inRightExpanded =
      bounds.playerRightExpanded && x >= midX && y >= bounds.playerExpandedMinY;
    if (!inOwnHalf && !inLeftExpanded && !inRightExpanded) {
      return false;
    }
  } else {
    const inOwnHalf = y <= bounds.enemyBaseMaxY;
    const inLeftExpanded =
      bounds.enemyLeftExpanded && x <= midX && y <= bounds.enemyExpandedMaxY;
    const inRightExpanded =
      bounds.enemyRightExpanded && x >= midX && y <= bounds.enemyExpandedMaxY;
    if (!inOwnHalf && !inLeftExpanded && !inRightExpanded) {
      return false;
    }
  }

  // Avoid dropping directly inside living towers.
  for (const t of state.towers) {
    if (!t.alive) continue;
    const dx = x - t.x;
    const dy = y - t.y;
    const minDist = t.radius + card.radius * 0.65;
    if (dx * dx + dy * dy < minDist * minDist) {
      return false;
    }
  }

  return true;
}

function cycleHand(teamState: TeamHandState, cardId: string): void {
  const idx = teamState.hand.indexOf(cardId);
  if (idx === -1) return;
  const drawn = teamState.nextCardId;
  teamState.hand[idx] = drawn;
  teamState.queue.push(cardId);
  teamState.nextCardId = teamState.queue.shift() ?? cardId;
}

function spawnBurst(
  state: GameState,
  kind:
    | 'puff'
    | 'dust'
    | 'slash'
    | 'ring'
    | 'boom'
    | 'spark'
    | 'confetti'
    | 'bounce_ring'
    | 'shockwave',
  x: number,
  y: number,
  radius: number,
  color: string,
  life: number,
  extra?: { accentColor?: string; angle?: number; team?: Team }
): void {
  state.bursts.push({
    id: state.nextEntityId++,
    kind,
    x,
    y,
    radius,
    color,
    accentColor: extra?.accentColor,
    angle: extra?.angle,
    life,
    maxLife: life,
    team: extra?.team,
  });
}

function spawnFloatingText(
  state: GameState,
  x: number,
  y: number,
  text: string,
  color: string,
  scale = 1
): void {
  state.floatingTexts.push({
    id: state.nextEntityId++,
    x,
    y,
    vy: -1.8,
    text,
    color,
    scale,
    life: 0.68,
    maxLife: 0.68,
  });
}

function createUnitFromCard(
  state: GameState,
  team: Team,
  card: CardDef,
  x: number,
  y: number,
  phaseOffset: number
): Unit {
  const clampedX = Math.max(0.8, Math.min(WORLD_WIDTH - 0.8, x));
  const clampedY = Math.max(1.2, Math.min(WORLD_HEIGHT - 1.2, y));
  const facingAngle = team === 'player' ? -Math.PI / 2 : Math.PI / 2;
  return {
    id: state.nextEntityId++,
    team,
    cardId: card.id,
    puppetStyle: card.puppetStyle,
    x: clampedX,
    y: clampedY,
    vx: 0,
    vy: 0,
    radius: card.radius,
    hp: card.hp,
    maxHp: card.hp,
    damage: card.damage,
    range: card.range,
    speed: card.speed,
    attackCooldown: card.attackCooldown,
    attackTimer: 0.15,
    windupTime: card.windupTime,
    attackProgress: 0,
    attackActive: false,
    attackDealt: false,
    attackTargetId: null,
    attackTargetIsTower: false,
    isFlying: card.isFlying,
    isBuilding: card.isBuilding,
    targetType: card.targetType,
    splashRadius: card.splashRadius ?? 0,
    projectileSpeed: card.projectileSpeed ?? 0,
    aggroRange: card.aggroRange ?? 5.5,
    knockback: card.knockback ?? 0,
    lifetime: card.lifetime ?? 0,
    maxLifetime: card.lifetime ?? 0,
    facingAngle,
    facingDir: 1,
    hitFlash: 0,
    hitTilt: 0,
    hitTiltDir: 1,
    spawnTimer: 0.28,
    spawnDuration: 0.28,
    animPhase: phaseOffset,
    walkPhase: phaseOffset * Math.PI * 2,
    recoil: 0,
    lastAttackKind: 'none',
    weaponStyle: card.weaponStyle,
    projectileStyle: card.projectileStyle,
    chargeDistance: 0,
    isCharging: false,
    isJumpingRiver: false,
    jumpProgress: 0,
    jumpHeight: 0,
    jumpStartX: clampedX,
    jumpStartY: clampedY,
    jumpEndX: clampedX,
    jumpEndY: clampedY,
    summonTimer: card.summoner ? (card.summoner.initialDelay ?? card.summoner.cooldown) : 0,
    summonAnimTimer: 0,
    transformed: false,
    transformTimer: 0,
    scaleMultiplier: 1,
  };
}

/**
 * Applies a compact deploy event to the simulation.
 * This is the single entrypoint for both player input, CPU AI, and future P2P sync.
 */
export function applyDeployEvent(
  state: GameState,
  event: DeployEvent,
  arena: ArenaTheme = DEFAULT_ARENA
): boolean {
  const { team, cardId, x, y } = event;
  if (!canDeployAt(state, team, cardId, x, y, arena)) {
    return false;
  }

  const card = CARD_MAP[cardId];
  const teamState = team === 'player' ? state.player : state.enemy;
  teamState.elixir = Math.max(0, teamState.elixir - card.cost);
  cycleHand(teamState, cardId);
  state.eventLog.push({ ...event, tick: state.tick });

  if (card.archetype === 'spell') {
    state.spells.push({
      id: state.nextEntityId++,
      team,
      cardId: card.id,
      x,
      y,
      radius: card.splashRadius ?? 2.5,
      damage: card.damage,
      towerDamageMultiplier: card.towerDamageMultiplier ?? 0.35,
      delay: card.spellDelay ?? 0.6,
      elapsed: 0,
      impacted: false,
      duration: 0.5,
      color: card.color,
      accentColor: card.accentColor,
      style: card.spellStyle,
    });
    state.pendingAudioEvents.push({ type: 'spell_cast', team, cardId, x, y });
    return true;
  }

  const count = card.spawnCount;
  for (let i = 0; i < count; i++) {
    let sx = x;
    let sy = y;
    if (count > 1) {
      if (count >= 8) {
        // Organic concentric swarm cluster (inner + outer ring) for large armies.
        const innerCount = Math.min(4, Math.floor(count / 3));
        if (i < innerCount) {
          const angle = (Math.PI * 2 * i) / innerCount + (team === 'player' ? 0 : Math.PI);
          sx += Math.cos(angle) * card.spawnSpread * 0.42;
          sy += Math.sin(angle) * card.spawnSpread * 0.36;
        } else {
          const outerIdx = i - innerCount;
          const outerCount = count - innerCount;
          const angle = (Math.PI * 2 * outerIdx) / outerCount + 0.35;
          sx += Math.cos(angle) * card.spawnSpread;
          sy += Math.sin(angle) * card.spawnSpread * 0.82;
        }
      } else {
        const angle = (Math.PI * 2 * i) / count + (team === 'player' ? -Math.PI / 4 : Math.PI / 4);
        sx += Math.cos(angle) * card.spawnSpread;
        sy += Math.sin(angle) * card.spawnSpread * 0.85;
      }
    }
    const unit = createUnitFromCard(
      state,
      team,
      card,
      sx,
      sy,
      nextRand(state) * Math.PI * 2
    );
    state.units.push(unit);
    spawnBurst(
      state,
      'dust',
      unit.x,
      unit.y + unit.radius * 0.3,
      unit.radius * 1.35,
      '#fef3c7',
      0.32,
      { team }
    );
  }

  state.pendingAudioEvents.push({ type: 'deploy', team, cardId, x, y });
  return true;
}

function wakeKingTower(state: GameState, team: Team): void {
  const king = state.towers.find((t) => t.team === team && t.kind === 'king');
  if (king && king.alive && !king.active) {
    king.active = true;
    king.wakeTimer = 0.55;
    spawnBurst(state, 'ring', king.x, king.y, king.radius * 1.6, '#facc15', 0.45);
    spawnFloatingText(state, king.x, king.y - king.radius, 'AWAKE!', '#fde047', 1.15);
    state.pendingAudioEvents.push({ type: 'king_wake', team, x: king.x, y: king.y });
  }
}

function damageTower(state: GameState, tower: Tower, amount: number): void {
  if (!tower.alive) return;
  const dmg = Math.max(1, Math.round(amount));
  tower.hp -= dmg;
  tower.hitFlash = 0.14;
  spawnFloatingText(
    state,
    tower.x + (nextRand(state) - 0.5) * 0.6,
    tower.y - tower.radius * 0.65,
    `-${dmg}`,
    '#fef08a',
    dmg >= 100 ? 1.1 : 0.92
  );

  if (tower.kind === 'king' && !tower.active && tower.hp > 0) {
    wakeKingTower(state, tower.team);
  }

  if (tower.hp <= 0) {
    tower.hp = 0;
    tower.alive = false;
    state.screenShake = Math.max(state.screenShake, 0.55);
    spawnBurst(state, 'boom', tower.x, tower.y, tower.radius * 2.1, '#fb923c', 0.65, {
      accentColor: '#fde047',
    });
    spawnBurst(state, 'confetti', tower.x, tower.y, tower.radius * 1.9, tower.team === 'enemy' ? '#3b82f6' : '#ef4444', 0.85, {
      team: tower.team,
    });
    state.pendingAudioEvents.push({
      type: 'tower_down',
      team: tower.team,
      x: tower.x,
      y: tower.y,
    });

    if (tower.team === 'enemy') {
      state.playerCrowns = Math.min(3, state.playerCrowns + (tower.kind === 'king' ? 3 : 1));
    } else {
      state.enemyCrowns = Math.min(3, state.enemyCrowns + (tower.kind === 'king' ? 3 : 1));
    }

    if (tower.kind === 'side') {
      wakeKingTower(state, tower.team);
    }

    if (tower.kind === 'king') {
      state.result = tower.team === 'enemy' ? 'player_win' : 'enemy_win';
      state.phase = 'ended';
      state.pendingAudioEvents.push({ type: 'game_end', result: state.result });
    } else if (state.overtime) {
      // Sudden death on first tower fall in overtime!
      state.result = tower.team === 'enemy' ? 'player_win' : 'enemy_win';
      state.phase = 'ended';
      state.pendingAudioEvents.push({ type: 'game_end', result: state.result });
    }
  }
}

function triggerPhaseTransform(state: GameState, unit: Unit, card: CardDef): void {
  const tr = card.phaseTransform;
  if (!tr || unit.transformed) return;
  unit.transformed = true;
  unit.transformTimer = 0.55;
  unit.hitFlash = 0.22;

  if (tr.speedMultiplier) unit.speed *= tr.speedMultiplier;
  if (tr.damageMultiplier) unit.damage = Math.round(unit.damage * tr.damageMultiplier);
  if (tr.attackCooldownMultiplier) {
    unit.attackCooldown *= tr.attackCooldownMultiplier;
    unit.attackTimer = Math.min(unit.attackTimer, unit.attackCooldown * 0.4);
  }
  if (tr.windupTimeMultiplier) unit.windupTime *= tr.windupTimeMultiplier;
  if (tr.scaleMultiplier) unit.scaleMultiplier *= tr.scaleMultiplier;
  if (tr.targetType) unit.targetType = tr.targetType;
  if (tr.bodyColor) unit.bodyColorOverride = tr.bodyColor;
  if (tr.accentColor) unit.accentColorOverride = tr.accentColor;
  if (tr.artPath) unit.artPathOverride = tr.artPath;
  if (tr.visualForm) unit.visualForm = tr.visualForm;

  state.screenShake = Math.max(state.screenShake, 0.32);
  spawnBurst(
    state,
    'shockwave',
    unit.x,
    unit.y,
    unit.radius * 2.55,
    tr.accentColor ?? '#fbbf24',
    0.5,
    { accentColor: tr.bodyColor ?? '#78350f', team: unit.team }
  );
  spawnBurst(
    state,
    'puff',
    unit.x,
    unit.y,
    unit.radius * 2.0,
    '#fef3c7',
    0.45,
    { accentColor: tr.bodyColor ?? '#92400e', team: unit.team }
  );
  if (tr.label) {
    spawnFloatingText(state, unit.x, unit.y - unit.radius - 0.9, tr.label, '#fde047', 1.25);
  }
  state.pendingAudioEvents.push({
    type: 'transform',
    team: unit.team,
    cardId: unit.cardId,
    x: unit.x,
    y: unit.y,
  });
}

function damageUnit(
  state: GameState,
  unit: Unit,
  amount: number,
  fromX?: number,
  knockback = 0
): void {
  if (unit.hp <= 0) return;
  const dmg = Math.max(1, Math.round(amount));
  unit.hp -= dmg;
  unit.hitFlash = 0.13;
  unit.hitTilt = 0.18;
  unit.hitTiltDir = fromX !== undefined ? (unit.x >= fromX ? 1 : -1) : 1;

  if (!unit.isBuilding && knockback > 0 && fromX !== undefined) {
    unit.x += (unit.x >= fromX ? 1 : -1) * knockback * 0.45;
  }

  spawnFloatingText(
    state,
    unit.x + (nextRand(state) - 0.5) * 0.35,
    unit.y - unit.radius - 0.35,
    `-${dmg}`,
    '#ffffff',
    dmg >= 150 ? 1.05 : 0.82
  );

  if (unit.hp > 0 && !unit.transformed) {
    const card = CARD_MAP[unit.cardId];
    if (card?.phaseTransform && unit.hp / unit.maxHp <= card.phaseTransform.hpThreshold) {
      triggerPhaseTransform(state, unit, card);
    }
  }

  if (unit.hp <= 0) {
    unit.hp = 0;
    spawnBurst(state, 'puff', unit.x, unit.y, unit.radius * 1.45, '#f8fafc', 0.36, {
      accentColor: unit.team === 'player' ? '#3b82f6' : '#ef4444',
      team: unit.team,
    });
    state.pendingAudioEvents.push({ type: 'ko', team: unit.team, x: unit.x, y: unit.y });
  }
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

interface TargetRef {
  id: number;
  x: number;
  y: number;
  radius: number;
  isTower: boolean;
  unit?: Unit;
  tower?: Tower;
}

function findBestTarget(state: GameState, unit: Unit): TargetRef | null {
  const enemyTeam: Team = unit.team === 'player' ? 'enemy' : 'player';
  let bestUnit: Unit | null = null;
  let bestUnitDist = unit.aggroRange;

  if (unit.targetType !== 'buildings') {
    for (const other of state.units) {
      if (other.team !== enemyTeam || other.hp <= 0) continue;
      if (unit.targetType === 'ground' && other.isFlying) continue;
      const d = dist(unit.x, unit.y, other.x, other.y) - other.radius;
      if (d < bestUnitDist) {
        bestUnitDist = d;
        bestUnit = other;
      }
    }
  }

  if (bestUnit) {
    return {
      id: bestUnit.id,
      x: bestUnit.x,
      y: bestUnit.y,
      radius: bestUnit.radius,
      isTower: false,
      unit: bestUnit,
    };
  }

  // Buildings don't march after distant towers unless in range.
  if (unit.isBuilding) {
    for (const t of state.towers) {
      if (t.team !== enemyTeam || !t.alive) continue;
      const d = dist(unit.x, unit.y, t.x, t.y) - t.radius;
      if (d <= unit.range) {
        return { id: t.id, x: t.x, y: t.y, radius: t.radius, isTower: true, tower: t };
      }
    }
    return null;
  }

  // Also check enemy buildings if targeting buildings only.
  let bestTarget: TargetRef | null = null;
  let bestTargetDist = Infinity;

  if (unit.targetType === 'buildings') {
    for (const other of state.units) {
      if (other.team !== enemyTeam || other.hp <= 0 || !other.isBuilding) continue;
      const d = dist(unit.x, unit.y, other.x, other.y) - other.radius;
      if (d < bestTargetDist) {
        bestTargetDist = d;
        bestTarget = {
          id: other.id,
          x: other.x,
          y: other.y,
          radius: other.radius,
          isTower: false,
          unit: other,
        };
      }
    }
  }

  for (const t of state.towers) {
    if (t.team !== enemyTeam || !t.alive) continue;
    const d = dist(unit.x, unit.y, t.x, t.y) - t.radius;
    if (d < bestTargetDist) {
      bestTargetDist = d;
      bestTarget = {
        id: t.id,
        x: t.x,
        y: t.y,
        radius: t.radius,
        isTower: true,
        tower: t,
      };
    }
  }

  return bestTarget;
}

function getWaypoint(
  unit: Unit,
  targetX: number,
  targetY: number,
  arena: ArenaTheme
): { x: number; y: number } {
  const card = CARD_MAP[unit.cardId];
  if (unit.isFlying || card?.riverJump) {
    return { x: targetX, y: targetY };
  }

  const riverY = arena.dividerY;
  const riverHalf = arena.dividerHeight / 2;
  const onOppositeSides =
    (unit.y < riverY - 0.2 && targetY > riverY + 0.2) ||
    (unit.y > riverY + 0.2 && targetY < riverY - 0.2);

  if (!onOppositeSides) {
    return { x: targetX, y: targetY };
  }

  // Pick nearest bridge center.
  const [bLeft, bRight] = arena.bridgeXs;
  const chosenX =
    Math.abs(unit.x - bLeft) <= Math.abs(unit.x - bRight) ? bLeft : bRight;
  const bridgeHalfW = arena.bridgeWidth / 2 - unit.radius * 0.4;
  const alreadyAligned = Math.abs(unit.x - chosenX) <= bridgeHalfW;

  if (!alreadyAligned) {
    // Approach the entrance on our own side of the river.
    const entranceY =
      unit.y < riverY ? riverY - riverHalf - 0.35 : riverY + riverHalf + 0.35;
    return { x: chosenX, y: entranceY };
  }

  // Head across the bridge center.
  const exitY =
    unit.y < riverY ? riverY + riverHalf + 0.45 : riverY - riverHalf - 0.45;
  return { x: chosenX, y: exitY };
}

function resolveAttackImpact(state: GameState, unit: Unit): void {
  const card = CARD_MAP[unit.cardId];
  const isRanged = unit.projectileSpeed > 0;

  // Resolve target (fallback to nearest in range if original died during windup).
  let tx = unit.x + Math.cos(unit.facingAngle) * unit.range;
  let ty = unit.y + Math.sin(unit.facingAngle) * unit.range;
  let targetUnit: Unit | undefined;
  let targetTower: Tower | undefined;

  if (unit.attackTargetId !== null) {
    if (unit.attackTargetIsTower) {
      targetTower = state.towers.find((t) => t.id === unit.attackTargetId && t.alive);
      if (targetTower) {
        tx = targetTower.x;
        ty = targetTower.y;
      }
    } else {
      targetUnit = state.units.find((u) => u.id === unit.attackTargetId && u.hp > 0);
      if (targetUnit) {
        tx = targetUnit.x;
        ty = targetUnit.y;
      }
    }
  }

  // Charge trait: double-damage impact on first hit, then reset charge.
  let hitDamage = unit.damage;
  let wasChargeHit = false;
  if (unit.isCharging && card?.charge) {
    hitDamage = Math.round(unit.damage * card.charge.damageMultiplier);
    wasChargeHit = true;
    unit.isCharging = false;
    unit.chargeDistance = 0;
  }

  if (isRanged) {
    const muzzleDist = unit.weaponStyle === 'rifle' ? unit.radius * 1.1 : unit.radius * 0.7;
    const startX = unit.x + Math.cos(unit.facingAngle) * muzzleDist;
    const startY = unit.y + Math.sin(unit.facingAngle) * muzzleDist;
    const totalDist = Math.max(0.1, dist(startX, startY, tx, ty));
    unit.recoil = 1;
    unit.lastAttackKind = 'ranged';
    const isTracer = unit.projectileStyle === 'tracer';
    state.projectiles.push({
      id: state.nextEntityId++,
      team: unit.team,
      cardId: unit.cardId,
      x: startX,
      y: startY,
      startX,
      startY,
      targetX: tx,
      targetY: ty,
      targetId: unit.attackTargetId,
      targetIsTower: unit.attackTargetIsTower,
      speed: unit.projectileSpeed,
      damage: hitDamage,
      splashRadius: unit.splashRadius,
      color: card?.color ?? (unit.team === 'player' ? '#38bdf8' : '#f87171'),
      accentColor: card?.accentColor ?? '#fef08a',
      radius: unit.splashRadius > 0 ? 0.34 : isTracer ? 0.14 : 0.2,
      isTowerShot: false,
      progress: 0,
      totalDist,
      arcHeight: unit.splashRadius > 0 ? Math.min(2.2, totalDist * 0.32) : isTracer ? 0.02 : 0.12,
      style: unit.projectileStyle,
    });
    spawnBurst(
      state,
      'spark',
      startX,
      startY,
      isTracer ? 0.42 : 0.35,
      isTracer ? '#fef08a' : (card?.accentColor ?? '#fde047'),
      isTracer ? 0.11 : 0.16
    );
    state.pendingAudioEvents.push({ type: 'hit', team: unit.team, cardId: unit.cardId });
    return;
  }

  // Melee slash arc!
  unit.lastAttackKind = 'melee';
  spawnBurst(
    state,
    'slash',
    unit.x + Math.cos(unit.facingAngle) * (unit.radius + 0.32),
    unit.y + Math.sin(unit.facingAngle) * (unit.radius + 0.32),
    unit.radius * (wasChargeHit ? 2.0 : 1.45),
    wasChargeHit ? '#fde047' : (unit.accentColorOverride ?? card?.accentColor ?? '#fef08a'),
    wasChargeHit ? 0.28 : 0.22,
    { angle: unit.facingAngle, team: unit.team }
  );

  if (wasChargeHit) {
    spawnBurst(state, 'ring', tx, ty, 1.35, '#facc15', 0.32, { accentColor: '#ffffff' });
    spawnFloatingText(state, unit.x, unit.y - unit.radius - 0.85, 'CHARGE!', '#fde047', 1.15);
    state.screenShake = Math.max(state.screenShake, 0.22);
    state.pendingAudioEvents.push({ type: 'charge_hit', team: unit.team, cardId: unit.cardId });
  } else {
    state.pendingAudioEvents.push({ type: 'hit', team: unit.team, cardId: unit.cardId });
  }

  if (targetTower) {
    damageTower(state, targetTower, hitDamage);
  } else if (targetUnit) {
    damageUnit(state, targetUnit, hitDamage, unit.x, wasChargeHit ? unit.knockback * 1.6 : unit.knockback);
  }
}

function spawnSummonWave(state: GameState, summoner: Unit, card: CardDef): void {
  const s = card.summoner;
  if (!s) return;
  const tokenDef = CARD_MAP[s.tokenId];
  if (!tokenDef) return;

  summoner.summonAnimTimer = 0.38;
  spawnBurst(
    state,
    'ring',
    summoner.x,
    summoner.y,
    summoner.radius * 2.1,
    card.accentColor,
    0.36,
    { accentColor: card.color }
  );

  const baseAngle = summoner.team === 'player' ? -Math.PI / 2 : Math.PI / 2;
  for (let i = 0; i < s.count; i++) {
    const spreadOffset = (i - (s.count - 1) / 2) * 0.9;
    const ang = baseAngle + spreadOffset;
    const sx = Math.max(0.8, Math.min(WORLD_WIDTH - 0.8, summoner.x + Math.cos(ang) * s.spread));
    const sy = Math.max(1.2, Math.min(WORLD_HEIGHT - 1.2, summoner.y + Math.sin(ang) * s.spread * 0.72));
    const token = createUnitFromCard(
      state,
      summoner.team,
      tokenDef,
      sx,
      sy,
      nextRand(state) * Math.PI * 2
    );
    state.units.push(token);
    spawnBurst(state, 'dust', token.x, token.y + token.radius * 0.25, token.radius * 1.5, '#e0f2fe', 0.28, {
      team: summoner.team,
    });
  }

  state.pendingAudioEvents.push({
    type: 'summon',
    team: summoner.team,
    cardId: summoner.cardId,
    x: summoner.x,
    y: summoner.y,
  });
}

function updateUnits(state: GameState, dt: number, arena: ArenaTheme): void {
  const riverTop = arena.dividerY - arena.dividerHeight / 2;
  const riverBottom = arena.dividerY + arena.dividerHeight / 2;

  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const card = CARD_MAP[unit.cardId];

    // Timers
    if (unit.spawnTimer > 0) unit.spawnTimer = Math.max(0, unit.spawnTimer - dt);
    if (unit.hitFlash > 0) unit.hitFlash = Math.max(0, unit.hitFlash - dt);
    if (unit.hitTilt > 0) unit.hitTilt = Math.max(0, unit.hitTilt - dt);
    if (unit.recoil > 0) unit.recoil = Math.max(0, unit.recoil - dt * 5.2);
    if (unit.attackTimer > 0) unit.attackTimer = Math.max(0, unit.attackTimer - dt);
    if (unit.summonAnimTimer > 0) unit.summonAnimTimer = Math.max(0, unit.summonAnimTimer - dt);
    if (unit.transformTimer > 0) unit.transformTimer = Math.max(0, unit.transformTimer - dt);

    // Building HP lifetime decay
    if (unit.isBuilding && unit.maxLifetime > 0) {
      unit.lifetime -= dt;
      unit.hp -= (unit.maxHp / unit.maxLifetime) * dt;
      if (unit.hp <= 0) {
        unit.hp = 0;
        spawnBurst(state, 'puff', unit.x, unit.y, unit.radius * 1.5, '#cbd5e1', 0.4);
        continue;
      }
    }

    // Summoner trait: periodically spawn helper tokens (e.g. Ziv Guy -> 3 Kaplan protestors)
    if (card?.summoner && !unit.isJumpingRiver) {
      unit.summonTimer -= dt;
      if (unit.summonTimer <= 0) {
        unit.summonTimer = card.summoner.cooldown;
        spawnSummonWave(state, unit, card);
      }
    }

    // Active river jump interpolation
    if (unit.isJumpingRiver && card?.riverJump) {
      const jumpDist = Math.max(0.5, Math.hypot(unit.jumpEndX - unit.jumpStartX, unit.jumpEndY - unit.jumpStartY));
      const jumpSpeed = unit.speed * (card.riverJump.speedMultiplier ?? 1.15);
      unit.jumpProgress = Math.min(1, unit.jumpProgress + (jumpSpeed * dt) / jumpDist);
      unit.x = unit.jumpStartX + (unit.jumpEndX - unit.jumpStartX) * unit.jumpProgress;
      unit.y = unit.jumpStartY + (unit.jumpEndY - unit.jumpStartY) * unit.jumpProgress;
      unit.jumpHeight = Math.sin(unit.jumpProgress * Math.PI) * card.riverJump.arcHeight;
      unit.facingAngle = Math.atan2(unit.jumpEndY - unit.jumpStartY, unit.jumpEndX - unit.jumpStartX);
      if (Math.cos(unit.facingAngle) > 0.15) unit.facingDir = 1;
      else if (Math.cos(unit.facingAngle) < -0.15) unit.facingDir = -1;
      if (unit.jumpProgress >= 1) {
        unit.isJumpingRiver = false;
        unit.jumpHeight = 0;
        spawnBurst(state, 'dust', unit.x, unit.y + unit.radius * 0.35, unit.radius * 1.5, '#fef3c7', 0.3);
      }
      continue;
    }

    const target = findBestTarget(state, unit);
    unit.vx = 0;
    unit.vy = 0;

    if (unit.attackActive) {
      const cycleDur = Math.max(0.2, Math.min(unit.attackCooldown * 0.92, unit.windupTime + 0.3));
      unit.attackProgress += dt / cycleDur;
      const impactFrac = Math.max(0.25, Math.min(0.62, unit.windupTime / cycleDur));
      if (!unit.attackDealt && unit.attackProgress >= impactFrac) {
        unit.attackDealt = true;
        resolveAttackImpact(state, unit);
      }
      if (unit.attackProgress >= 1) {
        unit.attackActive = false;
        unit.attackProgress = 0;
        unit.attackDealt = false;
      }
      // Keep aiming at target during wind-up / recoil.
      if (target) {
        const ang = Math.atan2(target.y - unit.y, target.x - unit.x);
        unit.facingAngle = ang;
        if (Math.cos(ang) > 0.15) unit.facingDir = 1;
        else if (Math.cos(ang) < -0.15) unit.facingDir = -1;
      }
      continue;
    }

    if (target) {
      const edgeDist = dist(unit.x, unit.y, target.x, target.y) - target.radius - unit.radius;
      const ang = Math.atan2(target.y - unit.y, target.x - unit.x);
      unit.facingAngle = ang;
      if (Math.cos(ang) > 0.15) unit.facingDir = 1;
      else if (Math.cos(ang) < -0.15) unit.facingDir = -1;

      if (edgeDist <= unit.range) {
        if (unit.attackTimer <= 0) {
          unit.attackActive = true;
          unit.attackProgress = 0;
          unit.attackDealt = false;
          unit.attackTargetId = target.id;
          unit.attackTargetIsTower = target.isTower;
          unit.attackTimer = unit.attackCooldown;
        }
      } else if (!unit.isBuilding) {
        const wp = getWaypoint(unit, target.x, target.y, arena);
        const wpAngle = Math.atan2(wp.y - unit.y, wp.x - unit.x);
        const moveSpeed = unit.isCharging && card?.charge
          ? unit.speed * card.charge.speedMultiplier
          : unit.speed;
        const stepX = Math.cos(wpAngle) * moveSpeed * dt;
        const stepY = Math.sin(wpAngle) * moveSpeed * dt;

        // River Jumper trait: leap straight across the river when entering the bank!
        if (card?.riverJump && !unit.isFlying) {
          const nextY = unit.y + stepY;
          const onBridge = arena.bridgeXs.some(
            (bx) => Math.abs(unit.x - bx) <= arena.bridgeWidth / 2 - unit.radius * 0.25
          );
          const crossingNorthToSouth = unit.y <= riverTop - unit.radius * 0.25 && nextY > riverTop - unit.radius * 0.45;
          const crossingSouthToNorth = unit.y >= riverBottom + unit.radius * 0.25 && nextY < riverBottom + unit.radius * 0.45;
          if (!onBridge && (crossingNorthToSouth || crossingSouthToNorth)) {
            unit.isJumpingRiver = true;
            unit.jumpProgress = 0;
            unit.jumpHeight = 0;
            unit.jumpStartX = unit.x;
            unit.jumpStartY = unit.y;
            unit.jumpEndX = Math.max(0.9, Math.min(WORLD_WIDTH - 0.9, unit.x + Math.cos(wpAngle) * 0.6));
            unit.jumpEndY = crossingNorthToSouth
              ? riverBottom + unit.radius * 0.65
              : riverTop - unit.radius * 0.65;
            spawnBurst(state, 'dust', unit.x, unit.y + unit.radius * 0.3, unit.radius * 1.3, '#fef3c7', 0.25);
            continue;
          }
        }

        unit.vx = Math.cos(wpAngle) * moveSpeed;
        unit.vy = Math.sin(wpAngle) * moveSpeed;
        unit.x += stepX;
        unit.y += stepY;
        unit.facingAngle = wpAngle;
        if (Math.cos(wpAngle) > 0.15) unit.facingDir = 1;
        else if (Math.cos(wpAngle) < -0.15) unit.facingDir = -1;
        unit.walkPhase += dt * (4.2 + moveSpeed * 1.9);

        // Charge trait: accumulate continuous travel distance until charging!
        if (card?.charge && !unit.isCharging) {
          unit.chargeDistance += Math.hypot(stepX, stepY);
          if (unit.chargeDistance >= card.charge.triggerDistance) {
            unit.isCharging = true;
            spawnBurst(state, 'ring', unit.x, unit.y, unit.radius * 1.65, '#facc15', 0.26);
          }
        }
      }
    }
  }

  // Soft circle-to-circle separation so units fan out cleanly.
  const n = state.units.length;
  for (let i = 0; i < n; i++) {
    const a = state.units[i];
    if (a.hp <= 0 || a.isJumpingRiver) continue;
    for (let j = i + 1; j < n; j++) {
      const b = state.units[j];
      if (b.hp <= 0 || b.isJumpingRiver) continue;
      if (a.isFlying !== b.isFlying) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const minD = a.radius + b.radius + 0.06;
      if (d > 0.0001 && d < minD) {
        const push = (minD - d) * 0.42;
        const nx = dx / d;
        const ny = dy / d;
        if (!a.isBuilding) {
          a.x -= nx * push;
          a.y -= ny * push;
        }
        if (!b.isBuilding) {
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }
  }

  // Keep ground units out of river (outside bridges) and inside arena walls.
  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    if (!unit.isBuilding) {
      for (const t of state.towers) {
        if (!t.alive) continue;
        const dx = unit.x - t.x;
        const dy = unit.y - t.y;
        const d = Math.hypot(dx, dy);
        const minD = unit.radius + t.radius;
        if (d > 0.0001 && d < minD) {
          const push = minD - d;
          unit.x += (dx / d) * push;
          unit.y += (dy / d) * push;
        }
      }
    }

    if (!unit.isFlying && !unit.isJumpingRiver) {
      const onBridge = arena.bridgeXs.some(
        (bx) => Math.abs(unit.x - bx) <= arena.bridgeWidth / 2 - unit.radius * 0.25
      );
      if (!onBridge && unit.y > riverTop - unit.radius * 0.5 && unit.y < riverBottom + unit.radius * 0.5) {
        if (unit.y < arena.dividerY) unit.y = riverTop - unit.radius * 0.5;
        else unit.y = riverBottom + unit.radius * 0.5;
      }
    }

    unit.x = Math.max(0.6 + unit.radius, Math.min(WORLD_WIDTH - 0.6 - unit.radius, unit.x));
    unit.y = Math.max(0.8 + unit.radius, Math.min(WORLD_HEIGHT - 0.8 - unit.radius, unit.y));
  }

  state.units = state.units.filter((u) => u.hp > 0);
}

function updateTowers(state: GameState, dt: number): void {
  for (const tower of state.towers) {
    if (!tower.alive) continue;
    if (tower.hitFlash > 0) tower.hitFlash = Math.max(0, tower.hitFlash - dt);
    if (tower.recoil > 0) tower.recoil = Math.max(0, tower.recoil - dt * 4.5);
    if (tower.wakeTimer > 0) tower.wakeTimer = Math.max(0, tower.wakeTimer - dt);
    if (!tower.active) continue;

    if (tower.attackTimer > 0) {
      tower.attackTimer = Math.max(0, tower.attackTimer - dt);
      continue;
    }

    const enemyTeam: Team = tower.team === 'player' ? 'enemy' : 'player';
    let best: Unit | null = null;
    let bestDist = tower.range;
    for (const u of state.units) {
      if (u.team !== enemyTeam || u.hp <= 0) continue;
      const d = dist(tower.x, tower.y, u.x, u.y) - u.radius;
      if (d <= bestDist) {
        bestDist = d;
        best = u;
      }
    }

    if (best) {
      tower.facingAngle = Math.atan2(best.y - tower.y, best.x - tower.x);
      tower.attackTimer = tower.attackCooldown;
      tower.recoil = 1;
      const totalDist = Math.max(0.1, dist(tower.x, tower.y, best.x, best.y));
      state.projectiles.push({
        id: state.nextEntityId++,
        team: tower.team,
        cardId: 'tower',
        x: tower.x,
        y: tower.y - 0.55,
        startX: tower.x,
        startY: tower.y - 0.55,
        targetX: best.x,
        targetY: best.y,
        targetId: best.id,
        targetIsTower: false,
        speed: 13.5,
        damage: tower.damage,
        splashRadius: 0,
        color: tower.team === 'player' ? '#60a5fa' : '#f87171',
        accentColor: '#fef08a',
        radius: 0.24,
        isTowerShot: true,
        progress: 0,
        totalDist,
        arcHeight: 0.35,
      });
    }
  }
}

function updateProjectiles(state: GameState, dt: number): void {
  const remaining = [];
  for (const p of state.projectiles) {
    // Homing update for non-splash projectiles.
    if (p.splashRadius === 0 && p.targetId !== null) {
      if (p.targetIsTower) {
        const t = state.towers.find((tw) => tw.id === p.targetId && tw.alive);
        if (t) {
          p.targetX = t.x;
          p.targetY = t.y;
        }
      } else {
        const u = state.units.find((un) => un.id === p.targetId && un.hp > 0);
        if (u) {
          p.targetX = u.x;
          p.targetY = u.y;
        }
      }
    }

    const dx = p.targetX - p.x;
    const dy = p.targetY - p.y;
    const d = Math.hypot(dx, dy);
    const step = p.speed * dt;
    p.progress = Math.min(1, p.progress + step / Math.max(0.1, p.totalDist));

    if (d <= step + 0.22 || p.progress >= 1) {
      const enemyTeam: Team = p.team === 'player' ? 'enemy' : 'player';
      if (p.splashRadius > 0) {
        spawnBurst(state, 'ring', p.targetX, p.targetY, p.splashRadius, p.color, 0.3, {
          accentColor: p.accentColor,
        });
        for (const u of state.units) {
          if (u.team !== enemyTeam || u.hp <= 0) continue;
          if (dist(p.targetX, p.targetY, u.x, u.y) <= p.splashRadius + u.radius) {
            damageUnit(state, u, p.damage, p.targetX, 0.08);
          }
        }
        for (const t of state.towers) {
          if (t.team !== enemyTeam || !t.alive) continue;
          if (dist(p.targetX, p.targetY, t.x, t.y) <= p.splashRadius + t.radius) {
            damageTower(state, t, p.damage);
          }
        }
      } else if (p.targetId !== null) {
        if (p.targetIsTower) {
          const t = state.towers.find((tw) => tw.id === p.targetId && tw.alive);
          if (t) damageTower(state, t, p.damage);
        } else {
          const u = state.units.find((un) => un.id === p.targetId && un.hp > 0);
          if (u) damageUnit(state, u, p.damage, p.startX);
        }
      }
      continue;
    }

    p.x += (dx / d) * step;
    p.y += (dy / d) * step;
    remaining.push(p);
  }
  state.projectiles = remaining;
}

function updateSpells(state: GameState, dt: number): void {
  const remaining = [];
  for (const s of state.spells) {
    s.elapsed += dt;
    if (!s.impacted && s.elapsed >= s.delay) {
      s.impacted = true;
      const enemyTeam: Team = s.team === 'player' ? 'enemy' : 'player';
      for (const u of state.units) {
        if (u.team !== enemyTeam || u.hp <= 0) continue;
        if (dist(s.x, s.y, u.x, u.y) <= s.radius + u.radius * 0.65) {
          damageUnit(state, u, s.damage, s.x, 0.25);
        }
      }
      for (const t of state.towers) {
        if (t.team !== enemyTeam || !t.alive) continue;
        if (dist(s.x, s.y, t.x, t.y) <= s.radius + t.radius * 0.65) {
          damageTower(state, t, s.damage * s.towerDamageMultiplier);
        }
      }
      if (s.style === 'foam_ball') {
        spawnBurst(state, 'bounce_ring', s.x, s.y, s.radius * 1.15, s.color, 0.56, {
          accentColor: '#ffffff',
        });
        spawnBurst(state, 'dust', s.x, s.y, s.radius * 1.05, '#fef9c3', 0.48, {
          accentColor: s.accentColor,
        });
        spawnBurst(state, 'boom', s.x, s.y, s.radius * 0.95, s.accentColor, 0.42, {
          accentColor: s.color,
        });
      } else {
        spawnBurst(state, 'boom', s.x, s.y, s.radius * 1.15, s.color, 0.48, {
          accentColor: s.accentColor,
        });
      }
      state.screenShake = Math.max(state.screenShake, 0.4);
      state.pendingAudioEvents.push({ type: 'spell_impact', team: s.team, cardId: s.cardId, x: s.x, y: s.y });
    }
    if (s.elapsed < s.delay + s.duration) {
      remaining.push(s);
    }
  }
  state.spells = remaining;
}

function updateEffects(state: GameState, dt: number): void {
  for (const ft of state.floatingTexts) {
    ft.life -= dt;
    ft.y += ft.vy * dt;
    ft.vy *= 0.92;
  }
  state.floatingTexts = state.floatingTexts.filter((f) => f.life > 0);

  for (const b of state.bursts) {
    b.life -= dt;
  }
  state.bursts = state.bursts.filter((b) => b.life > 0);

  if (state.screenShake > 0) {
    state.screenShake = Math.max(0, state.screenShake - dt * 2.2);
    const mag = state.screenShake * 0.35;
    state.screenShakeX = (nextRand(state) * 2 - 1) * mag;
    state.screenShakeY = (nextRand(state) * 2 - 1) * mag;
  } else {
    state.screenShakeX = 0;
    state.screenShakeY = 0;
  }
}

export function stepSimulation(
  state: GameState,
  dt: number = FIXED_DT,
  arena: ArenaTheme = DEFAULT_ARENA
): void {
  if (state.phase !== 'playing') {
    updateEffects(state, dt);
    return;
  }

  state.tick += 1;
  state.elapsed += dt;
  state.timeRemaining = Math.max(0, state.timeRemaining - dt);

  const shouldDouble = state.overtime || state.timeRemaining <= DOUBLE_ELIXIR_THRESHOLD;
  state.doubleElixir = shouldDouble;
  const rate = BASE_ELIXIR_RATE * (shouldDouble ? 2 : 1);

  state.player.elixir = Math.min(state.player.maxElixir, state.player.elixir + rate * dt);
  state.enemy.elixir = Math.min(state.enemy.maxElixir, state.enemy.elixir + rate * dt);

  updateUnits(state, dt, arena);
  updateTowers(state, dt);
  updateProjectiles(state, dt);
  updateSpells(state, dt);
  updateEffects(state, dt);

  // Check regulation end -> overtime or sudden death end.
  if (state.phase === 'playing' && state.timeRemaining <= 0) {
    if (!state.overtime) {
      if (state.playerCrowns !== state.enemyCrowns) {
        state.result = state.playerCrowns > state.enemyCrowns ? 'player_win' : 'enemy_win';
        state.phase = 'ended';
        state.pendingAudioEvents.push({ type: 'game_end', result: state.result });
      } else {
        state.overtime = true;
        state.doubleElixir = true;
        state.timeRemaining = OVERTIME_DURATION;
        state.pendingAudioEvents.push({ type: 'overtime' });
        spawnFloatingText(state, WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 'OVERTIME!', '#fde047', 1.5);
      }
    } else {
      if (state.playerCrowns > state.enemyCrowns) state.result = 'player_win';
      else if (state.enemyCrowns > state.playerCrowns) state.result = 'enemy_win';
      else state.result = 'draw';
      state.phase = 'ended';
      state.pendingAudioEvents.push({ type: 'game_end', result: state.result });
    }
  }
}
