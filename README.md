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
- Drag one of three pieces onto the 8×8 board. Alternatively, select a piece and tap its target position.
- Clear full rows and columns; the next set is dealt when all three pieces have been placed.
- Visible item symbols may appear after a successful move, on an occupied cell. Clear the block within ten seconds to trigger the displayed item. Expiration removes only the item.
- Bomb clears a 3×3 area, gravity animates blocks falling before clearing new lines, and lightning clears a random axis. Unexpired items hit by effects can chain.
- KEEP grants one storage charge. Select a tray piece and tap the empty KEEP slot or drag the piece into it. The stored piece can be dragged or selected like a normal piece; it stays until used. Only one piece can be stored at a time.
- ROTATE grants a charge. Select a piece, then tap ROTATE to preview 90° turns. The charge is consumed only when a rotated piece is successfully placed; changing selection or returning to the original orientation cancels the preview. Extra item charges are banked.
- The board starts empty. The run ends when no remaining or held piece fits, including available rotations or saving the last tray piece to deal a new hand. Best score is persisted locally where browser storage is available.

## Structure
- `src/engine.ts` — pure TypeScript rules; injected clock and random source for testing. Initial tuning values live in RULES.
- `src/main.ts` — Phaser rendering, mobile touch input, HUD and visual effects.
- `src/style.css` — mobile portrait-first layout.
- `src/engine.test.ts` — unit tests for core mechanics.

Prototype tuning: 10% chance per successful move, max 2 active items, 10-second lifetime, BOMB/GRAVITY/LIGHTNING/KEEP/ROTATE weights 35/25/15/15/10. These are starting points, not validated balance. Engine effects resolve atomically, with snapshots replayed sequentially for visual effects. Sound effects are synthesized using Web Audio after a user gesture; the toolbar sound toggle is persisted locally. No monetization, online rankings, or final artwork yet.

## GitHub Pages demo deployment

1. In repository Settings → Pages, select **GitHub Actions** as the publishing source. A private repository requires a GitHub plan that supports Pages.
2. Merge the prototype pull request into `main`. Pushes to `main` automatically run tests and the production build, then publish only `dist/`. To retry or deploy after enabling Pages, choose **Deploy Block Baam to GitHub Pages → Run workflow** on the Actions tab (branch `main`).
3. After the deployment succeeds, play at https://yi-jeonghun.github.io/game_block_baam/ if no custom domain is set.

The demo is public even if the repository is private. For commercial production hosting, choose a service whose terms permit the intended business use.
