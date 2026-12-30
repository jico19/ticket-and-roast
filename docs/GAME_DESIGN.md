# Game Design Spec (V1)

> Concise design reference for V1. Refer to [PROJECT.md](../PROJECT.md) for locked constraints and active scope status.

---

## 1. The 1-Room Pixel Office

A single warm, cozy top-down office floor (e.g., `24 x 16` tiles at `16x16` base pixels, scaled `3x` crisp).

### Zones & Interactables
1. **IT Desk (Player Corner):** Helpdesk monitor (review tickets/KB), parts shelf, coffee mug.
2. **4 Coworker Desks (Named NPCs with roles):**
   - **Mara (HR)** — frequent software/account/printer tickets.
   - **Ken (Accounting)** — spreadsheet freezes, loose cables, network hiccups.
   - **Toby (Intern)** — hardware mishaps, funny vague complaints.
   - **Ms. Reyes (Manager)** — high-priority/urgent tickets before meetings.
3. **Shared Printer Corner:** Office multifunction printer (jams, toner, stuck queue).
4. **Network / Router Corner:** Small wall rack with router, switch, and blinking patch LEDs.

---

## 2. Core Daily Loop

- **Shift Hours:** `09:00 AM` to `05:00 PM` (cozy pace, ~3–5 real minutes per day; clock pauses while inside puzzles/modals or slows gently so it stays chill).
- **Daily Ticket Pool:** Each day spawns **3 to 4 random tickets** staggered across the morning and early afternoon.
- **No Hard "Game Over":** Following *Stardew Valley*'s cozy tone, missed SLAs or wrong tags only reduce daily reputation/bonus—never lock out or punish the player harshly.

---

## 3. Ticket Lifecycle (4 Stages)

```
[1. Incoming Call] -> [2. Triage] -> [3. Walk & Fix] -> [4. Document & Close]
```

### Stage 1: Incoming Call / Ticket
- Appears in the **Side Helpdesk Panel** with a soft ring/chime and unread badge.
- Shows requester name, desk location hint, and a natural (sometimes vague) complaint.
  - *Example:* `"My Google is gone and the screen says no internet!"`

### Stage 2: Triage & Prioritization (Player Choice)
Before or while working, the player classifies the ticket using **predefined chips**:
- **Category:** `Hardware` | `Software` | `Network` | `Printer`
- **Priority:** `Low` | `Medium` | `Urgent`
- Player freely chooses **which ticket to tackle first** (can pin/focus an active ticket).
- **SLA / Patience Meter:** Urgent tickets drain patience faster; tackling them first earns a **Triage & SLA Bonus**.

### Stage 3: Walk & Fix (4 Starter Puzzles)
Walk to the matching station (Coworker Desk, Printer Corner, or Network Rack) and press `E` / click to open the interactive close-up puzzle:

| Category | Station | Interactive V1 Puzzle Mechanics |
| --- | --- | --- |
| **Hardware** | Coworker Desk | Open PC side panel -> inspect glowing fault -> perform fix (blow dust / plug loose power or SATA cable / swap faulty RAM stick from parts tray) -> power test. |
| **Software** | Coworker Desk | Retro mini-OS desktop -> open Task Manager / Driver Installer / Services -> kill rogue hog process, install missing driver, or restart stuck service. |
| **Network** | Network Corner / Desk | Inspect router/switch lights -> match colored patch cable to correct port, power-cycle router in correct order, or resolve IP conflict toggle. |
| **Printer** | Printer Corner | Open tray/panel -> pull jammed paper smoothly, swap empty toner cartridge, or flush stuck print jobs in queue. |

### Stage 4: Required Documentation (No Free-Text)
Solving the physical/OS issue moves the ticket to **`Fixed — Needs Docs`**. To officially **Close** it, the player completes a fast **3-pick structured form** using predefined options:

1. **Root Cause** *(pick 1 of 4 predefined options, e.g., `Loose Power Cable`, `Faulty RAM Module`, `Paper Jam`, `IP Address Conflict`)*
2. **Action Taken** *(pick 1 of 4 predefined options, e.g., `Reseated Cable`, `Replaced Component`, `Cleared Jam & Resumed Queue`, `Power-Cycled Router`)*
3. **Verification / Outcome** *(pick 1 predefined chip, e.g., `Tested with User — Working`, `Reboot Verified`, `Test Page Printed`)*

- **Why it matters:** Accurate documentation awards **Doc Quality Score** and logs the entry into the player's **Knowledge Base (KB)**. Future repeat issues show a subtle KB hint badge if previously documented accurately!

---

## 4. End-of-Day Summary & Progression

At `05:00 PM` (or when all daily tickets are closed and player clicks **End Shift**):
- **Daily Report Card:**
  - Tickets Closed (`X / Y`)
  - Triage Accuracy (`%`)
  - Documentation Quality (`%`)
  - Office Mood (Happy / Okay / Stressed)
  - Reputation / Coins Earned
- Click **Start Next Day** -> Day counter increments (`Day 1` -> `Day 2` ...), fresh 3–4 random tickets rotate in.
