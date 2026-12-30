# SCOPE 08 — Cloud Save Sync, Guest Migration & Career Tracking

> **Status:** `Deferred (V2)` | **Acceptance Gate:** `Deferred`
> **Depends On:** Scope 07 Approved

---

## 1. Goal

Persist player progress, Knowledge Base, settings, and daily shift history in Supabase so signed-in players can resume seamlessly across devices and track their IT support career stats — while remaining local-first and resilient offline.

---

## 2. In-Scope

- **Database Schema & RLS Extension (`supabase/schema.sql`):**
  - `game_saves` table: `user_id` (UUID PK FK -> `auth.users`), `save_version` (int), `day` (int), `reputation` (int), `budget` (int), `knowledge_base` (JSONB), `settings` (JSONB), `updated_at` (timestamptz).
  - `shift_history` table: `id` (UUID PK), `user_id` (UUID FK -> `auth.users`), `day_number`, `tickets_closed`, `total_tickets`, `triage_accuracy`, `doc_quality`, `office_mood`, `rep_earned`, `budget_earned`, `completed_at`.
  - Strict RLS policies (`auth.uid() = user_id`) on both tables.
- **Unified Local-First + Cloud Save Provider (`src/services/cloudSave.ts` + `src/simulation/saveLoad.ts`):**
  - Every save writes immediately to `localStorage` first (instant, offline-safe).
  - When signed in and online, automatically syncs to Supabase at:
    - End-of-Day completion (also logs a `shift_history` row).
    - Start of each new day.
    - Settings changes (debounced).
    - Manual **`Sync Now`** button in the Account modal.
  - Compact **Sync Status** pill in HUD / Account modal (`Guest (Local)` | `Synced` | `Syncing...` | `Offline`).
- **Guest-to-Account Migration Prompt:**
  - When a Guest with local progress signs in to an account that already has a cloud save, show a clear side-by-side choice (**Keep Cloud Save** vs. **Upload Local Save**, showing Day, Reputation, Budget, and KB count for each) — never silently overwrite progress!
  - If the account has no cloud save yet, cleanly offer/perform upload of local progress.
- **Career Stats & Shift History Tab (inside `src/ui/accountModal.ts`):**
  - Lifetime summary: Days Worked, Total Tickets Closed, Average Triage Accuracy %, Average Doc Quality %, KB Articles Unlocked (`X / 12`).
  - Scrollable recent Shift History log showing past completed days.

---

## 3. Out-of-Scope (V2 Backlog)

- Global public leaderboards or competitive rankings.
- Multiplayer co-op office rooms.
- External admin analytics dashboard.

---

## 4. Deliverables

- Extended `supabase/schema.sql` (`game_saves`, `shift_history`, RLS policies)
- `src/services/cloudSave.ts` + unified `src/simulation/saveLoad.ts`
- Guest-to-Cloud migration dialog & Career Stats tab in `src/ui/accountModal.ts`
- HUD / Account Sync Status pill wiring

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [ ] `npm run build` passes with 0 TypeScript or Vite errors.

### Manual Browser Playtest
- [ ] Completing Day 1 while signed in saves both locally and to Supabase (`game_saves` + `shift_history` row created).
- [ ] Signing into the same account in a fresh/incognito browser restores exact Day, Reputation, Budget, Knowledge Base, and Settings.
- [ ] Signing in as a Guest with existing local progress triggers the **Keep Cloud Save vs. Upload Local Save** prompt with accurate side-by-side stats (no silent overwrite).
- [ ] Turning offline / blocking network keeps the game playable locally and updates Sync Status to `Offline`; reconnecting syncs cleanly via `Sync Now` or next save point.
- [ ] Career Stats & Shift History tab accurately displays lifetime totals and recent shifts.
- [ ] 0 console errors during normal online/offline transitions.

### Sign-Off
- [ ] User approves Scope 08 Acceptance Stage -> Integrations Complete! Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
