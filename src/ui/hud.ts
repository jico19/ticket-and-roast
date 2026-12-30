import type { SoundEngine } from '../audio/sfx';
import { DAILY_EVENTS } from '../data/dailyEvents';
import { getCareerRank } from '../data/upgrades';
import { formatClockMinutes } from '../simulation/dayCycle';
import type { GameStore } from '../simulation/gameStore';
import { isTicketOpen } from '../simulation/ticketManager';
import type { CrisisKind, GameState } from '../types/state';

const CRISIS_HUD_LABELS: Readonly<Record<CrisisKind, string>> = {
  cyber_breach: '🚨 BREACH',
  server_outage: '🔥 OUTAGE',
  bsod_storm: '💀 BSOD',
  ssl_cert_meltdown: '🔒 SSL',
};

export interface HudCallbacks {
  onOpenHome?: () => void;
  onOpenHelp: () => void;
  onOpenSettings: () => void;
  onAudioToggle: (patch: { musicEnabled?: boolean; muted?: boolean }) => void;
}

export class HudController {
  private readonly dayEl: HTMLElement;
  private readonly clockEl: HTMLElement;
  private readonly openCountEl: HTMLElement;
  private readonly repEl: HTMLElement;
  private readonly coffeeEl: HTMLElement;
  private readonly eventEl: HTMLElement;
  private readonly crisisEl: HTMLElement;
  private readonly stateEl: HTMLElement;
  private lastCoffeeLabel = '';
  private readonly pauseBtn: HTMLButtonElement;
  private readonly musicBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly homeBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private readonly settingsBtn: HTMLButtonElement;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly store: GameStore,
    private readonly audio: SoundEngine,
    private readonly callbacks: HudCallbacks,
  ) {
    this.dayEl = this.getRequired('hud-day');
    this.clockEl = this.getRequired('hud-clock');
    this.openCountEl = this.getRequired('hud-open-count');
    this.repEl = this.getRequired('hud-rep');
    this.coffeeEl = this.getRequired('hud-coffee');
    this.eventEl = this.getRequired('hud-event');
    this.crisisEl = this.getRequired('hud-crisis');
    this.stateEl = this.getRequired('hud-state');
    this.pauseBtn = this.getRequired<HTMLButtonElement>('hud-pause-btn');
    this.musicBtn = this.getRequired<HTMLButtonElement>('hud-music-btn');
    this.muteBtn = this.getRequired<HTMLButtonElement>('hud-mute-btn');
    this.homeBtn = this.getRequired<HTMLButtonElement>('hud-home-btn');
    this.helpBtn = this.getRequired<HTMLButtonElement>('hud-help-btn');
    this.settingsBtn = this.getRequired<HTMLButtonElement>('hud-settings-btn');

    this.pauseBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playChipClick();
      this.store.togglePause();
    });

    this.musicBtn.addEventListener('click', () => {
      this.audio.unlock();
      const musicEnabled = this.audio.toggleMusic();
      this.audio.playChipClick();
      this.callbacks.onAudioToggle({ musicEnabled });
      this.syncAudioButtons();
    });

    this.muteBtn.addEventListener('click', () => {
      this.audio.unlock();
      const muted = this.audio.toggleMute();
      if (!muted) {
        this.audio.playChipClick();
      }
      this.callbacks.onAudioToggle({ muted });
      this.syncAudioButtons();
    });

    this.homeBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playChipClick();
      this.callbacks.onOpenHome?.();
    });

    this.helpBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playChipClick();
      this.callbacks.onOpenHelp();
    });

    this.settingsBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playChipClick();
      this.callbacks.onOpenSettings();
    });

    this.syncAudioButtons();
    this.unsubscribe = this.store.subscribe((state) => {
      this.render(state);
    });
  }

  syncAudioButtons(): void {
    const muted = this.audio.isMuted();
    const musicOn = this.audio.isMusicEnabled();

    this.musicBtn.textContent = musicOn && !muted ? '♪ On' : '♪ Off';
    this.musicBtn.classList.toggle('is-muted', !musicOn || muted);
    this.musicBtn.setAttribute('aria-pressed', String(musicOn));

    this.muteBtn.textContent = muted ? 'Muted' : 'Sound';
    this.muteBtn.classList.toggle('is-muted', muted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  updateCoffeePill(remainingSeconds: number, holdingCoffee = false, holdingSnack = false): void {
    const secs = remainingSeconds > 0 ? Math.ceil(remainingSeconds) : 0;
    const bits: string[] = [];
    if (holdingCoffee) {
      bits.push('☕ Cup [E]');
    }
    if (holdingSnack) {
      bits.push('🍩 Donut [E]');
    }
    if (secs > 0) {
      bits.push(`☕ ${secs}s`);
    }
    const label = bits.join(' · ');
    if (label === this.lastCoffeeLabel) return;
    this.lastCoffeeLabel = label;
    if (!label) {
      this.coffeeEl.classList.add('hidden');
    } else {
      this.coffeeEl.textContent = label;
      this.coffeeEl.classList.remove('hidden');
    }
  }

  dispose(): void {
    this.unsubscribe();
  }

  private render(state: GameState): void {
    const openCount = state.tickets.filter(isTicketOpen).length;

    this.dayEl.textContent = `Day ${state.day}`;
    this.clockEl.textContent = formatClockMinutes(state.clockMinutes);
    this.clockEl.title = state.onboardingGraceActive
      ? 'Shift clock paused during your first guided ticket'
      : '';
    this.openCountEl.textContent = `${openCount} Open`;
    const rank = getCareerRank(state.reputation);
    this.repEl.textContent = `★ ${state.reputation} Rep`;
    this.repEl.title = `${rank.title} (+$${rank.budgetBonus} pay/ticket)${rank.nextRep ? ` · Next rank at ${rank.nextRep} Rep` : ' · MAX RANK'}`;

    const ev = DAILY_EVENTS[state.dailyEvent];
    if (ev.id !== 'none') {
      this.eventEl.textContent = ev.shortLabel;
      this.eventEl.title = `${ev.title}: ${ev.description}`;
      this.eventEl.classList.remove('hidden');
    } else {
      this.eventEl.classList.add('hidden');
    }

    if (state.activeCrisis) {
      const secs = Math.max(0, Math.ceil(state.activeCrisis.remainingSeconds));
      this.crisisEl.textContent = `${CRISIS_HUD_LABELS[state.activeCrisis.kind]} · ${secs}s`;
      this.crisisEl.title = `${state.activeCrisis.title} — ${state.activeCrisis.subtitle}`;
      this.crisisEl.classList.remove('hidden');
    } else {
      this.crisisEl.classList.add('hidden');
    }

    if (state.utilityModalOpen) {
      this.stateEl.textContent = 'Menu';
      this.stateEl.className = 'hud-pill hud-pill--warn';
      this.pauseBtn.disabled = state.titleOpen || state.eodOpen;
    } else if (state.titleOpen) {
      this.stateEl.textContent = 'Welcome';
      this.stateEl.className = 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = true;
    } else if (state.cutsceneActive) {
      this.stateEl.textContent = 'Orientation';
      this.stateEl.className = 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = true;
    } else if (state.eodOpen || state.shiftEnded) {
      this.stateEl.textContent = 'End of Day';
      this.stateEl.className = 'hud-pill hud-pill--warn';
      this.pauseBtn.textContent = 'Ended';
      this.pauseBtn.disabled = true;
    } else if (state.paused) {
      this.stateEl.textContent = 'Paused';
      this.stateEl.className = 'hud-pill hud-pill--warn';
      this.pauseBtn.textContent = 'Resume';
      this.pauseBtn.disabled = false;
    } else if (state.deskOpen) {
      this.stateEl.textContent = 'At PC';
      this.stateEl.className = 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else if (state.docModalOpen) {
      this.stateEl.textContent = 'Documenting';
      this.stateEl.className = 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else if (state.puzzleOpen) {
      this.stateEl.textContent = 'Repairing';
      this.stateEl.className = 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else if (state.crisisOpen) {
      this.stateEl.textContent = 'LOCKDOWN';
      this.stateEl.className = 'hud-pill hud-pill--danger';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else if (state.activeCrisis) {
      this.stateEl.textContent = 'EMERGENCY';
      this.stateEl.className = 'hud-pill hud-pill--danger';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else if (state.dialogueOpen) {
      this.stateEl.textContent = 'Talking';
      this.stateEl.className = 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else if (state.onboardingGraceActive) {
      this.stateEl.textContent = 'Cozy · Guided';
      this.stateEl.title = 'Clock & patience are paused until you close your first ticket';
      this.stateEl.className = 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    } else {
      const moodLabel =
        state.officeMood === 'happy'
          ? 'Cozy'
          : state.officeMood === 'okay'
            ? 'Busy'
            : 'Hectic';
      const moodTitle =
        state.officeMood === 'happy'
          ? 'Happy: +20% Rep/Budget & slower patience drain'
          : state.officeMood === 'okay'
            ? 'Okay: Normal pace'
            : 'Stressed: +25% faster patience drain';
      this.stateEl.textContent = moodLabel;
      this.stateEl.title = moodTitle;
      this.stateEl.className =
        state.officeMood === 'stressed'
          ? 'hud-pill hud-pill--danger'
          : state.officeMood === 'okay'
            ? 'hud-pill hud-pill--warn'
            : 'hud-pill hud-pill--accent';
      this.pauseBtn.textContent = 'Pause';
      this.pauseBtn.disabled = false;
    }
  }

  private getRequired<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) {
      throw new Error(`Missing HUD element: #${id}`);
    }
    return el as T;
  }
}
