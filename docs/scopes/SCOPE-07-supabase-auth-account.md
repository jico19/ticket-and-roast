# SCOPE 07 — Supabase Setup, Authentication & Account Management

> **Status:** `Deferred (V2)` | **Acceptance Gate:** `Deferred`
> **Depends On:** Scope 06 Approved

---

## 1. Goal

Integrate Supabase cleanly for optional player accounts while preserving full offline **Guest Mode**, secured with strict Row-Level Security (RLS) policies and a cozy retro **Account Management Modal**.

---

## 2. In-Scope

- **Supabase Client & Environment Config (`src/services/supabaseClient.ts`):**
  - Install `@supabase/supabase-js` and initialize via Vite env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
  - Provide `.env.example` (never commit real secrets).
  - Gracefully fall back to **Offline / Guest Mode** when env vars are missing or network is unreachable (game remains 100% playable offline).
- **Database Schema & RLS (`supabase/schema.sql`):**
  - `profiles` table: `id` (UUID PK FK -> `auth.users`), `display_name`, `avatar_key` (matching predefined IT avatar badges), `created_at`, `updated_at`.
  - Strict RLS policies: authenticated users can only `SELECT`, `INSERT`, and `UPDATE` their own row (`auth.uid() = id`).
  - Trigger to auto-create a `profiles` row on `auth.users` signup.
- **Auth Service (`src/services/authService.ts`):**
  - Email/password **Sign Up**, **Sign In**, and **Sign Out**.
  - Automatic session restore on page reload via Supabase auth state listener.
  - Friendly, non-technical error messages for invalid credentials, weak password, or offline state.
- **Account Management Modal (`src/ui/accountModal.ts`):**
  - Accessible from the Title Screen **Account** button and a compact HUD Account badge (`Guest` / Display Name).
  - **Signed-Out View:** **Play as Guest**, **Sign In**, **Create Account**.
  - **Signed-In View:** View email, edit **Display Name** & pick predefined **IT Avatar Badge**, view account status pill, and **Sign Out**.
  - *Guardrail:* Text inputs are strictly isolated to Auth/Profile forms — in-game ticket triage and documentation remain 100% zero free-text!

---

## 3. Out-of-Scope (Deferred)

- Cloud game-save syncing, Guest-to-Cloud migration prompt, and career shift history (**Scope 08**).
- OAuth social logins (Google/Discord) and custom password-reset email templates (V2 backlog).

---

## 4. Deliverables

- `@supabase/supabase-js` dependency & `.env.example`
- `supabase/schema.sql` (`profiles` table, RLS policies, signup trigger)
- `src/services/supabaseClient.ts`, `src/services/authService.ts`
- `src/ui/accountModal.ts` + HUD Account badge wiring

---

## 5. Acceptance Stage (Mandatory Gate)

### Automated Checks
- [ ] `npm run build` passes with 0 TypeScript or Vite errors.

### Manual Browser Playtest
- [ ] Without `.env` keys, app starts cleanly in **Guest Mode** with zero errors or crashes.
- [ ] With valid Supabase keys, player can **Create Account**, **Sign Out**, and **Sign In** cleanly.
- [ ] Signed-in session persists across browser reloads and shows the player's Display Name on the HUD badge.
- [ ] Updating **Display Name** and **IT Avatar Badge** persists in Supabase `profiles` and survives page refresh.
- [ ] RLS blocks any cross-user profile read/write attempts.
- [ ] Invalid login / offline errors show clear, cozy inline feedback without crashing the game loop.

### Sign-Off
- [ ] User approves Scope 07 Acceptance Stage -> Log result in [ACCEPTANCE_LOG.md](../ACCEPTANCE_LOG.md) and update [PROJECT.md](../../PROJECT.md).
