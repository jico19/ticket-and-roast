import { TOTAL_KB_ARTICLES } from '../data/docOptions';
import type { SaveSnapshot } from '../simulation/saveLoad';
import { DEFAULT_PLAYER_NAME } from '../types/state';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface TitleOverlayOptions {
  rootEl: HTMLElement;
  onContinue: (snapshot: SaveSnapshot) => void;
  onNewGame: () => void;
  onOpenHelp: () => void;
  onOpenSettings: () => void;
}

export class TitleOverlay {
  private readonly rootEl: HTMLElement;
  private readonly opts: TitleOverlayOptions;
  private snapshot: SaveSnapshot | null = null;
  private openState = false;

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.openState) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest<HTMLButtonElement>('button[data-title-action]');
    if (!btn) return;

    const action = btn.dataset.titleAction;
    if (action === 'continue' && this.snapshot) {
      const snap = this.snapshot;
      this.hide();
      this.opts.onContinue(snap);
      return;
    }

    if (action === 'new-game') {
      this.hide();
      this.opts.onNewGame();
      return;
    }

    if (action === 'help') {
      this.opts.onOpenHelp();
      return;
    }

    if (action === 'settings') {
      this.opts.onOpenSettings();
    }
  };

  constructor(options: TitleOverlayOptions) {
    this.rootEl = options.rootEl;
    this.opts = options;
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.openState;
  }

  show(snapshot: SaveSnapshot | null): void {
    this.snapshot = snapshot;
    this.openState = true;

    const saveSummary = snapshot
      ? `
        <div class="title-save-box">
          <p class="title-save-label">Saved Progress · ${escapeHtml(snapshot.playerName ?? DEFAULT_PLAYER_NAME)}</p>
          <p class="title-save-stats">
            Day ${snapshot.day} · ★ ${snapshot.reputation} Rep · $${snapshot.budget} · ${snapshot.knowledgeBase.length}/${TOTAL_KB_ARTICLES} KB
          </p>
        </div>
        <div class="title-actions">
          <button type="button" class="puzzle-btn puzzle-btn--success title-btn" data-title-action="continue">
            Continue (Day ${snapshot.day})
          </button>
          <button type="button" class="puzzle-btn title-btn" data-title-action="new-game">
            New Game
          </button>
        </div>
      `
      : `
        <p class="title-blurb">
          Manage daily helpdesk calls, walk the cozy office, fix hardware &amp; software issues hands-on, and document every ticket before 5:00 PM.
        </p>
        <div class="title-actions">
          <button type="button" class="puzzle-btn puzzle-btn--success title-btn" data-title-action="new-game">
            Start Day 1
          </button>
        </div>
      `;

    this.rootEl.innerHTML = `
      <div class="title-card" role="dialog" aria-modal="true" aria-label="Ticket &amp; Roast Welcome">
        <p class="title-eyebrow">Cozy 1-Room IT Support Sim</p>
        <h1 class="title-heading">TICKET &amp; ROAST</h1>
        ${saveSummary}
        <div class="title-secondary-actions">
          <button type="button" class="mini-btn" data-title-action="help">How to Play</button>
          <button type="button" class="mini-btn" data-title-action="settings">Settings</button>
        </div>
        <p class="title-hint">WASD / Arrows to walk · E to talk &amp; repair · H for Controls</p>
      </div>
    `;

    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
  }

  hide(): void {
    if (!this.openState) return;
    this.openState = false;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
  }

  dispose(): void {
    this.rootEl.removeEventListener('click', this.handleClick);
  }
}
