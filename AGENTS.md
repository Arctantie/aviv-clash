# Aviv Royale — AGENTS.md

Mobile-only, portrait fullscreen 3D 1v1 lane battler in **TypeScript + Vite + Three.js** with a React UI shell.

## Repo Map
- `src/data/cards.ts` — Single source of truth for all card stats, archetypes, visuals, and art paths.
- `src/data/arenas.ts` — Config-driven arena & tower themes (ground, lanes, divider, bridges, props, optional tower/background overrides).
- `src/engine/types.ts` — Shared immutable/simulation types (`Team`, `Unit`, `Tower`, `Projectile`, `SpellEffect`, `CardDef`, `ArenaTheme`, `DeployEvent`).
- `src/engine/sim.ts` — Headless, deterministic `60 Hz` simulation (fixed timestep, seeded PRNG, targeting, bridge pathing, combat, elixir, win conditions).
- `src/engine/ai.ts` — Fair CPU opponent managing its own elixir pool, hand cycle, defense, and pushes.
- `src/engine/audio.ts` — Procedural Web Audio API SFX synthesizer with mute support.
- `src/engine/models3d.ts` — Articulated low-poly 3D character rigs for all 8 cards (+ Kaplan protestor token) and 3D Side/King towers with face texture mapping.
- `src/engine/renderer3d.ts` — Mobile-first Three.js 3D arena renderer (~55° camera, shadows, river, bridges, pooled 3D particles, Fuel foam ball spell, raycast placement preview).
- `src/ui/App.tsx` — Mobile fullscreen React UI shell (Title, safe-area HUD, 4-card hand + next preview, touch drag/tap raycast deployment, Victory/Rematch modal).
- `src/ui/CardFace.tsx` — Shared cartoony card component with art loading and vector/initials fallback.
- `public/cards/` — Custom card/head art PNGs named `<cardId>.png`.

## Key Conventions
- **Add a card:** Drop art at `public/cards/<id>.png` (optional; graceful fallback exists) and add one entry to `CARDS` in `src/data/cards.ts`.
- **Reskin map or towers:** Edit or add an `ArenaTheme` object in `src/data/arenas.ts`. Optional `backgroundUrl` and `towerSprites.{playerSideTower,enemySideTower,playerKingTower,enemyKingTower}` swap in custom artwork with zero layout changes.
- **Deterministic headless sim:** Never import DOM/Canvas/Audio inside `src/engine/sim.ts`. All spawns go through `applyDeployEvent(state, { tick, team, cardId, x, y })` so future P2P sync can exchange compact event packets.
- **Layout:** Portrait-first `9:16` logical arena (`18 x 32` world units) inside a centered framed column on desktop.
- **Verification:** Run `npm run build` after changes to confirm zero TypeScript or Vite errors.

## Deploy
- **Starter Tier (current, `dub-spring-33zd3` / `europe-west3`):** Build then run:
  `npm run build && CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy aviv-royale --project=dub-spring-33zd3 --source . --no-build --base-image=nodejs22 --run-upload --region=europe-west3 --allow-unauthenticated --port=8080 --command=node --args=server.js --max=1 --no-cpu-boost --labels=managed-by=antigravity --quiet`
- **Container / upgraded GCP:** `Dockerfile` (`node:20-alpine` -> `nginx:alpine` on port `8080` with `nginx.conf`) and `.dockerignore` are ready in the repo root.

