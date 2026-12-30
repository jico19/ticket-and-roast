# SCOPE 04 — Structured Documentation, KB & EOD Loop

> **Status:** `Completed` | **Acceptance Gate:** `Approved`
> **Depends On:** Scope 03 Approved

---

## 1. Goal

Complete the authentic IT support loop: require **structured, predefined-option documentation** after every fix to officially close a ticket, unlock helpful **Knowledge Base (KB)** entries from accurate docs, and wrap each workday with a cozy *Stardew Valley*-style **End-of-Day Summary** that rotates into the next day.

---

## 2. In-Scope

- **Required Ticket Documentation Modal (`src/ui/docModal.ts`):**
  - Triggered from the Side Helpdesk Panel (or at the IT Desk) on any ticket in **`Fixed — Needs Docs`** state.
  - **100% Predefined Selectable Options (strictly ZERO free-text inputs):**
    1. **Root Cause** — choose 1 of 4 predefined option cards/chips.
    2. **Action Taken** — choose 1 of 4 predefined option cards/chips.
    3. **Verification / Outcome** — choose 1 predefined chip.
  - Submit button validates selections against the ticket's true root cause & fix, gives cozy instant feedback (e.g., `Perfect Doc! +25 Rep` or gentle correction hint), and transitions ticket to **`Closed`**.
- **IT Knowledge Base (KB) Tab:**
  - Accessible in the Side Helpdesk Panel (or at IT Desk).
  - Accurately documented issues unlock a KB article card showing symptom -> root cause -> recommended fix.
  - When a repeat issue type appears on later days, a subtle `KB Match` badge gives a quick diagnostic hint.
- **End-of-Day Summary & Day Rotation (`src/ui/eodModal.ts`):**
  - Triggers automatically at `05:00 PM` OR early when all daily tickets are `Closed` and the player clicks **End Shift**.
  - Displays: Day Completed, Tickets Closed (`X / Y`), Triage Accuracy (`%`), Documentation Quality (`%`), Office Mood, and Reputation/Budget earned.
  - Clicking **Start Day N+1** resets the clock to `09:00 AM`, clears previous shift clutter, and rotates in a fresh random batch of **3–4 tickets**.

---

## 3. Out-of-Scope (Deferred)

- Sound effects, ambient animations, and localStorage persistence (**Scope 05**).
- Buying IT upgrades/furniture with earned budget (V2 backlog).

---

## 4. Deliverables

- `src/data/docOptions.ts`
- `src/ui/docModal.ts`
- `src/ui/eodModal.ts`
- Knowledge Base view inside `src/ui/helpdeskPanel.ts`
- Scoring & day rollover logic in `src/simulation/ticketManager.ts` & `src/simulation/dayCycle.ts`

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [x] `npm run build` passes with 0 TypeScript or Vite errors.

### Manual Browser Playtest
- [x] A repaired ticket stays in **`Fixed — Needs Docs`** and cannot count as Closed until documented.
- [x] Documentation modal contains **only predefined selectable options** (no `<input type="text">` or `<textarea>`).
- [x] Submitting accurate options awards full Documentation Quality score and adds the entry to the **Knowledge Base** tab.
- [x] Submitting inaccurate options still closes the ticket gracefully (cozy, non-blocking) while clearly showing which option was accurate.
- [x] Completing all tickets (or reaching `05:00 PM`) opens the End-of-Day Report Card with accurate stats.
- [x] Clicking **Start Next Day** advances to Day 2 with a fresh set of 3–4 randomized tickets and preserves Knowledge Base & total Reputation.

### Sign-Off
- [x] User approves Scope 04 Acceptance Stage -> Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
