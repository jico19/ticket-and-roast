# SCOPE 06 — Player Onboarding, Quick Tutorial, Controls & Settings

> **Status:** `Not Started` | **Acceptance Gate:** `Pending`
> **Depends On:** Scope 05 Approved

---

## 1. Goal

Give new and returning players a welcoming start screen, an interactive non-intrusive first-shift tutorial, an always-accessible Controls & Help reference, and a persistent Settings panel (audio volumes, dialogue speed, display preferences) with zero backend lock-in.

---

## 2. In-Scope

- **Quick Interactive Tutorial (`src/ui/tutorialOverlay.ts`):**
  - Lightweight 4-step guided Day 1 walkthrough triggered only for first-time players (or when replayed):
    1. **Walk & Talk** — move to a coworker desk and press `E`.
    2. **Triage a Ticket** — pick a Category & Priority chip in the Side Helpdesk Panel.
    3. **Complete a Repair** — open and finish one tactile repair workbench.
    4. **Document & Close** — submit predefined 3-pick documentation to close the ticket.
  - Non-blocking corner/banner hint card; **Skip Tutorial** available at any time and **Replay Tutorial** inside Settings.
- **Controls & Quick Guide Modal (`src/ui/helpModal.ts`):**
  - Accessible via HUD `?` button or `H` key.
  - Displays keyboard/mouse controls (`WASD` / Arrows, `E`, `Esc`, `Space`, `1–3`), the 4-stage IT ticket lifecycle (`Incoming -> Triage -> Repair -> Document & Close`), and quick Knowledge Base tips.
- **Settings Modal (`src/ui/settingsModal.ts`):**
  - Music Volume slider / step chips & SFX Volume control + Master Mute toggle.
  - Dialogue Typewriter Speed (`Cozy` / `Fast` / `Instant`).
  - **Replay Tutorial** button.
  - **Reset Local Save** button with a cozy two-step confirmation dialog (no accidental wipes).
  - Saved in `localStorage` under a clean, versioned `PlayerSettings` JSON contract ready for Scope 08 cloud sync.
- **Polished Start / Title Overlay:**
  - Clean entry menu offering **Continue**, **New Game**, **Settings**, **How to Play**, and a ready **Account** button slot wired in Scope 07.

---

## 3. Out-of-Scope (Deferred)

- Supabase client setup, user authentication, and account profiles (**Scope 07**).
- Cloud save sync, guest-to-account migration, and career analytics (**Scope 08**).

---

## 4. Deliverables

- `src/ui/tutorialOverlay.ts`
- `src/ui/helpModal.ts`
- `src/ui/settingsModal.ts`
- `PlayerSettings` type & persistence contract in `src/simulation/saveLoad.ts`
- Title/Start overlay wiring & HUD `?` / Settings buttons

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [ ] `npm run build` passes with 0 TypeScript or Vite errors.

### Manual Browser Playtest
- [ ] Fresh New Game shows the 4-step interactive tutorial guiding the player through Walk/Talk, Triage, Repair, and Documentation without blocking movement or forcing lock-in.
- [ ] Clicking **Skip Tutorial** dismisses it cleanly and does not re-trigger on refresh; **Replay Tutorial** in Settings restarts it cleanly.
- [ ] HUD `?` button and `H` key open the Controls & Quick Guide modal cleanly and `Esc` returns to play without locking movement.
- [ ] Adjusting Music/SFX volume, Mute, and Dialogue Speed in Settings takes effect immediately and persists across page refreshes.
- [ ] **Reset Local Save** asks for confirmation before clearing progress.
- [ ] 0 console runtime errors throughout onboarding and settings changes.

### Sign-Off
- [ ] User approves Scope 06 Acceptance Stage -> Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
