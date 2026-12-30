import type { GameState } from '../types/state';

type TutorialStage = 'triage' | 'walk' | 'repair' | 'doc';

interface TutorialStepDef {
  stage: TutorialStage;
  title: string;
  body: string;
}

export interface ContextualTip {
  badge: string;
  title: string;
  body: string;
}

const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    stage: 'triage',
    title: 'Triage Your First Ticket',
    body: 'In the Helpdesk panel on the right, pick both a Category and Priority chip on the incoming ticket.',
  },
  {
    stage: 'walk',
    title: 'Walk & Talk to Coworker',
    body: 'Use WASD / Arrows or click the floor to walk to the highlighted desk, then press E to talk.',
  },
  {
    stage: 'repair',
    title: 'Complete the Repair',
    body: 'Open the Repair Workbench from dialogue (or press E at the marked station) and finish the fix.',
  },
  {
    stage: 'doc',
    title: 'Document & Close',
    body: 'Click Document & Close on the Helpdesk card (or press E at your IT Desk) to log the 3-pick report.',
  },
];

export interface TutorialOverlayOptions {
  rootEl: HTMLElement;
  appRootEl: HTMLElement;
  onFinished: (skipped: boolean) => void;
}

export class TutorialOverlay {
  private readonly rootEl: HTMLElement;
  private readonly appRootEl: HTMLElement;
  private readonly onFinished: (skipped: boolean) => void;

  private active = false;
  private completedBanner = false;
  private tipVisible = false;
  private currentStep = 0; // 0..3
  private waitingForTicket = false;
  private hideTimerId: number | null = null;

  private readonly handleClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const skipBtn = target.closest<HTMLButtonElement>('button[data-tut-action="skip"]');
    if (skipBtn && this.active) {
      this.hide();
      this.onFinished(true);
      return;
    }

    const dismissTipBtn = target.closest<HTMLButtonElement>(
      'button[data-tut-action="dismiss-tip"]',
    );
    if (dismissTipBtn && this.tipVisible) {
      this.hide();
    }
  };

  constructor(options: TutorialOverlayOptions) {
    this.rootEl = options.rootEl;
    this.appRootEl = options.appRootEl;
    this.onFinished = options.onFinished;
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isActive(): boolean {
    return this.active;
  }

  start(): void {
    this.clearHideTimer();
    this.active = true;
    this.completedBanner = false;
    this.tipVisible = false;
    this.currentStep = 0;
    this.waitingForTicket = false;
    this.render();
  }

  showTip(tip: ContextualTip): boolean {
    if (this.active || this.completedBanner || this.tipVisible) return false;
    this.clearHideTimer();
    this.tipVisible = true;
    this.appRootEl.dataset.tutStage = '';
    this.rootEl.innerHTML = `
      <div class="tutorial-card tutorial-card--tip" role="status">
        <div class="tutorial-top">
          <span class="tutorial-step-tag tutorial-step-tag--tip">${tip.badge}</span>
          <button type="button" class="tutorial-skip-btn" data-tut-action="dismiss-tip">
            Got it
          </button>
        </div>
        <p class="tutorial-title">${tip.title}</p>
        <p class="tutorial-body">${tip.body}</p>
      </div>
    `;
    this.rootEl.classList.remove('hidden');
    this.hideTimerId = window.setTimeout(() => {
      this.hide();
    }, 10000);
    return true;
  }

  hide(): void {
    this.clearHideTimer();
    this.appRootEl.dataset.tutStage = '';
    if (!this.active && !this.completedBanner && !this.tipVisible) return;
    this.active = false;
    this.completedBanner = false;
    this.tipVisible = false;
    this.waitingForTicket = false;
    this.rootEl.classList.add('hidden');
    this.rootEl.innerHTML = '';
  }

  sync(state: GameState, hasTalkedToCoworker: boolean): void {
    if (!this.active || this.completedBanner || state.titleOpen || state.cutsceneActive) return;

    const hasOpenTicket = state.tickets.some((t) => t.status !== 'closed');
    const hasTriaged = state.tickets.some(
      (t) =>
        (t.triage.category !== undefined && t.triage.priority !== undefined) ||
        t.status === 'triaged' ||
        t.status === 'in_progress' ||
        t.status === 'fixed_needs_docs' ||
        t.status === 'closed',
    );
    const hasInProgress =
      state.puzzleOpen || state.tickets.some((t) => t.status === 'in_progress');
    const hasFixed = state.tickets.some(
      (t) => t.status === 'fixed_needs_docs' || t.status === 'closed',
    );
    const hasClosed = state.tickets.some((t) => t.status === 'closed');

    if (hasClosed) {
      this.completedBanner = true;
      this.active = false;
      this.appRootEl.dataset.tutStage = '';
      this.renderComplete();
      this.onFinished(false);
      this.clearHideTimer();
      this.hideTimerId = window.setTimeout(() => {
        this.hide();
      }, 3600);
      return;
    }

    let nextStep = 0;
    if (hasFixed) {
      nextStep = 3;
    } else if (hasInProgress || (hasTriaged && hasTalkedToCoworker)) {
      nextStep = 2;
    } else if (hasTriaged) {
      nextStep = 1;
    } else {
      nextStep = 0;
    }

    const nextWaiting = nextStep === 0 && !hasOpenTicket;
    if (nextStep > this.currentStep || nextWaiting !== this.waitingForTicket) {
      if (nextStep > this.currentStep) {
        this.currentStep = nextStep;
      }
      this.waitingForTicket = nextWaiting;
      this.render();
    }
  }

  dispose(): void {
    this.clearHideTimer();
    this.appRootEl.dataset.tutStage = '';
    this.rootEl.removeEventListener('click', this.handleClick);
  }

  private clearHideTimer(): void {
    if (this.hideTimerId !== null) {
      window.clearTimeout(this.hideTimerId);
      this.hideTimerId = null;
    }
  }

  private render(): void {
    const step = TUTORIAL_STEPS[this.currentStep];
    if (!step) return;

    this.appRootEl.dataset.tutStage = this.waitingForTicket ? '' : step.stage;

    const pips = TUTORIAL_STEPS.map((_, idx) => {
      const cls =
        idx < this.currentStep
          ? 'tut-pip is-done'
          : idx === this.currentStep
            ? 'tut-pip is-current'
            : 'tut-pip';
      return `<span class="${cls}"></span>`;
    }).join('');

    const body = this.waitingForTicket
      ? 'Waiting for the next incoming ticket — or click Skip to Next Call in Helpdesk!'
      : step.body;

    this.rootEl.innerHTML = `
      <div class="tutorial-card" role="status">
        <div class="tutorial-top">
          <span class="tutorial-step-tag">Orientation ${this.currentStep + 1}/4</span>
          <button type="button" class="tutorial-skip-btn" data-tut-action="skip">
            Skip Tutorial
          </button>
        </div>
        <p class="tutorial-title">${step.title}</p>
        <p class="tutorial-body">${body}</p>
        <div class="tutorial-pips">${pips}</div>
      </div>
    `;
    this.rootEl.classList.remove('hidden');
  }

  private renderComplete(): void {
    this.rootEl.innerHTML = `
      <div class="tutorial-card tutorial-card--done" role="status">
        <div class="tutorial-top">
          <span class="tutorial-step-tag tutorial-step-tag--done">Complete!</span>
        </div>
        <p class="tutorial-title">Orientation Complete!</p>
        <p class="tutorial-body">Shift clock is now running — enjoy Day 1! Press H anytime for Controls.</p>
      </div>
    `;
    this.rootEl.classList.remove('hidden');
  }
}
