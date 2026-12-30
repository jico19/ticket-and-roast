# Pixelated IT — Main Source of Truth

> **Rule:** Keep this file **≤ 200 lines** to prevent context rot. Detailed specs live in `docs/`. Always read this file first, then only the active scope file.

---

## 1. Concept & Vision

**Pixelated IT** is a cozy, single-player, *Stardew Valley*-inspired IT Support simulation set in a single pixelated office room. You play as the company's solo IT staff member managing daily helpdesk calls, triaging urgent vs. low-priority tickets, walking around the office to solve bite-sized IT puzzles, and documenting every resolution before closing the day.

### Core Pillars
- **Cozy Daily Rhythm:** Chill, approachable 9:00 AM–5:00 PM workdays with 3–4 rotating random tickets per day and an end-of-day summary.
- **Authentic IT Support Flow:** Receive call -> Triage (Category & Priority) -> Walk & Fix -> **Required Documentation** -> Close Ticket.
- **Zero Free-Text Friction:** All triage and documentation uses **predefined selectable options** (chips/cards/dropdowns)—no typing essays.
- **Simple Pixel Art Aesthetic:** Crisp, low-res pixel canvas + retro pixel UI overlays. Procedural pixel art first; swap-ready for custom/AI sprite sheets later.

---

## 2. Locked Decisions (V1)

| Area | Decision |
| --- | --- |
| **Platform** | Web (Desktop browser first; wrappable to `.exe` later) |
| **Tech Stack** | Vite + TypeScript + HTML5 2D Canvas + Retro Pixel HTML/CSS UI |
| **Office Scope** | 1 single office room (IT Desk, Coworker Desks, Printer Corner, Network Rack) |
| **Daily Volume** | 3–4 randomly generated tickets rotating each workday |
| **V1 Starter Puzzles** | 4 categories: **Hardware**, **Software**, **Network**, **Printer** |
| **Documentation Input** | Predefined selectable options only (**no free-text typing**) |
| **Art Pipeline** | Procedural pixel sprites in V1; clean sprite-atlas interface for PixelLab/Retro Diffusion/LimeZu later |

---

## 3. Process: Scope-Driven Development (SDD)

We build strictly one vertical **Scope** at a time.

1. **Read** `PROJECT.md` + the active `docs/scopes/SCOPE-XX-*.md`.
2. **Build** only what is listed under *In-Scope*. Defer everything else.
3. **Acceptance Stage (Mandatory Gate):**
   - Run automated checks (`typecheck` / `build`).
   - Run manual browser playtest against the Scope's Acceptance Checklist.
   - Log results in [docs/ACCEPTANCE_LOG.md](docs/ACCEPTANCE_LOG.md).
   - **Do NOT start the next scope** until the user approves the current Acceptance Stage.

---

## 4. Master Scope Tracker

| Scope | Title | Spec | Status | Acceptance Gate |
| --- | --- | --- | --- | --- |
| **Scope 01** | Foundation & Cozy 1-Room Office | [SCOPE-01](docs/scopes/SCOPE-01-foundation-office.md) | `Completed` | `Approved` |
| **Scope 02** | Side Helpdesk HUD, Day Cycle & Triage | [SCOPE-02](docs/scopes/SCOPE-02-helpdesk-triage.md) | `Completed` | `Approved` |
| **Scope 03** | 4 Starter Fix Puzzles (HW/SW/Net/Printer) | [SCOPE-03](docs/scopes/SCOPE-03-starter-puzzles.md) | `Completed` | `Approved` |
| **Scope 04** | Structured Documentation, KB & EOD Loop | [SCOPE-04](docs/scopes/SCOPE-04-documentation-loop.md) | `Completed` | `Approved` |
| **Scope 05** | Cozy Polish, Audio, Save & Sprite Swap | [SCOPE-05](docs/scopes/SCOPE-05-cozy-polish.md) | `Completed` | `Approved` |
| **Scope 06** | Onboarding, Tutorial, Controls & Settings | [SCOPE-06](docs/scopes/SCOPE-06-onboarding-settings.md) | `Not Started` | `Pending` |
| **Scope 07** | Supabase Setup, Auth & Account Mgmt | [SCOPE-07](docs/scopes/SCOPE-07-supabase-auth-account.md) | `Deferred (V2)` | `Deferred` |
| **Scope 08** | Cloud Save, Migration & Career Tracking | [SCOPE-08](docs/scopes/SCOPE-08-cloud-save-analytics.md) | `Deferred (V2)` | `Deferred` |

---

## 5. Documentation Map

- **Game Design Spec:** [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) — Office layout, daily loop, triage, 4 puzzles, predefined documentation schema, cozy scoring.
- **Technical Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Folder layout, state boundaries, canvas & UI split, sprite-swap contract.
- **Acceptance Log:** [docs/ACCEPTANCE_LOG.md](docs/ACCEPTANCE_LOG.md) — Sign-off history and playtest verification notes per scope.
- **Active Scopes:** `docs/scopes/SCOPE-01` through `SCOPE-08`.

---

## 6. Context-Rot Guardrails

- Keep `PROJECT.md` **≤ 200 lines** at all times.
- Keep each `docs/*.md` and `docs/scopes/*.md` focused and concise (≤ 180 lines).
- Update only the **Master Scope Tracker** table here when a scope changes status.
- Never silently expand scope mid-build; log new ideas under a future `V2 / Backlog` note instead.
