import type { TicketFixSummary } from '../types/ticket';
import {
  drawLed,
  drawTag,
  getCanvasPoint,
  getDayDifficulty,
  isTimingHit,
  pointInBox,
  seededRng,
  type Box,
  type Point,
} from './puzzleCanvas';
import { renderCmykAlignPuzzle } from './printerSpecialPuzzles';
import { renderPrinterNetworkPuzzle, renderScannerAdfPuzzle } from './printerNewPuzzles';
import type { PuzzleRenderer } from './puzzleHost';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  rotate?: number;
  vRot?: number;
  rect?: boolean;
}

interface FloatingPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface PrintJobDef {
  id: number;
  name: string;
  meta: string;
  corrupt: boolean;
}

interface ConveyorJob extends PrintJobDef {
  x: number;
  speed: number;
  jitterSeed: number;
  purged: boolean;
  flash: number;
}

interface PrinterPersistedState {
  hatchOpen: boolean;
  jamCleared: boolean;
  corruptPurged: number;
  legitPrinted: number;
  tonerRemoved: boolean;
  tonerPrimed: boolean;
  pinsLocked: number;
  testPrinted: boolean;
  mistakes: number;
}

const CANVAS_W = 640;
const CANVAS_H = 340;

// Shared hatch handle geometry
const HATCH_HANDLE_BOX: Box = { x: 256, y: 122, w: 128, h: 28 };

// Paper Jam Stardew-bar geometry
const JAM_BAR_X = 502;
const JAM_BAR_Y = 50;
const JAM_BAR_W = 46;
const JAM_BAR_H = 236;
const JAM_GRIP_H = 68;
const EXTRACT_GAUGE_X = 472;
const STRESS_GAUGE_X = 562;
const GAUGE_W = 16;

// Conveyor geometry
const BELT_Y = 122;
const BELT_H = 104;
const JOB_W = 136;
const JOB_H = 72;
const JOB_Y = BELT_Y + Math.floor((BELT_H - JOB_H) / 2);
const PURGE_ZONE_X = 340;
const PURGE_ZONE_W = 130;
const PRINT_HEAD_X = 528;

// Toner geometry
const TONER_SLOT_BOX: Box = { x: 234, y: 158, w: 172, h: 52 };
const RECYCLE_BIN_BOX: Box = { x: 28, y: 124, w: 132, h: 128 };
const PRIME_BOX: Box = { x: 176, y: 98, w: 288, h: 138 };
const TIMING_BAR_BOX: Box = { x: 120, y: 238, w: 400, h: 36 };

const CORRUPT_JOBS: readonly PrintJobDef[] = [
  { id: 12, name: '#12 CORRUPT_400PG.pdf', meta: '400 pg · ERR', corrupt: true },
  { id: 19, name: '#19 LOOP_INF.ps', meta: '999 pg · LOOP', corrupt: true },
  { id: 24, name: '#24 BAD_HDR.bin', meta: '0 KB · FAULT', corrupt: true },
  { id: 31, name: '#31 GHOST_JOB.tmp', meta: '666 pg · STUCK', corrupt: true },
];

const LEGIT_JOBS: readonly PrintJobDef[] = [
  { id: 13, name: '#13 Board_Agenda.pdf', meta: '12 pg · Ms. Reyes', corrupt: false },
  { id: 14, name: '#14 Payroll_Q3.xlsx', meta: '4 pg · Ken', corrupt: false },
  { id: 15, name: '#15 Welcome_Kit.pdf', meta: '8 pg · Mara', corrupt: false },
  { id: 16, name: '#16 Office_Map.png', meta: '1 pg · Toby', corrupt: false },
];

const PIN_CONFIGS: readonly {
  label: string;
  speed: number;
  zoneStart: number;
  zoneWidth: number;
}[] = [
  { label: '1: LEFT RAIL', speed: 1.05, zoneStart: 0.56, zoneWidth: 0.22 },
  { label: '2: DRUM GEAR', speed: 1.2, zoneStart: 0.24, zoneWidth: 0.19 },
  { label: '3: CHIP LOCK', speed: 1.32, zoneStart: 0.64, zoneWidth: 0.18 },
];

function readInitialState(saved: Record<string, unknown>): PrinterPersistedState {
  const corruptRaw = typeof saved.corruptPurged === 'number' ? saved.corruptPurged : 0;
  const legitRaw = typeof saved.legitPrinted === 'number' ? saved.legitPrinted : 0;
  const pinsRaw = typeof saved.pinsLocked === 'number' ? saved.pinsLocked : 0;
  const mistakesRaw = typeof saved.mistakes === 'number' ? saved.mistakes : 0;

  return {
    hatchOpen: Boolean(saved.hatchOpen),
    jamCleared: Boolean(saved.jamCleared),
    corruptPurged: Math.max(0, Math.min(4, Math.floor(corruptRaw))),
    legitPrinted: Math.max(0, Math.floor(legitRaw)),
    tonerRemoved: Boolean(saved.tonerRemoved),
    tonerPrimed: Boolean(saved.tonerPrimed),
    pinsLocked: Math.max(0, Math.min(3, Math.floor(pinsRaw))),
    testPrinted: Boolean(saved.testPrinted),
    mistakes: Math.max(0, Math.floor(mistakesRaw)),
  };
}

function getSummary(variant: string): TicketFixSummary {
  if (variant === 'replace_toner') {
    return {
      rootCause: 'Empty Black Toner Cartridge (0%)',
      actionTaken: 'Recycled Empty Toner, Primed & Locked Fresh Cartridge',
      verification: 'Crisp Test Page Printed Successfully',
    };
  }
  if (variant === 'flush_queue') {
    return {
      rootCause: 'Stuck / Corrupt Print Job Blocking Queue',
      actionTaken: 'Purged 4 Corrupt Jobs from Live Print Conveyor',
      verification: 'Queue Cleared & Test Page Printed',
    };
  }
  return {
    rootCause: 'Paper Jam Inside Multifunction Tray',
    actionTaken: 'Opened Hatch & Cleared Jammed Sheet via Tension Control',
    verification: 'Hatch Closed & Test Page Printed',
  };
}

function getRepairGrade(mistakes: number): { grade: 'S' | 'A' | 'B'; label: string } {
  if (mistakes <= 0) return { grade: 'S', label: 'Flawless' };
  if (mistakes <= 2) return { grade: 'A', label: 'Clean Fix' };
  return { grade: 'B', label: 'Got It Done' };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function buildInitialConveyor(corruptAlreadyPurged: number): ConveyorJob[] {
  const remainingCorrupt = CORRUPT_JOBS.slice(corruptAlreadyPurged);
  const queue: PrintJobDef[] = [];
  const maxLen = Math.max(remainingCorrupt.length, LEGIT_JOBS.length);
  for (let i = 0; i < maxLen; i += 1) {
    const legit = LEGIT_JOBS[i];
    if (legit) queue.push(legit);
    const bad = remainingCorrupt[i];
    if (bad) queue.push(bad);
  }
  return queue.map((def, idx) => ({
    ...def,
    x: -140 - idx * 176,
    speed: 82,
    jitterSeed: idx * 2.1 + 0.7,
    purged: false,
    flash: 0,
  }));
}

export const renderPrinterPuzzle: PuzzleRenderer = (ctx) => {
  if (ctx.ticket.puzzleVariant === 'cmyk_align') {
    return renderCmykAlignPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'printer_network') {
    return renderPrinterNetworkPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'scanner_adf') {
    return renderScannerAdfPuzzle(ctx);
  }
  return renderClassicPrinterPuzzle(ctx);
};

const renderClassicPrinterPuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const state = readInitialState(savedState);
  const variant = ticket.puzzleVariant;
  const summary = getSummary(variant);
  const diff = getDayDifficulty(day, hasToolkit);
  const rng = seededRng(`${ticket.id}_${day}`);
  const pinConfigs = PIN_CONFIGS.map((cfg) => {
    const zoneWidth = clamp(cfg.zoneWidth * diff.zoneMult, 0.15, 0.28);
    const zoneStart = clamp(0.1 + rng() * (0.8 - zoneWidth), 0.1, 0.9 - zoneWidth);
    return {
      ...cfg,
      speed: cfg.speed * diff.speedMult,
      zoneStart,
      zoneWidth,
    };
  });

  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let elapsed = 0;
  let lastTelemetrySync = 0;

  // Shared juice state
  let shakeTime = 0;
  let shakeIntensity = 0;
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let testPageAnim = state.testPrinted ? 1 : 0;

  // Shared input state
  let pointerPos: Point = { x: 320, y: 170 };
  let pointerDown = false;
  let spaceHeld = false;

  // Variant A: paper_jam state (Stardew vertical bar)
  let extractProgress = state.jamCleared ? 100 : 0;
  let tearStress = 0;
  let recoveryGrace = 1.2;
  let gripY = 0.62; // 0 = top, 1 = bottom
  let gripVel = 0;
  let targetY = 0.62;
  let targetGoalY = 0.3;
  let targetMoveTimer = 1.9;
  let snagTelegraph = 0;
  let rollerAngle = 0;
  let onTargetTickAccum = 0;
  let jamHint = '';

  // Variant B: flush_queue state (live conveyor)
  let conveyorJobs: ConveyorJob[] =
    variant === 'flush_queue' && state.corruptPurged < 4
      ? buildInitialConveyor(state.corruptPurged)
      : [];
  let beltOffset = 0;
  let beltStutterTimer = 0;
  let purgeLaserFlash = 0;
  let purgeCombo = 0;
  let legitCycleIdx = 0;
  let flushHint = '';

  // Variant C: replace_toner state (eject -> shake-to-prime -> 3-pin timing lock)
  let draggingEmpty = false;
  let emptySelected = false;
  let primePct = state.tonerPrimed ? 100 : 0;
  let shakeDragging = false;
  let lastShakeX = 320;
  let shakeDir = 0;
  let shakeTilt = 0;
  let shakeOffsetX = 0;
  let lastShakeKey: 'left' | 'right' | null = null;
  let timingCursor = 0;
  let timingDir = 1;
  let pinGrace = 0;
  let tonerHint = '';

  const persist = (): void => {
    saveState({
      hatchOpen: state.hatchOpen,
      jamCleared: state.jamCleared,
      corruptPurged: state.corruptPurged,
      legitPrinted: state.legitPrinted,
      tonerRemoved: state.tonerRemoved,
      tonerPrimed: state.tonerPrimed,
      pinsLocked: state.pinsLocked,
      testPrinted: state.testPrinted,
      mistakes: state.mistakes,
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  const spawnParticles = (
    x: number,
    y: number,
    count: number,
    colors: readonly string[],
    opts?: { speed?: number; gravity?: number; size?: number; rect?: boolean; life?: number },
  ): void => {
    const baseSpeed = opts?.speed ?? 120;
    const gravity = opts?.gravity ?? 210;
    const baseSize = opts?.size ?? 4;
    const life = opts?.life ?? 0.55;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const spd = baseSpeed * (0.4 + Math.random() * 0.85);
      const maxLife = life * (0.65 + Math.random() * 0.65);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 35,
        life: maxLife,
        maxLife,
        size: baseSize * (0.7 + Math.random() * 0.7),
        color: colors[i % colors.length] ?? '#ffffff',
        gravity,
        rotate: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 9,
        rect: opts?.rect ?? false,
      });
    }
  };

  const spawnPopup = (x: number, y: number, text: string, color: string, life = 1.05): void => {
    popups.push({ x, y, vy: -36, text, color, life, maxLife: life });
  };

  const isReadyForTest = (): boolean => {
    if (variant === 'replace_toner') {
      return state.tonerRemoved && state.tonerPrimed && state.pinsLocked >= 3 && !state.hatchOpen;
    }
    if (variant === 'flush_queue') {
      return state.corruptPurged >= 4;
    }
    return state.jamCleared && !state.hatchOpen;
  };

  const isPaperJamActive = (): boolean =>
    variant === 'paper_jam' && state.hatchOpen && !state.jamCleared;

  const isFlushQueueActive = (): boolean =>
    variant === 'flush_queue' && state.corruptPurged < 4;

  const isTonerPrimeActive = (): boolean =>
    variant === 'replace_toner' && state.hatchOpen && state.tonerRemoved && !state.tonerPrimed;

  const isTonerPinActive = (): boolean =>
    variant === 'replace_toner' &&
    state.hatchOpen &&
    state.tonerRemoved &&
    state.tonerPrimed &&
    state.pinsLocked < 3;

  const isMinigameActive = (): boolean =>
    isPaperJamActive() || isFlushQueueActive() || isTonerPrimeActive() || isTonerPinActive();

  const step1Label =
    variant === 'replace_toner'
      ? '1. Eject, Prime & Lock Toner'
      : variant === 'flush_queue'
        ? '1. Purge 4 Corrupt Jobs'
        : '1. Pull Jammed Sheet Clear';

  const step2Label =
    variant === 'flush_queue'
      ? '2. Print Test Page'
      : '2. Close Cover & Print Test';

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-prn-step="1">${step1Label}</li>
      <li class="puzzle-step" data-prn-step="2">${step2Label}</li>
    </ul>
    <div class="puzzle-banner" data-prn-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-prn-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-prn-telemetry></div>
    <div data-prn-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--primary" data-prn-test disabled>
        Print Test Page
      </button>
      <button type="button" class="puzzle-btn puzzle-btn--success" data-prn-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-prn-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-prn-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-prn-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-prn-summary]');
  const testBtn = container.querySelector<HTMLButtonElement>('[data-prn-test]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-prn-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-prn-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-prn-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !testBtn || !completeBtn) {
    throw new Error('Failed to mount Printer puzzle canvas.');
  }

  let lastSummaryShown = false;

  const getBannerText = (): string => {
    if (variant === 'paper_jam') {
      if (jamHint) return jamHint;
      if (!state.hatchOpen && !state.jamCleared) {
        return 'Click OPEN COVER (or press Space) to access Tray 2 rollers.';
      }
      if (!state.jamCleared) {
        return 'Hold Left-Click or Space to keep the roller marker inside the green bar!';
      }
      if (state.hatchOpen) {
        return 'Jam cleared! Snap the cover closed to test print.';
      }
      return state.testPrinted
        ? 'Crisp test page printed! Ready to complete repair.'
        : 'Cover closed — click Print Test Page (or press Space).';
    }

    if (variant === 'flush_queue') {
      if (flushHint) return flushHint;
      if (state.corruptPurged < 4) {
        return 'Click red corrupt jobs (or press Space in the cyan zone) — let coworker docs print!';
      }
      return state.testPrinted
        ? 'Queue flushed and test page verified! Ready to complete repair.'
        : 'All 4 corrupt jobs purged! Click Print Test Page (or press Space).';
    }

    // replace_toner
    if (tonerHint) return tonerHint;
    if (!state.hatchOpen && state.pinsLocked < 3) {
      return 'Click OPEN COVER (or press Space) to swing open the toner bay.';
    }
    if (!state.tonerRemoved) {
      return 'Drag the EMPTY (0%) toner left into the Recycle Bin (or click it, then click the bin).';
    }
    if (!state.tonerPrimed) {
      return 'Shake the fresh cartridge left & right (mouse drag or A / D keys) to prime it!';
    }
    if (state.pinsLocked < 3) {
      const pin = PIN_CONFIGS[state.pinsLocked];
      return `Tap Click or Space inside the green zone to lock ${pin?.label ?? 'pin'}!`;
    }
    if (state.hatchOpen) {
      return 'Fresh toner locked in! Snap the bay door closed.';
    }
    return state.testPrinted
      ? 'Crisp test page printed! Ready to complete repair.'
      : 'Printer ready at 100% — click Print Test Page (or press Space).';
  };

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    if (variant === 'paper_jam') {
      telemetryEl.innerHTML = `
        <span>Hatch: <strong>${state.hatchOpen ? 'OPEN' : 'CLOSED'}</strong></span>
        <span>Extract: <strong>${Math.round(extractProgress)}%</strong></span>
        <span>Tear Stress: <strong>${Math.round(tearStress)}%</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else if (variant === 'flush_queue') {
      telemetryEl.innerHTML = `
        <span>Purged: <strong>${state.corruptPurged} / 4</strong></span>
        <span>Printed OK: <strong>${state.legitPrinted}</strong></span>
        <span>Combo: <strong>x${purgeCombo}</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else {
      const stageText = !state.tonerRemoved
        ? 'EJECT EMPTY'
        : !state.tonerPrimed
          ? `PRIME ${Math.round(primePct)}%`
          : state.pinsLocked < 3
            ? `PINS ${state.pinsLocked}/3`
            : 'LOCKED 100%';
      telemetryEl.innerHTML = `
        <span>Door: <strong>${state.hatchOpen ? 'OPEN' : 'CLOSED'}</strong></span>
        <span>Toner: <strong>${stageText}</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    }
  };

  const syncUiChrome = (): void => {
    const ready = isReadyForTest();
    const stage1Done =
      variant === 'paper_jam'
        ? state.jamCleared
        : variant === 'flush_queue'
          ? state.corruptPurged >= 4
          : state.tonerRemoved && state.tonerPrimed && state.pinsLocked >= 3;

    step1El?.classList.toggle('is-done', stage1Done);
    step1El?.classList.toggle('is-current', !stage1Done);
    step2El?.classList.toggle('is-done', state.testPrinted);
    step2El?.classList.toggle('is-current', stage1Done && !state.testPrinted);

    bannerEl.textContent = getBannerText();
    bannerEl.className = `puzzle-banner${state.testPrinted ? ' puzzle-banner--ok' : ''}`;

    const isDraggingNow = draggingEmpty || shakeDragging;
    const isInteractiveNow =
      isFlushQueueActive() ||
      isTonerPinActive() ||
      isPaperJamActive() ||
      (!state.testPrinted && !stage1Done);

    canvas.classList.toggle('is-dragging', isDraggingNow);
    canvas.classList.toggle('is-interactive', !isDraggingNow && isInteractiveNow);

    syncTelemetry();

    testBtn.disabled = !ready || state.testPrinted;
    testBtn.textContent = state.testPrinted ? 'Test Page Printed' : 'Print Test Page';
    completeBtn.disabled = !state.testPrinted;

    if (state.testPrinted && !lastSummaryShown) {
      lastSummaryShown = true;
      const { grade, label } = getRepairGrade(state.mistakes);
      const gradeClass = `repair-grade-pill--${grade.toLowerCase()}`;
      summaryEl.innerHTML = `
        <div class="fix-summary-card">
          <div class="repair-grade-row">
            <p class="fix-summary-title">Repair Complete — Remember for Documentation!</p>
            <span class="repair-grade-pill ${gradeClass}">Grade ${grade} · ${label}</span>
          </div>
          <p><strong>Root Cause:</strong> ${summary.rootCause}</p>
          <p><strong>Action Taken:</strong> ${summary.actionTaken}</p>
          <p><strong>Verification:</strong> ${summary.verification}</p>
        </div>
      `;
    } else if (!state.testPrinted && lastSummaryShown) {
      lastSummaryShown = false;
      summaryEl.innerHTML = '';
    }
  };

  // --- Shared action helpers ---
  const triggerTestPrint = (): void => {
    if (!isReadyForTest() || state.testPrinted) return;
    state.testPrinted = true;
    testPageAnim = 0.04;
    sfx.lock();
    spawnParticles(320, 256, 16, ['#fffdf8', '#5ce079', '#ffe07d', '#58b3eb'], {
      speed: 110,
      gravity: 120,
      size: 4,
      rect: true,
    });
    spawnPopup(320, 224, 'TEST PAGE OK!', '#85f29f', 1.2);
    persist();
    syncUiChrome();
  };

  const toggleHatch = (): void => {
    if (state.testPrinted) return;
    state.hatchOpen = !state.hatchOpen;
    if (state.hatchOpen && variant === 'paper_jam' && !state.jamCleared) {
      recoveryGrace = 1.2;
      gripY = 0.62;
      targetY = 0.62;
      gripVel = 0;
    }
    sfx.lock();
    persist();
    syncUiChrome();
  };

  const purgeJob = (job: ConveyorJob): void => {
    const cx = job.x + JOB_W / 2;
    const cy = JOB_Y + JOB_H / 2;
    purgeLaserFlash = 0.24;

    if (job.corrupt) {
      job.purged = true;
      state.corruptPurged += 1;
      purgeCombo += 1;
      flushHint = '';
      sfx.hit(purgeCombo - 1);
      spawnParticles(cx, cy, 18, ['#ff695e', '#f5be49', '#fff4d4'], {
        speed: 160,
        gravity: 140,
        size: 4.5,
      });
      spawnPopup(cx, JOB_Y - 6, purgeCombo >= 2 ? `PURGED! x${purgeCombo}` : 'PURGED! ✓', '#85f29f');

      if (state.corruptPurged >= 4) {
        conveyorJobs = [];
        sfx.lock();
        spawnPopup(320, 148, 'SPOOLER CLEAR!', '#ffe07d', 1.4);
      }
      persist();
      syncUiChrome();
    } else {
      state.mistakes += 1;
      purgeCombo = 0;
      flushHint = `Careful! ${job.name} is a real coworker doc — let it pass!`;
      sfx.miss();
      triggerShake(6, 0.24);
      spawnParticles(cx, cy, 12, ['#ffaaa3', '#d8e3eb'], { speed: 120, gravity: 180 });
      spawnPopup(cx, JOB_Y - 6, 'OOPS! LEGIT DOC!', '#ff9c94', 1.1);
      // Re-queue safely at the back of the belt
      const minX = conveyorJobs.reduce((acc, j) => (j.purged ? acc : Math.min(acc, j.x)), -140);
      job.x = Math.min(-180, minX - 180);
      job.flash = 0.5;
      persist();
      syncUiChrome();
    }
  };

  const purgeZoneViaKey = (): void => {
    const zoneLeft = PURGE_ZONE_X;
    const zoneRight = PURGE_ZONE_X + PURGE_ZONE_W;
    const candidates = conveyorJobs.filter(
      (j) => !j.purged && j.x + JOB_W >= zoneLeft && j.x <= zoneRight,
    );
    if (candidates.length === 0) {
      purgeLaserFlash = 0.16;
      sfx.miss();
      spawnPopup(PURGE_ZONE_X + PURGE_ZONE_W / 2, BELT_Y - 12, 'NO JOB IN ZONE', '#ffd285', 0.65);
      return;
    }
    // Prefer the card closest to the center of the purge zone
    const center = PURGE_ZONE_X + PURGE_ZONE_W / 2;
    candidates.sort((a, b) => Math.abs(a.x + JOB_W / 2 - center) - Math.abs(b.x + JOB_W / 2 - center));
    const best = candidates[0];
    if (best) purgeJob(best);
  };

  const addPrimeProgress = (deltaPct: number, intensityX: number): void => {
    if (!isTonerPrimeActive()) return;
    primePct = Math.min(100, primePct + deltaPct);
    shakeTilt = clamp(intensityX * 0.24, -0.26, 0.26);
    shakeOffsetX = clamp(intensityX * 14, -20, 20);
    if (Math.random() < 0.65) {
      spawnParticles(
        320 + shakeOffsetX + (Math.random() - 0.5) * 80,
        156 + (Math.random() - 0.5) * 20,
        2,
        ['#9df2b8', '#ffe07d', '#ffffff'],
        { speed: 60, gravity: -20, size: 3, life: 0.4 },
      );
    }
    if (primePct >= 100) {
      primePct = 100;
      state.tonerPrimed = true;
      shakeDragging = false;
      shakeTilt = 0;
      shakeOffsetX = 0;
      timingCursor = 0;
      timingDir = 1;
      pinGrace = 0.35;
      tonerHint = '';
      sfx.lock();
      spawnParticles(320, 162, 20, ['#5ce079', '#ffe07d', '#fffdf8'], {
        speed: 145,
        gravity: 90,
        size: 4,
      });
      spawnPopup(320, 122, 'PRIMED! 100%', '#85f29f', 1.1);
      persist();
      syncUiChrome();
    }
  };

  const attemptPinLock = (): void => {
    if (!isTonerPinActive() || pinGrace > 0) return;
    const cfg = pinConfigs[state.pinsLocked];
    if (!cfg) return;

    const hit = isTimingHit(
      timingCursor,
      cfg.zoneStart,
      cfg.zoneWidth,
      TIMING_BAR_BOX.w,
    );
    const barCenterX = TIMING_BAR_BOX.x + timingCursor * TIMING_BAR_BOX.w;

    if (hit) {
      const lockedIdx = state.pinsLocked;
      state.pinsLocked += 1;
      tonerHint = '';
      sfx.hit(lockedIdx);
      spawnParticles(barCenterX, TIMING_BAR_BOX.y + 18, 18, ['#5ce079', '#ffe07d', '#fffdf8'], {
        speed: 150,
        gravity: 130,
        size: 4,
      });
      spawnPopup(320, 132, `${cfg.label} LOCKED!`, '#85f29f', 0.95);

      if (state.pinsLocked >= 3) {
        sfx.lock();
        spawnParticles(320, 178, 24, ['#5ce079', '#9df2b8', '#ffe07d'], {
          speed: 170,
          gravity: 140,
          size: 4.5,
        });
        spawnPopup(320, 108, 'CARTRIDGE SEATED!', '#ffe07d', 1.2);
      } else {
        timingCursor = 0;
        timingDir = 1;
        pinGrace = 0.35;
      }
      persist();
      syncUiChrome();
    } else {
      state.mistakes += 1;
      tonerHint = `Missed ${cfg.label}! Wait for the marker to enter the green zone.`;
      sfx.tear();
      triggerShake(7, 0.28);
      spawnParticles(barCenterX, TIMING_BAR_BOX.y + 10, 20, ['#232528', '#3c3f44', '#55585e'], {
        speed: 130,
        gravity: 160,
        size: 5,
        life: 0.7,
      });
      spawnPopup(320, 222, 'TONER SPILL! TRY AGAIN', '#ff9c94', 1.0);
      persist();
      syncUiChrome();
    }
  };

  // --- Drawing helpers ---
  const drawBackdrop = (bg = '#2c221b'): void => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = 'rgba(255, 228, 176, 0.04)';
    for (let x = 0; x < CANVAS_W; x += 32) {
      ctx.fillRect(x, 0, 1, CANVAS_H);
    }
  };

  const drawHandle = (pulse: boolean): void => {
    ctx.fillStyle = state.hatchOpen ? '#a69d8f' : '#c7bfb0';
    ctx.fillRect(HATCH_HANDLE_BOX.x, HATCH_HANDLE_BOX.y, HATCH_HANDLE_BOX.w, HATCH_HANDLE_BOX.h);
    ctx.strokeStyle = pulse && Math.sin(elapsed * 6.5) > 0 ? '#f29f3d' : '#4a4540';
    ctx.lineWidth = pulse ? 3 : 2;
    ctx.strokeRect(HATCH_HANDLE_BOX.x, HATCH_HANDLE_BOX.y, HATCH_HANDLE_BOX.w, HATCH_HANDLE_BOX.h);
    ctx.fillStyle = '#2b2520';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      state.hatchOpen ? 'CLOSE COVER' : 'OPEN COVER',
      HATCH_HANDLE_BOX.x + HATCH_HANDLE_BOX.w / 2,
      HATCH_HANDLE_BOX.y + 18,
    );
    ctx.textAlign = 'left';
  };

  const drawTestPageOutput = (trayX: number, trayY: number, trayW: number): void => {
    ctx.fillStyle = '#292623';
    ctx.fillRect(trayX, trayY, trayW, 14);
    if (testPageAnim <= 0) return;

    const pageH = Math.round(testPageAnim * 66);
    const pageW = Math.min(156, trayW - 44);
    const pageX = trayX + Math.floor((trayW - pageW) / 2);
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(pageX, trayY + 6, pageW, pageH);
    ctx.strokeStyle = '#4a4540';
    ctx.lineWidth = 2;
    ctx.strokeRect(pageX, trayY + 6, pageW, pageH);
    if (pageH > 26) {
      ctx.fillStyle = '#262320';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('MFP-4200 TEST OK', pageX + pageW / 2, trayY + 24);
      ctx.textAlign = 'left';
    }
    if (pageH > 42) {
      const barY = trayY + 33;
      const bw = Math.floor((pageW - 28) / 4);
      ctx.fillStyle = '#24211e';
      ctx.fillRect(pageX + 14, barY, bw - 3, 9);
      ctx.fillStyle = '#3a7eb8';
      ctx.fillRect(pageX + 14 + bw, barY, bw - 3, 9);
      ctx.fillStyle = '#c95046';
      ctx.fillRect(pageX + 14 + bw * 2, barY, bw - 3, 9);
      ctx.fillStyle = '#e0a93b';
      ctx.fillRect(pageX + 14 + bw * 3, barY, bw - 3, 9);
    }
  };

  const drawClosedPrinterChassis = (
    lcdText: string,
    isReady: boolean,
    bayLabel: string,
    needsOpen: boolean,
  ): void => {
    drawBackdrop('#30251d');

    ctx.fillStyle = '#4a4540';
    ctx.fillRect(172, 24, 296, 282);
    ctx.fillStyle = '#dfd8ca';
    ctx.fillRect(180, 32, 280, 266);

    ctx.fillStyle = isReady ? '#1b3328' : '#3a1f1d';
    ctx.fillRect(198, 46, 244, 42);
    ctx.strokeStyle = '#181412';
    ctx.lineWidth = 3;
    ctx.strokeRect(198, 46, 244, 42);
    drawLed(ctx, 218, 67, isReady ? 'green' : 'amber', 5.5);
    ctx.fillStyle = isReady ? '#9df2b8' : '#ffb3a8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(lcdText, 234, 71);

    drawHandle(needsOpen);

    ctx.fillStyle = '#cdc5b6';
    ctx.fillRect(198, 158, 244, 72);
    ctx.strokeStyle = '#8c8375';
    ctx.lineWidth = 2;
    ctx.strokeRect(198, 158, 244, 72);
    ctx.fillStyle = '#4a433b';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(bayLabel, 320, 198);
    ctx.textAlign = 'left';

    drawTestPageOutput(216, 246, 208);
  };

  const drawPaperJamScene = (): void => {
    const ready = isReadyForTest();
    if (!state.hatchOpen) {
      const lcd = state.testPrinted
        ? 'TEST PAGE OK — READY'
        : ready
          ? 'READY — ONLINE'
          : 'ERR: PAPER JAM TRAY 2';
      const label = state.jamCleared ? 'TRAY 2 CLEAR · READY' : 'PAPER JAM INSIDE TRAY 2';
      drawClosedPrinterChassis(lcd, ready, label, !state.jamCleared);
      return;
    }

    if (state.jamCleared) {
      drawBackdrop('#2b231d');
      ctx.fillStyle = '#4a4540';
      ctx.fillRect(172, 24, 296, 282);
      ctx.fillStyle = '#dfd8ca';
      ctx.fillRect(180, 32, 280, 266);
      ctx.fillStyle = '#1b3328';
      ctx.fillRect(198, 46, 244, 42);
      ctx.strokeStyle = '#181412';
      ctx.lineWidth = 3;
      ctx.strokeRect(198, 46, 244, 42);
      drawLed(ctx, 218, 67, 'green', 5.5);
      ctx.fillStyle = '#9df2b8';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText('ROLLERS CLEAR — CLOSE', 234, 71);
      drawHandle(true);
      ctx.fillStyle = '#252423';
      ctx.fillRect(198, 158, 244, 76);
      drawTag(ctx, 232, 186, 'JAM CLEARED — CLOSE HATCH', '#183622', '#9df2b8');
      drawTestPageOutput(216, 246, 208);
      return;
    }

    // Active Stardew-style Paper Jam Tug-of-War
    drawBackdrop('#1f2228');

    // Left cross-section frame (x: 24..434)
    ctx.fillStyle = '#383430';
    ctx.fillRect(24, 24, 410, 292);
    ctx.fillStyle = '#252220';
    ctx.fillRect(34, 34, 390, 272);
    ctx.strokeStyle = '#5c554e';
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 34, 390, 272);

    // Mini header LCD inside left bay
    const gripTop = gripY - JAM_GRIP_H / 2 / JAM_BAR_H;
    const gripBottom = gripY + JAM_GRIP_H / 2 / JAM_BAR_H;
    const isOnTarget = targetY >= gripTop && targetY <= gripBottom;

    ctx.fillStyle = isOnTarget ? '#183324' : '#3b211e';
    ctx.fillRect(48, 46, 362, 34);
    ctx.strokeStyle = '#14171c';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 46, 362, 34);
    drawLed(ctx, 64, 63, isOnTarget ? 'green' : snagTelegraph > 0 ? 'amber' : 'red', 5);
    ctx.fillStyle = isOnTarget ? '#9df2b8' : '#ffb8ad';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(
      recoveryGrace > 0
        ? 'RECOVERING GRIP...'
        : isOnTarget
          ? 'SWEET SPOT! EXTRACTING...'
          : snagTelegraph > 0
            ? 'ROLLER SNAG INCOMING!'
            : 'OFF TARGET — TEAR STRESS RISING',
      78,
      67,
    );

    // Internal printer bay cavity & rotating rubber rollers
    ctx.fillStyle = '#181716';
    ctx.fillRect(62, 102, 334, 178);
    ctx.strokeStyle = '#4a4540';
    ctx.lineWidth = 2;
    ctx.strokeRect(62, 102, 334, 178);

    // Paper exit slot at top of cavity
    ctx.fillStyle = '#332f2b';
    ctx.fillRect(138, 92, 182, 16);

    // Emerging jammed sheet proportional to extractProgress
    const emergOffset = (extractProgress / 100) * 102;
    const sheetShakeX = !isOnTarget && recoveryGrace <= 0 ? Math.sin(elapsed * 42) * 3 : 0;
    const sheetX = 160 + sheetShakeX;
    const sheetY = 200 - emergOffset;
    const sheetH = 124;

    ctx.save();
    ctx.beginPath();
    ctx.rect(64, 96, 330, 182);
    ctx.clip();

    ctx.fillStyle = tearStress > 60 ? '#ffe6e3' : '#fffdf8';
    ctx.fillRect(sheetX, sheetY, 138, sheetH);
    ctx.strokeStyle = tearStress > 60 ? '#d95448' : '#8a8275';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(sheetX, sheetY, 138, sheetH);

    // Crumple lines & printed text lines
    ctx.fillStyle = '#dcd5c7';
    ctx.fillRect(sheetX + 16, sheetY + 18, 106, 4);
    ctx.fillRect(sheetX + 16, sheetY + 34, 92, 4);
    ctx.fillRect(sheetX + 16, sheetY + 52, 102, 4);
    ctx.fillRect(sheetX + 16, sheetY + 72, 84, 4);

    // Red stress zigzags when off-target
    if (!isOnTarget && recoveryGrace <= 0 && tearStress > 18) {
      ctx.strokeStyle = '#e05248';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sheetX, sheetY + 46);
      ctx.lineTo(sheetX + 18, sheetY + 52);
      ctx.lineTo(sheetX + 28, sheetY + 44);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sheetX + 138, sheetY + 62);
      ctx.lineTo(sheetX + 120, sheetY + 68);
      ctx.lineTo(sheetX + 110, sheetY + 58);
      ctx.stroke();
    }

    // Rubber rollers (drawn over paper edges for depth)
    const drawRollerWheel = (cx: number, cy: number, r: number): void => {
      ctx.fillStyle = '#4c4946';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#201e1c';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rollerAngle);
      ctx.strokeStyle = '#8a857f';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i += 1) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(r - 3, 0);
        ctx.stroke();
      }
      ctx.restore();
    };
    ctx.fillStyle = '#5a5652';
    ctx.fillRect(92, 184, 274, 16);
    drawRollerWheel(136, 192, 16);
    drawRollerWheel(322, 192, 16);
    ctx.restore();

    drawTag(ctx, 134, 286, 'TRAY 2 ROLLER FEED · KEEP SHEET INTACT', '#171a1f', '#dfd6c7');

    // Right Stardew Tension Bar Panel (x: 452..616)
    ctx.fillStyle = '#382a20';
    ctx.fillRect(452, 24, 164, 292);
    ctx.strokeStyle = '#806247';
    ctx.lineWidth = 3;
    ctx.strokeRect(452, 24, 164, 292);

    ctx.fillStyle = '#ffe8be';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('EXT', EXTRACT_GAUGE_X + GAUGE_W / 2, 42);
    ctx.fillText('GRIP', JAM_BAR_X + JAM_BAR_W / 2, 42);
    ctx.fillText('TEAR', STRESS_GAUGE_X + GAUGE_W / 2, 42);
    ctx.textAlign = 'left';

    // EXTRACT vertical gauge (green)
    ctx.fillStyle = '#17191c';
    ctx.fillRect(EXTRACT_GAUGE_X, JAM_BAR_Y, GAUGE_W, JAM_BAR_H);
    const extH = Math.round((extractProgress / 100) * (JAM_BAR_H - 4));
    ctx.fillStyle = '#5ce079';
    ctx.fillRect(EXTRACT_GAUGE_X + 2, JAM_BAR_Y + JAM_BAR_H - 2 - extH, GAUGE_W - 4, extH);
    ctx.strokeStyle = '#59483a';
    ctx.lineWidth = 2;
    ctx.strokeRect(EXTRACT_GAUGE_X, JAM_BAR_Y, GAUGE_W, JAM_BAR_H);

    // TEAR vertical gauge (amber -> red)
    ctx.fillStyle = '#17191c';
    ctx.fillRect(STRESS_GAUGE_X, JAM_BAR_Y, GAUGE_W, JAM_BAR_H);
    const stressH = Math.round((tearStress / 100) * (JAM_BAR_H - 4));
    ctx.fillStyle = tearStress > 68 ? '#e8584d' : '#f5be49';
    ctx.fillRect(STRESS_GAUGE_X + 2, JAM_BAR_Y + JAM_BAR_H - 2 - stressH, GAUGE_W - 4, stressH);
    ctx.strokeStyle = '#59483a';
    ctx.lineWidth = 2;
    ctx.strokeRect(STRESS_GAUGE_X, JAM_BAR_Y, GAUGE_W, JAM_BAR_H);

    // Main Stardew track
    ctx.fillStyle = '#161b20';
    ctx.fillRect(JAM_BAR_X, JAM_BAR_Y, JAM_BAR_W, JAM_BAR_H);
    ctx.strokeStyle = '#6e5842';
    ctx.lineWidth = 3;
    ctx.strokeRect(JAM_BAR_X, JAM_BAR_Y, JAM_BAR_W, JAM_BAR_H);

    // Player Grip Bar
    const gripPxY = JAM_BAR_Y + gripY * JAM_BAR_H - JAM_GRIP_H / 2;
    ctx.fillStyle = isOnTarget ? '#48b865' : recoveryGrace > 0 ? '#688ea8' : '#d99036';
    ctx.fillRect(JAM_BAR_X + 4, gripPxY, JAM_BAR_W - 8, JAM_GRIP_H);
    ctx.fillStyle = isOnTarget ? '#8af2a3' : '#ffd899';
    ctx.fillRect(JAM_BAR_X + 8, gripPxY + 5, 5, JAM_GRIP_H - 10);
    ctx.strokeStyle = '#121814';
    ctx.lineWidth = 2;
    ctx.strokeRect(JAM_BAR_X + 4, gripPxY, JAM_BAR_W - 8, JAM_GRIP_H);

    // Roller Sweet-Spot Target Marker
    const tgtPxX = JAM_BAR_X + JAM_BAR_W / 2;
    const tgtPxY = JAM_BAR_Y + targetY * JAM_BAR_H;
    if (snagTelegraph > 0) {
      const r = 18 + Math.sin(elapsed * 26) * 4;
      ctx.strokeStyle = '#ffbe4a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(tgtPxX, tgtPxY, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffe082';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SNAG!', tgtPxX, tgtPxY - 22);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = '#f5be49';
    ctx.beginPath();
    ctx.arc(tgtPxX, tgtPxY, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2e1d08';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#3d280a';
    ctx.beginPath();
    ctx.arc(tgtPxX, tgtPxY, 4, 0, Math.PI * 2);
    ctx.fill();

    // Control legend
    ctx.fillStyle = '#f5e6c8';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HOLD CLICK / SPACE', 534, 304);
    ctx.textAlign = 'left';
  };

  const drawFlushQueueScene = (): void => {
    const clear = state.corruptPurged >= 4;
    drawBackdrop('#1f2329');

    // Top MFP-4200 LCD header
    ctx.fillStyle = clear ? '#183324' : '#332022';
    ctx.fillRect(24, 20, 592, 54);
    ctx.strokeStyle = '#14171c';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 20, 592, 54);
    drawLed(ctx, 48, 47, clear ? 'green' : beltStutterTimer > 0 ? 'red' : 'amber', 6.5);

    ctx.fillStyle = clear ? '#9df2b8' : '#ffe2b8';
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.fillText(
      clear
        ? 'SPOOLER CLEAR — READY TO TEST PRINT'
        : beltStutterTimer > 0
          ? 'PRINT HEAD CLOGGED! RECOVERING...'
          : 'MFP-4200 LIVE SPOOLER CONVEYOR',
      68,
      51,
    );

    drawTag(ctx, 378, 37, `PURGED: ${state.corruptPurged} / 4`, clear ? '#1b472a' : '#4a211f', clear ? '#9df2b8' : '#ffb8b3');
    drawTag(ctx, 496, 37, `PRINTED: ${state.legitPrinted}`, '#1a2f3d', '#a8e4ff');

    // Conveyor bed (y: 122..226)
    ctx.fillStyle = '#2b3038';
    ctx.fillRect(24, BELT_Y, 592, BELT_H);
    ctx.strokeStyle = '#535d6b';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, BELT_Y, 592, BELT_H);

    // Scrolling chevron slats
    ctx.save();
    ctx.beginPath();
    ctx.rect(26, BELT_Y + 2, 502, BELT_H - 4);
    ctx.clip();
    ctx.strokeStyle = clear ? 'rgba(92, 224, 121, 0.22)' : 'rgba(220, 230, 242, 0.14)';
    ctx.lineWidth = 4;
    for (let sx = -40 + (beltOffset % 44); sx < 560; sx += 44) {
      ctx.beginPath();
      ctx.moveTo(sx, BELT_Y + 14);
      ctx.lineTo(sx + 20, BELT_Y + BELT_H / 2);
      ctx.lineTo(sx, BELT_Y + BELT_H - 14);
      ctx.stroke();
    }
    ctx.restore();

    // Purge Laser Zone (x: 340..470)
    if (!clear) {
      ctx.fillStyle =
        purgeLaserFlash > 0 ? 'rgba(92, 224, 240, 0.34)' : 'rgba(72, 184, 224, 0.14)';
      ctx.fillRect(PURGE_ZONE_X, BELT_Y - 12, PURGE_ZONE_W, BELT_H + 24);
      ctx.strokeStyle = purgeLaserFlash > 0 ? '#9df2ff' : '#52b8db';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(PURGE_ZONE_X, BELT_Y - 12, PURGE_ZONE_W, BELT_H + 24);
      ctx.setLineDash([]);
      drawTag(ctx, PURGE_ZONE_X + 6, BELT_Y - 30, 'SPACE: PURGE ZONE', '#163542', '#9df2ff');
    }

    // Print Head Gate (right side)
    ctx.fillStyle = beltStutterTimer > 0 ? '#5c2623' : '#3a424d';
    ctx.fillRect(PRINT_HEAD_X, BELT_Y - 14, 92, BELT_H + 28);
    ctx.strokeStyle = beltStutterTimer > 0 ? '#e8584d' : '#738194';
    ctx.lineWidth = 3;
    ctx.strokeRect(PRINT_HEAD_X, BELT_Y - 14, 92, BELT_H + 28);
    ctx.fillStyle = '#eef4fa';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PRINT', PRINT_HEAD_X + 46, BELT_Y + 42);
    ctx.fillText('HEAD', PRINT_HEAD_X + 46, BELT_Y + 58);
    ctx.fillText('GATE', PRINT_HEAD_X + 46, BELT_Y + 74);
    ctx.textAlign = 'left';

    // Draw Job Cards on the belt
    ctx.save();
    ctx.beginPath();
    ctx.rect(24, BELT_Y - 8, PRINT_HEAD_X - 24, BELT_H + 16);
    ctx.clip();

    for (const job of conveyorJobs) {
      if (job.purged) continue;
      const jitterX = job.corrupt ? Math.sin(elapsed * 28 + job.jitterSeed) * 1.8 : 0;
      const jitterY = job.corrupt ? Math.cos(elapsed * 22 + job.jitterSeed) * 1.4 : 0;
      const jx = job.x + jitterX;
      const jy = JOB_Y + jitterY;

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(jx + 3, jy + 4, JOB_W, JOB_H);

      // Card body
      ctx.fillStyle = job.flash > 0 ? '#ffe6e3' : job.corrupt ? '#3d1f20' : '#f7f1e3';
      ctx.fillRect(jx, jy, JOB_W, JOB_H);

      // Header stripe
      ctx.fillStyle = job.corrupt ? '#d94d43' : '#3a7eb8';
      ctx.fillRect(jx, jy, JOB_W, 18);

      ctx.strokeStyle = job.corrupt ? '#ff8b80' : '#2f5578';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(jx, jy, JOB_W, JOB_H);

      // Header text
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.fillText(job.corrupt ? '⚠ CORRUPT JOB' : 'DOC · OK', jx + 8, jy + 13);

      // Filename (truncate slightly to fit nicely)
      ctx.fillStyle = job.corrupt ? '#ffd2ce' : '#26201a';
      ctx.font = 'bold 10px Consolas, monospace';
      const shortName = job.name.length > 18 ? `${job.name.slice(0, 17)}…` : job.name;
      ctx.fillText(shortName, jx + 7, jy + 38);

      ctx.fillStyle = job.corrupt ? '#ff9c94' : '#574e44';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.fillText(job.meta, jx + 7, jy + 56);
    }
    ctx.restore();

    if (clear) {
      drawTag(ctx, 184, BELT_Y + 42, 'NO CORRUPT JOBS — PRINT TEST PAGE', '#183622', '#9df2b8');
    }

    // Lower Output Tray + Animated Test Page
    ctx.fillStyle = '#332e2a';
    ctx.fillRect(184, 250, 272, 74);
    ctx.strokeStyle = '#5c554d';
    ctx.lineWidth = 2;
    ctx.strokeRect(184, 250, 272, 74);
    drawTestPageOutput(216, 252, 208);

    if (!clear) {
      ctx.fillStyle = '#d4dde6';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK RED JOBS ANYWHERE  OR  PRESS SPACE IN CYAN ZONE', 320, 312);
      ctx.textAlign = 'left';
    }
  };

  const drawTonerScene = (): void => {
    const ready = isReadyForTest();
    if (!state.hatchOpen) {
      const lcd = state.testPrinted
        ? 'TEST PAGE OK — READY'
        : ready
          ? 'READY — TONER 100%'
          : 'WARN: TONER EMPTY (0%)';
      const label = state.pinsLocked >= 3 ? 'TONER BAY CLOSED · 100%' : 'TONER BAY · 0% EMPTY';
      drawClosedPrinterChassis(lcd, ready, label, state.pinsLocked < 3);
      return;
    }

    drawBackdrop('#2a221c');

    // Stage 1: Eject Empty Toner into Recycle Bin
    if (!state.tonerRemoved) {
      // Printer frame center
      ctx.fillStyle = '#4a4540';
      ctx.fillRect(172, 24, 296, 282);
      ctx.fillStyle = '#dfd8ca';
      ctx.fillRect(180, 32, 280, 266);
      ctx.fillStyle = '#3a1f1d';
      ctx.fillRect(198, 46, 244, 42);
      ctx.strokeStyle = '#181412';
      ctx.lineWidth = 3;
      ctx.strokeRect(198, 46, 244, 42);
      drawLed(ctx, 218, 67, 'amber', 5.5);
      ctx.fillStyle = '#ffb3a8';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText('STEP 1: EJECT EMPTY', 234, 71);

      // Recycle Bin on left
      ctx.fillStyle = '#2d3338';
      ctx.fillRect(RECYCLE_BIN_BOX.x, RECYCLE_BIN_BOX.y, RECYCLE_BIN_BOX.w, RECYCLE_BIN_BOX.h);
      ctx.strokeStyle =
        (draggingEmpty || emptySelected) && Math.sin(elapsed * 8) > 0 ? '#f2be49' : '#65707a';
      ctx.lineWidth = 3;
      ctx.strokeRect(RECYCLE_BIN_BOX.x, RECYCLE_BIN_BOX.y, RECYCLE_BIN_BOX.w, RECYCLE_BIN_BOX.h);
      ctx.fillStyle = '#d8e3eb';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('RECYCLE BIN', RECYCLE_BIN_BOX.x + RECYCLE_BIN_BOX.w / 2, RECYCLE_BIN_BOX.y + 30);
      ctx.fillStyle = '#9aa8b5';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText('DROP EMPTY', RECYCLE_BIN_BOX.x + RECYCLE_BIN_BOX.w / 2, RECYCLE_BIN_BOX.y + 72);
      ctx.fillText('CARTRIDGE', RECYCLE_BIN_BOX.x + RECYCLE_BIN_BOX.w / 2, RECYCLE_BIN_BOX.y + 88);
      ctx.textAlign = 'left';

      // Right info tag
      ctx.fillStyle = '#232830';
      ctx.fillRect(480, 124, 132, 128);
      ctx.strokeStyle = '#505c69';
      ctx.lineWidth = 2;
      ctx.strokeRect(480, 124, 132, 128);
      ctx.fillStyle = '#c8f5cf';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FRESH TONER', 546, 152);
      ctx.fillStyle = '#25292e';
      ctx.fillRect(496, 174, 100, 32);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(498, 178, 96, 6);
      ctx.fillStyle = '#f2fff4';
      ctx.fillText('WAITING...', 546, 198);
      ctx.textAlign = 'left';

      // Open bay cavity
      ctx.fillStyle = '#252423';
      ctx.fillRect(198, 152, 244, 78);
      ctx.strokeStyle = '#5a5652';
      ctx.lineWidth = 2;
      ctx.strokeRect(TONER_SLOT_BOX.x, TONER_SLOT_BOX.y, TONER_SLOT_BOX.w, TONER_SLOT_BOX.h);

      if (!draggingEmpty) {
        ctx.fillStyle = '#4a4643';
        ctx.fillRect(TONER_SLOT_BOX.x + 10, TONER_SLOT_BOX.y + 10, 152, 32);
        ctx.fillStyle = '#e05248';
        ctx.fillRect(TONER_SLOT_BOX.x + 14, TONER_SLOT_BOX.y + 14, 144, 6);
        if (emptySelected) {
          ctx.strokeStyle = '#ffe07d';
          ctx.lineWidth = 3;
          ctx.strokeRect(TONER_SLOT_BOX.x + 8, TONER_SLOT_BOX.y + 8, 156, 36);
        }
        ctx.fillStyle = '#fff5f2';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('EMPTY 0% — DRAG', TONER_SLOT_BOX.x + 86, TONER_SLOT_BOX.y + 34);
        ctx.textAlign = 'left';
      } else {
        ctx.fillStyle = '#4a4643';
        ctx.fillRect(pointerPos.x - 68, pointerPos.y - 16, 136, 32);
        ctx.fillStyle = '#e05248';
        ctx.fillRect(pointerPos.x - 64, pointerPos.y - 12, 128, 6);
        ctx.fillStyle = '#fffdf7';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('EMPTY TONER (0%)', pointerPos.x, pointerPos.y + 8);
        ctx.textAlign = 'left';
      }

      drawTestPageOutput(216, 246, 208);
      return;
    }

    // Stage 2: Shake-to-Prime Fresh Cartridge
    if (!state.tonerPrimed) {
      drawBackdrop('#1f2629');

      ctx.fillStyle = '#2b3438';
      ctx.fillRect(46, 24, 548, 292);
      ctx.strokeStyle = '#536b73';
      ctx.lineWidth = 3;
      ctx.strokeRect(46, 24, 548, 292);

      drawTag(ctx, 184, 42, 'STEP 2: SHAKE FRESH CARTRIDGE TO PRIME', '#17292e', '#9df2e8');

      // Shake guide workspace
      ctx.fillStyle = '#192024';
      ctx.fillRect(PRIME_BOX.x, PRIME_BOX.y, PRIME_BOX.w, PRIME_BOX.h);
      ctx.strokeStyle = shakeDragging ? '#5ce079' : '#4a6b73';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(PRIME_BOX.x, PRIME_BOX.y, PRIME_BOX.w, PRIME_BOX.h);
      ctx.setLineDash([]);

      // Left / Right arrows
      ctx.fillStyle = '#ffe07d';
      ctx.font = 'bold 20px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('◄', PRIME_BOX.x + 28, PRIME_BOX.y + 76);
      ctx.fillText('►', PRIME_BOX.x + PRIME_BOX.w - 28, PRIME_BOX.y + 76);

      // Tilting fresh cartridge
      ctx.save();
      ctx.translate(320 + shakeOffsetX, 166);
      ctx.rotate(shakeTilt);
      ctx.fillStyle = '#22262b';
      ctx.fillRect(-84, -28, 168, 56);
      ctx.strokeStyle = '#5ce079';
      ctx.lineWidth = 3;
      ctx.strokeRect(-84, -28, 168, 56);

      // Toner level window (clumped -> smooth flat level)
      ctx.fillStyle = '#101417';
      ctx.fillRect(-68, -6, 136, 22);
      const flatness = primePct / 100;
      ctx.fillStyle = '#58d47b';
      ctx.beginPath();
      ctx.moveTo(-66, 14);
      for (let i = 0; i <= 10; i += 1) {
        const px = -66 + (i / 10) * 132;
        const clump = (1 - flatness) * Math.sin(i * 1.15 + elapsed * 4) * 6;
        const py = 2 + clump;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(66, 14);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f2fff5';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText('FRESH BLACK TONER 100%', 0, -13);
      ctx.restore();
      ctx.textAlign = 'left';

      // Progress bar
      ctx.fillStyle = '#161b1f';
      ctx.fillRect(140, 256, 360, 26);
      ctx.strokeStyle = '#4e666e';
      ctx.lineWidth = 2;
      ctx.strokeRect(140, 256, 360, 26);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(144, 260, Math.round((primePct / 100) * 352), 18);
      ctx.fillStyle = '#fffdf7';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`PRIMED: ${Math.round(primePct)}%`, 320, 273);
      ctx.fillStyle = '#d4e6eb';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText('DRAG LEFT/RIGHT  OR  ALTERNATE  A / D  (← / →)', 320, 302);
      ctx.textAlign = 'left';
      return;
    }

    // Stage 3: 3-Pin Timing Lock
    if (state.pinsLocked < 3) {
      drawBackdrop('#1f2328');

      ctx.fillStyle = '#2d323a';
      ctx.fillRect(46, 20, 548, 300);
      ctx.strokeStyle = '#5a6370';
      ctx.lineWidth = 3;
      ctx.strokeRect(46, 20, 548, 300);

      drawTag(ctx, 184, 34, 'STEP 3: ALIGN & LOCK 3 TONER PINS', '#1a2d24', '#9df2b8');

      // Pin status badges
      for (let i = 0; i < PIN_CONFIGS.length; i += 1) {
        const cfg = PIN_CONFIGS[i];
        if (!cfg) continue;
        const bx = 92 + i * 160;
        const locked = i < state.pinsLocked;
        const active = i === state.pinsLocked;
        ctx.fillStyle = locked ? '#1c3b26' : active ? '#3b2f18' : '#20242a';
        ctx.fillRect(bx, 68, 136, 28);
        ctx.strokeStyle = locked ? '#5ce079' : active ? '#f5be49' : '#4a525c';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, 68, 136, 28);
        ctx.fillStyle = locked ? '#9df2b8' : active ? '#ffe299' : '#8b95a1';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(locked ? `${cfg.label} ✓` : cfg.label, bx + 68, 86);
      }
      ctx.textAlign = 'left';

      // Open rail cavity
      ctx.fillStyle = '#181a1e';
      ctx.fillRect(156, 166, 328, 52);
      ctx.strokeStyle = '#545d69';
      ctx.lineWidth = 2;
      ctx.strokeRect(156, 166, 328, 52);

      // Cartridge drops deeper with each locked pin
      const dropY = 114 + state.pinsLocked * 17;
      ctx.fillStyle = '#22262b';
      ctx.fillRect(204, dropY, 232, 46);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(210, dropY + 5, 220, 6);
      ctx.strokeStyle = '#9df2b8';
      ctx.lineWidth = 2;
      ctx.strokeRect(204, dropY, 232, 46);
      ctx.fillStyle = '#ecfff0';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`FRESH TONER (100%) — ${state.pinsLocked}/3 LOCKED`, 320, dropY + 30);
      ctx.textAlign = 'left';

      // Precision Horizontal Timing Bar
      const cfg = pinConfigs[state.pinsLocked] ?? pinConfigs[0];
      if (cfg) {
        ctx.fillStyle = '#14171c';
        ctx.fillRect(TIMING_BAR_BOX.x, TIMING_BAR_BOX.y, TIMING_BAR_BOX.w, TIMING_BAR_BOX.h);

        // Green target sweet spot
        const zx = TIMING_BAR_BOX.x + Math.round(cfg.zoneStart * TIMING_BAR_BOX.w);
        const zw = Math.round(cfg.zoneWidth * TIMING_BAR_BOX.w);
        ctx.fillStyle = '#2e7a43';
        ctx.fillRect(zx, TIMING_BAR_BOX.y + 3, zw, TIMING_BAR_BOX.h - 6);
        ctx.fillStyle = '#5ce079';
        ctx.fillRect(zx + 4, TIMING_BAR_BOX.y + 6, Math.max(4, zw - 8), TIMING_BAR_BOX.h - 12);

        ctx.strokeStyle = '#8b96a3';
        ctx.lineWidth = 3;
        ctx.strokeRect(TIMING_BAR_BOX.x, TIMING_BAR_BOX.y, TIMING_BAR_BOX.w, TIMING_BAR_BOX.h);

        // Moving cursor
        const cx = TIMING_BAR_BOX.x + timingCursor * TIMING_BAR_BOX.w;
        ctx.fillStyle = '#ffe88a';
        ctx.fillRect(cx - 5, TIMING_BAR_BOX.y - 6, 10, TIMING_BAR_BOX.h + 12);
        ctx.strokeStyle = '#291d05';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - 5, TIMING_BAR_BOX.y - 6, 10, TIMING_BAR_BOX.h + 12);
      }

      ctx.fillStyle = '#dce6ef';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN ZONE', 320, 302);
      ctx.textAlign = 'left';
      return;
    }

    // All 3 pins locked, hatch still open -> prompt close
    ctx.fillStyle = '#4a4540';
    ctx.fillRect(172, 24, 296, 282);
    ctx.fillStyle = '#dfd8ca';
    ctx.fillRect(180, 32, 280, 266);
    ctx.fillStyle = '#1b3328';
    ctx.fillRect(198, 46, 244, 42);
    ctx.strokeStyle = '#181412';
    ctx.lineWidth = 3;
    ctx.strokeRect(198, 46, 244, 42);
    drawLed(ctx, 218, 67, 'green', 5.5);
    ctx.fillStyle = '#9df2b8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText('CARTRIDGE LOCKED 100%', 234, 71);
    drawHandle(true);
    ctx.fillStyle = '#252423';
    ctx.fillRect(198, 158, 244, 76);
    ctx.fillStyle = '#22262b';
    ctx.fillRect(236, 178, 168, 36);
    ctx.fillStyle = '#5ce079';
    ctx.fillRect(242, 184, 156, 6);
    ctx.fillStyle = '#ecfff0';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FRESH 100% · CLOSE DOOR', 320, 204);
    ctx.textAlign = 'left';
    drawTestPageOutput(216, 246, 208);
  };

  // --- Update loop ---
  const update = (dt: number): void => {
    elapsed += dt;

    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    if (state.testPrinted && testPageAnim < 1) {
      testPageAnim = Math.min(1, testPageAnim + dt * 1.65);
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      if (!p) continue;
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.rotate !== undefined && p.vRot !== undefined) {
        p.rotate += p.vRot * dt;
      }
    }

    // Floating popups
    for (let i = popups.length - 1; i >= 0; i -= 1) {
      const pop = popups[i];
      if (!pop) continue;
      pop.life -= dt;
      pop.y += pop.vy * dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    // Variant A: Stardew Paper Jam physics
    if (isPaperJamActive()) {
      const liftInput = pointerDown || spaceHeld;
      const accel = liftInput ? -2.45 : 1.95;
      gripVel += accel * dt;
      gripVel = clamp(gripVel, -1.65, 1.65);
      gripY += gripVel * dt;

      const minY = JAM_GRIP_H / 2 / JAM_BAR_H;
      const maxY = 1 - minY;
      if (gripY < minY) {
        gripY = minY;
        gripVel = Math.abs(gripVel) * 0.25;
      } else if (gripY > maxY) {
        gripY = maxY;
        gripVel = -Math.abs(gripVel) * 0.35;
      }

      // Target roller movement with telegraphed snags
      targetMoveTimer -= dt;
      if (snagTelegraph > 0) {
        snagTelegraph = Math.max(0, snagTelegraph - dt);
        if (snagTelegraph === 0) {
          targetGoalY = 0.14 + Math.random() * 0.72;
          targetMoveTimer = 1.8 + Math.random() * 1.4;
        }
      } else if (targetMoveTimer <= 0) {
        snagTelegraph = 0.35;
      }

      const targetSpeed = snagTelegraph > 0 ? 0.12 : 1.45;
      const diff = targetGoalY - targetY;
      targetY += Math.sign(diff) * Math.min(Math.abs(diff), targetSpeed * dt);
      if (Math.abs(diff) < 0.02 && snagTelegraph === 0) {
        targetGoalY = clamp(targetY + (Math.random() - 0.5) * 0.48, 0.12, 0.88);
      }

      if (recoveryGrace > 0) {
        recoveryGrace = Math.max(0, recoveryGrace - dt);
      }

      const gripTop = gripY - minY;
      const gripBottom = gripY + minY;
      const onTarget = targetY >= gripTop && targetY <= gripBottom;

      if (onTarget) {
        extractProgress = Math.min(100, extractProgress + 24 * dt);
        tearStress = Math.max(0, tearStress - 32 * dt);
        rollerAngle += dt * 4.5;
        onTargetTickAccum += dt;
        if (onTargetTickAccum >= 0.24) {
          onTargetTickAccum = 0;
          spawnParticles(228, 128, 2, ['#9df2b8', '#fffdf8'], {
            speed: 45,
            gravity: -25,
            size: 3,
            life: 0.35,
          });
        }
      } else {
        rollerAngle += dt * 0.8;
        if (recoveryGrace <= 0) {
          tearStress = Math.min(100, tearStress + 28 * dt);
          extractProgress = Math.max(0, extractProgress - 4 * dt);
        }
      }

      if (tearStress >= 100) {
        state.mistakes += 1;
        extractProgress = Math.max(0, extractProgress - 35);
        tearStress = 0;
        recoveryGrace = 0.7;
        jamHint = 'Sheet snagged & ripped back a bit — ease back onto the amber marker!';
        sfx.tear();
        triggerShake(8, 0.32);
        spawnParticles(229, 178, 22, ['#fffdf8', '#f2ede4', '#e8dfd1'], {
          speed: 175,
          gravity: 220,
          size: 5,
          rect: true,
          life: 0.8,
        });
        spawnPopup(229, 138, 'RRRIP! -35%', '#ff9c94', 1.15);
        persist();
        syncUiChrome();
      } else if (extractProgress >= 100) {
        extractProgress = 100;
        tearStress = 0;
        state.jamCleared = true;
        pointerDown = false;
        spaceHeld = false;
        jamHint = '';
        sfx.lock();
        spawnParticles(229, 126, 26, ['#5ce079', '#ffe07d', '#fffdf8'], {
          speed: 165,
          gravity: 160,
          size: 5,
          rect: true,
          life: 0.75,
        });
        spawnPopup(229, 108, 'JAM CLEARED!', '#85f29f', 1.2);
        persist();
        syncUiChrome();
      }
    }

    // Variant B: Live Conveyor Sorter
    if (isFlushQueueActive()) {
      if (purgeLaserFlash > 0) purgeLaserFlash = Math.max(0, purgeLaserFlash - dt);
      if (beltStutterTimer > 0) {
        beltStutterTimer = Math.max(0, beltStutterTimer - dt);
      } else {
        beltOffset += 84 * dt;
        for (const job of conveyorJobs) {
          if (job.purged) continue;
          if (job.flash > 0) job.flash = Math.max(0, job.flash - dt);
          job.x += job.speed * dt;

          if (job.x + JOB_W >= PRINT_HEAD_X + 12) {
            // Crossing the Print Head Gate
            if (job.corrupt) {
              state.mistakes += 1;
              purgeCombo = 0;
              beltStutterTimer = 0.5;
              flushHint = `Print head clogged by ${job.name}! Catch it before the gate.`;
              sfx.miss();
              triggerShake(7, 0.28);
              spawnParticles(PRINT_HEAD_X, BELT_Y + BELT_H / 2, 18, ['#ff695e', '#f5be49'], {
                speed: 155,
                gravity: 180,
                size: 4.5,
              });
              spawnPopup(PRINT_HEAD_X - 42, BELT_Y + 8, 'CLOGGED!', '#ff9c94', 1.0);
              const minX = conveyorJobs.reduce(
                (acc, j) => (j.purged ? acc : Math.min(acc, j.x)),
                -140,
              );
              job.x = Math.min(-180, minX - 180);
              persist();
              syncUiChrome();
            } else {
              state.legitPrinted += 1;
              sfx.lock();
              spawnPopup(PRINT_HEAD_X - 38, BELT_Y + 10, 'PRINTED ✓', '#85f29f', 0.9);
              // Re-spawn another legit doc cleanly at the back so the belt stays lively
              const minX = conveyorJobs.reduce(
                (acc, j) => (j.purged ? acc : Math.min(acc, j.x)),
                -140,
              );
              const nextDef = LEGIT_JOBS[legitCycleIdx % LEGIT_JOBS.length];
              legitCycleIdx += 1;
              if (nextDef) {
                job.id = nextDef.id;
                job.name = nextDef.name;
                job.meta = nextDef.meta;
              }
              job.x = Math.min(-160, minX - 180);
              persist();
              syncUiChrome();
            }
          }
        }
      }
    }

    // Variant C: Shake decay + Timing cursor
    if (isTonerPrimeActive()) {
      shakeTilt *= Math.pow(0.08, dt);
      shakeOffsetX *= Math.pow(0.08, dt);
    }

    if (isTonerPinActive()) {
      if (pinGrace > 0) pinGrace = Math.max(0, pinGrace - dt);
      const cfg = pinConfigs[state.pinsLocked] ?? pinConfigs[0];
      const speed = cfg?.speed ?? 1.05;
      timingCursor += timingDir * speed * dt;
      if (timingCursor >= 1) {
        timingCursor = 1;
        timingDir = -1;
      } else if (timingCursor <= 0) {
        timingCursor = 0;
        timingDir = 1;
      }
    }

    // Throttled telemetry updates while continuous values animate
    if (
      (isPaperJamActive() || isTonerPrimeActive()) &&
      performance.now() - lastTelemetrySync >= 120
    ) {
      lastTelemetrySync = performance.now();
      syncTelemetry();
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05);
    lastTs = ts;

    update(dt);

    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    if (variant === 'flush_queue') {
      drawFlushQueueScene();
    } else if (variant === 'replace_toner') {
      drawTonerScene();
    } else {
      drawPaperJamScene();
    }

    // Particles
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      if (p.rect) {
        ctx.rotate(p.rotate ?? 0);
        ctx.fillRect(-p.size, -p.size * 0.65, p.size * 2, p.size * 1.3);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Floating popups
    for (const pop of popups) {
      ctx.save();
      ctx.globalAlpha = clamp(pop.life / (pop.maxLife * 0.6), 0, 1);
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#14171c';
      ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }

    ctx.restore();
    rafId = window.requestAnimationFrame(renderFrame);
  };

  // --- Pointer & Keyboard handlers ---
  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const pt = getCanvasPoint(canvas, event);
    pointerPos = pt;

    // 1. Paper Jam
    if (variant === 'paper_jam') {
      if (!state.hatchOpen && !state.jamCleared && pointInBox(pt, HATCH_HANDLE_BOX)) {
        toggleHatch();
        return;
      }
      if (state.hatchOpen && state.jamCleared && pointInBox(pt, HATCH_HANDLE_BOX)) {
        toggleHatch();
        return;
      }
      if (isPaperJamActive()) {
        pointerDown = true;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      return;
    }

    // 2. Flush Queue (click any job card on the belt)
    if (variant === 'flush_queue') {
      if (isFlushQueueActive() && pt.x >= 24 && pt.x <= 528) {
        for (let i = conveyorJobs.length - 1; i >= 0; i -= 1) {
          const job = conveyorJobs[i];
          if (!job || job.purged) continue;
          const cardBox: Box = { x: job.x, y: JOB_Y, w: JOB_W, h: JOB_H };
          if (pointInBox(pt, cardBox)) {
            purgeJob(job);
            return;
          }
        }
      }
      return;
    }

    // 3. Replace Toner
    if (variant === 'replace_toner') {
      if (!state.hatchOpen && state.pinsLocked < 3 && pointInBox(pt, HATCH_HANDLE_BOX)) {
        toggleHatch();
        return;
      }
      if (state.hatchOpen && state.pinsLocked >= 3 && pointInBox(pt, HATCH_HANDLE_BOX)) {
        toggleHatch();
        return;
      }
      if (state.hatchOpen && !state.tonerRemoved) {
        if (pointInBox(pt, TONER_SLOT_BOX)) {
          draggingEmpty = true;
          emptySelected = true;
          canvas.setPointerCapture(event.pointerId);
          syncUiChrome();
          return;
        }
        if (emptySelected && pointInBox(pt, RECYCLE_BIN_BOX)) {
          state.tonerRemoved = true;
          emptySelected = false;
          tonerHint = '';
          sfx.lock();
          spawnParticles(RECYCLE_BIN_BOX.x + 66, RECYCLE_BIN_BOX.y + 64, 14, ['#9df2b8', '#d8e3eb']);
          spawnPopup(RECYCLE_BIN_BOX.x + 66, RECYCLE_BIN_BOX.y + 18, 'RECYCLED!', '#85f29f');
          persist();
          syncUiChrome();
          return;
        }
        return;
      }
      if (isTonerPrimeActive()) {
        shakeDragging = true;
        lastShakeX = pt.x;
        canvas.setPointerCapture(event.pointerId);
        syncUiChrome();
        return;
      }
      if (isTonerPinActive()) {
        const barHit: Box = {
          x: TIMING_BAR_BOX.x - 16,
          y: TIMING_BAR_BOX.y - 14,
          w: TIMING_BAR_BOX.w + 32,
          h: TIMING_BAR_BOX.h + 28,
        };
        if (pointInBox(pt, barHit)) {
          attemptPinLock();
        }
      }
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    pointerPos = pt;

    if (isTonerPrimeActive() && shakeDragging) {
      const dx = pt.x - lastShakeX;
      lastShakeX = pt.x;
      if (Math.abs(dx) >= 3) {
        const dir = Math.sign(dx);
        const reversalBonus = shakeDir !== 0 && dir !== shakeDir ? 7.5 : 0;
        shakeDir = dir;
        addPrimeProgress(Math.min(Math.abs(dx) * 0.24, 5.5) + reversalBonus, dx * 0.08);
      }
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    pointerPos = pt;
    pointerDown = false;
    shakeDragging = false;

    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }

    if (draggingEmpty) {
      draggingEmpty = false;
      if (pointInBox(pt, RECYCLE_BIN_BOX)) {
        state.tonerRemoved = true;
        emptySelected = false;
        tonerHint = '';
        sfx.lock();
        spawnParticles(RECYCLE_BIN_BOX.x + 66, RECYCLE_BIN_BOX.y + 64, 14, ['#9df2b8', '#d8e3eb']);
        spawnPopup(RECYCLE_BIN_BOX.x + 66, RECYCLE_BIN_BOX.y + 18, 'RECYCLED!', '#85f29f');
      } else {
        tonerHint = 'Drop the empty toner cartridge into the Recycle Bin on the left!';
      }
      persist();
      syncUiChrome();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (
      (isMinigameActive() &&
        (event.code === 'Space' || event.code === 'ArrowLeft' || event.code === 'ArrowRight')) ||
      (event.code === 'Space' && !state.testPrinted)
    ) {
      event.preventDefault();
    }

    if (isTonerPrimeActive() && !event.repeat) {
      if (event.code === 'KeyA' || event.code === 'ArrowLeft') {
        const bonus = lastShakeKey === 'right' ? 14 : 7;
        lastShakeKey = 'left';
        addPrimeProgress(bonus, -1.2);
        return;
      }
      if (event.code === 'KeyD' || event.code === 'ArrowRight') {
        const bonus = lastShakeKey === 'left' ? 14 : 7;
        lastShakeKey = 'right';
        addPrimeProgress(bonus, 1.2);
        return;
      }
    }

    if (event.code === 'Space') {
      if (isPaperJamActive()) {
        spaceHeld = true;
        return;
      }
      if (event.repeat) return;

      if (isFlushQueueActive()) {
        purgeZoneViaKey();
        return;
      }
      if (isTonerPinActive()) {
        attemptPinLock();
        return;
      }
      if (isReadyForTest() && !state.testPrinted) {
        triggerTestPrint();
        return;
      }
      if (
        (variant === 'paper_jam' && !state.testPrinted) ||
        (variant === 'replace_toner' && (!state.hatchOpen || state.pinsLocked >= 3) && !state.testPrinted)
      ) {
        toggleHatch();
      }
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      spaceHeld = false;
    }
  };

  const onTestClick = (): void => {
    triggerTestPrint();
  };

  const onCompleteClick = (): void => {
    if (state.testPrinted) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  const onWindowBlur = (): void => {
    spaceHeld = false;
    pointerDown = false;
    shakeDragging = false;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  testBtn.addEventListener('click', onTestClick);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUiChrome();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    testBtn.removeEventListener('click', onTestClick);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
