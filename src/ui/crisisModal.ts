import { renderBsodStormBoss } from '../puzzles/bsodCrisisPuzzle';
import {
  renderCyberBreachBoss,
  renderServerOutageBoss,
  type CrisisPuzzleRenderer,
} from '../puzzles/crisisPuzzles';
import { renderSslCertBoss } from '../puzzles/sslCrisisPuzzle';
import type { ActiveCrisis, CrisisKind } from '../types/state';
import type { RepairGrade } from '../types/ticket';
import type { PuzzleSfx } from '../puzzles/puzzleHost';

const CRISIS_TAGS: Readonly<Record<CrisisKind, string>> = {
  cyber_breach: 'CYBER BREACH',
  server_outage: 'SERVER OUTAGE',
  bsod_storm: 'BSOD STORM',
  ssl_cert_meltdown: 'SSL MELTDOWN',
};

const CRISIS_RENDERERS: Readonly<Record<CrisisKind, CrisisPuzzleRenderer>> = {
  cyber_breach: renderCyberBreachBoss,
  server_outage: renderServerOutageBoss,
  bsod_storm: renderBsodStormBoss,
  ssl_cert_meltdown: renderSslCertBoss,
};

export interface CrisisModalOptions {
  rootEl: HTMLElement;
  onOpenChange: (isOpen: boolean) => void;
  onCrisisSolved: (kind: CrisisKind, grade: RepairGrade, mistakes: number) => void;
  sfx: PuzzleSfx;
  getDay: () => number;
  getHasToolkit: () => boolean;
}

export class CrisisModal {
  private readonly opts: CrisisModalOptions;
  private readonly progressByCrisisId = new Map<string, Record<string, unknown>>();
  private activeCrisis: ActiveCrisis | null = null;
  private disposeActive: (() => void) | null = null;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.isOpen()) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      this.close();
    }
  };

  constructor(opts: CrisisModalOptions) {
    this.opts = opts;
    window.addEventListener('keydown', this.handleKeyDown);
  }

  isOpen(): boolean {
    return this.activeCrisis !== null;
  }

  open(crisis: ActiveCrisis): void {
    this.cleanup();
    this.activeCrisis = crisis;

    const tag = CRISIS_TAGS[crisis.kind];
    this.opts.rootEl.innerHTML = `
      <div class="puzzle-modal crisis-modal" role="dialog" aria-modal="true" aria-label="${crisis.title}">
        <div class="puzzle-header crisis-header">
          <div class="puzzle-header-left">
            <span class="crisis-badge">🚨 ${tag}</span>
            <div class="puzzle-title-wrap">
              <h2 class="puzzle-title">${crisis.title}</h2>
              <p class="puzzle-subtitle">Core Server Mainframe · Floor Timer Paused · Completed Phases Save Automatically</p>
            </div>
          </div>
          <button type="button" class="puzzle-close-btn" data-crisis-close>Step Out (Esc)</button>
        </div>
        <div class="puzzle-body" data-crisis-stage></div>
      </div>
    `;

    this.opts.rootEl.querySelector<HTMLButtonElement>('[data-crisis-close]')?.addEventListener('click', () => {
      this.close();
    });

    const stageEl = this.opts.rootEl.querySelector<HTMLElement>('[data-crisis-stage]');
    if (!stageEl) {
      throw new Error('Missing crisis stage element.');
    }

    this.opts.rootEl.classList.remove('hidden');
    this.opts.rootEl.setAttribute('aria-hidden', 'false');
    this.opts.onOpenChange(true);

    const saved = this.progressByCrisisId.get(crisis.id) ?? {};
    const renderer = CRISIS_RENDERERS[crisis.kind];

    this.disposeActive = renderer({
      crisisId: crisis.id,
      day: this.opts.getDay(),
      hasToolkit: this.opts.getHasToolkit(),
      container: stageEl,
      savedState: { ...saved },
      saveState: (next) => {
        this.progressByCrisisId.set(crisis.id, { ...next });
      },
      onSolved: ({ grade, mistakes }) => {
        const solvedKind = crisis.kind;
        this.progressByCrisisId.delete(crisis.id);
        this.close();
        this.opts.onCrisisSolved(solvedKind, grade, mistakes);
      },
      sfx: this.opts.sfx,
    });
  }

  close(): void {
    if (!this.activeCrisis) return;
    this.cleanup();
    this.activeCrisis = null;
    this.opts.rootEl.classList.add('hidden');
    this.opts.rootEl.setAttribute('aria-hidden', 'true');
    this.opts.rootEl.innerHTML = '';
    this.opts.onOpenChange(false);
  }

  clearProgress(): void {
    this.progressByCrisisId.clear();
  }

  dispose(): void {
    this.cleanup();
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  private cleanup(): void {
    if (this.disposeActive) {
      this.disposeActive();
      this.disposeActive = null;
    }
  }
}
