import type { SpriteAtlas } from '../engine/sprites';
import type { DialogueSpeed } from '../simulation/saveLoad';

export interface DialogueFollowUp {
  lines: readonly string[];
  choices?: readonly DialogueChoice[];
}

export interface DialogueChoice {
  label: string;
  onSelect: () => DialogueFollowUp | void;
}

export interface DialogueSession {
  speakerName: string;
  speakerRole: string;
  portraitKey: string;
  badgeText?: string;
  lines: readonly string[];
  choices?: readonly DialogueChoice[];
}

const SPEED_CHARS_PER_SEC: Readonly<Record<DialogueSpeed, number>> = {
  cozy: 38,
  fast: 90,
  instant: Number.POSITIVE_INFINITY,
};
const OPEN_KEY_GUARD_MS = 120;

export class DialogueBox {
  private readonly portraitCanvas: HTMLCanvasElement;
  private readonly portraitCtx: CanvasRenderingContext2D;
  private readonly speakerNameEl: HTMLElement;
  private readonly speakerRoleEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly textEl: HTMLElement;
  private readonly continueHintEl: HTMLElement;
  private readonly choicesEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly bodyArea: HTMLElement;

  private openState = false;
  private openedAt = 0;
  private lines: readonly string[] = [];
  private lineIndex = 0;
  private choices: readonly DialogueChoice[] = [];
  private charProgress = 0;
  private currentLineFull = '';
  private choicesVisible = false;
  private speed: DialogueSpeed = 'cozy';

  private readonly onOpenChange: (isOpen: boolean) => void;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) return;
    if (performance.now() - this.openedAt < OPEN_KEY_GUARD_MS) return;

    if (event.code === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }

    if (this.choicesVisible && this.choices.length > 0) {
      if (event.code === 'Digit1' || event.code === 'Digit2' || event.code === 'Digit3') {
        const index = Number(event.code.slice(-1)) - 1;
        const choice = this.choices[index];
        if (choice) {
          event.preventDefault();
          this.selectChoice(choice);
        }
        return;
      }
    }

    if (event.code === 'KeyE' || event.code === 'Space' || event.code === 'Enter') {
      if (event.repeat) return;
      event.preventDefault();
      this.advance();
    }
  };

  constructor(
    private readonly rootEl: HTMLElement,
    private readonly atlas: SpriteAtlas,
    onOpenChange: (isOpen: boolean) => void,
  ) {
    this.onOpenChange = onOpenChange;

    this.rootEl.innerHTML = `
      <div class="dialogue-box" role="dialog" aria-modal="false" aria-label="Coworker Dialogue">
        <div class="dialogue-portrait-frame">
          <canvas class="dialogue-portrait-canvas" width="32" height="32"></canvas>
        </div>
        <div class="dialogue-content">
          <div class="dialogue-header">
            <div class="dialogue-speaker-group">
              <span class="dialogue-speaker-name"></span>
              <span class="dialogue-speaker-role"></span>
              <span class="dialogue-ticket-badge hidden"></span>
            </div>
            <button type="button" class="dialogue-close-btn" title="Close (Esc)">Esc</button>
          </div>
          <div class="dialogue-body" role="button" tabindex="0" aria-label="Advance dialogue">
            <p class="dialogue-text"></p>
            <span class="dialogue-continue hidden" aria-hidden="true">▼</span>
          </div>
          <div class="dialogue-choices hidden"></div>
        </div>
      </div>
    `;

    const canvas = this.rootEl.querySelector<HTMLCanvasElement>('.dialogue-portrait-canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      throw new Error('Failed to initialize dialogue portrait canvas.');
    }
    this.portraitCanvas = canvas;
    this.portraitCtx = ctx;
    this.portraitCtx.imageSmoothingEnabled = false;

    this.speakerNameEl = this.queryRequired('.dialogue-speaker-name');
    this.speakerRoleEl = this.queryRequired('.dialogue-speaker-role');
    this.badgeEl = this.queryRequired('.dialogue-ticket-badge');
    this.textEl = this.queryRequired('.dialogue-text');
    this.continueHintEl = this.queryRequired('.dialogue-continue');
    this.choicesEl = this.queryRequired('.dialogue-choices');
    this.bodyArea = this.queryRequired('.dialogue-body');
    this.closeBtn = this.queryRequired<HTMLButtonElement>('.dialogue-close-btn');

    this.bodyArea.addEventListener('click', () => {
      if (!this.openState) return;
      this.advance();
    });
    this.closeBtn.addEventListener('click', () => {
      this.close();
    });

    window.addEventListener('keydown', this.handleKeyDown);
  }

  isOpen(): boolean {
    return this.openState;
  }

  setSpeed(speed: DialogueSpeed): void {
    this.speed = speed;
  }

  open(session: DialogueSession): void {
    this.speakerNameEl.textContent = session.speakerName;
    this.speakerRoleEl.textContent = session.speakerRole;

    if (session.badgeText) {
      this.badgeEl.textContent = session.badgeText;
      this.badgeEl.classList.remove('hidden');
    } else {
      this.badgeEl.textContent = '';
      this.badgeEl.classList.add('hidden');
    }

    this.drawPortrait(session.portraitKey);

    this.openState = true;
    this.openedAt = performance.now();
    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
    this.setConversation(session.lines, session.choices ?? []);
    this.onOpenChange(true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.lines = [];
    this.choices = [];
    this.choicesVisible = false;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.choicesEl.classList.add('hidden');
    this.choicesEl.innerHTML = '';
    this.onOpenChange(false);
  }

  update(dtSeconds: number): void {
    if (!this.openState) return;

    const clampedDt = Math.min(Math.max(dtSeconds, 0), 0.05);
    if (this.charProgress < this.currentLineFull.length) {
      const rate = SPEED_CHARS_PER_SEC[this.speed];
      this.charProgress = Number.isFinite(rate)
        ? Math.min(this.currentLineFull.length, this.charProgress + clampedDt * rate)
        : this.currentLineFull.length;
      this.textEl.textContent = this.currentLineFull.slice(0, Math.floor(this.charProgress));

      if (this.charProgress >= this.currentLineFull.length) {
        this.onLineRevealed();
      }
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  private setConversation(lines: readonly string[], choices: readonly DialogueChoice[]): void {
    this.lines = lines.length > 0 ? lines : ['...'];
    this.choices = choices;
    this.lineIndex = 0;
    this.choicesVisible = false;
    this.choicesEl.classList.add('hidden');
    this.choicesEl.innerHTML = '';
    this.startCurrentLine();
  }

  private startCurrentLine(): void {
    this.currentLineFull = this.lines[this.lineIndex] ?? '';
    if (this.speed === 'instant') {
      this.charProgress = this.currentLineFull.length;
      this.textEl.textContent = this.currentLineFull;
      this.continueHintEl.classList.add('hidden');
      this.onLineRevealed();
      return;
    }
    this.charProgress = 0;
    this.textEl.textContent = '';
    this.continueHintEl.classList.add('hidden');
  }

  private onLineRevealed(): void {
    const isLastLine = this.lineIndex >= this.lines.length - 1;
    if (isLastLine && this.choices.length > 0) {
      this.renderChoices();
      this.continueHintEl.classList.add('hidden');
    } else {
      this.continueHintEl.classList.remove('hidden');
    }
  }

  private advance(): void {
    if (this.charProgress < this.currentLineFull.length) {
      this.charProgress = this.currentLineFull.length;
      this.textEl.textContent = this.currentLineFull;
      this.onLineRevealed();
      return;
    }

    const isLastLine = this.lineIndex >= this.lines.length - 1;
    if (!isLastLine) {
      this.lineIndex += 1;
      this.startCurrentLine();
      return;
    }

    if (this.choices.length > 0) {
      if (!this.choicesVisible) {
        this.renderChoices();
      }
      return;
    }

    this.close();
  }

  private renderChoices(): void {
    this.choicesVisible = true;
    this.choicesEl.innerHTML = '';
    this.choices.forEach((choice, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dialogue-choice-btn';
      btn.textContent = `${index + 1}. ${choice.label}`;
      btn.addEventListener('click', () => {
        this.selectChoice(choice);
      });
      this.choicesEl.appendChild(btn);
    });
    this.choicesEl.classList.remove('hidden');
  }

  private selectChoice(choice: DialogueChoice): void {
    const followUp = choice.onSelect();
    if (!this.openState) return;
    if (followUp && followUp.lines.length > 0) {
      this.setConversation(followUp.lines, followUp.choices ?? []);
    } else {
      this.close();
    }
  }

  private drawPortrait(portraitKey: string): void {
    this.portraitCtx.imageSmoothingEnabled = false;
    this.portraitCtx.clearRect(0, 0, this.portraitCanvas.width, this.portraitCanvas.height);
    const sprite = this.atlas.get(portraitKey);
    if (sprite) {
      this.portraitCtx.drawImage(sprite, 0, 0, 32, 32);
    }
  }

  private queryRequired<T extends HTMLElement>(selector: string): T {
    const el = this.rootEl.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing DialogueBox element: ${selector}`);
    }
    return el;
  }
}
