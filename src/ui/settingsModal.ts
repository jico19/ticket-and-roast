import type { DialogueSpeed, PlayerSettings } from '../simulation/saveLoad';
import { isCrisisKind, type CrisisKind } from '../types/state';

const VOLUME_STEPS: readonly number[] = [0, 0.25, 0.5, 0.75, 1];
const SPEED_OPTIONS: readonly { value: DialogueSpeed; label: string }[] = [
  { value: 'cozy', label: 'Cozy' },
  { value: 'fast', label: 'Fast' },
  { value: 'instant', label: 'Instant' },
];

export interface SettingsModalOptions {
  rootEl: HTMLElement;
  getSettings: () => PlayerSettings;
  hasSave: () => boolean;
  onUpdateSettings: (patch: Partial<PlayerSettings>) => void;
  onReplayTutorial: () => void;
  onResetSave: () => void;
  onTriggerCrisisDrill: (kind: CrisisKind) => void;
  onOpenChange: (isOpen: boolean) => void;
}

export class SettingsModal {
  private readonly rootEl: HTMLElement;
  private readonly opts: SettingsModalOptions;
  private openState = false;
  private confirmingReset = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.close();
    }
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.openState) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    if (target === this.rootEl) {
      this.close();
      return;
    }

    const btn = target.closest<HTMLButtonElement>('button[data-set-action]');
    if (!btn) return;

    const action = btn.dataset.setAction;
    if (action === 'close') {
      this.close();
      return;
    }

    if (action === 'toggle-mute') {
      const cur = this.opts.getSettings();
      this.opts.onUpdateSettings({ muted: !cur.muted });
      this.render();
      return;
    }

    if (action === 'toggle-music') {
      const cur = this.opts.getSettings();
      this.opts.onUpdateSettings({ musicEnabled: !cur.musicEnabled });
      this.render();
      return;
    }

    if (action === 'music-vol') {
      const vol = Number(btn.dataset.value);
      if (Number.isFinite(vol)) {
        this.opts.onUpdateSettings({ musicVolume: vol, musicEnabled: vol > 0 });
        this.render();
      }
      return;
    }

    if (action === 'sfx-vol') {
      const vol = Number(btn.dataset.value);
      if (Number.isFinite(vol)) {
        this.opts.onUpdateSettings({ sfxVolume: vol });
        this.render();
      }
      return;
    }

    if (action === 'speed') {
      const val = btn.dataset.value;
      if (val === 'cozy' || val === 'fast' || val === 'instant') {
        this.opts.onUpdateSettings({ dialogueSpeed: val });
        this.render();
      }
      return;
    }

    if (action === 'replay-tutorial') {
      this.close();
      this.opts.onReplayTutorial();
      return;
    }

    if (import.meta.env.DEV && action === 'crisis-drill') {
      const kind = btn.dataset.value;
      if (isCrisisKind(kind)) {
        this.close();
        this.opts.onTriggerCrisisDrill(kind);
      }
      return;
    }

    if (action === 'ask-reset') {
      this.confirmingReset = true;
      this.render();
      return;
    }

    if (action === 'cancel-reset') {
      this.confirmingReset = false;
      this.render();
      return;
    }

    if (action === 'confirm-reset') {
      this.confirmingReset = false;
      this.close();
      this.opts.onResetSave();
    }
  };

  constructor(options: SettingsModalOptions) {
    this.rootEl = options.rootEl;
    this.opts = options;
    window.addEventListener('keydown', this.handleKeyDown, true);
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.openState;
  }

  open(): void {
    this.openState = true;
    this.confirmingReset = false;
    this.render();
    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
    this.opts.onOpenChange(true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.confirmingReset = false;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
    this.opts.onOpenChange(false);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown, true);
    this.rootEl.removeEventListener('click', this.handleClick);
  }

  private render(): void {
    const s = this.opts.getSettings();
    const saveExists = this.opts.hasSave();

    const makeVolChips = (action: string, current: number): string =>
      VOLUME_STEPS.map((step) => {
        const active = Math.abs(current - step) < 0.05;
        return `<button type="button" class="triage-chip${active ? ' is-selected' : ''}" data-set-action="${action}" data-value="${step}" aria-pressed="${active}">${Math.round(step * 100)}%</button>`;
      }).join('');

    const speedChips = SPEED_OPTIONS.map((opt) => {
      const active = s.dialogueSpeed === opt.value;
      return `<button type="button" class="triage-chip${active ? ' is-selected' : ''}" data-set-action="speed" data-value="${opt.value}" aria-pressed="${active}">${opt.label}</button>`;
    }).join('');

    const resetSection = this.confirmingReset
      ? `
        <div class="settings-confirm-box">
          <span>Clear all saved progress, Reputation, Budget, and Knowledge Base?</span>
          <div class="puzzle-row">
            <button type="button" class="puzzle-btn" data-set-action="cancel-reset">Cancel</button>
            <button type="button" class="puzzle-btn puzzle-btn--danger" data-set-action="confirm-reset">Confirm Reset</button>
          </div>
        </div>
      `
      : `
        <div class="settings-row">
          <span class="settings-label">Local Save Data</span>
          <button type="button" class="puzzle-btn puzzle-btn--danger" data-set-action="ask-reset" ${saveExists ? '' : 'disabled'}>
            Reset Local Save
          </button>
        </div>
      `;

    const crisisDrillSection = import.meta.env.DEV
      ? `
          <div class="settings-row">
            <span class="settings-label">Crisis Drill (Test Boss)</span>
            <div class="triage-chips">
              <button type="button" class="triage-chip" data-set-action="crisis-drill" data-value="cyber_breach">
                🚨 Cyber Breach
              </button>
              <button type="button" class="triage-chip" data-set-action="crisis-drill" data-value="server_outage">
                🔥 Server Outage
              </button>
              <button type="button" class="triage-chip" data-set-action="crisis-drill" data-value="bsod_storm">
                💀 BSOD Storm
              </button>
              <button type="button" class="triage-chip" data-set-action="crisis-drill" data-value="ssl_cert_meltdown">
                🔒 SSL Meltdown
              </button>
            </div>
          </div>
        `
      : '';

    this.rootEl.innerHTML = `
      <div class="utility-modal settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
        <div class="puzzle-header">
          <div class="puzzle-header-left">
            <span class="puzzle-id-pill">Settings</span>
            <div class="puzzle-title-wrap">
              <h2 class="puzzle-title">Game Preferences</h2>
              <p class="puzzle-subtitle">Saved automatically to this browser</p>
            </div>
          </div>
          <button type="button" class="puzzle-close-btn" data-set-action="close">Close (Esc)</button>
        </div>

        <div class="puzzle-body">
          <div class="settings-row">
            <span class="settings-label">Master Sound</span>
            <button type="button" class="triage-chip${!s.muted ? ' is-selected' : ''}" data-set-action="toggle-mute">
              ${s.muted ? 'Muted' : 'Sound On'}
            </button>
          </div>

          <div class="settings-row">
            <span class="settings-label">Background Music</span>
            <button type="button" class="triage-chip${s.musicEnabled ? ' is-selected' : ''}" data-set-action="toggle-music">
              ${s.musicEnabled ? 'Music On' : 'Music Off'}
            </button>
          </div>

          <div class="settings-row">
            <span class="settings-label">Music Volume</span>
            <div class="triage-chips">${makeVolChips('music-vol', s.musicVolume)}</div>
          </div>

          <div class="settings-row">
            <span class="settings-label">SFX Volume</span>
            <div class="triage-chips">${makeVolChips('sfx-vol', s.sfxVolume)}</div>
          </div>

          <div class="settings-row">
            <span class="settings-label">Dialogue Speed</span>
            <div class="triage-chips">${speedChips}</div>
          </div>

          <div class="settings-row">
            <span class="settings-label">First-Shift Tutorial</span>
            <button type="button" class="puzzle-btn puzzle-btn--primary" data-set-action="replay-tutorial">
              Replay Tutorial
            </button>
          </div>

          ${crisisDrillSection}

          ${resetSection}

          <div class="puzzle-actions">
            <button type="button" class="puzzle-btn puzzle-btn--success" data-set-action="close">Done</button>
          </div>
        </div>
      </div>
    `;
  }
}
