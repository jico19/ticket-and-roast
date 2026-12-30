import { TOTAL_KB_ARTICLES } from '../data/docOptions';
import type { DailyReport } from '../types/state';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface EodModalOptions {
  rootEl: HTMLElement;
  onOpenChange: (isOpen: boolean) => void;
  onStartNextDay: () => void;
}

export class EodModal {
  private readonly rootEl: HTMLElement;
  private readonly onOpenChange: (isOpen: boolean) => void;
  private readonly onStartNextDay: () => void;
  private openState = false;

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.openState) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest<HTMLButtonElement>('button[data-eod-action="next-day"]');
    if (!btn) return;
    this.close();
    this.onStartNextDay();
  };

  constructor(opts: EodModalOptions) {
    this.rootEl = opts.rootEl;
    this.onOpenChange = opts.onOpenChange;
    this.onStartNextDay = opts.onStartNextDay;
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.openState;
  }

  open(report: DailyReport, playerName?: string): void {
    this.openState = true;
    const moodLabel =
      report.officeMood === 'happy'
        ? 'Happy'
        : report.officeMood === 'okay'
          ? 'Okay'
          : 'Stressed';
    const nextDay = report.dayCompleted + 1;

    this.rootEl.innerHTML = `
      <div class="eod-modal" role="dialog" aria-modal="true" aria-label="End of Day Summary">
        <div class="eod-header">
          <div>
            <p class="eod-eyebrow">End-of-Day Report Card</p>
            <h2 class="eod-title">Day ${report.dayCompleted} Complete${playerName ? `, ${escapeHtml(playerName)}` : ''}!</h2>
          </div>
          <span class="eod-mood-pill eod-mood-pill--${report.officeMood}">Mood: ${moodLabel}</span>
        </div>

        <div class="eod-body">
          <div class="eod-stats-grid">
            <div class="eod-stat-card">
              <span class="eod-stat-label">Tickets Closed</span>
              <span class="eod-stat-value">${report.ticketsClosed} / ${report.totalDailyTickets}</span>
            </div>
            <div class="eod-stat-card">
              <span class="eod-stat-label">Triage Accuracy</span>
              <span class="eod-stat-value">${report.triageAccuracyPct}%</span>
            </div>
            <div class="eod-stat-card">
              <span class="eod-stat-label">Doc Quality</span>
              <span class="eod-stat-value">${report.docQualityPct}%</span>
            </div>
            <div class="eod-stat-card">
              <span class="eod-stat-label">Avg Repair Grade</span>
              <span class="eod-stat-value">${report.avgRepairGrade ? `Grade ${report.avgRepairGrade}` : '—'}</span>
            </div>
            <div class="eod-stat-card">
              <span class="eod-stat-label">Office Mood</span>
              <span class="eod-stat-value">${moodLabel}</span>
            </div>
            <div class="eod-stat-card eod-stat-card--accent">
              <span class="eod-stat-label">Reputation Earned</span>
              <span class="eod-stat-value">+${report.repEarnedToday} Rep</span>
              <span class="eod-stat-sub">Total: ${report.totalReputation} Rep</span>
            </div>
            <div class="eod-stat-card eod-stat-card--accent">
              <span class="eod-stat-label">IT Budget Earned</span>
              <span class="eod-stat-value">+$${report.budgetEarnedToday}</span>
              <span class="eod-stat-sub">Total: $${report.totalBudget}</span>
            </div>
          </div>

          ${
            report.eodMoodBonusRep > 0
              ? `
                <div class="doc-kb-banner">
                  <strong>★ Happy Office Bonus! +${report.eodMoodBonusRep} Rep &amp; +$${report.eodMoodBonusBudget} Budget</strong>
                  <p>Great job keeping the team calm and cozy all shift!</p>
                </div>
              `
              : ''
          }

          <div class="eod-kb-summary">
            <span><strong>Knowledge Base:</strong> ${report.totalKbEntries} / ${TOTAL_KB_ARTICLES} Articles</span>
            <span class="eod-kb-gain">+${report.kbUnlockedToday} unlocked today</span>
          </div>

          <div class="eod-actions">
            <button type="button" class="puzzle-btn puzzle-btn--success eod-next-btn" data-eod-action="next-day">
              Start Day ${nextDay} →
            </button>
          </div>
        </div>
      </div>
    `;

    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
    this.onOpenChange(true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
    this.onOpenChange(false);
  }

  dispose(): void {
    this.rootEl.removeEventListener('click', this.handleClick);
  }
}
