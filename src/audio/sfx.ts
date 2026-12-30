/**
 * Cozy Web Audio synthesizer for Pixelated IT.
 *
 * Provides:
 * - A gentle Stardew Valley-inspired Cmaj7 -> Fmaj7 -> G6 -> Am7 ambient BGM loop
 *   routed through a warm low-pass filter (no external audio assets required).
 * - Soft retro SFX cues for helpdesk calls, triage chips, dialogue, puzzles,
 *   ticket closing, and end-of-day chimes.
 * - Clean mute/music/volume controls ready for Scope 06 Settings.
 */

const STEP_MS = 340; // ~88 BPM eighth notes

// Cozy 32-step melody (MIDI note numbers, null = rest)
const MELODY_SEQ: readonly (number | null)[] = [
  72, null, 76, null, 79, null, 76, 74, // Cmaj7
  72, null, 69, null, 71, null, null, null,
  69, null, 72, null, 76, null, 74, 72, // Fmaj7
  71, null, 67, null, null, null, null, null,
  71, null, 74, null, 79, null, 76, 74, // G6
  72, null, 74, null, 76, null, null, null,
  69, null, 72, null, 76, null, 74, 72, // Am7
  71, null, 67, null, 69, null, null, null,
];

// Soft warm chord roots (one per 8 steps)
const BASS_SEQ: readonly number[] = [48, 48, 53, 53, 55, 55, 57, 55];

const CHORD_VOICINGS: readonly (readonly number[])[] = [
  [60, 64, 67, 71], // Cmaj7
  [60, 64, 67, 71],
  [53, 57, 60, 64], // Fmaj7
  [53, 57, 60, 64],
  [55, 59, 62, 64], // G6
  [55, 59, 62, 64],
  [57, 60, 64, 67], // Am7
  [55, 59, 62, 67], // G7 gentle turnaround
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;

  private muted = false;
  private musicEnabled = true;
  private musicVolume = 0.28;
  private sfxVolume = 0.45;
  private bgmTimerId: number | null = null;
  private stepIndex = 0;
  private stepMs = STEP_MS;
  private currentMood: 'happy' | 'okay' | 'stressed' = 'happy';
  private crisisMode = false;

  unlock(): void {
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;

      try {
        const ctx = new AudioCtor();
        const master = ctx.createGain();
        const bgm = ctx.createGain();
        const sfx = ctx.createGain();
        const filter = ctx.createBiquadFilter();

        filter.type = 'lowpass';
        filter.frequency.value = 1750;
        filter.Q.value = 0.7;

        master.gain.value = this.muted ? 0 : 1;
        bgm.gain.value = this.musicEnabled ? this.musicVolume : 0;
        sfx.gain.value = this.sfxVolume;

        bgm.connect(filter);
        filter.connect(master);
        sfx.connect(master);
        master.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = master;
        this.bgmGain = bgm;
        this.sfxGain = sfx;
        this.filterNode = filter;
      } catch {
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (this.musicEnabled && !this.muted) {
      this.startBgmLoop();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.02);
    }
    if (muted) {
      this.stopBgmLoop();
    } else if (this.musicEnabled && this.ctx) {
      this.startBgmLoop();
    }
  }

  toggleMusic(): boolean {
    this.setMusicEnabled(!this.musicEnabled);
    return this.musicEnabled;
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (this.bgmGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(enabled ? this.musicVolume : 0, now, 0.04);
    }
    if (enabled && !this.muted && this.ctx) {
      this.startBgmLoop();
    } else {
      this.stopBgmLoop();
    }
  }

  getMusicVolume(): number {
    return this.musicVolume;
  }

  getSfxVolume(): number {
    return this.sfxVolume;
  }

  setMusicVolume(volume: number): void {
    this.musicVolume = Math.max(0, Math.min(1, volume));
    if (this.bgmGain && this.ctx && this.musicEnabled) {
      this.bgmGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.03);
    }
  }

  setSfxVolume(volume: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, volume));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.03);
    }
  }

  playIncomingCall(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(784, 0.14, 'triangle', 0.24, 0); // G5
    this.playTone(1046.5, 0.24, 'triangle', 0.24, 0.13); // C6
  }

  playChipClick(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(580, 0.055, 'triangle', 0.14, 0);
  }

  playDialogueBlip(): void {
    if (!this.canPlaySfx()) return;
    const freq = 390 + Math.random() * 55;
    this.playTone(freq, 0.05, 'sine', 0.12, 0);
  }

  playPuzzleStep(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(520, 0.06, 'triangle', 0.13, 0);
  }

  playPuzzleSolved(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(523.25, 0.13, 'triangle', 0.22, 0); // C5
    this.playTone(659.25, 0.13, 'triangle', 0.22, 0.1); // E5
    this.playTone(783.99, 0.24, 'triangle', 0.25, 0.2); // G5
    this.playTone(1046.5, 0.34, 'sine', 0.22, 0.32); // C6
  }

  playTicketClosed(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(659.25, 0.11, 'triangle', 0.2, 0); // E5
    this.playTone(987.77, 0.26, 'sine', 0.22, 0.09); // B5
  }

  playEndOfDay(): void {
    if (!this.canPlaySfx()) return;
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone(freq, 0.42, 'sine', 0.18, idx * 0.14);
    });
  }

  playMinigameHit(combo = 0): void {
    if (!this.canPlaySfx()) return;
    const freq = 560 + Math.min(Math.max(0, combo), 6) * 55;
    this.playTone(freq, 0.07, 'triangle', 0.19, 0);
  }

  playMinigameMiss(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(190, 0.09, 'sawtooth', 0.14, 0);
    this.playTone(145, 0.14, 'triangle', 0.16, 0.04);
  }

  playMinigameTear(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(420, 0.055, 'sawtooth', 0.14, 0);
    this.playTone(280, 0.06, 'sawtooth', 0.14, 0.05);
    this.playTone(150, 0.08, 'triangle', 0.15, 0.095);
  }

  playMinigameLock(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(587.33, 0.1, 'triangle', 0.2, 0); // D5
    this.playTone(880, 0.22, 'sine', 0.2, 0.085); // A5
  }

  playCoffeeSip(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(440, 0.07, 'sine', 0.14, 0);
    this.playTone(554.37, 0.07, 'sine', 0.15, 0.075);
    this.playTone(659.25, 0.09, 'sine', 0.16, 0.15);
    this.playTone(880, 0.2, 'triangle', 0.15, 0.24);
  }

  playCatPurr(): void {
    if (!this.canPlaySfx() || !this.ctx || !this.sfxGain) return;
    this.playTone(175, 0.07, 'sine', 0.09, 0);
    this.playTone(195, 0.07, 'sine', 0.09, 0.075);

    const start = this.ctx.currentTime + 0.03;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, start);
    osc.frequency.exponentialRampToValueAtTime(720, start + 0.09);
    osc.frequency.exponentialRampToValueAtTime(600, start + 0.22);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(0.12, start + 0.035);
    env.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);

    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(start);
    osc.stop(start + 0.24);
  }

  playFootstep(fast = false): void {
    if (!this.canPlaySfx()) return;
    const freq = (fast ? 132 : 116) + Math.random() * 14;
    this.playTone(freq, 0.028, 'triangle', 0.055, 0);
  }

  playPcBoot(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(523.25, 0.07, 'triangle', 0.14, 0);
    this.playTone(659.25, 0.08, 'triangle', 0.15, 0.065);
    this.playTone(1046.5, 0.16, 'sine', 0.16, 0.13);
  }

  playPurchase(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(783.99, 0.08, 'triangle', 0.18, 0);
    this.playTone(1174.66, 0.22, 'sine', 0.19, 0.075);
  }

  playCrisisAlarm(): void {
    if (!this.canPlaySfx()) return;
    this.playTone(880, 0.14, 'sawtooth', 0.13, 0);
    this.playTone(880, 0.14, 'triangle', 0.15, 0);
    this.playTone(622.25, 0.16, 'sawtooth', 0.13, 0.16);
    this.playTone(622.25, 0.16, 'triangle', 0.15, 0.16);
    this.playTone(880, 0.14, 'sawtooth', 0.13, 0.34);
    this.playTone(880, 0.14, 'triangle', 0.15, 0.34);
    this.playTone(622.25, 0.22, 'sawtooth', 0.13, 0.5);
    this.playTone(622.25, 0.22, 'triangle', 0.15, 0.5);
  }

  playCrisisVictory(): void {
    if (!this.canPlaySfx()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      this.playTone(freq, 0.32, 'triangle', 0.2, idx * 0.11);
    });
  }

  dispose(): void {
    this.stopBgmLoop();
    if (this.filterNode) {
      this.filterNode.disconnect();
      this.filterNode = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
  }

  private canPlaySfx(): boolean {
    return Boolean(!this.muted && this.ctx && this.sfxGain && this.ctx.state === 'running');
  }

  setMoodTempo(mood: 'happy' | 'okay' | 'stressed'): void {
    this.currentMood = mood;
    if (this.crisisMode) return;
    const nextStep = mood === 'happy' ? 345 : mood === 'okay' ? 300 : 255;
    if (nextStep === this.stepMs) return;
    this.stepMs = nextStep;
    if (this.bgmTimerId !== null) {
      this.stopBgmLoop();
      this.startBgmLoop();
    }
  }

  setCrisisMode(active: boolean): void {
    if (this.crisisMode === active) return;
    this.crisisMode = active;
    this.stepMs = active
      ? 210
      : this.currentMood === 'happy'
        ? 345
        : this.currentMood === 'okay'
          ? 300
          : 255;
    if (this.bgmTimerId !== null) {
      this.stopBgmLoop();
      this.startBgmLoop();
    }
  }

  private startBgmLoop(): void {
    if (this.bgmTimerId !== null) return;
    this.bgmTimerId = window.setInterval(() => {
      this.playBgmStep();
    }, this.stepMs);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimerId !== null) {
      window.clearInterval(this.bgmTimerId);
      this.bgmTimerId = null;
    }
  }

  private playBgmStep(): void {
    if (
      this.muted ||
      !this.musicEnabled ||
      !this.ctx ||
      !this.bgmGain ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const step = this.stepIndex % MELODY_SEQ.length;
    this.stepIndex += 1;

    // Warm chord pad + bass every 8 steps
    if (step % 8 === 0) {
      const bar = Math.floor(step / 8);
      const bassMidi = BASS_SEQ[bar] ?? 48;
      this.playBgmNote(midiToFreq(bassMidi), 2.1, 'sine', 0.24, now);

      const chord = CHORD_VOICINGS[bar];
      if (chord) {
        for (const midi of chord) {
          this.playBgmNote(midiToFreq(midi), 2.2, 'sine', 0.055, now);
        }
      }
    }

    // Gentle acoustic-chip melody note
    const melodyMidi = MELODY_SEQ[step];
    if (melodyMidi !== null && melodyMidi !== undefined) {
      this.playBgmNote(midiToFreq(melodyMidi), 0.52, 'triangle', 0.14, now);
    }
  }

  private playBgmNote(
    freq: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    startTime: number,
  ): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(this.bgmGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    delaySec: number,
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
}
