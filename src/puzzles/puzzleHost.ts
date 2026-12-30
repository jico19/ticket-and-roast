import type { Ticket, TicketCategory, TicketFixSummary } from '../types/ticket';
import { renderHardwarePuzzle } from './hardwarePuzzle';
import { renderNetworkPuzzle } from './networkPuzzle';
import { renderPrinterPuzzle } from './printerPuzzle';
import { renderSoftwarePuzzle } from './softwarePuzzle';

export interface PuzzleSfx {
  hit: (combo?: number) => void;
  miss: () => void;
  tear: () => void;
  lock: () => void;
}

const NOOP_SFX: PuzzleSfx = {
  hit: () => {},
  miss: () => {},
  tear: () => {},
  lock: () => {},
};

export interface PuzzleContext {
  ticket: Ticket;
  day: number;
  hasToolkit: boolean;
  container: HTMLElement;
  savedState: Record<string, unknown>;
  saveState: (next: Record<string, unknown>) => void;
  onSolved: (summary: TicketFixSummary) => void;
  sfx: PuzzleSfx;
}

export type PuzzleRenderer = (ctx: PuzzleContext) => () => void;

const CATEGORY_LABELS: Readonly<Record<TicketCategory, string>> = {
  hardware: 'Hardware',
  software: 'Software',
  network: 'Network',
  printer: 'Printer',
};

const PUZZLE_RENDERERS: Readonly<Record<TicketCategory, PuzzleRenderer>> = {
  hardware: renderHardwarePuzzle,
  software: renderSoftwarePuzzle,
  network: renderNetworkPuzzle,
  printer: renderPrinterPuzzle,
};

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export const MAX_PUZZLE_STRIKES = 3;

export interface PuzzleHostOptions {
  rootEl: HTMLElement;
  onOpenChange: (isOpen: boolean) => void;
  onTicketSolved: (ticket: Ticket, summary: TicketFixSummary) => void;
  onTicketFailed?: (ticket: Ticket, mistakes: number) => void;
  getIsGuidedSafe?: () => boolean;
  sfx?: PuzzleSfx;
  getDay?: () => number;
  getHasToolkit?: () => boolean;
}

export class PuzzleHost {
  private readonly rootEl: HTMLElement;
  private readonly onOpenChange: (isOpen: boolean) => void;
  private readonly onTicketSolved: (ticket: Ticket, summary: TicketFixSummary) => void;
  private readonly onTicketFailed: ((ticket: Ticket, mistakes: number) => void) | undefined;
  private readonly getIsGuidedSafe: () => boolean;
  private readonly sfx: PuzzleSfx;
  private readonly getDay: () => number;
  private readonly getHasToolkit: () => boolean;
  private readonly progressByTicketId = new Map<string, Record<string, unknown>>();

  private activeTicket: Ticket | null = null;
  private disposeActivePuzzle: (() => void) | null = null;
  private failTimerId: number | null = null;
  private failingTicket: { ticket: Ticket; mistakes: number } | null = null;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.isOpen()) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      this.close();
    }
  };

  constructor(options: PuzzleHostOptions) {
    this.rootEl = options.rootEl;
    this.onOpenChange = options.onOpenChange;
    this.onTicketSolved = options.onTicketSolved;
    this.onTicketFailed = options.onTicketFailed;
    this.getIsGuidedSafe = options.getIsGuidedSafe ?? (() => false);
    this.sfx = options.sfx ?? NOOP_SFX;
    this.getDay = options.getDay ?? (() => 1);
    this.getHasToolkit = options.getHasToolkit ?? (() => false);
    window.addEventListener('keydown', this.handleKeyDown);
  }

  isOpen(): boolean {
    return this.activeTicket !== null;
  }

  open(ticket: Ticket): void {
    this.cleanupActivePuzzle();
    this.clearFailTimer();
    this.failingTicket = null;
    this.activeTicket = ticket;

    const guidedSafe = this.getIsGuidedSafe();
    const saved = this.progressByTicketId.get(ticket.id) ?? {};
    const initialMistakes =
      typeof saved.mistakes === 'number' && Number.isFinite(saved.mistakes)
        ? Math.max(0, Math.floor(saved.mistakes))
        : 0;

    const categoryLabel = CATEGORY_LABELS[ticket.trueCategory];
    this.rootEl.innerHTML = `
      <div class="puzzle-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(categoryLabel)} Repair Workbench">
        <div class="puzzle-header">
          <div class="puzzle-header-left">
            <span class="puzzle-id-pill">${escapeHtml(ticket.id)}</span>
            <span class="puzzle-cat-pill puzzle-cat-pill--${ticket.trueCategory}">${escapeHtml(categoryLabel)} Workbench</span>
            <div class="puzzle-title-wrap">
              <h2 class="puzzle-title">${escapeHtml(ticket.title)}</h2>
              <p class="puzzle-subtitle">Requester: ${escapeHtml(ticket.requesterName)} · ${guidedSafe ? 'Guided orientation — mistakes won’t kick you out' : `3 strikes stop the repair · Progress saves if you step out`}</p>
            </div>
          </div>
          <div class="puzzle-header-right">
            <div data-puzzle-strikes></div>
            <button type="button" class="puzzle-close-btn" data-puzzle-close>Close (Esc)</button>
          </div>
        </div>
        <div class="puzzle-body" data-puzzle-stage></div>
      </div>
    `;

    const strikesEl = this.rootEl.querySelector<HTMLElement>('[data-puzzle-strikes]');
    const renderStrikes = (mistakes: number): void => {
      if (!strikesEl) return;
      if (guidedSafe) {
        strikesEl.innerHTML = `<span class="strike-pill strike-pill--safe">Guided · Safe</span>`;
        return;
      }
      const left = Math.max(0, MAX_PUZZLE_STRIKES - mistakes);
      const pips = Array.from({ length: MAX_PUZZLE_STRIKES }, (_, idx) => {
        const lost = idx >= left;
        return `<span class="strike-pip${lost ? ' strike-pip--lost' : ' strike-pip--ok'}">${lost ? '✕' : '●'}</span>`;
      }).join('');
      const cls =
        left === 0
          ? 'strike-pill strike-pill--danger'
          : left === 1
            ? 'strike-pill strike-pill--danger is-pulse'
            : left === 2
              ? 'strike-pill strike-pill--warn'
              : 'strike-pill';
      const label =
        left === 0
          ? 'BOTCHED!'
          : left === 1
            ? '1/3 LAST!'
            : `${left}/${MAX_PUZZLE_STRIKES}`;
      strikesEl.innerHTML = `<span class="${cls}" title="3 mistakes stop this repair">${pips}<span class="strike-label">${label}</span></span>`;
    };
    renderStrikes(initialMistakes);

    const closeBtn = this.rootEl.querySelector<HTMLButtonElement>('[data-puzzle-close]');
    closeBtn?.addEventListener('click', () => {
      this.close();
    });

    const stageEl = this.rootEl.querySelector<HTMLElement>('[data-puzzle-stage]');
    if (!stageEl) {
      throw new Error('Missing puzzle stage container.');
    }

    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
    this.onOpenChange(true);

    const renderer = PUZZLE_RENDERERS[ticket.trueCategory];

    this.disposeActivePuzzle = renderer({
      ticket,
      day: this.getDay(),
      hasToolkit: this.getHasToolkit(),
      container: stageEl,
      savedState: { ...saved },
      saveState: (next) => {
        if (this.failingTicket !== null) return;
        const mistakes =
          typeof next.mistakes === 'number' && Number.isFinite(next.mistakes)
            ? Math.max(0, Math.floor(next.mistakes))
            : 0;
        this.progressByTicketId.set(ticket.id, { ...next });
        renderStrikes(mistakes);
        if (!guidedSafe && mistakes >= MAX_PUZZLE_STRIKES) {
          this.triggerRepairFail(ticket, mistakes, stageEl);
        }
      },
      onSolved: (summary) => {
        if (this.failingTicket !== null) return;
        const solvedTicket = this.activeTicket;
        if (!solvedTicket) return;
        this.progressByTicketId.delete(solvedTicket.id);
        this.close();
        this.onTicketSolved(solvedTicket, summary);
      },
      sfx: this.sfx,
    });
  }

  close(): void {
    if (!this.activeTicket) return;
    this.clearFailTimer();
    const pendingFail = this.failingTicket;
    this.failingTicket = null;
    if (pendingFail) {
      this.progressByTicketId.delete(pendingFail.ticket.id);
    }

    this.cleanupActivePuzzle();
    this.activeTicket = null;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
    this.onOpenChange(false);

    if (pendingFail) {
      this.onTicketFailed?.(pendingFail.ticket, pendingFail.mistakes);
    }
  }

  clearProgress(ticketId?: string): void {
    if (ticketId) {
      this.progressByTicketId.delete(ticketId);
    } else {
      this.progressByTicketId.clear();
    }
  }

  dispose(): void {
    this.clearFailTimer();
    this.failingTicket = null;
    this.cleanupActivePuzzle();
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  private triggerRepairFail(ticket: Ticket, mistakes: number, stageEl: HTMLElement): void {
    this.failingTicket = { ticket, mistakes };
    stageEl.style.pointerEvents = 'none';
    const overlay = document.createElement('div');
    overlay.className = 'puzzle-fail-overlay';
    overlay.setAttribute('role', 'alert');
    overlay.innerHTML = `
      <div class="puzzle-fail-card">
        <p class="puzzle-fail-tag">3 / 3 Strikes</p>
        <p class="puzzle-fail-title">REPAIR INTERRUPTED!</p>
        <p class="puzzle-fail-sub">${escapeHtml(ticket.requesterName)} is annoyed — stepping back to reset.</p>
      </div>
    `;
    stageEl.appendChild(overlay);
    this.sfx.tear();
    this.clearFailTimer();
    this.failTimerId = window.setTimeout(() => {
      this.close();
    }, 850);
  }

  private clearFailTimer(): void {
    if (this.failTimerId !== null) {
      window.clearTimeout(this.failTimerId);
      this.failTimerId = null;
    }
  }

  private cleanupActivePuzzle(): void {
    if (this.disposeActivePuzzle) {
      this.disposeActivePuzzle();
      this.disposeActivePuzzle = null;
    }
  }
}
