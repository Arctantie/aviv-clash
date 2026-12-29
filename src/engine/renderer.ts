import { CARD_MAP } from '../data/cards';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../data/arenas';
import { canDeployAt, getDeployBounds } from './sim';
import type {
  ArenaTheme,
  CardDef,
  GameState,
  Projectile,
  SpellEffect,
  Tower,
  Unit,
  VisualBurst,
} from './types';

export interface PlacementPreview {
  cardId: string | null;
  x: number;
  y: number;
  active: boolean;
}

interface ImageEntry {
  img: HTMLImageElement;
  status: 'loading' | 'loaded' | 'error';
}

const OUTLINE = '#1e293b';

/**
 * Cartoony 2D Canvas renderer featuring animated cutout puppet rigs,
 * bold dark outlines, cel-shaded tones, drop shadows, HP bars, spell
 * telegraphing, and interactive placement previews.
 */
export class ArenaRenderer {
  private imageCache = new Map<string, ImageEntry>();

  private getImage(url?: string): HTMLImageElement | null {
    if (!url) return null;
    const existing = this.imageCache.get(url);
    if (existing) {
      return existing.status === 'loaded' ? existing.img : null;
    }
    const img = new Image();
    const entry: ImageEntry = { img, status: 'loading' };
    this.imageCache.set(url, entry);
    img.onload = () => {
      entry.status = 'loaded';
    };
    img.onerror = () => {
      entry.status = 'error';
    };
    img.src = url;
    return null;
  }

  public preloadThemeAndCards(arena: ArenaTheme, cards: CardDef[]): void {
    this.getImage(arena.backgroundUrl);
    if (arena.towerSprites) {
      this.getImage(arena.towerSprites.playerSideTower);
      this.getImage(arena.towerSprites.enemySideTower);
      this.getImage(arena.towerSprites.playerKingTower);
      this.getImage(arena.towerSprites.enemyKingTower);
    }
    for (const c of cards) {
      this.getImage(c.artPath);
      if (c.phaseTransform?.artPath) {
        this.getImage(c.phaseTransform.artPath);
      }
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: GameState,
    arena: ArenaTheme,
    preview: PlacementPreview
  ): void {
    const scaleX = width / WORLD_WIDTH;
    const scaleY = height / WORLD_HEIGHT;
    const unitPx = Math.min(scaleX, scaleY);

    ctx.save();
    ctx.clearRect(0, 0, width, height);

    // Subtle screen shake in world units.
    ctx.translate(state.screenShakeX * unitPx, state.screenShakeY * unitPx);
    ctx.scale(scaleX, scaleY);

    // 1. Arena ground, lanes, river/divider, bridges, walls, props
    this.drawArena(ctx, arena, state.elapsed);

    // 2. Drop-zone highlight when a card is selected or dragged
    if (state.phase === 'playing' && preview.cardId) {
      this.drawDeployZone(ctx, state, arena, preview);
    }

    // 3. Spell ground telegraphs (under units)
    for (const s of state.spells) {
      this.drawSpellTelegraph(ctx, s);
    }

    // 4. Depth-sorted living towers + ground units
    type DrawItem = { y: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const t of state.towers) {
      if (!t.alive) {
        this.drawTowerRubble(ctx, t, arena);
      } else {
        drawList.push({
          y: t.y,
          draw: () => this.drawTower(ctx, t, arena, state.elapsed),
        });
      }
    }

    const groundUnits: Unit[] = [];
    const flyingUnits: Unit[] = [];
    for (const u of state.units) {
      if (u.isFlying) flyingUnits.push(u);
      else groundUnits.push(u);
    }

    for (const u of groundUnits) {
      drawList.push({
        y: u.y,
        draw: () => this.drawUnitPuppet(ctx, u, state.elapsed),
      });
    }

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.draw();

    // 5. Flying units (rendered above ground units and towers)
    flyingUnits.sort((a, b) => a.y - b.y);
    for (const u of flyingUnits) {
      this.drawUnitPuppet(ctx, u, state.elapsed);
    }

    // 6. Projectiles
    for (const p of state.projectiles) {
      this.drawProjectile(ctx, p);
    }

    // 7. Falling spells
    for (const s of state.spells) {
      this.drawFallingSpell(ctx, s);
    }

    // 8. Visual bursts (slash arcs, dust, booms, puffs, confetti)
    for (const b of state.bursts) {
      this.drawBurst(ctx, b);
    }

    // 9. Ghost placement preview cursor
    if (state.phase === 'playing' && preview.cardId && preview.active) {
      this.drawPlacementCursor(ctx, state, arena, preview);
    }

    // 10. Floating damage numbers & status pops
    for (const ft of state.floatingTexts) {
      const alpha = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${0.72 * ft.scale}px "Fredoka", "Lilita One", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 0.16;
      ctx.strokeStyle = OUTLINE;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawArena(
    ctx: CanvasRenderingContext2D,
    arena: ArenaTheme,
    elapsed: number
  ): void {
    const bgImg = this.getImage(arena.backgroundUrl);
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      return;
    }

    // Base grass/floor with subtle checkerboard tile pattern.
    ctx.fillStyle = arena.groundBase;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    const tile = 2.0;
    ctx.fillStyle = arena.groundAlt;
    for (let gx = 0; gx < WORLD_WIDTH; gx += tile) {
      for (let gy = 0; gy < WORLD_HEIGHT; gy += tile) {
        if ((Math.floor(gx / tile) + Math.floor(gy / tile)) % 2 === 0) {
          ctx.fillRect(gx, gy, tile, tile);
        }
      }
    }

    // Subtle sunlit diagonal stripes.
    ctx.fillStyle = arena.groundStripe;
    for (let i = -WORLD_HEIGHT; i < WORLD_WIDTH + WORLD_HEIGHT; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 2.4, 0);
      ctx.lineTo(i - 9, WORLD_HEIGHT);
      ctx.lineTo(i - 11.4, WORLD_HEIGHT);
      ctx.closePath();
      ctx.fill();
    }

    // Two lanes connecting towers across the bridges.
    const [leftX, rightX] = arena.bridgeXs;
    const laneW = 2.35;
    ctx.fillStyle = arena.laneBorder;
    this.roundRect(ctx, leftX - laneW / 2 - 0.14, 5.2, laneW + 0.28, WORLD_HEIGHT - 10.4, 0.5);
    ctx.fill();
    this.roundRect(ctx, rightX - laneW / 2 - 0.14, 5.2, laneW + 0.28, WORLD_HEIGHT - 10.4, 0.5);
    ctx.fill();

    // Crossbar paths linking side towers to King Towers.
    this.roundRect(ctx, leftX - laneW / 2, 2.2, rightX - leftX + laneW, 1.9, 0.5);
    ctx.fill();
    this.roundRect(ctx, leftX - laneW / 2, WORLD_HEIGHT - 4.1, rightX - leftX + laneW, 1.9, 0.5);
    ctx.fill();

    ctx.fillStyle = arena.laneColor;
    this.roundRect(ctx, leftX - laneW / 2, 5.2, laneW, WORLD_HEIGHT - 10.4, 0.45);
    ctx.fill();
    this.roundRect(ctx, rightX - laneW / 2, 5.2, laneW, WORLD_HEIGHT - 10.4, 0.45);
    ctx.fill();
    this.roundRect(ctx, leftX - laneW / 2 + 0.14, 2.34, rightX - leftX + laneW - 0.28, 1.62, 0.45);
    ctx.fill();
    this.roundRect(ctx, leftX - laneW / 2 + 0.14, WORLD_HEIGHT - 3.96, rightX - leftX + laneW - 0.28, 1.62, 0.45);
    ctx.fill();

    // Center divider (river / hallway / courtyard strip).
    const divTop = arena.dividerY - arena.dividerHeight / 2;
    ctx.fillStyle = arena.dividerEdgeColor;
    ctx.fillRect(0, divTop - 0.28, WORLD_WIDTH, arena.dividerHeight + 0.56);

    ctx.fillStyle = arena.dividerColor;
    ctx.fillRect(0, divTop, WORLD_WIDTH, arena.dividerHeight);

    if (arena.dividerStyle === 'river') {
      ctx.fillStyle = arena.dividerHighlight;
      ctx.globalAlpha = 0.45;
      for (let i = 0; i < 6; i++) {
        const rx = ((i * 3.4 + elapsed * 0.9) % (WORLD_WIDTH + 4)) - 2;
        const ry = divTop + 0.45 + (i % 2) * 0.9;
        this.roundRect(ctx, rx, ry, 1.65, 0.24, 0.12);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Crisp divider banks.
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.11;
    ctx.beginPath();
    ctx.moveTo(0, divTop);
    ctx.lineTo(WORLD_WIDTH, divTop);
    ctx.moveTo(0, divTop + arena.dividerHeight);
    ctx.lineTo(WORLD_WIDTH, divTop + arena.dividerHeight);
    ctx.stroke();

    // Bridges.
    for (const bx of arena.bridgeXs) {
      const bw = arena.bridgeWidth;
      const by = divTop - 0.34;
      const bh = arena.dividerHeight + 0.68;

      // Shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
      this.roundRect(ctx, bx - bw / 2 + 0.12, by + 0.2, bw, bh, 0.22);
      ctx.fill();

      // Deck
      ctx.fillStyle = arena.bridgeColor;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.12;
      this.roundRect(ctx, bx - bw / 2, by, bw, bh, 0.22);
      ctx.fill();
      ctx.stroke();

      // Planks
      ctx.fillStyle = arena.bridgePlankColor;
      const planks = 5;
      for (let i = 0; i < planks; i++) {
        const py = by + 0.24 + (i * (bh - 0.48)) / planks;
        ctx.fillRect(bx - bw / 2 + 0.2, py, bw - 0.4, 0.11);
      }

      // Rails
      ctx.fillStyle = arena.bridgeRailColor;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.08;
      this.roundRect(ctx, bx - bw / 2 - 0.14, by - 0.05, 0.32, bh + 0.1, 0.1);
      ctx.fill();
      ctx.stroke();
      this.roundRect(ctx, bx + bw / 2 - 0.18, by - 0.05, 0.32, bh + 0.1, 0.1);
      ctx.fill();
      ctx.stroke();
    }

    // Center decorative emblem ring on mid-field (behind river banks visually subtle)
    // Arena border walls.
    const wallT = 0.42;
    ctx.fillStyle = arena.wallColor;
    ctx.fillRect(0, 0, wallT, WORLD_HEIGHT);
    ctx.fillRect(WORLD_WIDTH - wallT, 0, wallT, WORLD_HEIGHT);
    ctx.fillRect(0, 0, WORLD_WIDTH, wallT);
    ctx.fillRect(0, WORLD_HEIGHT - wallT, WORLD_WIDTH, wallT);

    ctx.fillStyle = arena.wallTop;
    ctx.fillRect(0, 0, wallT * 0.55, WORLD_HEIGHT);
    ctx.fillRect(0, 0, WORLD_WIDTH, wallT * 0.55);

    ctx.strokeStyle = arena.wallOutline;
    ctx.lineWidth = 0.12;
    ctx.strokeRect(wallT, wallT, WORLD_WIDTH - wallT * 2, WORLD_HEIGHT - wallT * 2);

    // Decorative props.
    for (const prop of arena.props) {
      this.drawProp(ctx, prop.kind, prop.x, prop.y, prop.scale, prop.color ?? '#22c55e', elapsed);
    }
  }

  private drawProp(
    ctx: CanvasRenderingContext2D,
    kind: string,
    x: number,
    y: number,
    scale: number,
    color: string,
    elapsed: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.09;

    if (kind === 'bush') {
      ctx.fillStyle = 'rgba(15,23,42,0.18)';
      ctx.beginPath();
      ctx.ellipse(0.05, 0.25, 0.58, 0.25, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(-0.24, 0.05, 0.3, 0, Math.PI * 2);
      ctx.arc(0.24, 0.05, 0.28, 0, Math.PI * 2);
      ctx.arc(0, -0.14, 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.arc(-0.1, -0.26, 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'flower') {
      ctx.fillStyle = color;
      for (let i = 0; i < 5; i++) {
        const a = (Math.PI * 2 * i) / 5;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(0, 0, 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'cone') {
      ctx.fillStyle = 'rgba(15,23,42,0.2)';
      ctx.beginPath();
      ctx.ellipse(0, 0.2, 0.28, 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -0.32);
      ctx.lineTo(0.24, 0.18);
      ctx.lineTo(-0.24, 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-0.12, -0.05, 0.24, 0.08);
    } else if (kind === 'bench') {
      ctx.fillStyle = 'rgba(15,23,42,0.2)';
      this.roundRect(ctx, -0.78, -0.1, 1.56, 0.42, 0.12);
      ctx.fill();
      ctx.fillStyle = color;
      this.roundRect(ctx, -0.8, -0.22, 1.6, 0.42, 0.1);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(-0.68, -0.12, 1.36, 0.1);
    } else if (kind === 'banner') {
      const sway = Math.sin(elapsed * 3.2 + x) * 0.08;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.moveTo(0, 0.4);
      ctx.lineTo(0, -0.55);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -0.52);
      ctx.lineTo(0.45 + sway, -0.38);
      ctx.lineTo(0.32 + sway * 0.5, -0.2);
      ctx.lineTo(0, -0.14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawDeployZone(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    arena: ArenaTheme,
    preview: PlacementPreview
  ): void {
    const card = CARD_MAP[preview.cardId ?? ''];
    if (!card) return;

    ctx.save();
    if (card.archetype === 'spell') {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
      ctx.fillRect(0.45, 0.45, WORLD_WIDTH - 0.9, WORLD_HEIGHT - 0.9);
    } else {
      const b = getDeployBounds(state, arena);
      const midX = WORLD_WIDTH / 2;
      ctx.fillStyle = 'rgba(59, 130, 246, 0.16)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 0.08;
      ctx.setLineDash([0.35, 0.25]);

      // Base player half
      ctx.fillRect(0.5, b.playerBaseMinY, WORLD_WIDTH - 1.0, WORLD_HEIGHT - b.playerBaseMinY - 0.5);
      ctx.strokeRect(0.5, b.playerBaseMinY, WORLD_WIDTH - 1.0, WORLD_HEIGHT - b.playerBaseMinY - 0.5);

      if (b.playerLeftExpanded) {
        ctx.fillRect(0.5, b.playerExpandedMinY, midX - 0.5, b.playerBaseMinY - b.playerExpandedMinY);
        ctx.strokeRect(0.5, b.playerExpandedMinY, midX - 0.5, b.playerBaseMinY - b.playerExpandedMinY);
      }
      if (b.playerRightExpanded) {
        ctx.fillRect(midX, b.playerExpandedMinY, midX - 0.5, b.playerBaseMinY - b.playerExpandedMinY);
        ctx.strokeRect(midX, b.playerExpandedMinY, midX - 0.5, b.playerBaseMinY - b.playerExpandedMinY);
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawPlacementCursor(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    arena: ArenaTheme,
    preview: PlacementPreview
  ): void {
    const card = CARD_MAP[preview.cardId ?? ''];
    if (!card) return;
    const valid = canDeployAt(state, 'player', card.id, preview.x, preview.y, arena);
    const ringColor = valid ? '#22c55e' : '#ef4444';

    ctx.save();
    ctx.translate(preview.x, preview.y);

    // Attack/spell range ring.
    const showRange =
      card.archetype === 'spell' ||
      card.archetype === 'building' ||
      card.archetype === 'ranged' ||
      card.archetype === 'flyer';
    if (showRange) {
      const r = card.archetype === 'spell' ? card.splashRadius ?? card.range : card.range;
      ctx.fillStyle = valid ? 'rgba(34, 197, 94, 0.14)' : 'rgba(239, 68, 68, 0.14)';
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 0.09;
      ctx.setLineDash([0.3, 0.22]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Drop footprint ring.
    const fpR = card.archetype === 'spell' ? 0.65 : Math.max(0.65, card.radius + 0.15);
    ctx.fillStyle = valid ? 'rgba(255,255,255,0.28)' : 'rgba(239,68,68,0.28)';
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 0.11;
    ctx.beginPath();
    ctx.arc(0, 0, fpR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Mini badge inside cursor.
    ctx.font = '800 0.55px "Fredoka", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.12;
    ctx.strokeText(card.name, 0, -fpR - 0.35);
    ctx.fillText(card.name, 0, -fpR - 0.35);

    ctx.restore();
  }

  private drawTowerRubble(ctx: CanvasRenderingContext2D, t: Tower, arena: ArenaTheme): void {
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.fillStyle = 'rgba(15,23,42,0.2)';
    ctx.beginPath();
    ctx.ellipse(0, 0.25, t.radius * 0.95, t.radius * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = arena.towerColors.stoneDark;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.09;
    const chunks = [
      [-0.45, -0.1, 0.42, 0.32],
      [0.2, 0.1, 0.48, 0.3],
      [-0.1, -0.32, 0.35, 0.28],
    ];
    for (const [cx, cy, cw, ch] of chunks) {
      this.roundRect(ctx, cx, cy, cw, ch, 0.1);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTower(
    ctx: CanvasRenderingContext2D,
    t: Tower,
    arena: ArenaTheme,
    elapsed: number
  ): void {
    const isPlayer = t.team === 'player';
    const isKing = t.kind === 'king';
    const spriteUrl = arena.towerSprites
      ? isKing
        ? isPlayer
          ? arena.towerSprites.playerKingTower
          : arena.towerSprites.enemyKingTower
        : isPlayer
          ? arena.towerSprites.playerSideTower
          : arena.towerSprites.enemySideTower
      : undefined;
    const sprite = this.getImage(spriteUrl);

    const r = t.radius;
    const wakeBounce = t.wakeTimer > 0 ? 1 + Math.sin(t.wakeTimer * 18) * 0.12 : 1;
    const baseColor = isPlayer ? arena.towerColors.playerBase : arena.towerColors.enemyBase;
    const roofColor = isPlayer ? arena.towerColors.playerRoof : arena.towerColors.enemyRoof;
    const accentColor = isPlayer ? arena.towerColors.playerAccent : arena.towerColors.enemyAccent;

    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.scale(wakeBounce, wakeBounce);

    // Soft ground shadow.
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0.1, r * 0.52, r * 1.04, r * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();

    if (sprite) {
      const sz = r * 2.4;
      ctx.drawImage(sprite, -sz / 2, -sz * 0.65, sz, sz);
    } else {
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.13;

      // Stone pedestal base.
      ctx.fillStyle = arena.towerColors.stoneDark;
      this.roundRect(ctx, -r * 0.92, -r * 0.3, r * 1.84, r * 1.05, 0.28);
      ctx.fill();
      ctx.stroke();

      // Tower body.
      ctx.fillStyle = t.hitFlash > 0 ? '#ffffff' : arena.towerColors.stoneLight;
      this.roundRect(ctx, -r * 0.78, -r * 0.95, r * 1.56, r * 1.35, 0.22);
      ctx.fill();
      ctx.stroke();

      // Team banner band.
      ctx.fillStyle = t.hitFlash > 0 ? '#ffffff' : baseColor;
      ctx.fillRect(-r * 0.76, -r * 0.22, r * 1.52, r * 0.42);
      ctx.strokeRect(-r * 0.76, -r * 0.22, r * 1.52, r * 0.42);

      // Battlements / roof crown.
      ctx.fillStyle = t.hitFlash > 0 ? '#ffffff' : roofColor;
      this.roundRect(ctx, -r * 0.92, -r * 1.28, r * 1.84, r * 0.52, 0.18);
      ctx.fill();
      ctx.stroke();

      // Turret emblem or cannon.
      if (isKing) {
        if (t.active) {
          // Rotating cannon barrel on awake king tower.
          ctx.save();
          ctx.translate(0, -r * 1.02);
          ctx.rotate(t.facingAngle);
          const kick = t.recoil * 0.22;
          ctx.fillStyle = '#334155';
          this.roundRect(ctx, -0.25 - kick, -0.22, r * 0.9, 0.44, 0.14);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        // Golden crown on King Tower.
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.moveTo(-0.55, -r * 1.28);
        ctx.lineTo(-0.62, -r * 1.65);
        ctx.lineTo(-0.22, -r * 1.44);
        ctx.lineTo(0, -r * 1.78);
        ctx.lineTo(0.22, -r * 1.44);
        ctx.lineTo(0.62, -r * 1.65);
        ctx.lineTo(0.55, -r * 1.28);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sleeping Zzz while inactive.
        if (!t.active) {
          const bob = Math.sin(elapsed * 2.5) * 0.12;
          ctx.font = '800 0.62px "Fredoka", sans-serif';
          ctx.fillStyle = '#fef08a';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 0.11;
          ctx.textAlign = 'center';
          ctx.strokeText('zZ', r * 0.6, -r * 1.55 + bob);
          ctx.fillText('zZ', r * 0.6, -r * 1.55 + bob);
        }
      } else {
        // Side tower archer turret.
        ctx.save();
        ctx.translate(0, -r * 1.04);
        ctx.rotate(t.facingAngle);
        const kick = t.recoil * 0.18;
        ctx.fillStyle = '#475569';
        this.roundRect(ctx, -0.18 - kick, -0.17, r * 0.78, 0.34, 0.12);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Emblem gem
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.arc(0, -0.02, 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.restore();

    // Tower HP bar.
    if (t.hp < t.maxHp || !isKing || t.active) {
      this.drawHpBar(
        ctx,
        t.x,
        t.y - r * (isKing ? 2.08 : 1.72),
        isKing ? 2.3 : 1.85,
        0.34,
        t.hp / t.maxHp,
        isPlayer ? '#3b82f6' : '#ef4444',
        `${Math.ceil(t.hp)}`
      );
    }
  }

  private drawUnitPuppet(
    ctx: CanvasRenderingContext2D,
    u: Unit,
    elapsed: number
  ): void {
    const card = CARD_MAP[u.cardId];
    const isPlayer = u.team === 'player';
    const teamColor = isPlayer ? '#2563eb' : '#dc2626';
    const teamLight = isPlayer ? '#60a5fa' : '#f87171';
    const isApe = u.visualForm === 'ape';
    const accent = u.accentColorOverride ?? card?.accentColor ?? '#fde047';
    const robeColor = u.bodyColorOverride ?? card?.color ?? teamColor;
    const overrideImg = this.getImage(u.artPathOverride);
    const headImg = isApe ? overrideImg : (overrideImg ?? this.getImage(card?.artPath));

    const speed = Math.hypot(u.vx, u.vy);
    const isMoving = speed > 0.15 || u.isJumpingRiver;

    // Elastic spawn pop-in scale + brief transform pop.
    let spawnScale = 1;
    if (u.spawnTimer > 0) {
      const p = 1 - u.spawnTimer / u.spawnDuration;
      spawnScale = p < 0.7 ? (p / 0.7) * 1.18 : 1.18 - ((p - 0.7) / 0.3) * 0.18;
    }
    const transformPop = u.transformTimer > 0 ? 1 + Math.sin((u.transformTimer / 0.55) * Math.PI) * 0.28 : 1;

    // 3-beat attack curve: wind-up -> lunge/swing -> recover.
    let attackWind = 0; // -1 pullback .. +1 lunge
    let swingArc = 0;
    if (u.attackActive) {
      const p = u.attackProgress;
      if (p < 0.4) {
        const k = p / 0.4;
        attackWind = -Math.sin(k * Math.PI * 0.5);
        swingArc = -0.95 * k;
      } else if (p < 0.68) {
        const k = (p - 0.4) / 0.28;
        attackWind = -1 + k * 2.25;
        swingArc = -0.95 + k * 2.65;
      } else {
        const k = (p - 0.68) / 0.32;
        attackWind = 1.25 * (1 - k);
        swingArc = 1.7 * (1 - k);
      }
    }

    // Walk / idle / jump motion.
    const stride = u.isJumpingRiver ? 0.65 : isMoving ? Math.sin(u.walkPhase) : 0;
    const bob = u.isJumpingRiver
      ? 0
      : isMoving
        ? Math.abs(Math.sin(u.walkPhase)) * 0.11
        : Math.sin(elapsed * 3.2 + u.animPhase) * 0.04;
    const flyHover = u.isFlying ? 0.85 + Math.sin(elapsed * 5.2 + u.animPhase) * 0.16 : 0;
    const jumpLift = u.jumpHeight;
    const totalLift = flyHover + jumpLift;
    const squashX = isMoving
      ? 1 + Math.sin(u.walkPhase * 2) * 0.05
      : 1 + Math.sin(elapsed * 3.2 + u.animPhase) * 0.02;
    const squashY = 1 / squashX;
    const chargeLean = u.isCharging ? u.facingDir * 0.22 : 0;
    const tilt =
      (isMoving ? Math.sin(u.walkPhase) * 0.08 + u.facingDir * 0.06 : 0) +
      chargeLean +
      (u.hitTilt > 0 ? u.hitTiltDir * (u.hitTilt / 0.18) * 0.26 : 0) +
      attackWind * 0.14 * u.facingDir;

    const scale = u.radius * 1.85 * spawnScale * u.scaleMultiplier * transformPop;

    // Ground shadow (expands slightly during river hop / shrinks offset for flyers).
    ctx.save();
    const shadowScale = u.isJumpingRiver ? 1 + u.jumpHeight * 0.22 : 1;
    ctx.fillStyle = u.isFlying || u.isJumpingRiver ? 'rgba(15, 23, 42, 0.22)' : 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(
      u.x + 0.04,
      u.y + (u.isFlying ? 0.55 : u.radius * 0.5),
      u.radius * (u.isFlying ? 0.82 : 0.96) * shadowScale,
      u.radius * (u.isFlying ? 0.34 : 0.44) * shadowScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    // Eitan / Charge speed trail behind unit while charging.
    if (u.isCharging) {
      ctx.save();
      const bx = -Math.cos(u.facingAngle);
      const by = -Math.sin(u.facingAngle);
      const px = -by;
      const py = bx;
      ctx.strokeStyle = '#fde047';
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.82;
      for (const offset of [-0.35, 0, 0.35]) {
        const len = offset === 0 ? 1.15 : 0.78;
        const sx = u.x + px * offset;
        const sy = u.y - totalLift - bob + py * offset;
        ctx.lineWidth = offset === 0 ? 0.12 : 0.08;
        ctx.beginPath();
        ctx.moveTo(sx + bx * 0.3, sy + by * 0.3);
        ctx.lineTo(sx + bx * (0.3 + len), sy + by * (0.3 + len));
        ctx.stroke();
      }
      ctx.restore();
    }

    // Brief summon aura ring under Ziv Guy when spawning protestors.
    if (u.summonAnimTimer > 0) {
      const p = 1 - u.summonAnimTimer / 0.38;
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.lineWidth = 0.11;
      ctx.beginPath();
      ctx.ellipse(u.x, u.y + 0.12, u.radius * (1.1 + p * 1.4), u.radius * (0.55 + p * 0.7), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(u.x, u.y - totalLift - bob);

    if (u.puppetStyle === 'building') {
      this.drawTurretPuppet(ctx, u, teamColor, teamLight, accent, scale, spawnScale);
      ctx.restore();
      this.drawUnitHpBar(ctx, u, totalLift + 0.15);
      return;
    }

    // Apply lunge offset + knockback tilt + squash-stretch + facing flip.
    const lungeX = Math.cos(u.facingAngle) * Math.max(0, attackWind) * 0.28;
    const lungeY = Math.sin(u.facingAngle) * Math.max(0, attackWind) * 0.2;
    ctx.translate(lungeX, lungeY);
    ctx.rotate(tilt);
    ctx.scale(u.facingDir * squashX * scale, squashY * scale);

    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.085;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const hitWhite = u.hitFlash > 0;
    const bodyFill = hitWhite
      ? '#ffffff'
      : u.bodyColorOverride
        ? u.bodyColorOverride
        : u.puppetStyle === 'splasher'
          ? robeColor
          : teamColor;
    const bodyHighlight = hitWhite
      ? '#ffffff'
      : isApe
        ? '#b45309'
        : teamLight;

    // Wings for flyer (behind body).
    if (u.puppetStyle === 'flyer') {
      const flap = Math.sin(elapsed * 16 + u.animPhase) * 0.55;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * 0.26, -0.18);
        ctx.rotate(side * (0.35 + flap));
        ctx.fillStyle = hitWhite ? '#ffffff' : '#f472b6';
        ctx.beginPath();
        ctx.ellipse(side * 0.38, -0.05, 0.42, 0.22, side * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Legs (skip for flyer).
    if (!u.isFlying) {
      const legSpread = u.puppetStyle === 'tank' ? 0.22 : 0.16;
      const legW = u.puppetStyle === 'tank' ? (isApe ? 0.24 : 0.2) : 0.14;
      const legH = u.puppetStyle === 'swarm' ? 0.22 : 0.32;
      ctx.fillStyle = hitWhite ? '#ffffff' : isApe ? '#451a03' : '#334155';
      // Back leg
      ctx.save();
      ctx.translate(-legSpread, 0.18);
      ctx.rotate(-stride * 0.65);
      this.roundRect(ctx, -legW / 2, 0, legW, legH, 0.08);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // Front leg
      ctx.save();
      ctx.translate(legSpread, 0.18);
      ctx.rotate(stride * 0.65);
      this.roundRect(ctx, -legW / 2, 0, legW, legH, 0.08);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Torso silhouette per archetype.
    if (isApe) {
      // Bulkier feral Ape torso with hunched broad shoulders + fur chest accent.
      ctx.fillStyle = hitWhite ? '#ffffff' : bodyFill;
      this.roundRect(ctx, -0.56, -0.34, 1.12, 0.66, 0.28);
      ctx.fill();
      ctx.stroke();
      // Fur shoulder tufts
      ctx.fillStyle = hitWhite ? '#ffffff' : '#572808';
      ctx.beginPath();
      ctx.arc(-0.4, -0.22, 0.22, 0, Math.PI * 2);
      ctx.arc(0.4, -0.22, 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Amber chest fur patch
      ctx.fillStyle = hitWhite ? '#ffffff' : '#d97706';
      this.roundRect(ctx, -0.24, -0.14, 0.48, 0.34, 0.14);
      ctx.fill();
      // Team sash badge dot so ownership stays crystal clear.
      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.arc(0, 0.14, 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (u.puppetStyle === 'tank') {
      ctx.fillStyle = bodyFill;
      this.roundRect(ctx, -0.44, -0.28, 0.88, 0.58, 0.22);
      ctx.fill();
      ctx.stroke();
      // Cel highlight
      ctx.fillStyle = bodyHighlight;
      this.roundRect(ctx, -0.34, -0.22, 0.28, 0.42, 0.12);
      ctx.fill();
      // Heavy gauntlet/shield accent
      ctx.fillStyle = hitWhite ? '#ffffff' : accent;
      this.roundRect(ctx, 0.22, -0.26, 0.3, 0.58, 0.12);
      ctx.fill();
      ctx.stroke();
    } else if (u.puppetStyle === 'splasher') {
      // Robe bell shape
      ctx.fillStyle = bodyFill;
      ctx.beginPath();
      ctx.moveTo(-0.28, -0.26);
      ctx.lineTo(0.28, -0.26);
      ctx.lineTo(0.42, 0.34);
      ctx.lineTo(-0.42, 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Trim
      ctx.fillStyle = accent;
      ctx.fillRect(-0.36, 0.2, 0.72, 0.1);
    } else if (u.puppetStyle === 'swarm') {
      ctx.fillStyle = bodyFill;
      this.roundRect(ctx, -0.24, -0.14, 0.48, 0.36, 0.14);
      ctx.fill();
      ctx.stroke();
    } else {
      // fighter, ranged, flyer
      ctx.fillStyle = bodyFill;
      this.roundRect(ctx, -0.3, -0.24, 0.6, 0.48, 0.18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = bodyHighlight;
      this.roundRect(ctx, -0.22, -0.18, 0.18, 0.32, 0.08);
      ctx.fill();
    }

    // Back arm.
    ctx.save();
    ctx.translate(isApe ? -0.44 : -0.28, -0.08);
    ctx.rotate(stride * 0.55);
    ctx.fillStyle = hitWhite ? '#ffffff' : bodyHighlight;
    this.roundRect(ctx, -0.09, -0.06, isApe ? 0.24 : 0.18, isApe ? 0.42 : 0.3, 0.09);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Head portrait (custom PNG cropped inside rounded head, or procedural ape / stylized face fallback).
    const headR = u.puppetStyle === 'swarm' ? 0.38 : u.puppetStyle === 'tank' ? (isApe ? 0.36 : 0.32) : 0.34;
    const headY = u.puppetStyle === 'tank' ? -0.54 : -0.48;
    ctx.save();
    ctx.translate(0, headY);
    ctx.beginPath();
    ctx.arc(0, 0, headR, 0, Math.PI * 2);
    ctx.fillStyle = hitWhite ? '#ffffff' : isApe ? '#78350f' : '#fde68a';
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (headImg && !hitWhite) {
      // Unflip head image so faces/initials aren't mirrored!
      ctx.scale(u.facingDir, 1);
      ctx.drawImage(headImg, -headR, -headR, headR * 2, headR * 2);
    } else if (!hitWhite && isApe) {
      // Procedural cartoony feral Ape head fallback.
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-headR, -headR, headR * 2, headR * 0.9);
      // Lighter snout muzzle
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.ellipse(0, headR * 0.36, headR * 0.72, headR * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      // Glowing angry eyes
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(-headR * 0.28, -headR * 0.06, 0.075, 0, Math.PI * 2);
      ctx.arc(headR * 0.28, -headR * 0.06, 0.075, 0, Math.PI * 2);
      ctx.fill();
      // Feral open mouth with fangs
      ctx.fillStyle = '#1e293b';
      this.roundRect(ctx, -headR * 0.4, headR * 0.16, headR * 0.8, headR * 0.34, 0.08);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-headR * 0.28, headR * 0.17, 0.07, 0.12);
      ctx.fillRect(headR * 0.21, headR * 0.17, 0.07, 0.12);
    } else if (!hitWhite) {
      // Stylized cartoony face fallback.
      ctx.fillStyle = card?.color ?? '#fbbf24';
      ctx.fillRect(-headR, -headR, headR * 2, headR * 0.78);
      // Eyes
      ctx.fillStyle = OUTLINE;
      ctx.beginPath();
      ctx.arc(headR * 0.24, 0.02, 0.055, 0, Math.PI * 2);
      ctx.arc(-headR * 0.12, 0.02, 0.055, 0, Math.PI * 2);
      ctx.fill();
      // Determined brow / smile
      ctx.beginPath();
      ctx.arc(headR * 0.06, 0.12, 0.09, 0.1, Math.PI - 0.1);
      ctx.stroke();
    }
    ctx.restore();
    // Crisp dark outline around head.
    ctx.lineWidth = 0.09;
    ctx.strokeStyle = isApe && !hitWhite ? '#fbbf24' : OUTLINE;
    ctx.beginPath();
    ctx.arc(0, 0, headR, 0, Math.PI * 2);
    ctx.stroke();
    // Team headband / cap badge dot.
    if (!hitWhite) {
      ctx.fillStyle = teamColor;
      ctx.strokeStyle = OUTLINE;
      ctx.beginPath();
      ctx.arc(-headR * 0.62, -headR * 0.56, 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Front arm + weapon/tool per weaponStyle (falls back to puppetStyle).
    const weapon = u.weaponStyle ?? (
      u.puppetStyle === 'fighter'
        ? 'sword'
        : u.puppetStyle === 'ranged'
          ? 'rifle'
          : u.puppetStyle === 'splasher'
            ? 'staff'
            : u.puppetStyle === 'swarm'
              ? 'sword'
              : 'fist'
    );

    ctx.save();
    ctx.translate(isApe ? 0.44 : 0.28, -0.06);
    const kick = u.recoil * 0.18;
    if (weapon === 'lance') {
      // Eitan's striped royal lance — angled straight forward when charging!
      const lanceRot = u.isCharging ? 1.38 : -0.25 + stride * -0.25 + swingArc;
      ctx.rotate(lanceRot);
      // Hand
      ctx.fillStyle = bodyHighlight;
      this.roundRect(ctx, -0.08, -0.08, 0.2, 0.22, 0.08);
      ctx.fill();
      ctx.stroke();
      // Cone guard
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(0.06, -0.04);
      ctx.lineTo(-0.08, -0.14);
      ctx.lineTo(0.24, -0.14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Striped shaft
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.moveTo(-0.03, -0.12);
      ctx.lineTo(0.19, -0.12);
      ctx.lineTo(0.08, -0.98);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Gold tip gleam
      ctx.fillStyle = u.isCharging ? '#fef08a' : '#facc15';
      ctx.beginPath();
      ctx.moveTo(0.03, -0.68);
      ctx.lineTo(0.13, -0.68);
      ctx.lineTo(0.08, -1.06);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (weapon === 'hammer') {
      // Mantsour's chunky war hammer.
      ctx.rotate(-0.35 + stride * -0.45 + swingArc);
      ctx.fillStyle = '#78350f';
      this.roundRect(ctx, 0.02, -0.52, 0.11, 0.62, 0.04);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      this.roundRect(ctx, -0.14, -0.66, 0.44, 0.26, 0.07);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-0.04, -0.65, 0.08, 0.24);
      ctx.fillRect(0.12, -0.65, 0.08, 0.24);
    } else if (weapon === 'rifle') {
      // Yoni's cartoony M-16 rifle with dark silhouette + carry handle + muzzle flash.
      ctx.rotate(swingArc * 0.1 - u.recoil * 0.18);
      ctx.translate(-kick, 0);
      // Stock
      ctx.fillStyle = '#1f2937';
      this.roundRect(ctx, -0.22, -0.06, 0.24, 0.14, 0.04);
      ctx.fill();
      ctx.stroke();
      // Receiver + handguard
      ctx.fillStyle = '#111827';
      this.roundRect(ctx, -0.02, -0.11, 0.42, 0.18, 0.05);
      ctx.fill();
      ctx.stroke();
      // Carry handle
      ctx.fillStyle = '#374151';
      this.roundRect(ctx, 0.04, -0.2, 0.22, 0.09, 0.03);
      ctx.fill();
      ctx.stroke();
      // Curved magazine
      ctx.fillStyle = '#334155';
      this.roundRect(ctx, 0.14, 0.05, 0.09, 0.22, 0.03);
      ctx.fill();
      ctx.stroke();
      // Barrel
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0.38, -0.06, 0.3, 0.07);
      // Snappy muzzle flash on fire!
      if (u.recoil > 0.42) {
        const flashR = 0.22 + (u.recoil - 0.42) * 0.3;
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(0.68, -0.025);
        ctx.lineTo(0.68 + flashR, -0.16);
        ctx.lineTo(0.68 + flashR * 0.55, -0.025);
        ctx.lineTo(0.68 + flashR * 1.15, 0.0);
        ctx.lineTo(0.68 + flashR * 0.55, 0.04);
        ctx.lineTo(0.68 + flashR, 0.16);
        ctx.closePath();
        ctx.fill();
      }
    } else if (weapon === 'staff') {
      // Ziv Guy's megaphone-orb staff.
      ctx.rotate(-0.2 + swingArc * 0.45);
      ctx.fillStyle = '#78350f';
      this.roundRect(ctx, 0.02, -0.56, 0.12, 0.76, 0.05);
      ctx.fill();
      ctx.stroke();
      // Mini megaphone cone on staff
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(0.08, -0.44);
      ctx.lineTo(0.34, -0.58);
      ctx.lineTo(0.34, -0.32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Glowing cyan orb
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0.08, -0.62, 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (weapon === 'sign') {
      // Mini Kaplan protestor carrying a tiny cartoony protest sign!
      ctx.rotate(-0.18 + swingArc * 0.7 - stride * 0.45);
      ctx.fillStyle = '#78350f';
      this.roundRect(ctx, 0.05, -0.52, 0.08, 0.62, 0.03);
      ctx.fill();
      ctx.stroke();
      // Placard banner
      ctx.fillStyle = '#f8fafc';
      this.roundRect(ctx, -0.22, -0.84, 0.62, 0.36, 0.05);
      ctx.fill();
      ctx.stroke();
      // Simple blue protest stripes on the sign
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-0.14, -0.76, 0.46, 0.06);
      ctx.fillRect(-0.14, -0.6, 0.3, 0.06);
    } else if (weapon === 'sword') {
      ctx.rotate(u.puppetStyle === 'swarm' ? swingArc * 0.85 - stride * 0.6 : -0.4 + stride * -0.45 + swingArc);
      ctx.fillStyle = '#e2e8f0';
      this.roundRect(ctx, 0.04, -0.38, 0.13, 0.42, 0.05);
      ctx.fill();
      ctx.stroke();
      if (u.puppetStyle !== 'swarm') {
        ctx.fillStyle = accent;
        this.roundRect(ctx, -0.02, -0.06, 0.26, 0.1, 0.04);
        ctx.fill();
        ctx.stroke();
      }
    } else if (u.puppetStyle === 'flyer') {
      ctx.translate(-kick, 0);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0.28, 0.02, 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Heavy fist (Peleg / Shaked / Ape)
      ctx.rotate(swingArc * 0.65 - stride * 0.35);
      ctx.fillStyle = hitWhite ? '#ffffff' : isApe ? '#572808' : bodyHighlight;
      ctx.beginPath();
      ctx.arc(0.18, 0.12, isApe ? 0.26 : 0.19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();

    this.drawUnitHpBar(ctx, u, totalLift + 0.05);
  }

  private drawTurretPuppet(
    ctx: CanvasRenderingContext2D,
    u: Unit,
    teamColor: string,
    teamLight: string,
    accent: string,
    scale: number,
    spawnScale: number
  ): void {
    const hitWhite = u.hitFlash > 0;
    ctx.scale(spawnScale, spawnScale);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.11;

    // Pedestal base
    ctx.fillStyle = hitWhite ? '#ffffff' : '#475569';
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner ring
    ctx.fillStyle = hitWhite ? '#ffffff' : teamColor;
    ctx.beginPath();
    ctx.arc(0, -0.05, scale * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotating cannon barrel
    ctx.save();
    ctx.translate(0, -0.1);
    ctx.rotate(u.facingAngle);
    const kick = u.recoil * 0.25;
    ctx.fillStyle = hitWhite ? '#ffffff' : '#1e293b';
    this.roundRect(ctx, -0.1 - kick, -0.22, scale * 0.72, 0.44, 0.12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = accent;
    this.roundRect(ctx, scale * 0.44 - kick, -0.24, 0.16, 0.48, 0.06);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Top cap
    ctx.fillStyle = hitWhite ? '#ffffff' : teamLight;
    ctx.beginPath();
    ctx.arc(0, -0.12, scale * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawUnitHpBar(ctx: CanvasRenderingContext2D, u: Unit, extraY: number): void {
    if (u.hp >= u.maxHp && !u.isBuilding) return;
    const barW = Math.max(1.0, u.radius * 2.15);
    const barY = u.y - u.radius - extraY - (u.isBuilding ? 0.52 : 0.78);
    this.drawHpBar(
      ctx,
      u.x,
      barY,
      barW,
      0.22,
      u.hp / u.maxHp,
      u.team === 'player' ? '#3b82f6' : '#ef4444'
    );
  }

  private drawHpBar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    h: number,
    ratio: number,
    fillColor: string,
    label?: string
  ): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    ctx.save();
    ctx.fillStyle = '#0f172a';
    this.roundRect(ctx, cx - w / 2 - 0.05, cy - h / 2 - 0.05, w + 0.1, h + 0.1, 0.1);
    ctx.fill();

    ctx.fillStyle = '#334155';
    this.roundRect(ctx, cx - w / 2, cy - h / 2, w, h, 0.07);
    ctx.fill();

    if (clamped > 0) {
      ctx.fillStyle = fillColor;
      this.roundRect(ctx, cx - w / 2, cy - h / 2, w * clamped, h, 0.07);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(cx - w / 2 + 0.04, cy - h / 2 + 0.03, Math.max(0, w * clamped - 0.08), h * 0.35);
    }

    if (label) {
      ctx.font = '800 0.42px "Fredoka", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.09;
      ctx.strokeText(label, cx, cy - h * 0.92);
      ctx.fillText(label, cx, cy - h * 0.92);
    }

    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, p: Projectile): void {
    const arcLift = Math.sin(p.progress * Math.PI) * p.arcHeight;
    if (p.style === 'tracer') {
      const ang = Math.atan2(p.targetY - p.startY, p.targetX - p.startX);
      ctx.save();
      ctx.translate(p.x, p.y - arcLift);
      ctx.rotate(ang);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 0.14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.55, 0);
      ctx.lineTo(0.22, 0);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(-0.18, 0);
      ctx.lineTo(0.22, 0);
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.save();
    // Tiny ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 0.12, p.radius * 0.85, p.radius * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Projectile orb/bolt
    ctx.translate(p.x, p.y - arcLift);
    ctx.fillStyle = p.color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = p.accentColor;
    ctx.beginPath();
    ctx.arc(-p.radius * 0.25, -p.radius * 0.25, p.radius * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSpellTelegraph(ctx: CanvasRenderingContext2D, s: SpellEffect): void {
    if (s.impacted) return;
    const p = Math.min(1, s.elapsed / s.delay);
    ctx.save();
    ctx.translate(s.x, s.y);

    // Outer AoE ring
    ctx.fillStyle =
      s.style === 'foam_ball'
        ? 'rgba(250, 204, 21, 0.18)'
        : s.team === 'player'
          ? 'rgba(249, 115, 22, 0.22)'
          : 'rgba(239, 68, 68, 0.24)';
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.arc(0, 0, s.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Shrinking ground shadow telegraph inside the AoE for foam_ball / meteor.
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    const shadowR = Math.max(0.32, s.radius * 0.8 * (1 - p * 0.65));
    ctx.beginPath();
    ctx.ellipse(0, 0.12, shadowR, shadowR * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shrinking inner telegraph ring.
    ctx.strokeStyle = s.accentColor;
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.22, s.radius * (1 - p)), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawFallingSpell(ctx: CanvasRenderingContext2D, s: SpellEffect): void {
    if (s.impacted) return;
    const p = Math.min(1, s.elapsed / s.delay);
    const startY = s.y - 11.5;
    const startX = s.x + (s.team === 'player' ? -2.2 : 2.2);
    const easeP = p * p;
    const mx = startX + (s.x - startX) * p;
    const my = startY + (s.y - startY) * easeP;

    ctx.save();
    if (s.style === 'foam_ball') {
      // Fiery smoke trail behind giant falling foam ball.
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 1.05;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + (s.team === 'player' ? -0.8 : 0.8), my - 2.6);
      ctx.stroke();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 0.58;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + (s.team === 'player' ? -0.45 : 0.45), my - 1.6);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Oversized textured yellow foam ball!
      const ballR = 0.92 + p * 0.25;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.14;
      ctx.beginPath();
      ctx.arc(mx, my, ballR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Gloss highlight & subtle foam dimples
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(mx - ballR * 0.3, my - ballR * 0.28, ballR * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ca8a04';
      ctx.beginPath();
      ctx.arc(mx + ballR * 0.28, my + ballR * 0.16, ballR * 0.11, 0, Math.PI * 2);
      ctx.arc(mx - ballR * 0.14, my + ballR * 0.36, ballR * 0.09, 0, Math.PI * 2);
      ctx.arc(mx + ballR * 0.32, my - ballR * 0.26, ballR * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Standard meteor tail & core
    ctx.strokeStyle = s.accentColor;
    ctx.lineWidth = 0.65;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + (s.team === 'player' ? -0.9 : 0.9), my - 2.2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = s.color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.arc(mx, my, 0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(mx - 0.16, my - 0.16, 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawBurst(ctx: CanvasRenderingContext2D, b: VisualBurst): void {
    const p = 1 - b.life / b.maxLife;
    const alpha = Math.max(0, 1 - p);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.globalAlpha = alpha;

    if (b.kind === 'slash') {
      ctx.rotate(b.angle ?? 0);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 0.24 * (1 - p * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-0.35, 0, b.radius * 0.65, -0.95, 0.95);
      ctx.stroke();
    } else if (b.kind === 'ring') {
      ctx.strokeStyle = b.accentColor ?? b.color;
      ctx.lineWidth = 0.18 * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * (0.35 + p * 0.75), 0, Math.PI * 2);
      ctx.stroke();
    } else if (b.kind === 'bounce_ring') {
      // Expanding double bounce ring for Fuel foam ball impact.
      const bounce = p < 0.45 ? (p / 0.45) * 1.12 : 1.12 - ((p - 0.45) / 0.55) * 0.12;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 0.28 * (1 - p * 0.55);
      ctx.beginPath();
      ctx.ellipse(0, 0, b.radius * bounce, b.radius * bounce * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = b.accentColor ?? '#ffffff';
      ctx.lineWidth = 0.14 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.ellipse(0, 0, b.radius * (0.4 + p * 0.6), b.radius * (0.4 + p * 0.6) * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (b.kind === 'shockwave') {
      // Comic radial shockwave burst for Shaked -> Ape transform!
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 0.3 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * (0.28 + p * 0.85), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = b.accentColor ?? '#78350f';
      ctx.lineWidth = 0.14 * (1 - p * 0.4);
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * b.radius * (0.3 + p * 0.35), Math.sin(a) * b.radius * (0.3 + p * 0.35));
        ctx.lineTo(Math.cos(a) * b.radius * (0.55 + p * 0.6), Math.sin(a) * b.radius * (0.55 + p * 0.6));
        ctx.stroke();
      }
    } else if (b.kind === 'dust' || b.kind === 'puff') {
      const count = b.kind === 'puff' ? 6 : 4;
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count;
        const d = b.radius * p * 0.7;
        ctx.fillStyle = i % 2 === 0 ? b.color : (b.accentColor ?? b.color);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d * 0.7, b.radius * 0.28 * (1 - p * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (b.kind === 'boom') {
      ctx.fillStyle = b.color;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * (0.4 + p * 0.65), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = b.accentColor ?? '#fef08a';
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * (0.22 + p * 0.3), 0, Math.PI * 2);
      ctx.fill();
    } else if (b.kind === 'spark') {
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * (1 - p * 0.4), 0, Math.PI * 2);
      ctx.fill();
    } else if (b.kind === 'confetti') {
      const colors = ['#facc15', '#3b82f6', '#ef4444', '#22c55e', '#f472b6'];
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 * i) / 12 + p * 0.4;
        const d = b.radius * p * 1.15;
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(Math.cos(a) * d, Math.sin(a) * d - p * 0.4, 0.2, 0.14);
      }
    }

    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
