# Technical Architecture (V1)

> Lean web architecture optimized for instant browser preview, crisp pixel art, and modular scope-by-scope delivery.

---

## 1. Tech Stack

- **Bundler / Dev Server:** Vite (instant HMR in `<1s`)
- **Language:** TypeScript (strict mode for clean state & data contracts)
- **Office World Renderer:** HTML5 2D Canvas (`imageSmoothingEnabled = false`, integer pixel scaling)
- **Side Helpdesk, Puzzles & Modals:** Lightweight HTML/CSS retro pixel UI overlays (clean DOM components, zero heavy UI frameworks required)
- **Audio (Scope 05):** Web Audio API (tiny synthesized retro chimes/clicks—no external audio dependencies needed)
- **Persistence (Scope 05):** Browser `localStorage` JSON snapshot (local-first & offline-safe)
- **Cloud Accounts & Sync (Scopes 07–08, Optional):** Supabase (`@supabase/supabase-js`) for Auth, `profiles`, `game_saves`, and `shift_history` with strict RLS and full Guest fallback

---

## 2. Directory Layout

```text
C:\Projects\Pixelated\
├── PROJECT.md                    # Main Source of Truth (<= 200 lines)
├── docs/
│   ├── GAME_DESIGN.md            # V1 game design spec
│   ├── ARCHITECTURE.md           # This file
│   ├── ACCEPTANCE_LOG.md         # Scope sign-off & playtest log
│   └── scopes/                   # SCOPE-01 through SCOPE-05
├── index.html                    # App entry shell (Canvas + UI mount)
├── package.json
├── tsconfig.json
├── .env.example                  # Supabase env template (Scope 07)
├── supabase/
│   └── schema.sql                # Profiles, saves, history & RLS (Scopes 07–08)
└── src/
    ├── main.ts                   # App bootstrap & game loop wiring
    ├── types/                    # Shared TypeScript interfaces
    │   ├── world.ts              # Tilemap, entities, interactables
    │   ├── ticket.ts             # Ticket, Triage, Documentation, KB
    │   └── state.ts              # Root GameState snapshot
    ├── data/                     # Static, data-driven content
    │   ├── officeMap.ts          # 1-room tile grid, furniture, collision
    │   ├── coworkers.ts          # NPC profiles, desk positions, barks
    │   ├── ticketTemplates.ts    # Pool of Hardware/Software/Network/Printer tickets
    │   └── docOptions.ts         # Predefined Root Cause / Action / Verification options
    ├── engine/                   # Canvas & world systems
    │   ├── renderer.ts           # Crisp pixel canvas renderer + camera/scale
    │   ├── sprites.ts            # Procedural pixel art generator + SpriteAtlas interface
    │   ├── input.ts              # Keyboard (WASD/Arrows/E) & pointer input
    │   └── world.ts              # Movement, AABB collision, proximity interaction
    ├── simulation/               # Pure game logic (testable, UI-agnostic)
    │   ├── gameStore.ts          # Central state container + pub/sub listener
    │   ├── dayCycle.ts           # Shift clock, ticket spawning, EOD transitions
    │   ├── ticketManager.ts      # Triage scoring, SLA decay, doc validation, KB
    │   └── saveLoad.ts           # localStorage save/restore (Scope 05)
    ├── puzzles/                  # Interactive fix overlays (Scope 03)
    │   ├── puzzleHost.ts         # Opens/closes active puzzle & reports completion
    │   ├── hardwarePuzzle.ts
    │   ├── softwarePuzzle.ts
    │   ├── networkPuzzle.ts
    │   └── printerPuzzle.ts
    ├── ui/                       # Retro pixel DOM overlays
    │   ├── styles.css            # Pixel palette, borders, crisp fonts
    │   ├── helpdeskPanel.ts      # Side ticket queue, call alerts, triage chips
    │   ├── dialogueBox.ts        # Stardew-style NPC portrait dialogue box (Scope 02)
    │   ├── docModal.ts           # Predefined 3-pick documentation modal (Scope 04)
    │   ├── eodModal.ts           # End-of-day summary screen (Scope 04)
    │   ├── tutorialOverlay.ts    # 4-step first-shift tutorial (Scope 06)
    │   ├── helpModal.ts          # Controls & Quick Guide modal (Scope 06)
    │   ├── settingsModal.ts      # Audio, dialogue speed & save settings (Scope 06)
    │   ├── accountModal.ts       # Auth, profile & career stats (Scopes 07–08)
    │   └── hud.ts                # Top bar (Day, Clock, Mood, Active Prompt)
    ├── services/                 # Optional external integrations (Scopes 07–08)
    │   ├── supabaseClient.ts     # Env-configured client + offline fallback
    │   ├── authService.ts        # Sign up/in/out & session restore
    │   └── cloudSave.ts          # Cloud save sync, migration & shift history
    └── audio/
        └── sfx.ts                # Cozy retro chimes & click SFX (Scope 05)
```

---

## 3. Key Architectural Boundaries

1. **Simulation vs. Rendering Split:**
   - `src/simulation/` holds all game state (`day`, `clockMinutes`, `tickets`, `knowledgeBase`, `scores`) with zero DOM/Canvas dependencies.
   - `src/engine/` renders the 1-room office from state at 60fps.
   - `src/ui/` subscribes to state changes and renders the side Helpdesk panel and modals only when state updates (no DOM thrashing every frame).
2. **Layout Split (Viewport):**
   - **Left (~68–72%):** Cozy pixel-art office Canvas + floating interaction prompt (`[E] Inspect Printer`).
   - **Right (~28–32%):** Persistent **Side Helpdesk Panel** showing incoming tickets, triage controls, active ticket details, and quick KB tab.
3. **Sprite-Swap Contract (`src/engine/sprites.ts`):**
   - Every sprite is addressed by string key (e.g., `player_idle`, `desk_pc`, `printer_jam`, `npc_mara`).
   - V1 generates crisp `16x16` / `16x24` procedural offscreen canvases for each key.
   - Later, dropping in PNG sprite sheets from **PixelLab**, **Retro Diffusion**, or **LimeZu** only requires registering image slices under the same keys—zero gameplay code changes.
4. **Local-First + Cloud-Optional Persistence:**
   - `src/simulation/` stays backend-agnostic and always writes snapshots to `localStorage` first.
   - `src/services/` isolates all Supabase calls so the game runs 100% offline in Guest Mode whenever env vars are absent or network drops.

---

## 4. Quality & Verification Baseline

Before every Scope Acceptance Stage:
- `npm run build` (includes TypeScript `tsc --noEmit` + Vite production bundle) must pass with **0 errors**.
- Zero console runtime errors during manual browser playtest.
