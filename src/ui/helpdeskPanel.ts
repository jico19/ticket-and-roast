import { TOTAL_KB_ARTICLES } from '../data/docOptions';
import type { GameStore } from '../simulation/gameStore';
import {
  areAllDailyTicketsClosed,
  findKbMatchForTicket,
  isTicketNeedsRepair,
  isTicketOpen,
} from '../simulation/ticketManager';
import type { CrisisKind, GameState } from '../types/state';

const CRISIS_BADGE_LABELS: Readonly<Record<CrisisKind, string>> = {
  cyber_breach: 'BREACH',
  server_outage: 'OUTAGE',
  bsod_storm: 'BSOD',
  ssl_cert_meltdown: 'SSL',
};
import type { Ticket, TicketCategory, TicketPriority, TicketStatus } from '../types/ticket';
import type { StationId } from '../types/world';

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

const STATION_HINTS: Readonly<Record<StationId, string>> = {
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

export interface HelpdeskPanelCallbacks {
  onOpenDoc: (ticket: Ticket) => void;
  onEndShift: () => void;
  onFastForward?: () => void;
}

export class HelpdeskPanel {
  private readonly bodyEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly unsubscribe: () => void;
  private activeTab: 'queue' | 'kb' = 'queue';
  private kbFilter: 'all' | TicketCategory = 'all';

  private readonly handleClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const button = target.closest<HTMLButtonElement>('button[data-action]');
    if (!button) return;

    const action = button.dataset.action;
    const ticketId = button.dataset.ticketId;

    if (action === 'tab') {
      const nextTab = button.dataset.value === 'kb' ? 'kb' : 'queue';
      if (this.activeTab !== nextTab) {
        this.activeTab = nextTab;
        this.renderStructure(this.store.getState());
      }
      return;
    }

    if (action === 'kb-filter') {
      const val = button.dataset.value;
      if (
        val === 'all' ||
        val === 'hardware' ||
        val === 'software' ||
        val === 'network' ||
        val === 'printer'
      ) {
        this.kbFilter = val;
        this.renderStructure(this.store.getState());
      }
      return;
    }

    if (action === 'pin' && ticketId) {
      this.store.focusTicket(ticketId);
      return;
    }

    if (action === 'focus-alert' && ticketId) {
      this.activeTab = 'queue';
      this.store.focusTicket(ticketId);
      return;
    }

    if (action === 'dismiss-alert') {
      this.store.dismissIncomingAlert();
      return;
    }

    if (action === 'category' && ticketId) {
      const value = button.dataset.value as TicketCategory | undefined;
      if (value) {
        this.store.triageTicket(ticketId, { category: value });
      }
      return;
    }

    if (action === 'priority' && ticketId) {
      const value = button.dataset.value as TicketPriority | undefined;
      if (value) {
        this.store.triageTicket(ticketId, { priority: value });
      }
      return;
    }

    if (action === 'open-doc' && ticketId) {
      const ticket = this.store.getState().tickets.find((t) => t.id === ticketId);
      if (ticket && ticket.status === 'fixed_needs_docs') {
        this.callbacks.onOpenDoc(ticket);
      }
      return;
    }

    if (action === 'end-shift') {
      this.callbacks.onEndShift();
      return;
    }

    if (action === 'fast-forward') {
      this.callbacks.onFastForward?.();
    }
  };

  constructor(
    private readonly store: GameStore,
    private readonly callbacks: HelpdeskPanelCallbacks,
  ) {
    const panel = document.getElementById('helpdesk-panel');
    const body = panel?.querySelector<HTMLElement>('.panel-body');
    const badge = document.getElementById('ticket-count-badge');

    if (!panel || !body || !badge) {
      throw new Error('Missing Helpdesk panel elements in index.html.');
    }

    this.bodyEl = body;
    this.badgeEl = badge;
    this.bodyEl.addEventListener('click', this.handleClick);

    this.unsubscribe = this.store.subscribe((state, kind) => {
      if (kind === 'meter') {
        if (this.activeTab === 'queue') {
          this.updateMetersInPlace(state);
        }
      } else {
        this.renderStructure(state);
      }
    });
  }

  setActiveTab(tab: 'queue' | 'kb'): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.renderStructure(this.store.getState());
  }

  dispose(): void {
    this.bodyEl.removeEventListener('click', this.handleClick);
    this.unsubscribe();
  }

  private renderStructure(state: GameState): void {
    const openTickets = state.tickets.filter(isTicketOpen);
    const closedTickets = state.tickets.filter((t) => t.status === 'closed');
    this.badgeEl.textContent = `${openTickets.length} Open`;

    const tabsMarkup = `
      <div class="panel-tabs" role="tablist" aria-label="Helpdesk views">
        <button type="button" role="tab" class="panel-tab${this.activeTab === 'queue' ? ' is-active' : ''}" data-action="tab" data-value="queue" aria-selected="${this.activeTab === 'queue'}">
          Queue (${openTickets.length})
        </button>
        <button type="button" role="tab" class="panel-tab${this.activeTab === 'kb' ? ' is-active' : ''}" data-action="tab" data-value="kb" aria-selected="${this.activeTab === 'kb'}">
          KB (${state.knowledgeBase.length}/${TOTAL_KB_ARTICLES})
        </button>
      </div>
    `;

    const parts: string[] = [tabsMarkup];

    if (this.activeTab === 'kb') {
      parts.push(this.renderKnowledgeBaseView(state));
    } else {
      parts.push(this.renderQueueView(state, openTickets, closedTickets));
    }

    parts.push(`
      <div class="panel-footer-card">
        <div class="panel-footer-row">
          <span class="footer-hint">WASD / Arrows: Move</span>
          <span class="footer-hint">E: Talk / Repair</span>
        </div>
        <div class="panel-footer-row">
          <span class="footer-hint">H: Controls · Settings: Reset</span>
          <span class="footer-hint">Budget: <strong>$${state.budget}</strong></span>
        </div>
      </div>
    `);

    this.bodyEl.innerHTML = parts.join('');
  }

  private renderQueueView(
    state: GameState,
    openTickets: readonly Ticket[],
    closedTickets: readonly Ticket[],
  ): string {
    const parts: string[] = [];

    // Active Emergency Crisis Alert Banner
    if (state.activeCrisis) {
      const secs = Math.max(0, Math.ceil(state.activeCrisis.remainingSeconds));
      parts.push(`
        <div class="crisis-panel-banner" role="alert">
          <div class="incoming-banner-top">
            <span class="crisis-panel-tag">🚨 EMERGENCY · ${secs}s</span>
            <span class="incoming-id">${CRISIS_BADGE_LABELS[state.activeCrisis.kind]}</span>
          </div>
          <p class="incoming-text"><strong>${escapeHtml(state.activeCrisis.title)}</strong></p>
          <p class="shell-card-text">Sprint to <strong>Core Server Mainframe</strong> (Top-Left Server Alcove)! Normal ticket patience is frozen.</p>
        </div>
      `);
    }

    // Early End-Shift banner when all daily tickets are closed
    if (areAllDailyTicketsClosed(state.tickets, state.scheduledSpawns) && !state.shiftEnded) {
      parts.push(`
        <div class="end-shift-banner" role="status">
          <p class="shell-card-title" style="margin:0;">All Daily Tickets Closed!</p>
          <p class="shell-card-text">Great shift! Wrap up early for your report card or hang out until 5:00 PM.</p>
          <button type="button" class="mini-btn mini-btn--accent" data-action="end-shift">
            End Shift
          </button>
        </div>
      `);
    }

    // Incoming New Call alert banner
    if (state.incomingAlertTicketId) {
      const incoming = state.tickets.find((t) => t.id === state.incomingAlertTicketId);
      if (incoming) {
        parts.push(`
          <div class="incoming-banner" role="alert">
            <div class="incoming-banner-top">
              <span class="incoming-tag">New Call!</span>
              <span class="incoming-id">${escapeHtml(incoming.id)}</span>
            </div>
            <p class="incoming-text">
              <strong>${escapeHtml(incoming.requesterName)}</strong> — ${escapeHtml(incoming.title)}
            </p>
            <div class="incoming-actions">
              <button type="button" class="mini-btn mini-btn--accent" data-action="focus-alert" data-ticket-id="${escapeHtml(incoming.id)}">
                Focus Call
              </button>
              <button type="button" class="mini-btn" data-action="dismiss-alert">
                Dismiss
              </button>
            </div>
          </div>
        `);
      }
    }

    // Open ticket cards
    if (openTickets.length === 0) {
      const remaining = state.scheduledSpawns.filter((s) => !s.spawned).length;
      if (!areAllDailyTicketsClosed(state.tickets, state.scheduledSpawns)) {
        parts.push(`
          <div class="empty-shell-card">
            <p class="shell-card-title">Queue is Quiet</p>
            <p class="shell-card-text">
              ${
                remaining > 0
                  ? 'Waiting for the next call — grab snacks, do chores, play the arcade, or skip ahead!'
                  : 'All caught up for now.'
              }
            </p>
            ${
              remaining > 0 && !state.shiftEnded && this.callbacks.onFastForward
                ? `<div class="downtime-actions-row">
                    <button type="button" class="mini-btn mini-btn--accent" data-action="fast-forward">
                      ⏩ Skip to Next Call
                    </button>
                  </div>`
                : ''
            }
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

      for (const ticket of sorted) {
        parts.push(
          this.renderTicketCard(ticket, ticket.id === state.activeTicketId, state),
        );
      }
    }

    // Compact Closed Today section
    if (closedTickets.length > 0) {
      const rows = closedTickets
        .map(
          (t) => {
            const gradeTag = t.repairGrade
              ? `<span class="repair-grade-pill repair-grade-pill--${t.repairGrade.toLowerCase()}" style="padding:1px 5px;font-size:10px;">${t.repairGrade}</span> `
              : '';
            return `
            <div class="closed-ticket-row">
              <span><strong>${escapeHtml(t.id)}</strong> · ${escapeHtml(t.title)}</span>
              <span class="closed-ticket-score">${gradeTag}✓ ${t.docAccuracy ?? 0}%</span>
            </div>
          `;
          },
        )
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

  private renderKnowledgeBaseView(state: GameState): string {
    const filterChips = (['all', 'hardware', 'software', 'network', 'printer'] as const)
      .map((cat) => {
        const label = cat === 'all' ? 'All' : cat.charAt(0).toUpperCase() + cat.slice(1);
        const active = this.kbFilter === cat;
        return `<button type="button" class="triage-chip${active ? ' is-selected' : ''}" data-action="kb-filter" data-value="${cat}" aria-pressed="${active}">${label}</button>`;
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
      <div class="kb-list">${cards}</div>
    `;
  }

  private renderTicketCard(ticket: Ticket, isPinned: boolean, state: GameState): string {
    const pct = Math.max(0, Math.min(100, Math.round((ticket.patience / ticket.maxPatience) * 100)));
    const tone = getPatienceTone(pct);
    const stationLabel = STATION_HINTS[ticket.stationId];
    const statusLabel = STATUS_LABELS[ticket.status];
    const isFixed = ticket.status === 'fixed_needs_docs';

    if (isFixed) {
      const gradePill = ticket.repairGrade
        ? `<span class="repair-grade-pill repair-grade-pill--${ticket.repairGrade.toLowerCase()}" style="padding:1px 6px;font-size:10.5px;">Grade ${ticket.repairGrade}</span>`
        : '';
      return `
        <article class="ticket-card is-fixed" data-ticket-card="${escapeHtml(ticket.id)}">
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
            <span class="fixed-summary-note">Repair complete! Submit docs to close ticket.</span>
            <button type="button" class="mini-btn mini-btn--accent" data-action="open-doc" data-ticket-id="${escapeHtml(ticket.id)}">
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
      return `<button type="button" class="triage-chip${selected ? ' is-selected' : ''}" data-action="category" data-ticket-id="${escapeHtml(ticket.id)}" data-value="${opt.value}" aria-pressed="${selected}">${opt.label}</button>`;
    }).join('');

    const priorityChips = PRIORITY_OPTIONS.map((opt) => {
      const selected = ticket.triage.priority === opt.value;
      const priorityClass = ` triage-chip--${opt.value}`;
      return `<button type="button" class="triage-chip${priorityClass}${selected ? ' is-selected' : ''}" data-action="priority" data-ticket-id="${escapeHtml(ticket.id)}" data-value="${opt.value}" aria-pressed="${selected}">${opt.label}</button>`;
    }).join('');

    return `
      <article class="ticket-card${isPinned ? ' is-pinned' : ''}" data-ticket-card="${escapeHtml(ticket.id)}">
        <div class="ticket-top">
          <div class="ticket-meta">
            <span class="ticket-id">${escapeHtml(ticket.id)}</span>
            <span class="status-pill status-pill--${ticket.status}">${escapeHtml(statusLabel)}</span>
          </div>
          <button type="button" class="pin-btn${isPinned ? ' is-pinned' : ''}" data-action="pin" data-ticket-id="${escapeHtml(ticket.id)}" aria-pressed="${isPinned}">
            ${isPinned ? 'Pinned' : 'Pin'}
          </button>
        </div>

        <p class="ticket-title">${escapeHtml(ticket.requesterName)} · ${escapeHtml(stationLabel)}</p>
        <p class="ticket-complaint">&ldquo;${escapeHtml(ticket.complaint)}&rdquo;</p>
        ${scannerHint}
        ${kbBanner}

        <div class="patience-row" data-patience-ticket="${escapeHtml(ticket.id)}">
          <div class="patience-header">
            <span class="patience-label">SLA Patience</span>
            <span class="patience-pct" data-patience-pct>${pct}%</span>
          </div>
          <div class="patience-track">
            <div class="patience-fill patience-fill--${tone}" data-patience-fill style="width: ${pct}%;"></div>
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

  private updateMetersInPlace(state: GameState): void {
    for (const ticket of state.tickets) {
      if (!isTicketNeedsRepair(ticket)) continue;
      const row = this.bodyEl.querySelector<HTMLElement>(
        `[data-patience-ticket="${ticket.id}"]`,
      );
      if (!row) continue;

      const pct = Math.max(0, Math.min(100, Math.round((ticket.patience / ticket.maxPatience) * 100)));
      const tone = getPatienceTone(pct);

      const pctEl = row.querySelector<HTMLElement>('[data-patience-pct]');
      if (pctEl) {
        pctEl.textContent = `${pct}%`;
      }

      const fillEl = row.querySelector<HTMLElement>('[data-patience-fill]');
      if (fillEl) {
        fillEl.style.width = `${pct}%`;
        fillEl.className = `patience-fill patience-fill--${tone}`;
      }
    }
  }
}
