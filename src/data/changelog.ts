export type ChangeTag = 'NEW' | 'FIX' | 'BALANCE';

export interface ChangelogHighlight {
  tag: ChangeTag;
  text: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  badge?: string;
  highlights: readonly ChangelogHighlight[];
}

export const LATEST_GAME_VERSION = 'v0.5.0';

export const GAME_CHANGELOG: readonly ChangelogEntry[] = [
  {
    version: 'v0.5.0',
    date: 'Dec 2026',
    title: 'Onboarding, Living Office & 3-Strike Stakes',
    badge: 'Latest',
    highlights: [
      {
        tag: 'NEW',
        text: 'First-Hire animated intro cutscene at Maplebyte Co. with your own HR Name Badge prompt.',
      },
      {
        tag: 'NEW',
        text: 'Curated Day 1 Orientation shift with paused-clock grace mode, pulsing UI spotlights, and one-time contextual tips.',
      },
      {
        tag: 'NEW',
        text: 'Autonomous coworker break routines — NPCs stroll for coffee, glazed donuts, arcade rounds, and cat pets.',
      },
      {
        tag: 'NEW',
        text: '3-Strike Repair Integrity meter: 3 mistakes interrupt the workbench, annoy the coworker, drop patience/Rep, and reset progress.',
      },
      {
        tag: 'FIX',
        text: 'Edge-accurate timing-bar hitboxes on all 13 timing puzzles plus a full bug-fix & balance sweep across 32 variants.',
      },
    ],
  },
  {
    version: 'v0.4.0',
    date: 'Dec 2026',
    title: 'Emergency Boss Crises',
    highlights: [
      {
        tag: 'NEW',
        text: '4 multi-phase Core Server Mainframe crises: Ransomware Breach, Core Server Outage, BSOD Fleet Storm, and SSL/TLS Cert Meltdown.',
      },
      {
        tag: 'NEW',
        text: 'Coworkers panic around the office during lockdowns while normal ticket patience pauses until contained.',
      },
      {
        tag: 'BALANCE',
        text: 'Crisis completions now unlock Incident Knowledge Base entries and award bonus Budget & Reputation.',
      },
    ],
  },
  {
    version: 'v0.3.0',
    date: 'Dec 2026',
    title: 'IT Shop Upgrades, Break Room & Office Life',
    highlights: [
      {
        tag: 'NEW',
        text: 'IT Desk PC Shop with 5 permanent upgrades: Espresso Bar, Comfy Sneakers, Office Cat, Precision Toolkit, and Smart Triage Monitor.',
      },
      {
        tag: 'NEW',
        text: 'Playable Packet Snake arcade cabinet, Coffee & Donut carrying/gifting, sparkle office chores, and random Daily Events.',
      },
      {
        tag: 'NEW',
        text: '5 Career Ranks (IT Intern → IT Director) with bonus ticket payouts.',
      },
    ],
  },
  {
    version: 'v0.2.0',
    date: 'Dec 2026',
    title: '28+ Hands-On Workbenches & Knowledge Base',
    highlights: [
      {
        tag: 'NEW',
        text: 'Interactive Hardware, Software, Network, and Printer repair workbenches — swap RAM, spread thermal paste, crimp RJ45 cables, flash BIOS ROMs, and align CMYK printheads.',
      },
      {
        tag: 'NEW',
        text: 'Structured 3-pick ticket documentation with Doc Quality scoring and reusable KB Match hints on repeat issues.',
      },
      {
        tag: 'NEW',
        text: 'Local browser auto-save, audio mixer, dialogue speed options, and keyboard Controls guide (H).',
      },
    ],
  },
];
