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
      if (Math.hypot(other.x - target.x, other.y - target.y) <= 2.65) {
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
 * Defends incoming lane threats, drops Fuel on clumps or weakened towers,
 * pushes with Peleg/Shaked/Mantsour, and speeds up during double elixir.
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

    // Consider Fuel foam ball spell on dense player clusters.
    if (affordable.includes('fuel')) {
      const cluster = pickBestClusterForSpell(state);
      if (cluster) {
        applyDeployEvent(
          state,
          { tick: state.tick, team: 'enemy', cardId: 'fuel', x: cluster.x, y: cluster.y },
          arena
        );
        return;
      }
    }

    // Prefer defensive counter cards.
    const priority = ['yael_army', 'eitan', 'yoni', 'ziv_guy', 'peleg', 'shaked', 'mantsour'];
    const choice = priority.find((id) => affordable.includes(id));
    if (choice) {
      const x = choice === 'yael_army' ? primary.x : laneX;
      let y = Math.max(5.5, Math.min(13.2, primary.y - 2.2));
      if (choice === 'yoni' || choice === 'ziv_guy') {
        y = Math.max(4.6, primary.y - 3.8);
      } else if (choice === 'peleg' || choice === 'shaked') {
        y = 8.4;
      }
      applyDeployEvent(state, { tick: state.tick, team: 'enemy', cardId: choice, x, y }, arena);
      return;
    }
  }

  // 2. Opportunistically finish a low-HP player tower with Fuel.
  if (affordable.includes('fuel') && enemy.elixir >= 5.5) {
    const weakTower = state.towers.find(
      (t) => t.team === 'player' && t.alive && t.hp <= 190
    );
    if (weakTower) {
      applyDeployEvent(
        state,
        { tick: state.tick, team: 'enemy', cardId: 'fuel', x: weakTower.x, y: weakTower.y },
        arena
      );
      return;
    }
  }

  // 3. Push proactively when near max elixir (or more aggressively in double elixir).
  const pushThreshold = state.doubleElixir ? 6.2 : 7.8;
  if (enemy.elixir >= pushThreshold) {
    const laneIdx = (state.tick + state.enemyCrowns) % 2;
    const laneX = arena.bridgeXs[laneIdx];
    const pushOrder = ['mantsour', 'peleg', 'shaked', 'eitan', 'ziv_guy', 'yoni', 'yael_army'];
    const choice = pushOrder.find((id) => affordable.includes(id));
    if (choice) {
      const y =
        choice === 'peleg' || choice === 'shaked'
          ? 7.8
          : choice === 'ziv_guy' || choice === 'yoni'
            ? 9.2
            : 12.6;
      applyDeployEvent(
        state,
        { tick: state.tick, team: 'enemy', cardId: choice, x: laneX, y },
        arena
      );
    }
  }
}
