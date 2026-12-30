# SCOPE 02 — Side Helpdesk HUD, Day Cycle & Triage

> **Status:** `Completed` | **Acceptance Gate:** `Approved`
> **Depends On:** Scope 01 Approved

---

## 1. Goal

Bring the IT Helpdesk to life: a cozy daily shift clock (`09:00 AM–05:00 PM`) that spawns **3–4 random tickets per day** into the **Side Helpdesk Panel**, letting the player answer incoming calls, categorize & prioritize tickets with predefined options, and choose which ticket to tackle first.

---

## 2. In-Scope

- Central `gameStore` + `dayCycle` simulation:
  - Day counter (`Day 1`, `Day 2`...) and shift clock (`09:00 AM` to `05:00 PM`).
  - Spawns **3–4 random tickets** per workday from a varied template pool (`Hardware`, `Software`, `Network`, `Printer`), staggered over time.
- **Side Helpdesk Panel** (`src/ui/helpdeskPanel.ts`):
  - Incoming ticket alert banner/badge (`New Call!` indicator).
  - Queue list showing Ticket ID, Requester, Complaint summary, Status (`New`, `Triaged`, `In Progress`), and subtle SLA/Patience bar.
  - **Predefined Triage Controls** (clickable chips — **zero free-text**):
    - Category: `Hardware` | `Software` | `Network` | `Printer`
    - Priority: `Low` | `Medium` | `Urgent`
  - Player can **Pin / Focus** any ticket as active (player controls work order).
- **World Integration:**
  - Floating pixel alert icon (`!` / `?`) over the coworker desk, printer, or router linked to active/open tickets.
  - Clicking/focusing a ticket highlights its target station in the office.
- **Stardew Valley-Style NPC Dialogue Box (`src/ui/dialogueBox.ts`):**
  - Triggered when pressing `E` at a coworker's desk (Mara, Ken, Toby, Ms. Reyes).
  - Docked bottom pixel dialogue box with procedural coworker portrait (`SpriteAtlas`), nameplate + role, typewriter text (`E` / `Space` / Click to advance, `Esc` to close; pauses movement while open), and **predefined clickable reply choices** (zero free-text).
  - Shows casual in-character banter when no ticket is open, or the coworker's in-character ticket complaint + quick actions (e.g., acknowledge / inspect stub ready for Scope 03) when a ticket is active. Non-NPC stations (`IT Desk`, `Printer Corner`, `Network Rack`) keep compact inspection feedback.
- Top HUD bar showing Day, Shift Clock, Open Ticket count, and Pause toggle.

---

## 3. Out-of-Scope (Deferred)

- Actual interactive repair puzzles (pressing `E` on a ticketed station in Scope 02 shows ticket details / "Ready for Repair" stub) (**Scope 03**).
- Required Documentation modal & End-of-Day report screen (**Scope 04**).
- Audio chimes & save/load (**Scope 05**).

---

## 4. Deliverables

- `src/types/ticket.ts`, `src/types/state.ts`
- `src/data/ticketTemplates.ts` (at least 12 distinct templates across the 4 categories)
- `src/simulation/gameStore.ts`, `src/simulation/dayCycle.ts`, `src/simulation/ticketManager.ts`
- `src/ui/helpdeskPanel.ts`, `src/ui/hud.ts`, `src/ui/dialogueBox.ts`
- Coworker portrait keys in `src/engine/sprites.ts`
- Office canvas alert icons over active ticket stations

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [x] `npm run build` passes with 0 TypeScript or Vite errors.

### Manual Browser Playtest
- [x] Starting Day 1 runs the `09:00 AM` clock and delivers 3–4 randomized tickets over the shift (reloading/restarting produces varied ticket order/selection).
- [x] Incoming ticket appears clearly in the Side Helpdesk Panel and places a visual marker over the matching office station.
- [x] Player can select **Category** and **Priority** purely via predefined clickable options (no text input fields exist).
- [x] Player can reorder/prioritize work by pinning or selecting which ticket to focus first.
- [x] Urgent tickets visibly drain their SLA/patience bar faster than Low-priority tickets.
- [x] Walking to a marked station and pressing `E` recognizes the matching active ticket cleanly (0 console errors).
- [x] Pressing `E` at a coworker desk opens the Stardew-style dialogue box with portrait, typewriter text, and predefined choices (no text inputs), pausing/resuming movement cleanly on close.

### Sign-Off
- [x] User approves Scope 02 Acceptance Stage -> Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
