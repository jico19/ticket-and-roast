# SCOPE 01 — Foundation & Cozy 1-Room Office

> **Status:** `Completed` | **Acceptance Gate:** `Approved`
> **Depends On:** None

---

## 1. Goal

Stand up the runnable Vite + TypeScript web project and deliver a walkable, cozy, pixelated **1-room office** with crisp integer-scaled procedural pixel sprites, collision, seated coworkers, and interactable office stations.

---

## 2. In-Scope

- Initialize Vite + TypeScript strict project (`package.json`, `tsconfig.json`, `index.html`).
- Split-screen layout shell:
  - Left: Crisp pixel-art HTML5 2D Canvas (`imageSmoothingEnabled = false`).
  - Right: Styled placeholder Side Helpdesk Panel shell (empty/ready for Scope 02).
- Cozy 1-room office tilemap (`24 x 16` tiles, warm wood/carpet Stardew-inspired palette):
  - Player IT Desk (corner), 4 Coworker Desks (Mara, Ken, Toby, Ms. Reyes), Shared Printer Corner, Network/Router Corner, plants/rugs/windows.
- Procedural `16x16` / `16x24` pixel sprite generator behind a clean `SpriteAtlas` interface.
- Smooth top-down player movement (`WASD` / Arrow keys) with solid AABB collision against walls and furniture.
- Proximity detection + floating pixel prompt (`[E] Inspect <Station>`) showing a simple inspection toast/message for each station.

---

## 3. Out-of-Scope (Deferred)

- Ticket generation, triage, day clock, and side Helpdesk logic (**Scope 02**).
- Interactive repair mini-puzzles (**Scope 03**).
- Documentation forms & End-of-Day loop (**Scope 04**).
- Sound effects & localStorage save (**Scope 05**).

---

## 4. Deliverables

- `package.json`, `tsconfig.json`, `index.html`, `src/main.ts`
- `src/types/world.ts`
- `src/data/officeMap.ts`, `src/data/coworkers.ts`
- `src/engine/sprites.ts`, `src/engine/renderer.ts`, `src/engine/input.ts`, `src/engine/world.ts`
- `src/ui/styles.css`

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) passes with 0 errors.

### Manual Browser Playtest
- [x] App opens cleanly via `npm run dev` with 0 browser console errors.
- [x] Pixel art renders razor-sharp (no blurry anti-aliasing) with cozy warm colors.
- [x] Player moves smoothly in all 4 directions (`WASD` and Arrow keys) and stops cleanly at walls, desks, printer, and router rack (no clipping or getting stuck).
- [x] All 4 coworkers and key stations (IT Desk, 4 Desks, Printer Corner, Network Corner) are clearly recognizable.
- [x] Walking near any interactable displays an `[E] ...` prompt; pressing `E` triggers a clear feedback toast identifying that station.
- [x] Layout fits cleanly on standard desktop viewports without broken scrollbars.

### Sign-Off
- [x] User approves Scope 01 Acceptance Stage -> Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
