import { CARD_MAP } from '../data/cards';
import { DEFAULT_ARENA, WORLD_WIDTH } from '../data/arenas';
import { applyDeployEvent } from './sim';
import type { ArenaTheme, GameState } from './types';

function pickBestClusterForSpell(state: GameState): { x: number; y: number; score: number } | null {
  let best: { x: number; y: number; score: number } | null = null;
  for (const target of state.units) {
    if (target.team !== 'player' || target.hp <= 0) continue;
    let score = 0;
    for (const other of state.units) {
      if (other.team !== 'player' || other.hp <= 0) continue;
      if (Math.hypot(other.x - target.x, other.y - target.y) <= 2.6) {
        score += 1 + other.maxHp / 500;
      }
    }
    if (score >= 2.6 && (!best || score > best.score)) {
      best = { x: target.x, y: target.y, score };
    }
  }
  return best;
}

/**
 * Fair CPU opponent managing its own elixir pool and hand cycle.
 * Defends incoming lane threats, pushes when near max elixir, and
 * speeds up slightly during double elixir / overtime.
 */
export function updateCpuAi(
  state: GameState,
  dt: number,
  arena: ArenaTheme = DEFAULT_ARENA
): void {
  if (state.phase !== 'playing') return;

  state.aiThinkTimer -= dt;
  if (state.aiThinkTimer > 0) return;

  const pace = state.doubleElixir ? 0.65 : 1.0;
  state.aiThinkTimer = (1.1 + ((state.tick * 37) % 10) * 0.08) * pace;

  const enemy = state.enemy;
  const affordable = enemy.hand.filter((id) => {
    const c = CARD_MAP[id];
    return c && enemy.elixir >= c.cost;
  });

  if (affordable.length === 0) return;

  // 1. Check for incoming player threats on CPU side of the river.
  const riverY = arena.dividerY;
  const threats = state.units
    .filter((u) => u.team === 'player' && u.y < riverY + 2.8)
    .sort((a, b) => a.y - b.y);

  if (threats.length > 0) {
    const primary = threats[0];
    const laneX = primary.x < WORLD_WIDTH / 2 ? arena.bridgeXs[0] : arena.bridgeXs[1];

    // Consider spell on dense clusters.
    if (affordable.includes('meteor')) {
      const cluster = pickBestClusterForSpell(state);
      if (cluster) {
        applyDeployEvent(
          state,
          { tick: state.tick, team: 'enemy', cardId: 'meteor', x: cluster.x, y: cluster.y },
          arena
        );
        return;
      }
    }

    // Prefer defensive counter cards.
    const priority = ['turret', 'swarm', 'fighter', 'ranged', 'splasher', 'flyer', 'tank'];
    const choice = priority.find((id) => affordable.includes(id));
    if (choice) {
      let x = laneX;
      let y = choice === 'turret' ? 11.4 : Math.max(5.5, Math.min(13.2, primary.y - 2.2));
      if (choice === 'turret') {
        x = primary.x < WORLD_WIDTH / 2 ? 7.3 : 10.7;
      } else if (choice === 'ranged' || choice === 'splasher') {
        y = Math.max(4.6, primary.y - 3.6);
      }
      applyDeployEvent(state, { tick: state.tick, team: 'enemy', cardId: choice, x, y }, arena);
      return;
    }
  }

  // 2. Push proactively when near max elixir (or more aggressively in double elixir).
  const pushThreshold = state.doubleElixir ? 6.2 : 7.8;
  if (enemy.elixir >= pushThreshold) {
    const laneIdx = (state.tick + state.enemyCrowns) % 2;
    const laneX = arena.bridgeXs[laneIdx];
    const pushOrder = ['tank', 'fighter', 'flyer', 'splasher', 'ranged', 'swarm'];
    const choice = pushOrder.find((id) => affordable.includes(id));
    if (choice) {
      const y = choice === 'tank' ? 8.2 : choice === 'ranged' || choice === 'splasher' ? 9.5 : 12.6;
      applyDeployEvent(
        state,
        { tick: state.tick, team: 'enemy', cardId: choice, x: laneX, y },
        arena
      );
    }
  }
}
