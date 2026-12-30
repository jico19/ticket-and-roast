import { sanitizePlayerName } from '../simulation/saveLoad';
import { COMPANY_NAME, DEFAULT_PLAYER_NAME } from '../types/state';
import type { DialogueSession } from './dialogueBox';
import type { CoworkerRuntime, PlayerState, Vec2 } from '../types/world';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface IntroCutsceneOptions {
  rootEl: HTMLElement;
  player: PlayerState;
  getCoworkerRuntimes: () => CoworkerRuntime[];
  getPlayerName: () => string;
  onSubmitPlayerName: (name: string) => void;
  spawnPoint: Vec2;
  openDialogue: (session: DialogueSession) => void;
  closeDialogue: () => void;
  showCoworkerBubble: (coworkerId: string, text: string, durationMs?: number) => void;
  showPlayerBubble: (text: string, durationMs?: number) => void;
  playFootstep: () => void;
  playDialogueBlip: () => void;
  onComplete: (skipped: boolean) => void;
}

type CutscenePhase =
  | 'idle'
  | 'walk_enter'
  | 'greet_pause'
  | 'greet_dialogue'
  | 'name_prompt'
  | 'floor_cheer'
  | 'walk_to_desk'
  | 'desk_tour_dialogue';

const DOOR_START: Vec2 = { x: 251, y: 324 };
const DOOR_STOP_Y = 294;
const REYES_GREET_POS: Vec2 = { x: 248, y: 262 };
const REYES_DESK_POS: Vec2 = { x: 96, y: 268 };

export class IntroCutscene {
  private readonly opts: IntroCutsceneOptions;
  private active = false;
  private phase: CutscenePhase = 'idle';
  private phaseTimer = 0;
  private footstepTimer = 0;
  private firedBeats = new Set<string>();
  private finishing = false;

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.active) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest<HTMLButtonElement>('button[data-cutscene-action="skip"]');
    if (!btn) return;
    this.skip();
  };

  constructor(options: IntroCutsceneOptions) {
    this.opts = options;
    this.opts.rootEl.addEventListener('click', this.handleClick);
  }

  isActive(): boolean {
    return this.active;
  }

  start(): void {
    this.active = true;
    this.finishing = false;
    this.phase = 'walk_enter';
    this.phaseTimer = 0;
    this.footstepTimer = 0.08;
    this.firedBeats.clear();

    const { player, getCoworkerRuntimes, rootEl } = this.opts;
    player.x = DOOR_START.x;
    player.y = DOOR_START.y;
    player.facing = 'up';
    player.isMoving = true;

    const reyes = getCoworkerRuntimes().find((rt) => rt.id === 'reyes');
    if (reyes) {
      reyes.x = REYES_GREET_POS.x;
      reyes.y = REYES_GREET_POS.y;
      reyes.panicking = false;
      reyes.returning = false;
      reyes.facingLeft = false;
      reyes.activityPhase = 'seated';
      reyes.activityKind = null;
      reyes.waypoints = [];
      reyes.holdingItem = null;
      reyes.holdTimer = 0;
      reyes.isWalking = false;
    }

    rootEl.innerHTML = `
      <div class="cutscene-bar cutscene-bar--top">
        <span class="cutscene-badge">Day 1 · New Hire Orientation</span>
        <button type="button" class="cutscene-skip-btn" data-cutscene-action="skip">
          Skip Intro
        </button>
      </div>
      <div class="cutscene-bar cutscene-bar--bottom">
        <span class="cutscene-hint">Welcome to ${escapeHtml(COMPANY_NAME)}</span>
      </div>
    `;
    rootEl.classList.remove('hidden');
    rootEl.setAttribute('aria-hidden', 'false');
  }

  skip(): void {
    if (!this.active || this.finishing) return;
    this.finish(true);
  }

  cancel(): void {
    if (!this.active && this.phase === 'idle') return;
    this.active = false;
    this.finishing = false;
    this.phase = 'idle';
    this.phaseTimer = 0;
    this.firedBeats.clear();
    this.opts.rootEl.classList.add('hidden');
    this.opts.rootEl.setAttribute('aria-hidden', 'true');
    this.opts.rootEl.innerHTML = '';
  }

  notifyDialogueClosed(): void {
    if (!this.active || this.finishing) return;
    if (this.phase === 'greet_dialogue') {
      this.enterPhase('name_prompt');
      this.showNamePrompt();
    } else if (this.phase === 'desk_tour_dialogue') {
      this.finish(false);
    }
  }

  update(dtSeconds: number): void {
    if (!this.active || this.finishing) return;
    const dt = Math.min(Math.max(dtSeconds, 0), 0.05);
    if (dt === 0) return;

    this.phaseTimer += dt;
    const { player, getCoworkerRuntimes, spawnPoint } = this.opts;
    const reyes = getCoworkerRuntimes().find((rt) => rt.id === 'reyes');

    if (this.phase === 'walk_enter') {
      player.facing = 'up';
      player.isMoving = true;
      player.y = Math.max(DOOR_STOP_Y, player.y - 56 * dt);
      this.tickFootstep(dt);

      if (player.y <= DOOR_STOP_Y) {
        player.y = DOOR_STOP_Y;
        player.isMoving = false;
        this.opts.showCoworkerBubble('reyes', 'Welcome aboard!', 2200);
        this.enterPhase('greet_pause');
      }
      return;
    }

    if (this.phase === 'greet_pause') {
      if (this.phaseTimer >= 0.45) {
        this.enterPhase('greet_dialogue');
        this.opts.playDialogueBlip();
        this.opts.openDialogue({
          speakerName: 'Ms. Reyes',
          speakerRole: 'Manager',
          portraitKey: 'portrait_reyes',
          badgeText: 'Orientation',
          lines: [
            `Welcome to your first day at ${COMPANY_NAME}, our brand-new IT Specialist!`,
            "Before I introduce you to everyone, let's print your shiny new IT badge—what name should we put on it?",
          ],
        });
      }
      return;
    }

    if (this.phase === 'name_prompt') {
      return;
    }

    if (this.phase === 'floor_cheer') {
      const playerName = this.opts.getPlayerName();
      this.fireOnce('reyes_intro', 0, () => {
        this.opts.showCoworkerBubble('reyes', `Team, say hi to ${playerName}, our new IT hire!`, 2400);
      });
      this.fireOnce('mara_hi', 0.25, () => {
        this.opts.showCoworkerBubble('mara', `Welcome, ${playerName}!! 👋`, 2400);
      });
      this.fireOnce('toby_hi', 0.55, () => {
        this.opts.showCoworkerBubble('toby', 'Pls save my PC! 😄', 2500);
      });
      this.fireOnce('ken_hi', 0.9, () => {
        this.opts.showCoworkerBubble('ken', "Glad you're here!", 2400);
      });
      this.fireOnce('sam_hi', 1.2, () => {
        this.opts.showCoworkerBubble('sam', 'Donuts are top-right! 🍩', 2500);
      });
      this.fireOnce('player_hi', 1.45, () => {
        this.opts.showPlayerBubble('Happy to be here!', 2000);
      });

      if (this.phaseTimer >= 1.95) {
        this.enterPhase('walk_to_desk');
      }
      return;
    }

    if (this.phase === 'walk_to_desk') {
      let playerDone = true;
      if (player.y > spawnPoint.y + 0.5) {
        player.facing = 'up';
        player.isMoving = true;
        player.y = Math.max(spawnPoint.y, player.y - 68 * dt);
        playerDone = false;
      } else if (player.x > spawnPoint.x + 0.5) {
        player.y = spawnPoint.y;
        player.facing = 'left';
        player.isMoving = true;
        player.x = Math.max(spawnPoint.x, player.x - 68 * dt);
        playerDone = false;
      } else {
        player.x = spawnPoint.x;
        player.y = spawnPoint.y;
        player.isMoving = false;
        player.facing = 'right';
      }

      let reyesDone = true;
      if (reyes) {
        const dx = REYES_DESK_POS.x - reyes.x;
        const dy = REYES_DESK_POS.y - reyes.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1) {
          const step = Math.min(dist, 66 * dt);
          reyes.x += (dx / dist) * step;
          reyes.y += (dy / dist) * step;
          reyes.facingLeft = dx < -0.5;
          reyes.isWalking = true;
          reyesDone = false;
        } else {
          reyes.x = REYES_DESK_POS.x;
          reyes.y = REYES_DESK_POS.y;
          reyes.facingLeft = true;
          reyes.isWalking = false;
        }
      }

      if (!playerDone) {
        this.tickFootstep(dt);
      }

      if (playerDone && reyesDone) {
        this.enterPhase('desk_tour_dialogue');
        this.opts.playDialogueBlip();
        this.opts.openDialogue({
          speakerName: 'Ms. Reyes',
          speakerRole: 'Manager',
          portraitKey: 'portrait_reyes',
          badgeText: 'Orientation',
          lines: [
            `Here's your IT Desk, ${this.opts.getPlayerName()}! Use your PC anytime for the Ticket Queue, Knowledge Base, and IT Shop upgrades.`,
            'Printer Corner, Network Rack, and the Break Room coffee bar are along the back wall.',
            "No rush on your very first call—I'll hold the shift clock until you close it out!",
          ],
          choices: [
            {
              label: 'Ready for my first ticket!',
              onSelect: () => ({
                lines: [
                  "That's the spirit! Sounds like Toby just pinged Helpdesk—try triaging his ticket on the right panel first!",
                ],
              }),
            },
            {
              label: 'Wait—free coffee in the break room?',
              onSelect: () => ({
                lines: [
                  "Haha, yes! Drink a cup for a speed boost—or gift one to a coworker to calm their patience. Now let's tackle Toby's ticket!",
                ],
              }),
            },
          ],
        });
      }
    }
  }

  dispose(): void {
    this.opts.rootEl.removeEventListener('click', this.handleClick);
  }

  private showNamePrompt(): void {
    this.removeNamePrompt();

    const currentName = this.opts.getPlayerName();
    const prefill = currentName !== DEFAULT_PLAYER_NAME ? currentName : '';

    const backdrop = document.createElement('div');
    backdrop.className = 'cutscene-badge-backdrop';
    backdrop.innerHTML = `
      <div class="cutscene-badge-card" role="dialog" aria-modal="true" aria-label="New Hire IT Badge">
        <p class="cutscene-badge-eyebrow">${escapeHtml(COMPANY_NAME)} · HR Badge</p>
        <h2 class="cutscene-badge-heading">What&rsquo;s your name?</h2>
        <p class="cutscene-badge-sub">We&rsquo;ll print it on your IT Desk pass and welcome sign.</p>
        <form class="cutscene-badge-form">
          <input
            type="text"
            class="cutscene-name-input"
            maxlength="18"
            placeholder="Enter your name (e.g. ${escapeHtml(DEFAULT_PLAYER_NAME)})"
            autocomplete="off"
            value="${escapeHtml(prefill)}"
            aria-label="Your name"
          />
          <button type="submit" class="puzzle-btn puzzle-btn--success">Print My Badge</button>
        </form>
      </div>
    `;

    const form = backdrop.querySelector<HTMLFormElement>('.cutscene-badge-form');
    const input = backdrop.querySelector<HTMLInputElement>('.cutscene-name-input');

    if (input) {
      input.addEventListener('keydown', (event) => {
        event.stopPropagation();
        if (event.code === 'Escape') {
          event.preventDefault();
        }
      });
    }

    if (form && input) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!this.active || this.phase !== 'name_prompt') return;
        const chosen = sanitizePlayerName(input.value);
        this.opts.onSubmitPlayerName(chosen);
        this.removeNamePrompt();
        this.enterPhase('floor_cheer');
      });
    }

    this.opts.rootEl.appendChild(backdrop);
    window.requestAnimationFrame(() => {
      if (!input || !input.isConnected) return;
      input.focus();
      if (prefill) {
        input.select();
      }
    });
  }

  private removeNamePrompt(): void {
    this.opts.rootEl.querySelector('.cutscene-badge-backdrop')?.remove();
  }

  private enterPhase(next: CutscenePhase): void {
    this.phase = next;
    this.phaseTimer = 0;
  }

  private fireOnce(key: string, atSeconds: number, fn: () => void): void {
    if (this.phaseTimer < atSeconds || this.firedBeats.has(key)) return;
    this.firedBeats.add(key);
    fn();
  }

  private tickFootstep(dt: number): void {
    this.footstepTimer -= dt;
    if (this.footstepTimer <= 0) {
      this.opts.playFootstep();
      this.footstepTimer = 0.28;
    }
  }

  private finish(skipped: boolean): void {
    this.finishing = true;
    this.active = false;
    this.phase = 'idle';
    this.phaseTimer = 0;
    this.firedBeats.clear();

    const { rootEl, player, getCoworkerRuntimes, spawnPoint, closeDialogue, onComplete } = this.opts;
    rootEl.classList.add('hidden');
    rootEl.setAttribute('aria-hidden', 'true');
    rootEl.innerHTML = '';

    if (skipped) {
      closeDialogue();
    }

    player.x = spawnPoint.x;
    player.y = spawnPoint.y;
    player.facing = 'down';
    player.isMoving = false;

    const reyes = getCoworkerRuntimes().find((rt) => rt.id === 'reyes');
    if (reyes) {
      if (skipped) {
        reyes.x = reyes.homeX;
        reyes.y = reyes.homeY;
        reyes.returning = false;
        reyes.panicking = false;
        reyes.facingLeft = false;
      } else {
        reyes.returning = true;
        reyes.panicking = false;
      }
    }

    this.finishing = false;
    onComplete(skipped);
  }
}
