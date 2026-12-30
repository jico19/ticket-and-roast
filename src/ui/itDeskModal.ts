import { DAILY_EVENTS } from '../data/dailyEvents';
import { TOTAL_KB_ARTICLES } from '../data/docOptions';
import { getCareerRank, UPGRADE_CATALOG, type UpgradeId } from '../data/upgrades';
import { formatClockMinutes } from '../simulation/dayCycle';
import type { GameStore } from '../simulation/gameStore';
import {
  areAllDailyTicketsClosed,
  findKbMatchForTicket,
  isTicketOpen,
} from '../simulation/ticketManager';
import type { GameState, ShiftPace } from '../types/state';
import type { Ticket, TicketCategory, TicketPriority, TicketStatus } from '../types/ticket';
import type { StationId } from '../types/world';

export type ItDeskTab = 'tickets' | 'kb' | 'shop' | 'monitor';

export interface ItDeskModalOptions {
  rootEl: HTMLElement;
  store: GameStore;
  getCoffeeCupsToday: () => number;
  onOpenChange: (isOpen: boolean) => void;
  onOpenDoc: (ticket: Ticket) => void;
  onPurchaseUpgrade: (id: UpgradeId) => void;
  onEndShift: () => void;
  onFastForward: () => void;
  onOpenArcade: () => void;
}

const CATEGORY_OPTIONS: readonly { value: TicketCategory; label: string }[] = [
  { value: 'hardware', label: 'Hardware' },
  { value: 'software', label: 'Software' },
  { value: 'network', label: 'Network' },
  { value: 'printer', label: 'Printer' },
];

const PRIORITY_OPTIONS: readonly { value: TicketPriority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'urgent', label: 'Urgent' },
];

const STATION_LABELS: Readonly<Record<StationId, string>> = {
  it_desk: 'IT Desk',
  desk_mara: "Mara's Desk",
  desk_ken: "Ken's Desk",
  desk_priya: "Priya's Desk",
  desk_devon: "Devon's Desk",
  desk_toby: "Toby's Desk",
  desk_lin: "Lin's Desk",
  desk_sam: "Sam's Desk",
  desk_reyes: "Ms. Reyes's Desk",
  printer_corner: 'Printer Corner',
  network_rack: 'Network Rack',
  server_mainframe: 'Core Server Mainframe',
  coffee_maker: 'Coffee Maker',
  snack_bar: 'Snack Bar',
  arcade_cabinet: 'Break Room Arcade',
  office_cat: 'Office Cat',
};

const STATUS_LABELS: Readonly<Record<TicketStatus, string>> = {
  new: 'New',
  triaged: 'Triaged',
  in_progress: 'In Progress',
  fixed_needs_docs: 'Fixed — Needs Docs',
  closed: 'Closed',
};

const PACE_INFO: Readonly<Record<ShiftPace, { label: string; desc: string }>> = {
  quiet: {
    label: 'Quiet Day (Slow)',
    desc: 'A calmer shift (4–5 calls) with comfortable breathing room between tickets.',
  },
  steady: {
    label: 'Steady Day',
    desc: 'A lively shift (6–7 calls) with steady helpdesk traffic across the office.',
  },
  busy: {
    label: 'Busy Rush!',
    desc: 'Heavy rush day (8–9 calls) — expect bursts of tickets and extra special repairs!',
  },
};

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getPatienceTone(pct: number): 'good' | 'warn' | 'low' {
  if (pct >= 60) return 'good';
  if (pct >= 30) return 'warn';
  return 'low';
}

export class ItDeskModal {
  private readonly rootEl: HTMLElement;
  private readonly store: GameStore;
  private readonly getCoffeeCupsToday: () => number;
  private readonly onOpenChange: (isOpen: boolean) => void;
  private readonly onOpenDoc: (ticket: Ticket) => void;
  private readonly onPurchaseUpgrade: (id: UpgradeId) => void;
  private readonly onEndShift: () => void;
  private readonly onFastForward: () => void;
  private readonly onOpenArcade: () => void;

  private openState = false;
  private activeTab: ItDeskTab = 'tickets';
  private kbFilter: 'all' | TicketCategory = 'all';
  private unsubscribe: (() => void) | null = null;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      this.close();
    }
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.openState) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const btn = target.closest<HTMLButtonElement>('button[data-desk-action]');
    if (!btn) return;

    const action = btn.dataset.deskAction;
    const ticketId = btn.dataset.ticketId;
    const value = btn.dataset.value;

    if (action === 'close') {
      this.close();
      return;
    }

    if (action === 'tab' && (value === 'tickets' || value === 'kb' || value === 'shop' || value === 'monitor')) {
      this.activeTab = value;
      this.render(this.store.getState());
      return;
    }

    if (action === 'buy-upgrade' && value) {
      this.onPurchaseUpgrade(value as UpgradeId);
      return;
    }

    if (
      action === 'kb-filter' &&
      (value === 'all' ||
        value === 'hardware' ||
        value === 'software' ||
        value === 'network' ||
        value === 'printer')
    ) {
      this.kbFilter = value;
      this.render(this.store.getState());
      return;
    }

    if (action === 'pin' && ticketId) {
      this.store.focusTicket(ticketId);
      return;
    }

    if (action === 'category' && ticketId && value) {
      this.store.triageTicket(ticketId, { category: value as TicketCategory });
      return;
    }

    if (action === 'priority' && ticketId && value) {
      this.store.triageTicket(ticketId, { priority: value as TicketPriority });
      return;
    }

    if (action === 'open-doc' && ticketId) {
      const ticket = this.store.getState().tickets.find((t) => t.id === ticketId);
      if (ticket) {
        // Close ItDeskModal first so modalRoot isn't cleared after DocModal opens
        this.close();
        this.onOpenDoc(ticket);
      }
      return;
    }

    if (action === 'end-shift') {
      this.close();
      this.onEndShift();
      return;
    }

    if (action === 'fast-forward') {
      this.close();
      this.onFastForward();
      return;
    }

    if (action === 'open-arcade') {
      this.close();
      this.onOpenArcade();
    }
  };

  constructor(opts: ItDeskModalOptions) {
    this.rootEl = opts.rootEl;
    this.store = opts.store;
    this.getCoffeeCupsToday = opts.getCoffeeCupsToday;
    this.onOpenChange = opts.onOpenChange;
    this.onOpenDoc = opts.onOpenDoc;
    this.onPurchaseUpgrade = opts.onPurchaseUpgrade;
    this.onEndShift = opts.onEndShift;
    this.onFastForward = opts.onFastForward;
    this.onOpenArcade = opts.onOpenArcade;

    window.addEventListener('keydown', this.handleKeyDown);
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.openState;
  }

  open(initialTab: ItDeskTab = 'tickets'): void {
    this.activeTab = initialTab;
    this.openState = true;
    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');

    if (this.unsubscribe) {
      this.unsubscribe();
    }
    this.unsubscribe = this.store.subscribe((state, kind) => {
      if (!this.openState) return;
      if (kind === 'structural') {
        this.render(state);
      }
    });

    this.onOpenChange(true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
    this.onOpenChange(false);
  }

  dispose(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    this.rootEl.removeEventListener('click', this.handleClick);
  }

  private render(state: GameState): void {
    const openTickets = state.tickets.filter(isTicketOpen);
    const closedTickets = state.tickets.filter((t) => t.status === 'closed');
    const pace = PACE_INFO[state.shiftPace];
    const rank = getCareerRank(state.reputation);

    let bodyHtml = '';
    if (this.activeTab === 'kb') {
      bodyHtml = this.renderKbTab(state);
    } else if (this.activeTab === 'shop') {
      bodyHtml = this.renderShopTab(state);
    } else if (this.activeTab === 'monitor') {
      bodyHtml = this.renderMonitorTab(state, openTickets.length, closedTickets.length);
    } else {
      bodyHtml = this.renderTicketsTab(state, openTickets, closedTickets);
    }

    this.rootEl.innerHTML = `
      <div class="itdesk-modal" role="dialog" aria-modal="true" aria-label="IT Desk Computer">
        <div class="itdesk-bezel">
          <div class="itdesk-titlebar">
            <div class="itdesk-title-left">
              <span class="led-dot led-dot--green"></span>
              <span class="itdesk-title">PixelOS 98 — IT Helpdesk Computer</span>
            </div>
            <button type="button" class="puzzle-close-btn" data-desk-action="close">Log Off (Esc)</button>
          </div>

          <div class="itdesk-topbar">
            <span><strong>Day ${state.day}</strong> · ${escapeHtml(formatClockMinutes(state.clockMinutes))}</span>
            <span class="rank-pill">${escapeHtml(state.playerName)} · ${escapeHtml(rank.title)}</span>
            <span>★ ${state.reputation} Rep</span>
            <span>$${state.budget}</span>
            <span class="pace-pill pace-pill--${state.shiftPace}">${escapeHtml(pace.label)}</span>
          </div>

          <div class="itdesk-tabs" role="tablist" aria-label="Computer apps">
            <button type="button" role="tab" class="itdesk-tab${this.activeTab === 'tickets' ? ' is-active' : ''}" data-desk-action="tab" data-value="tickets" aria-selected="${this.activeTab === 'tickets'}">
              Tickets (${openTickets.length})
            </button>
            <button type="button" role="tab" class="itdesk-tab${this.activeTab === 'kb' ? ' is-active' : ''}" data-desk-action="tab" data-value="kb" aria-selected="${this.activeTab === 'kb'}">
              Knowledge Base (${state.knowledgeBase.length}/${TOTAL_KB_ARTICLES})
            </button>
            <button type="button" role="tab" class="itdesk-tab${this.activeTab === 'shop' ? ' is-active' : ''}" data-desk-action="tab" data-value="shop" aria-selected="${this.activeTab === 'shop'}">
              IT Shop (${state.ownedUpgrades.length}/${UPGRADE_CATALOG.length})
            </button>
            <button type="button" role="tab" class="itdesk-tab${this.activeTab === 'monitor' ? ' is-active' : ''}" data-desk-action="tab" data-value="monitor" aria-selected="${this.activeTab === 'monitor'}">
              Shift Monitor
            </button>
          </div>

          <div class="itdesk-screen">
            ${bodyHtml}
          </div>
        </div>
      </div>
    `;
  }

  private renderTicketsTab(
    state: GameState,
    openTickets: readonly Ticket[],
    closedTickets: readonly Ticket[],
  ): string {
    const parts: string[] = [];

    if (areAllDailyTicketsClosed(state.tickets, state.scheduledSpawns) && !state.shiftEnded) {
      parts.push(`
        <div class="end-shift-banner" role="status">
          <p class="shell-card-title" style="margin:0;">All Daily Tickets Closed!</p>
          <p class="shell-card-text">Great shift! Wrap up early for your report card or relax until 5:00 PM.</p>
          <button type="button" class="mini-btn mini-btn--accent" data-desk-action="end-shift">
            End Shift
          </button>
        </div>
      `);
    }

    if (openTickets.length === 0) {
      if (!areAllDailyTicketsClosed(state.tickets, state.scheduledSpawns)) {
        const hasUpcoming = state.scheduledSpawns.some((s) => !s.spawned);
        parts.push(`
          <div class="empty-shell-card">
            <p class="shell-card-title">Quiet Inbox</p>
            <p class="shell-card-text">Quiet inbox — grab a coffee or donut, tidy the floor, or take a break below.</p>
            <div class="downtime-actions-row">
              ${
                hasUpcoming && !state.shiftEnded
                  ? `<button type="button" class="mini-btn mini-btn--accent" data-desk-action="fast-forward">
                      ⏩ Coffee Break (Skip to Next Call)
                    </button>`
                  : ''
              }
              <button type="button" class="mini-btn" data-desk-action="open-arcade">
                🕹 Play Packet Snake Arcade
              </button>
            </div>
          </div>
        `);
      }
    } else {
      const sorted = openTickets.slice().sort((a, b) => {
        const aDocs = a.status === 'fixed_needs_docs' ? 1 : 0;
        const bDocs = b.status === 'fixed_needs_docs' ? 1 : 0;
        if (aDocs !== bDocs) return bDocs - aDocs;
        const aPinned = a.id === state.activeTicketId ? 1 : 0;
        const bPinned = b.id === state.activeTicketId ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
        return a.createdAtMinutes - b.createdAtMinutes;
      });

      parts.push('<div class="itdesk-grid">');
      for (const ticket of sorted) {
        parts.push(this.renderTicketCard(ticket, ticket.id === state.activeTicketId, state));
      }
      parts.push('</div>');
    }

    if (closedTickets.length > 0) {
      const rows = closedTickets
        .map((t) => {
          const gradeTag = t.repairGrade
            ? `<span class="repair-grade-pill repair-grade-pill--${t.repairGrade.toLowerCase()}" style="padding:1px 5px;font-size:10px;">${t.repairGrade}</span> `
            : '';
          return `
            <div class="closed-ticket-row">
              <span><strong>${escapeHtml(t.id)}</strong> · ${escapeHtml(t.title)}</span>
              <span class="closed-ticket-score">${gradeTag}✓ ${t.docAccuracy ?? 0}%</span>
            </div>
          `;
        })
        .join('');
      parts.push(`
        <section class="closed-section" aria-label="Closed Today">
          <p class="closed-section-title">Closed Today (${closedTickets.length})</p>
          ${rows}
        </section>
      `);
    }

    return parts.join('');
  }

  private renderTicketCard(ticket: Ticket, isPinned: boolean, state: GameState): string {
    const pct = Math.max(0, Math.min(100, Math.round((ticket.patience / ticket.maxPatience) * 100)));
    const tone = getPatienceTone(pct);
    const stationLabel = STATION_LABELS[ticket.stationId];
    const statusLabel = STATUS_LABELS[ticket.status];
    const isFixed = ticket.status === 'fixed_needs_docs';

    if (isFixed) {
      const gradePill = ticket.repairGrade
        ? `<span class="repair-grade-pill repair-grade-pill--${ticket.repairGrade.toLowerCase()}" style="padding:1px 6px;font-size:10.5px;">Grade ${ticket.repairGrade}</span>`
        : '';
      return `
        <article class="ticket-card is-fixed">
          <div class="ticket-top">
            <div class="ticket-meta">
              <span class="ticket-id">${escapeHtml(ticket.id)}</span>
              <span class="status-pill status-pill--fixed_needs_docs">${escapeHtml(statusLabel)}</span>
              ${gradePill}
            </div>
          </div>
          <p class="ticket-title">${escapeHtml(ticket.requesterName)} · ${escapeHtml(stationLabel)}</p>
          <p class="ticket-complaint">&ldquo;${escapeHtml(ticket.complaint)}&rdquo;</p>
          <div class="ticket-doc-cta">
            <span class="fixed-summary-note">Repair complete! File docs to close.</span>
            <button type="button" class="mini-btn mini-btn--accent" data-desk-action="open-doc" data-ticket-id="${escapeHtml(ticket.id)}">
              Document &amp; Close
            </button>
          </div>
        </article>
      `;
    }

    const kbMatch = findKbMatchForTicket(ticket, state.knowledgeBase);
    const kbBanner = kbMatch
      ? `
        <div class="kb-match-box">
          <span class="kb-match-badge">KB Match</span>
          <span>${escapeHtml(kbMatch.rootCause)} → ${escapeHtml(kbMatch.recommendedFix)}</span>
        </div>
      `
      : '';
    const scannerHint =
      state.ownedUpgrades.includes('smart_monitor') && ticket.triage.category === undefined
        ? `<div class="scanner-hint-tag">Scanner Hint: <strong>${ticket.trueCategory.toUpperCase()}</strong></div>`
        : '';

    const categoryChips = CATEGORY_OPTIONS.map((opt) => {
      const selected = ticket.triage.category === opt.value;
      return `<button type="button" class="triage-chip${selected ? ' is-selected' : ''}" data-desk-action="category" data-ticket-id="${escapeHtml(ticket.id)}" data-value="${opt.value}" aria-pressed="${selected}">${opt.label}</button>`;
    }).join('');

    const priorityChips = PRIORITY_OPTIONS.map((opt) => {
      const selected = ticket.triage.priority === opt.value;
      return `<button type="button" class="triage-chip triage-chip--${opt.value}${selected ? ' is-selected' : ''}" data-desk-action="priority" data-ticket-id="${escapeHtml(ticket.id)}" data-value="${opt.value}" aria-pressed="${selected}">${opt.label}</button>`;
    }).join('');

    return `
      <article class="ticket-card${isPinned ? ' is-pinned' : ''}">
        <div class="ticket-top">
          <div class="ticket-meta">
            <span class="ticket-id">${escapeHtml(ticket.id)}</span>
            <span class="status-pill status-pill--${ticket.status}">${escapeHtml(statusLabel)}</span>
          </div>
          <button type="button" class="pin-btn${isPinned ? ' is-pinned' : ''}" data-desk-action="pin" data-ticket-id="${escapeHtml(ticket.id)}" aria-pressed="${isPinned}">
            ${isPinned ? 'Pinned' : 'Pin on Map'}
          </button>
        </div>

        <p class="ticket-title">${escapeHtml(ticket.requesterName)} · ${escapeHtml(stationLabel)}</p>
        <p class="ticket-complaint">&ldquo;${escapeHtml(ticket.complaint)}&rdquo;</p>
        ${scannerHint}
        ${kbBanner}

        <div class="patience-row">
          <div class="patience-header">
            <span class="patience-label">SLA Patience</span>
            <span class="patience-pct">${pct}%</span>
          </div>
          <div class="patience-track">
            <div class="patience-fill patience-fill--${tone}" style="width: ${pct}%;"></div>
          </div>
        </div>

        <div class="triage-group">
          <span class="triage-label">Category</span>
          <div class="triage-chips">${categoryChips}</div>
        </div>

        <div class="triage-group">
          <span class="triage-label">Priority</span>
          <div class="triage-chips">${priorityChips}</div>
        </div>
      </article>
    `;
  }

  private renderKbTab(state: GameState): string {
    const filterChips = (['all', 'hardware', 'software', 'network', 'printer'] as const)
      .map((cat) => {
        const label = cat === 'all' ? 'All' : cat.charAt(0).toUpperCase() + cat.slice(1);
        const active = this.kbFilter === cat;
        return `<button type="button" class="triage-chip${active ? ' is-selected' : ''}" data-desk-action="kb-filter" data-value="${cat}" aria-pressed="${active}">${label}</button>`;
      })
      .join('');

    const filtered =
      this.kbFilter === 'all'
        ? state.knowledgeBase
        : state.knowledgeBase.filter((entry) => entry.category === this.kbFilter);

    const cards =
      filtered.length > 0
        ? filtered
            .map(
              (entry) => `
                <article class="kb-card">
                  <div class="kb-card-top">
                    <span class="puzzle-cat-pill puzzle-cat-pill--${entry.category}">${entry.category}</span>
                    <span class="kb-day-tag">Day ${entry.unlockedDay}</span>
                  </div>
                  <p class="kb-symptom">${escapeHtml(entry.symptom)}</p>
                  <p class="kb-line"><strong>Root Cause:</strong> ${escapeHtml(entry.rootCause)}</p>
                  <p class="kb-line"><strong>Fix:</strong> ${escapeHtml(entry.recommendedFix)}</p>
                </article>
              `,
            )
            .join('')
        : `
          <div class="empty-shell-card">
            <p class="shell-card-title">${
              state.knowledgeBase.length === 0 ? 'Knowledge Base Empty' : 'No Matching Articles'
            }</p>
            <p class="shell-card-text">
              ${
                state.knowledgeBase.length === 0
                  ? 'Submit accurate (3/3) documentation on fixed tickets to unlock reusable KB guides!'
                  : 'Try switching the category filter above.'
              }
            </p>
          </div>
        `;

    return `
      <div class="kb-filter-bar">${filterChips}</div>
      <div class="itdesk-grid">${cards}</div>
    `;
  }

  private renderShopTab(state: GameState): string {
    const cards = UPGRADE_CATALOG.map((u) => {
      const owned = state.ownedUpgrades.includes(u.id);
      const canAfford = state.budget >= u.cost;
      return `
        <article class="shop-card${owned ? ' is-owned' : ''}">
          <div class="shop-card-top">
            <span class="shop-card-title">${u.icon} ${escapeHtml(u.name)}</span>
            <span class="shop-cost-pill">${owned ? 'OWNED' : `$${u.cost}`}</span>
          </div>
          <p class="shell-card-text">${escapeHtml(u.summary)}</p>
          <button
            type="button"
            class="puzzle-btn ${owned ? 'puzzle-btn--success' : 'puzzle-btn--primary'}"
            data-desk-action="buy-upgrade"
            data-value="${u.id}"
            ${owned || !canAfford ? 'disabled' : ''}
          >
            ${owned ? 'Installed ✓' : canAfford ? `Buy Upgrade ($${u.cost})` : `Need $${u.cost - state.budget} more`}
          </button>
        </article>
      `;
    }).join('');

    return `
      <div class="itdesk-pace-card">
        <div class="itdesk-pace-top">
          <strong>IT Office Shop &amp; Upgrades</strong>
          <span class="shop-cost-pill">Budget: $${state.budget}</span>
        </div>
        <p class="shell-card-text">Invest your earned IT Budget in permanent office perks &amp; visible floor upgrades.</p>
      </div>
      <div class="itdesk-grid">${cards}</div>
    `;
  }

  private renderMonitorTab(state: GameState, openCount: number, closedCount: number): string {
    const pace = PACE_INFO[state.shiftPace];
    const rank = getCareerRank(state.reputation);
    const rankPct = rank.nextRep
      ? Math.max(0, Math.min(100, Math.round(((state.reputation - rank.minRep) / (rank.nextRep - rank.minRep)) * 100)))
      : 100;
    const incomingRemaining = state.scheduledSpawns.filter((s) => !s.spawned).length;
    const moodLabel =
      state.officeMood === 'happy'
        ? 'Happy'
        : state.officeMood === 'okay'
          ? 'Okay'
          : 'Stressed';
    const moodEffect =
      state.officeMood === 'happy'
        ? '+20% Rep/$ · Slower drain'
        : state.officeMood === 'okay'
          ? 'Normal pace'
          : '+25% faster drain';
    const allClosed = areAllDailyTicketsClosed(state.tickets, state.scheduledSpawns);

    return `
      <div class="itdesk-pace-card pace-card--${state.shiftPace}">
        <div class="itdesk-pace-top">
          <span class="pace-pill pace-pill--${state.shiftPace}">${escapeHtml(pace.label)}</span>
          <span class="itdesk-forecast">${
            incomingRemaining > 0
              ? 'Calls still incoming...'
              : 'All calls received!'
          }</span>
        </div>
        <p class="shell-card-text">${escapeHtml(pace.desc)}</p>
      </div>

      ${
        state.dailyEvent !== 'none'
          ? `
            <div class="itdesk-pace-card" style="background:#f3e9fa;border-color:#7950a3;">
              <div class="itdesk-pace-top">
                <strong>${escapeHtml(DAILY_EVENTS[state.dailyEvent].title)}</strong>
                <span class="pace-pill pace-pill--steady">Daily Event</span>
              </div>
              <p class="shell-card-text">${escapeHtml(DAILY_EVENTS[state.dailyEvent].description)}</p>
            </div>
          `
          : ''
      }

      <div class="rank-card">
        <div class="itdesk-pace-top">
          <span class="rank-pill">${escapeHtml(rank.title)}</span>
          <span class="itdesk-forecast">${rank.nextRep ? `${state.reputation} / ${rank.nextRep} Rep (+$${rank.budgetBonus}/ticket)` : `MAX RANK (+$${rank.budgetBonus}/ticket)`}</span>
        </div>
        <div class="patience-track"><div class="patience-fill patience-fill--good" style="width:${rankPct}%;"></div></div>
      </div>

      <div class="itdesk-monitor-grid">
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">Tickets Closed</span>
          <span class="eod-stat-value">${closedCount}</span>
        </div>
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">Open Queue</span>
          <span class="eod-stat-value">${openCount}</span>
        </div>
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">Office Mood</span>
          <span class="eod-stat-value">${moodLabel}</span>
          <span class="eod-stat-sub">${moodEffect}</span>
        </div>
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">Reputation</span>
          <span class="eod-stat-value">★ ${state.reputation}</span>
        </div>
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">IT Budget</span>
          <span class="eod-stat-value">$${state.budget}</span>
        </div>
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">Knowledge Base</span>
          <span class="eod-stat-value">${state.knowledgeBase.length} / ${TOTAL_KB_ARTICLES}</span>
        </div>
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">Coffee Cups Today</span>
          <span class="eod-stat-value">☕ ${this.getCoffeeCupsToday()}</span>
        </div>
        <div class="itdesk-stat-card">
          <span class="eod-stat-label">Incoming Forecast</span>
          <span class="eod-stat-value" style="font-size:14px;">${
            incomingRemaining > 0 ? 'Active' : 'Clear'
          }</span>
        </div>
      </div>

      ${
        allClosed && !state.shiftEnded
          ? `
            <div class="puzzle-actions" style="justify-content:center;padding-top:8px;">
              <button type="button" class="puzzle-btn puzzle-btn--success" data-desk-action="end-shift">
                End Shift &amp; View Report Card
              </button>
            </div>
          `
          : openCount === 0 && incomingRemaining > 0 && !state.shiftEnded
            ? `
              <div class="downtime-actions-row" style="padding-top:8px;">
                <button type="button" class="puzzle-btn puzzle-btn--success" data-desk-action="fast-forward">
                  ⏩ Coffee Break (Skip to Next Call)
                </button>
                <button type="button" class="puzzle-btn" data-desk-action="open-arcade">
                  🕹 Play Packet Snake Arcade
                </button>
              </div>
            `
            : ''
      }
    `;
  }
}
