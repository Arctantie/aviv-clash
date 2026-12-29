import React, { useEffect, useRef, useState } from 'react';
import { ALL_CARDS, CARD_MAP } from '../data/cards';
import { DEFAULT_ARENA } from '../data/arenas';
import { updateCpuAi } from '../engine/ai';
import { soundEngine } from '../engine/audio';
import { ArenaRenderer3D, type PlacementPreview } from '../engine/renderer3d';
import {
  FIXED_DT,
  applyDeployEvent,
  createInitialState,
  getHudSnapshot,
  startMatch,
  stepSimulation,
} from '../engine/sim';
import type { GameState, HudSnapshot } from '../engine/types';
import { CardFace } from './CardFace';

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const App: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<GameState>(createInitialState(Date.now() & 0xfffffff, DEFAULT_ARENA));
  const rendererRef = useRef<ArenaRenderer3D | null>(null);
  const previewRef = useRef<PlacementPreview>({ cardId: null, x: 9, y: 20, active: false });
  const draggingCardRef = useRef<string | null>(null);
  const dragMovedRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const wasAlreadySelectedRef = useRef(false);

  const [hud, setHud] = useState<HudSnapshot>(() => getHudSnapshot(stateRef.current));
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  // Keep previewRef synced with tap-selected card.
  useEffect(() => {
    if (!draggingCardRef.current) {
      previewRef.current.cardId = selectedCard;
      if (!selectedCard) previewRef.current.active = false;
    }
  }, [selectedCard]);

  // Main fixed-timestep simulation + Three.js 3D render loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new ArenaRenderer3D(canvas, DEFAULT_ARENA, ALL_CARDS);
    rendererRef.current = renderer;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        renderer.resize(rect.width, rect.height);
      }
    };
    syncSize();

    const resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(canvas);
    window.addEventListener('resize', syncSize);

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let hudTimer = 0;

    const loop = (now: number) => {
      const rawDt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      accumulator += rawDt;

      const state = stateRef.current;
      while (accumulator >= FIXED_DT) {
        if (state.phase === 'playing') {
          updateCpuAi(state, FIXED_DT, DEFAULT_ARENA);
        }
        stepSimulation(state, FIXED_DT, DEFAULT_ARENA);
        accumulator -= FIXED_DT;
      }

      if (state.pendingAudioEvents.length > 0) {
        soundEngine.handleEvents(state.pendingAudioEvents);
        state.pendingAudioEvents.length = 0;
      }

      syncSize();
      renderer.render(state, DEFAULT_ARENA, previewRef.current, rawDt);

      hudTimer += rawDt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        setHud(getHudSnapshot(state));
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncSize);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  const clientToWorld = (
    clientX: number,
    clientY: number,
    fingerOffsetY = 0
  ): { x: number; y: number; inside: boolean } => {
    const renderer = rendererRef.current;
    if (!renderer) return { x: 9, y: 20, inside: false };
    return renderer.screenToWorld(clientX, clientY + fingerOffsetY);
  };

  // Global pointer tracking for drag-and-drop card deployment onto the 3D field.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingCardRef.current) return;
      const start = dragStartRef.current;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
        dragMovedRef.current = true;
      }
      const fingerOffset = e.pointerType === 'touch' ? -28 : 0;
      const pt = clientToWorld(e.clientX, e.clientY, fingerOffset);
      previewRef.current = {
        cardId: draggingCardRef.current,
        x: pt.x,
        y: pt.y,
        active: pt.inside,
      };
    };

    const onUp = (e: PointerEvent) => {
      const cardId = draggingCardRef.current;
      if (!cardId) return;
      const fingerOffset = e.pointerType === 'touch' ? -28 : 0;
      const pt = clientToWorld(e.clientX, e.clientY, fingerOffset);
      draggingCardRef.current = null;
      dragStartRef.current = null;

      if (dragMovedRef.current && pt.inside) {
        const deployed = applyDeployEvent(
          stateRef.current,
          { tick: stateRef.current.tick, team: 'player', cardId, x: pt.x, y: pt.y },
          DEFAULT_ARENA
        );
        if (deployed) {
          setSelectedCard(null);
          previewRef.current = { cardId: null, x: pt.x, y: pt.y, active: false };
          setHud(getHudSnapshot(stateRef.current));
        } else {
          previewRef.current.active = false;
          setSelectedCard(cardId);
        }
      } else if (!dragMovedRef.current) {
        // Pure tap on card: keep selected unless it was already selected before this tap.
        setSelectedCard(wasAlreadySelectedRef.current ? null : cardId);
        if (wasAlreadySelectedRef.current) {
          previewRef.current.active = false;
        }
      }
      dragMovedRef.current = false;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const handleStart = () => {
    soundEngine.unlock();
    stateRef.current = startMatch(stateRef.current, Date.now() & 0xfffffff, DEFAULT_ARENA);
    setSelectedCard(null);
    previewRef.current = { cardId: null, x: 9, y: 20, active: false };
    setHud(getHudSnapshot(stateRef.current));
  };

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  };

  const handleCardPointerDown = (cardId: string, e: React.PointerEvent<HTMLButtonElement>) => {
    if (hud.phase !== 'playing') return;
    soundEngine.unlock();
    const card = CARD_MAP[cardId];
    if (!card) return;
    wasAlreadySelectedRef.current = selectedCard === cardId;
    draggingCardRef.current = cardId;
    dragMovedRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    setSelectedCard(cardId);
    previewRef.current = { cardId, x: 9, y: 20, active: false };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!selectedCard || hud.phase !== 'playing' || draggingCardRef.current) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    previewRef.current = { cardId: selectedCard, x: pt.x, y: pt.y, active: pt.inside };
  };

  const handleCanvasPointerLeave = () => {
    if (!draggingCardRef.current) {
      previewRef.current.active = false;
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (hud.phase !== 'playing' || !selectedCard) return;
    soundEngine.unlock();
    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt.inside) return;
    const deployed = applyDeployEvent(
      stateRef.current,
      { tick: stateRef.current.tick, team: 'player', cardId: selectedCard, x: pt.x, y: pt.y },
      DEFAULT_ARENA
    );
    if (deployed) {
      setSelectedCard(null);
      previewRef.current = { cardId: null, x: pt.x, y: pt.y, active: false };
      setHud(getHudSnapshot(stateRef.current));
    }
  };

  const nextCard = CARD_MAP[hud.nextCardId];
  const elixirFloor = Math.floor(hud.elixir);
  const elixirPercent = (hud.elixir / hud.maxElixir) * 100;

  return (
    <div className="app-viewport">
      <div className="game-column">
        {/* Top HUD */}
        <header className="top-hud">
          <div className="crown-pill enemy" aria-label={`CPU crowns: ${hud.enemyCrowns}`}>
            <span className="crown-icon">👑</span>
            <span>{hud.enemyCrowns}</span>
          </div>

          <div className={`clock-badge ${hud.overtime ? 'overtime' : hud.doubleElixir ? 'double' : ''}`}>
            <span className="clock-label">
              {hud.overtime ? 'OVERTIME' : hud.doubleElixir ? '2× ELIXIR' : 'TIME'}
            </span>
            <span className="clock-time">{formatClock(hud.timeRemaining)}</span>
          </div>

          <div className="hud-right">
            <div className="crown-pill player" aria-label={`Player crowns: ${hud.playerCrowns}`}>
              <span className="crown-icon">👑</span>
              <span>{hud.playerCrowns}</span>
            </div>
            <button
              type="button"
              className="mute-btn"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? '🔇' : '🔊'}
            </button>
          </div>
        </header>

        {/* 9:16 Live Canvas Arena */}
        <div className="arena-wrap">
          <canvas
            ref={canvasRef}
            className="arena-canvas"
            onPointerMove={handleCanvasPointerMove}
            onPointerLeave={handleCanvasPointerLeave}
            onPointerDown={handleCanvasPointerDown}
          />

          {/* Title Screen Overlay */}
          {hud.phase === 'title' && (
            <div className="overlay-backdrop">
              <div className="modal-card title-card">
                <div className="title-badge">1v1 LANE BATTLER</div>
                <h1 className="game-title">
                  AVIV<span>ROYALE</span>
                </h1>
                <p className="title-sub">
                  Drop troops, cross the bridges, and smash the King Tower!
                </p>
                <button type="button" className="cta-button" onClick={handleStart}>
                  PLAY!
                </button>
              </div>
            </div>
          )}

          {/* Victory / Defeat / Draw Overlay */}
          {hud.phase === 'ended' && (
            <div className="overlay-backdrop">
              <div className={`modal-card result-card ${hud.result ?? ''}`}>
                <div className="result-emoji">
                  {hud.result === 'player_win' ? '🏆' : hud.result === 'enemy_win' ? '💥' : '🤝'}
                </div>
                <h2 className="result-title">
                  {hud.result === 'player_win'
                    ? 'VICTORY!'
                    : hud.result === 'enemy_win'
                      ? 'DEFEAT'
                      : 'DRAW!'}
                </h2>
                <div className="result-crowns">
                  <span className="rc-blue">YOU {hud.playerCrowns} 👑</span>
                  <span className="rc-sep">–</span>
                  <span className="rc-red">👑 {hud.enemyCrowns} CPU</span>
                </div>
                <button type="button" className="cta-button" onClick={handleStart}>
                  REMATCH
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Dock: Elixir + 4-Card Hand + Next Preview */}
        <footer className="bottom-dock">
          <div className="elixir-row">
            <div className="elixir-drop-count">
              <span className="drop-icon">💧</span>
              <strong>{elixirFloor}</strong>
            </div>
            <div className={`elixir-bar-track ${hud.doubleElixir ? 'glow' : ''}`}>
              <div className="elixir-bar-fill" style={{ width: `${elixirPercent}%` }} />
              <div className="elixir-segments">
                {Array.from({ length: 10 }).map((_, i) => (
                  <span key={i} className="elixir-tick" />
                ))}
              </div>
            </div>
            <span className="elixir-rate-tag">{hud.doubleElixir ? '2×' : '1×'}</span>
          </div>

          <div className="hand-row">
            <div className="hand-cards">
              {hud.hand.map((cardId, idx) => {
                const card = CARD_MAP[cardId];
                if (!card) return null;
                return (
                  <CardFace
                    key={`${idx}-${cardId}`}
                    card={card}
                    selected={selectedCard === cardId}
                    affordable={hud.elixir >= card.cost}
                    onPointerDown={(e) => handleCardPointerDown(cardId, e)}
                  />
                );
              })}
            </div>

            <div className="next-slot">
              <span className="next-label">NEXT</span>
              {nextCard && <CardFace card={nextCard} compact />}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};
export default App;
