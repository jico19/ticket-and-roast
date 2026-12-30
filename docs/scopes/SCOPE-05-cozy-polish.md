# SCOPE 05 — Cozy Polish, Audio, Save & Sprite Swap Readiness

> **Status:** `Completed` | **Acceptance Gate:** `Approved`
> **Depends On:** Scope 04 Approved

---

## 1. Goal

Elevate the playable V1 game from "functional prototype" to a genuinely cozy, *Stardew Valley*-feeling side project with gentle retro audio feedback, lively office details, automatic save/load, and verified readiness for swapping in custom/AI pixel sprite sheets.

---

## 2. In-Scope

- **Cozy Web Audio SFX (`src/audio/sfx.ts`):**
  - Soft retro chimes/clicks via Web Audio API (incoming ticket ring, chip select, puzzle step click, puzzle solved jingle, ticket closed stamp, end-of-day chime) + a visible **Mute / Unmute** toggle in the HUD.
- **Stardew-Style Office Life & Juice:**
  - Simple 2-frame player walking animation (facing up/down/left/right).
  - Ambient office animations: blinking router LEDs, subtle coffee mug steam at IT Desk, printer blinking indicator when jammed.
  - Short coworker speech bubbles ("Thanks, IT!", "My screen is frozen again...", "Lifesaver!") when you approach or close their ticket.
  - Smooth Day transition fade ("Day 2 — Tuesday").
- **Auto-Save & Continue (`src/simulation/saveLoad.ts`):**
  - Automatically saves at the start of each new day to `localStorage` (Day number, Reputation, Knowledge Base, cumulative stats).
  - Simple Title/Start overlay with **Continue (Day X)** and **New Game** buttons.
- **Sprite-Swap Verification:**
  - Document exact sprite keys & pixel dimensions in a concise asset guide note inside `src/engine/sprites.ts` (or `docs/ASSETS.md`) so dropping in PNGs from PixelLab / Retro Diffusion / LimeZu works cleanly.

---

## 3. Out-of-Scope (V2 Backlog)

- Additional office floors / rooms (Server Room, Executive Floor).
- IT toolkit shop & office decoration upgrades.
- Special crisis event days (Ransomware outbreak, CEO presentation countdown).
- Optional 3D rotatable PC hardware view (Three.js).

---

## 4. Deliverables

- `src/audio/sfx.ts`
- `src/simulation/saveLoad.ts`
- Walking & ambient animations in `src/engine/sprites.ts` & `src/engine/renderer.ts`
- Coworker dialogue barks & Start/Continue overlay in `src/ui/`

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [x] `npm run build` passes with 0 TypeScript or Vite errors.

### Manual Browser Playtest
- [x] Cozy audio cues play cleanly on user interactions and Mute toggle silences all audio immediately.
- [x] Player animates smoothly while walking and faces the last movement direction when idle.
- [x] Ambient details (blinking router lights, coffee steam, coworker thank-you bubbles) feel lively without distracting from gameplay.
- [x] Completing Day 1, refreshing the browser, and clicking **Continue** resumes on Day 2 with Knowledge Base and Reputation intact.
- [x] **New Game** resets progress cleanly to Day 1.
- [x] Full 2-day playthrough runs with 0 console errors.

### Sign-Off
- [x] User approves Scope 05 Acceptance Stage -> V1 Complete! Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
