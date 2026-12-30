# SCOPE 03 — 4 Starter Fix Puzzles (HW / SW / Net / Printer)

> **Status:** `Completed` | **Acceptance Gate:** `Approved`
> **Depends On:** Scope 02 Approved

---

## 1. Goal

Implement the **4 V1 interactive IT repair puzzles** so walking up to a ticketed station and pressing `E` launches a tactile, cozy, bite-sized close-up fix aligned with the ticket's real underlying issue.

---

## 2. In-Scope

- **Puzzle Host Overlay (`src/puzzles/puzzleHost.ts`):**
  - Opens a centered retro pixel workbench modal when interacting (`E`) with a station that has an open ticket.
  - Gently pauses the shift clock while inside a puzzle (cozy Stardew pacing).
  - Allows backing out (`Esc` / Close) without losing progress; marks ticket status as **`Fixed — Needs Docs`** upon solving.
- **4 Starter V1 Puzzles (each with 2–3 scenario variants matching `ticketTemplates`):**
  1. **Hardware Puzzle (`hardwarePuzzle.ts`):** Close-up PC interior view -> open side panel -> perform fault-specific action (click/brush dust buildup, plug disconnected power/SATA cable, or remove faulty red-LED RAM stick & snap in spare from tray) -> click Power Test button to verify green boot.
  2. **Software Puzzle (`softwarePuzzle.ts`):** Retro mini-OS desktop window -> open the needed tool (`Task Manager`, `Driver Utility`, or `Service Control`) -> terminate runaway 99%-CPU process, install missing driver package, or restart stopped service -> confirm healthy status.
  3. **Network Puzzle (`networkPuzzle.ts`):** Router/switch close-up -> match color-coded Ethernet patch cable to the blinking target port, perform ordered power-cycle (`Unplug -> Wait -> Plug In`), or switch conflicting static IP to `DHCP` -> verify green link LEDs.
  4. **Printer Puzzle (`printerPuzzle.ts`):** Multifunction printer close-up -> lift hatch & pull jammed paper strip, swap empty toner cartridge for fresh cartridge, or cancel jammed/corrupt print job in queue -> print successful test page.
- Clear visual feedback inside each puzzle (fault clues that also teach the player what the real **Root Cause** and **Action Taken** were—directly setting up Scope 04 documentation!).

---

## 3. Out-of-Scope (Deferred)

- Ticket Documentation modal & Knowledge Base (**Scope 04**).
- End-of-Day summary & multi-day rollover (**Scope 04**).
- 3D WebGL PC view (V2+ optional enhancement).

---

## 4. Deliverables

- `src/puzzles/puzzleHost.ts`
- `src/puzzles/hardwarePuzzle.ts`
- `src/puzzles/softwarePuzzle.ts`
- `src/puzzles/networkPuzzle.ts`
- `src/puzzles/printerPuzzle.ts`
- Ticket state transition: `New / Triaged` -> `In Progress` -> `Fixed — Needs Docs`

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [x] `npm run build` passes with 0 TypeScript or Vite errors.

### Manual Browser Playtest
- [x] Walking to a station with a **Hardware** ticket opens the Hardware puzzle and completes cleanly.
- [x] Walking to a station with a **Software** ticket opens the Software mini-OS puzzle and completes cleanly.
- [x] Walking to a station with a **Network** ticket opens the Network puzzle and completes cleanly.
- [x] Walking to a station with a **Printer** ticket opens the Printer puzzle and completes cleanly.
- [x] Every puzzle clearly communicates what broke and what fixed it (so the player knows how to document it later).
- [x] Exiting a puzzle mid-way (`Esc` / Close) returns cleanly to the office without locking movement.
- [x] Completing any puzzle updates the ticket status to **`Fixed — Needs Docs`** and removes the broken alert icon on the station.

### Sign-Off
- [x] User approves Scope 03 Acceptance Stage -> Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
