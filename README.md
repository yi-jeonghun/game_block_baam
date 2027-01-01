# Block Baam!

**Place. Match. BAAM!** A mobile-first original block puzzle prototype.

## Run locally
Requires Node.js 20+.
```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```
The static build is written to `dist/`. Vite uses a relative base path, so the build can be hosted under a subdirectory (including GitHub Pages). No backend is needed.

## Gameplay
- Drag one of three pieces onto the 8×8 board. Alternatively, select a piece and tap its target position. During a valid drag, every row or column that would clear immediately is highlighted with a pulsing glow (static in reduced-motion mode).
- Clear full rows and columns; the next set is dealt when all three pieces have been placed.
- Visible item symbols may appear after a successful move, on an occupied cell. Clear the block within its displayed time limit (20 seconds initially, 10 seconds at high scores) to trigger the displayed item. Expiration removes only the item.
- Bomb clears a 5×5 area (radius in `src/difficulty.ts`), with a shockwave and colored block fragments, gravity animates blocks falling before clearing new lines, and lightning strikes the entire horizontal and vertical axes through the item with a cross-shaped electrical flash and colored block fragments. Unexpired items hit by effects can chain.
- KEEP grants one storage charge. Select a tray piece and tap KEEP above the board. The stored piece can be dragged from the top control or selected and placed like a normal piece; it stays until used. Only one piece can be stored at a time.
- ROTATE grants a charge. Select a piece, then tap ROTATE to preview 90° turns. The charge is consumed only when a rotated piece is successfully placed; changing selection or returning to the original orientation cancels the preview. Extra item charges are banked.
- The board starts empty. The run ends when no remaining or held piece fits, including available rotations or saving the last tray piece to deal a new hand. Best score is persisted locally where browser storage is available.

## Structure
- `src/engine.ts` — pure TypeScript rules; injected clock and random source for testing. Placement and scoring rules live in RULES.
- `src/difficulty.ts` — score thresholds, block pools, weighted hand generation, item timers and probabilities.
- `src/main.ts` — Phaser rendering, mobile touch input, HUD and visual effects.
- `src/style.css` — mobile portrait-first layout.
- `src/tiles.ts` — cached sprites in the original rounded-block style.
- `src/engine.test.ts` — unit tests for core mechanics.

Prototype tuning: score-based settings in `DIFFICULTY_TIERS` (0–999 through 5,000+). Item chance drops from 30% to 12% and lifetime from 20s to 10s. Block weights shift from 80/19/1 to 55/37/8 (easy/normal/hard). Every three-piece deal contains at least 2 easy pieces below 3,000, at least 1 easy piece thereafter, and at most 1 hard piece at every score. Base weights are applied before these constraints. Each item retains its original lifetime after spawning. Maximum 2 active items; BOMB/GRAVITY/LIGHTNING/KEEP/ROTATE weights remain 35/25/15/15/10. These are starting points, not validated balance. Engine effects resolve atomically, with snapshots replayed sequentially for visual effects. Sound effects are synthesized using Web Audio after a user gesture; the toolbar sound toggle is persisted locally. No monetization, online rankings, or final artwork yet.

## GitHub Pages demo deployment

1. In repository Settings → Pages, select **GitHub Actions** as the publishing source. A private repository requires a GitHub plan that supports Pages.
2. Merge the prototype pull request into `main`. Pushes to `main` automatically run tests and the production build, then publish only `dist/`. To retry or deploy after enabling Pages, choose **Deploy Block Baam to GitHub Pages → Run workflow** on the Actions tab (branch `main`).
3. After the deployment succeeds, play at https://yi-jeonghun.github.io/game_block_baam/ if no custom domain is set.

The demo is public even if the repository is private. For commercial production hosting, choose a service whose terms permit the intended business use.
