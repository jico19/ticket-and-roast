import { getDocFormOptions } from '../data/docOptions';
import type {
  DocEvaluation,
  DocFormOptions,
  Ticket,
  TicketDocumentation,
} from '../types/ticket';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface DocModalOptions {
  rootEl: HTMLElement;
  onOpenChange: (isOpen: boolean) => void;
  onSubmitDoc: (ticketId: string, doc: TicketDocumentation) => DocEvaluation | null;
}

export class DocModal {
  private readonly rootEl: HTMLElement;
  private readonly onOpenChange: (isOpen: boolean) => void;
  private readonly onSubmitDoc: (
    ticketId: string,
    doc: TicketDocumentation,
  ) => DocEvaluation | null;

  private activeTicket: Ticket | null = null;
  private options: DocFormOptions | null = null;
  private rootCauseId: string | null = null;
  private actionTakenId: string | null = null;
  private verificationId: string | null = null;
  private evaluation: DocEvaluation | null = null;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.isOpen()) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (this.evaluation && (event.code === 'Enter' || event.code === 'Space')) {
      event.preventDefault();
      this.close();
    }
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.isOpen()) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const btn = target.closest<HTMLButtonElement>('button[data-doc-action]');
    if (!btn) return;

    const action = btn.dataset.docAction;
    if (action === 'close') {
      this.close();
      return;
    }

    if (action === 'pick-rc' && btn.dataset.value) {
      this.rootCauseId = btn.dataset.value;
      this.render();
      return;
    }

    if (action === 'pick-act' && btn.dataset.value) {
      this.actionTakenId = btn.dataset.value;
      this.render();
      return;
    }

    if (action === 'pick-ver' && btn.dataset.value) {
      this.verificationId = btn.dataset.value;
      this.render();
      return;
    }

    if (
      action === 'submit' &&
      this.activeTicket &&
      this.rootCauseId &&
      this.actionTakenId &&
      this.verificationId
    ) {
      const result = this.onSubmitDoc(this.activeTicket.id, {
        rootCauseId: this.rootCauseId,
        actionTakenId: this.actionTakenId,
        verificationId: this.verificationId,
      });
      if (result) {
        this.evaluation = result;
        this.render();
      }
    }
  };

  constructor(opts: DocModalOptions) {
    this.rootEl = opts.rootEl;
    this.onOpenChange = opts.onOpenChange;
    this.onSubmitDoc = opts.onSubmitDoc;

    window.addEventListener('keydown', this.handleKeyDown);
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.activeTicket !== null;
  }

  open(ticket: Ticket): void {
    this.activeTicket = ticket;
    this.options = getDocFormOptions(ticket);
    this.rootCauseId = null;
    this.actionTakenId = null;
    this.verificationId = null;
    this.evaluation = null;

    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
    this.render();
    this.onOpenChange(true);
  }

  close(): void {
    if (!this.activeTicket) return;
    this.activeTicket = null;
    this.options = null;
    this.evaluation = null;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
    this.onOpenChange(false);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.rootEl.removeEventListener('click', this.handleClick);
  }

  private render(): void {
    const ticket = this.activeTicket;
    const opts = this.options;
    if (!ticket || !opts) return;

    if (this.evaluation) {
      this.renderFeedback(ticket, this.evaluation);
      return;
    }

    const canSubmit = Boolean(this.rootCauseId && this.actionTakenId && this.verificationId);

    const rcButtons = opts.rootCauses
      .map(
        (opt) => `
          <button
            type="button"
            class="doc-option-btn${this.rootCauseId === opt.id ? ' is-selected' : ''}"
            data-doc-action="pick-rc"
            data-value="${escapeHtml(opt.id)}"
            aria-pressed="${this.rootCauseId === opt.id}"
          >
            ${escapeHtml(opt.label)}
          </button>
        `,
      )
      .join('');

    const actButtons = opts.actions
      .map(
        (opt) => `
          <button
            type="button"
            class="doc-option-btn${this.actionTakenId === opt.id ? ' is-selected' : ''}"
            data-doc-action="pick-act"
            data-value="${escapeHtml(opt.id)}"
            aria-pressed="${this.actionTakenId === opt.id}"
          >
            ${escapeHtml(opt.label)}
          </button>
        `,
      )
      .join('');

    const verButtons = opts.verifications
      .map(
        (opt) => `
          <button
            type="button"
            class="doc-chip-btn${this.verificationId === opt.id ? ' is-selected' : ''}"
            data-doc-action="pick-ver"
            data-value="${escapeHtml(opt.id)}"
            aria-pressed="${this.verificationId === opt.id}"
          >
            ${escapeHtml(opt.label)}
          </button>
        `,
      )
      .join('');

    this.rootEl.innerHTML = `
      <div class="doc-modal" role="dialog" aria-modal="true" aria-label="Ticket Documentation">
        <div class="puzzle-header">
          <div class="puzzle-header-left">
            <span class="puzzle-id-pill">${escapeHtml(ticket.id)}</span>
            <span class="puzzle-cat-pill puzzle-cat-pill--${ticket.trueCategory}">Documentation</span>
            <div class="puzzle-title-wrap">
              <h2 class="puzzle-title">${escapeHtml(ticket.title)}</h2>
              <p class="puzzle-subtitle">Requester: ${escapeHtml(ticket.requesterName)} · Pick the accurate record to close</p>
            </div>
          </div>
          <button type="button" class="puzzle-close-btn" data-doc-action="close">Close (Esc)</button>
        </div>
        <div class="puzzle-body">
          <div class="puzzle-banner">
            <strong>Reported Symptom:</strong> &ldquo;${escapeHtml(ticket.complaint)}&rdquo;
          </div>

          <section class="doc-section">
            <p class="doc-section-title">1. Root Cause <span>(Pick 1)</span></p>
            <div class="doc-option-grid">${rcButtons}</div>
          </section>

          <section class="doc-section">
            <p class="doc-section-title">2. Action Taken <span>(Pick 1)</span></p>
            <div class="doc-option-grid">${actButtons}</div>
          </section>

          <section class="doc-section">
            <p class="doc-section-title">3. Verification / Outcome <span>(Pick 1)</span></p>
            <div class="doc-chip-grid">${verButtons}</div>
          </section>

          <div class="puzzle-actions">
            <button type="button" class="puzzle-btn" data-doc-action="close">Cancel</button>
            <button
              type="button"
              class="puzzle-btn puzzle-btn--success"
              data-doc-action="submit"
              ${canSubmit ? '' : 'disabled'}
            >
              Submit &amp; Close Ticket
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderFeedback(ticket: Ticket, ev: DocEvaluation): void {
    const headline = ev.perfect
      ? 'Perfect Doc! 100% Quality'
      : `Ticket Closed — ${ev.accuracyPct}% Doc Quality`;

    const reviewRow = (label: string, ok: boolean, expected: string): string => `
      <div class="doc-review-row ${ok ? 'is-correct' : 'is-hint'}">
        <span class="doc-review-mark">${ok ? '✓' : '!'}</span>
        <div class="doc-review-text">
          <strong>${label}:</strong> ${ok ? 'Spot on!' : `Best match was`}
          <span class="doc-review-expected">${escapeHtml(expected)}</span>
        </div>
      </div>
    `;

    this.rootEl.innerHTML = `
      <div class="doc-modal" role="dialog" aria-modal="true" aria-label="Documentation Result">
        <div class="puzzle-header">
          <div class="puzzle-header-left">
            <span class="puzzle-id-pill">${escapeHtml(ticket.id)}</span>
            <span class="puzzle-cat-pill puzzle-cat-pill--network">Closed</span>
            <div class="puzzle-title-wrap">
              <h2 class="puzzle-title">${escapeHtml(headline)}</h2>
              <p class="puzzle-subtitle">${escapeHtml(ticket.title)} · ${escapeHtml(ticket.requesterName)}</p>
            </div>
          </div>
          <button type="button" class="puzzle-close-btn" data-doc-action="close">Done</button>
        </div>
        <div class="puzzle-body">
          <div class="doc-rewards-row">
            <span class="doc-reward-pill">+${ev.repEarned} Rep</span>
            <span class="doc-reward-pill doc-reward-pill--budget">+$${ev.budgetEarned} Budget</span>
            <span class="doc-reward-pill doc-reward-pill--quality">${ev.accuracyPct}% Quality</span>
            ${
              ev.repairGrade
                ? `<span class="repair-grade-pill repair-grade-pill--${ev.repairGrade.toLowerCase()}">Grade ${ev.repairGrade}${ev.repairBonusRep > 0 ? ` (+${ev.repairBonusRep} Rep / +$${ev.repairBonusBudget})` : ''}</span>`
                : ''
            }
            ${
              ev.moodBonusRep > 0
                ? `<span class="doc-reward-pill">Happy Office (+${ev.moodBonusRep} Rep / +$${ev.moodBonusBudget})</span>`
                : ''
            }
            ${
              ev.triageBonusRep > 0
                ? `<span class="doc-reward-pill">Triage Spot-On (+${ev.triageBonusRep} Rep / +$${ev.triageBonusBudget})</span>`
                : ''
            }
          </div>

          ${
            ev.kbUnlocked && ev.kbEntry
              ? `
                <div class="doc-kb-banner">
                  <strong>★ Knowledge Base Article Unlocked!</strong>
                  <p>${escapeHtml(ev.kbEntry.symptom)} → ${escapeHtml(ev.kbEntry.rootCause)}</p>
                </div>
              `
              : ''
          }

          <div class="doc-feedback-box">
            ${reviewRow('Root Cause', ev.rootCauseCorrect, ev.expectedRootCauseLabel)}
            ${reviewRow('Action Taken', ev.actionCorrect, ev.expectedActionLabel)}
            ${reviewRow('Verification', ev.verificationCorrect, ev.expectedVerificationLabel)}
          </div>

          <div class="puzzle-actions">
            <button type="button" class="puzzle-btn puzzle-btn--success" data-doc-action="close">
              Done
            </button>
          </div>
        </div>
      </div>
    `;
  }
}
