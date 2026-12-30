import type { TicketFixSummary } from '../types/ticket';
import {
  buildFixSummaryHtml,
  clamp,
  drawLed,
  drawParticles,
  drawPopups,
  drawTag,
  getCanvasPoint,
  getDayDifficulty,
  getRepairGrade,
  isTimingHit,
  pointInBox,
  seededRng,
  spawnParticles,
  spawnPopup,
  updateParticles,
  updatePopups,
  type Box,
  type FloatingPopup,
  type Particle,
} from './puzzleCanvas';
import type { PuzzleRenderer } from './puzzleHost';

const CANVAS_W = 640;
const CANVAS_H = 340;

// --- Thermal Paste constants ---
const DIE_GRID = 5;
const DIE_BOX: Box = { x: 230, y: 80, w: 180, h: 180 };
const CELL_SIZE = DIE_BOX.w / DIE_GRID;
const CLAMP_BAR: Box = { x: 118, y: 242, w: 404, h: 36 };

export const renderThermalPastePuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const diff = getDayDifficulty(day, hasToolkit);
  const rng = seededRng(`${ticket.id}_${day}_paste`);
  const summary: TicketFixSummary = {
    rootCause: 'Dried Thermal Paste Under CPU Cooler',
    actionTaken: 'Spread Fresh Thermal Paste & Torqued Cooler Clamp',
    verification: 'Idle Temps Verified at 38°C',
  };

  const clampConfigs = [
    { label: '1: TOP-LEFT SCREW', speed: 1.08 * diff.speedMult, zoneWidth: clamp(0.22 * diff.zoneMult, 0.16, 0.28) },
    { label: '2: BOTTOM-RIGHT SCREW', speed: 1.24 * diff.speedMult, zoneWidth: clamp(0.19 * diff.zoneMult, 0.15, 0.24) },
  ].map((c) => ({
    ...c,
    zoneStart: clamp(0.1 + rng() * (0.8 - c.zoneWidth), 0.1, 0.9 - c.zoneWidth),
  }));

  const state = {
    pasteDone: Boolean(savedState.pasteDone),
    screwsLocked: clamp(typeof savedState.screwsLocked === 'number' ? Math.floor(savedState.screwsLocked) : 0, 0, 2),
    mistakes: Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0),
  };

  const cells: boolean[] = Array.from({ length: DIE_GRID * DIE_GRID }, (_, i) =>
    state.pasteDone
      ? true
      : Array.isArray(savedState.cells)
        ? Boolean(savedState.cells[i])
        : false,
  );
  let spraying = false;
  let spillCooldown = 0;
  let cursor = 0;
  let cursorDir = 1;
  let torqueGrace = 0;
  let elapsed = 0;
  let shakeTime = 0;
  let shakeIntensity = 0;
  let lastSummaryShown = false;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let lastTelemetrySync = 0;
  let hint = '';
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  const getCoveragePct = (): number => {
    const filled = cells.filter(Boolean).length;
    return Math.round((filled / cells.length) * 100);
  };

  const isComplete = (): boolean => state.pasteDone && state.screwsLocked >= 2;

  const persist = (): void => {
    saveState({
      pasteDone: state.pasteDone,
      screwsLocked: state.screwsLocked,
      mistakes: state.mistakes,
      cells: cells.slice(),
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-tp-step="1">1. Spread Thermal Paste</li>
      <li class="puzzle-step" data-tp-step="2">2. Torque Cooler Clamp</li>
    </ul>
    <div class="puzzle-banner" data-tp-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-tp-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-tp-telemetry></div>
    <div data-tp-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-tp-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-tp-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-tp-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-tp-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-tp-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-tp-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-tp-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-tp-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    throw new Error('Failed to mount Thermal Paste puzzle.');
  }

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    const pct = getCoveragePct();
    const temp = isComplete() ? 38 : Math.round(92 - (pct / 100) * 34 - state.screwsLocked * 10);
    telemetryEl.innerHTML = `
      <span>Paste Coverage: <strong>${pct}%</strong></span>
      <span>Clamp Screws: <strong>${state.screwsLocked} / 2</strong></span>
      <span>CPU Temp: <strong>${temp}°C</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  const syncUi = (): void => {
    step1El?.classList.toggle('is-done', state.pasteDone);
    step1El?.classList.toggle('is-current', !state.pasteDone);
    step2El?.classList.toggle('is-done', state.screwsLocked >= 2);
    step2El?.classList.toggle('is-current', state.pasteDone && state.screwsLocked < 2);

    bannerEl.textContent =
      hint ||
      (!state.pasteDone
        ? 'Hold Left-Click & sweep silver paste over the CPU die (cover all tiles · 100%) — avoid the green pins!'
        : state.screwsLocked < 2
          ? `Tap Click or Space inside the green zone to torque ${clampConfigs[state.screwsLocked]?.label ?? 'screw'}!`
          : 'Cooler mounted & temps dropped to 38°C! Ready to complete repair.');
    bannerEl.className = `puzzle-banner${isComplete() ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-spray', !state.pasteDone);
    canvas.classList.toggle('is-interactive', state.pasteDone && !isComplete());
    syncTelemetry();

    if (isComplete() && !lastSummaryShown) {
      lastSummaryShown = true;
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else if (!isComplete()) {
      completeBtn.disabled = true;
    }
  };

  const applyPasteAt = (pt: { x: number; y: number }, allowSpill: boolean): void => {
    if (state.pasteDone) return;
    // Include the 6px visual metal heatspreader bezel as safe paintable area
    const safeDieBox: Box = {
      x: DIE_BOX.x - 6,
      y: DIE_BOX.y - 6,
      w: DIE_BOX.w + 12,
      h: DIE_BOX.h + 12,
    };
    if (pointInBox(pt, safeDieBox)) {
      const col = clamp(Math.floor((pt.x - DIE_BOX.x) / CELL_SIZE), 0, DIE_GRID - 1);
      const row = clamp(Math.floor((pt.y - DIE_BOX.y) / CELL_SIZE), 0, DIE_GRID - 1);
      const idx = row * DIE_GRID + col;
      if (!cells[idx]) {
        cells[idx] = true;
        sfx.hit(Math.min(5, Math.floor(getCoveragePct() / 20)));
        spawnParticles(particles, pt.x, pt.y, 4, ['#cfd6de', '#eef2f5', '#9aa5b1'], {
          speed: 55,
          gravity: 40,
          size: 3,
          life: 0.35,
        });
        if (cells.filter(Boolean).length >= cells.length - 1) {
          cells.fill(true);
          state.pasteDone = true;
          spraying = false;
          cursor = 0;
          cursorDir = 1;
          torqueGrace = 0.35;
          hint = '';
          sfx.lock();
          spawnPopup(popups, 320, 128, 'EVEN COVERAGE!', '#85f29f', 1.1);
        }
        persist();
        syncUi();
      }
      return;
    }

    if (!allowSpill) return;
    // Match visual red dashed pin halo exactly (DIE_BOX ± 28px)
    const outerPinBox: Box = { x: DIE_BOX.x - 28, y: DIE_BOX.y - 28, w: DIE_BOX.w + 56, h: DIE_BOX.h + 56 };
    if (pointInBox(pt, outerPinBox) && spillCooldown <= 0) {
      spillCooldown = 0.55;
      state.mistakes += 1;
      hint = 'Careful! Keep the silver thermal paste strictly inside the metal CPU heatspreader.';
      sfx.miss();
      triggerShake(6, 0.22);
      spawnParticles(particles, pt.x, pt.y, 12, ['#ff695e', '#f5be49', '#cfd6de']);
      spawnPopup(popups, pt.x, pt.y - 12, 'PIN SPILL!', '#ff9c94', 0.85);
      persist();
      syncUi();
    }
  };

  const attemptTorqueLock = (): void => {
    if (!state.pasteDone || state.screwsLocked >= 2 || torqueGrace > 0) return;
    const cfg = clampConfigs[state.screwsLocked]!;
    const hit = isTimingHit(cursor, cfg.zoneStart, cfg.zoneWidth, CLAMP_BAR.w);
    const cx = CLAMP_BAR.x + cursor * CLAMP_BAR.w;

    if (hit) {
      state.screwsLocked += 1;
      hint = '';
      sfx.hit(state.screwsLocked - 1);
      spawnParticles(particles, cx, CLAMP_BAR.y + 18, 16, ['#5ce079', '#ffe07d', '#fffdf8']);
      spawnPopup(popups, 320, 134, `${cfg.label} TORQUED!`, '#85f29f', 0.95);
      if (state.screwsLocked >= 2) {
        sfx.lock();
        spawnPopup(popups, 320, 100, 'COOLER LOCKED · 38°C!', '#ffe07d', 1.25);
      } else {
        cursor = 0;
        cursorDir = 1;
        torqueGrace = 0.35;
      }
      persist();
      syncUi();
    } else {
      state.mistakes += 1;
      hint = `Uneven clamp pressure! Hit the green zone for ${cfg.label}.`;
      sfx.tear();
      triggerShake(7, 0.26);
      spawnParticles(particles, cx, CLAMP_BAR.y + 18, 14, ['#ff695e', '#f5be49']);
      spawnPopup(popups, 320, 224, 'OVER-TORQUED!', '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05);
    lastTs = ts;
    elapsed += dt;
    if (spillCooldown > 0) spillCooldown = Math.max(0, spillCooldown - dt);
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    if (state.pasteDone && state.screwsLocked < 2) {
      if (torqueGrace > 0) torqueGrace = Math.max(0, torqueGrace - dt);
      const cfg = clampConfigs[state.screwsLocked]!;
      cursor += cursorDir * cfg.speed * dt;
      if (cursor >= 1) {
        cursor = 1;
        cursorDir = -1;
      } else if (cursor <= 0) {
        cursor = 0;
        cursorDir = 1;
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);

    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    // Motherboard background
    ctx.fillStyle = '#183d31';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.strokeStyle = 'rgba(130, 212, 168, 0.2)';
    ctx.lineWidth = 2;
    for (let x = 24; x < CANVAS_W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();
    }

    if (!state.pasteDone) {
      // Pin danger halo
      ctx.fillStyle = '#112921';
      ctx.fillRect(DIE_BOX.x - 28, DIE_BOX.y - 28, DIE_BOX.w + 56, DIE_BOX.h + 56);
      ctx.strokeStyle = '#e06c60';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(DIE_BOX.x - 28, DIE_BOX.y - 28, DIE_BOX.w + 56, DIE_BOX.h + 56);
      ctx.setLineDash([]);

      // Tiny gold pins around die
      ctx.fillStyle = '#e6b84c';
      for (let i = 0; i < 12; i += 1) {
        const px = DIE_BOX.x - 18 + i * 19;
        ctx.fillRect(px, DIE_BOX.y - 18, 5, 10);
        ctx.fillRect(px, DIE_BOX.y + DIE_BOX.h + 8, 5, 10);
      }

      // Metal CPU heatspreader grid
      ctx.fillStyle = '#5e6873';
      ctx.fillRect(DIE_BOX.x - 6, DIE_BOX.y - 6, DIE_BOX.w + 12, DIE_BOX.h + 12);
      ctx.fillStyle = '#8b95a1';
      ctx.fillRect(DIE_BOX.x, DIE_BOX.y, DIE_BOX.w, DIE_BOX.h);

      for (let r = 0; r < DIE_GRID; r += 1) {
        for (let c = 0; c < DIE_GRID; c += 1) {
          const filled = cells[r * DIE_GRID + c];
          const cx = DIE_BOX.x + c * CELL_SIZE;
          const cy = DIE_BOX.y + r * CELL_SIZE;
          if (filled) {
            ctx.fillStyle = '#dbe2e8';
            ctx.fillRect(cx + 2, cy + 2, CELL_SIZE - 4, CELL_SIZE - 4);
            ctx.fillStyle = '#f2f6fa';
            ctx.fillRect(cx + 5, cy + 5, CELL_SIZE - 14, CELL_SIZE - 14);
          } else {
            ctx.strokeStyle = 'rgba(40, 48, 56, 0.35)';
            ctx.lineWidth = 1;
            ctx.strokeRect(cx + 1, cy + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          }
        }
      }

      drawTag(ctx, 200, 20, 'SWEEP SILVER PASTE ON CPU DIE (100%)', '#14241e', '#ffe29e');
      drawTag(ctx, 224, 294, `COVERAGE: ${getCoveragePct()}% · AVOID PINS`, '#14241e', '#d8f2e3');
    } else {
      // Stage 2: Heatsink Clamp & Timing Bar
      drawTag(ctx, 184, 28, 'TORQUE DIAGONAL HEATSINK BRACKET', '#14291e', '#9df2b8');

      // Cooler block visual
      ctx.fillStyle = '#2d333b';
      ctx.fillRect(200, 68, 240, 146);
      ctx.strokeStyle = state.screwsLocked >= 2 ? '#5ce079' : '#6c7685';
      ctx.lineWidth = 3;
      ctx.strokeRect(200, 68, 240, 146);
      for (let fy = 86; fy <= 194; fy += 18) {
        ctx.fillStyle = '#474f59';
        ctx.fillRect(222, fy, 196, 7);
      }

      // Corner bracket screws
      const screwPts = [
        { x: 214, y: 82, done: state.screwsLocked >= 1, active: state.screwsLocked === 0 },
        { x: 426, y: 200, done: state.screwsLocked >= 2, active: state.screwsLocked === 1 },
      ];
      for (const s of screwPts) {
        ctx.fillStyle = s.done ? '#5ce079' : s.active ? '#ffe07d' : '#6b737d';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.active ? 10 + Math.sin(elapsed * 8) * 2 : 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#14171c';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (state.screwsLocked < 2) {
        const cfg = clampConfigs[state.screwsLocked]!;
        ctx.fillStyle = '#14171c';
        ctx.fillRect(CLAMP_BAR.x, CLAMP_BAR.y, CLAMP_BAR.w, CLAMP_BAR.h);
        const zx = CLAMP_BAR.x + Math.round(cfg.zoneStart * CLAMP_BAR.w);
        const zw = Math.round(cfg.zoneWidth * CLAMP_BAR.w);
        ctx.fillStyle = '#2e7a43';
        ctx.fillRect(zx, CLAMP_BAR.y + 3, zw, CLAMP_BAR.h - 6);
        ctx.fillStyle = '#5ce079';
        ctx.fillRect(zx + 4, CLAMP_BAR.y + 6, Math.max(4, zw - 8), CLAMP_BAR.h - 12);
        ctx.strokeStyle = '#8b96a3';
        ctx.lineWidth = 3;
        ctx.strokeRect(CLAMP_BAR.x, CLAMP_BAR.y, CLAMP_BAR.w, CLAMP_BAR.h);

        const cx = CLAMP_BAR.x + cursor * CLAMP_BAR.w;
        ctx.fillStyle = '#ffe88a';
        ctx.fillRect(cx - 5, CLAMP_BAR.y - 6, 10, CLAMP_BAR.h + 12);
        ctx.strokeStyle = '#291d05';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - 5, CLAMP_BAR.y - 6, 10, CLAMP_BAR.h + 12);

        ctx.fillStyle = '#e6f5ec';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN ZONE', 320, 304);
        ctx.textAlign = 'left';
      } else {
        drawTag(ctx, 206, 252, 'HEATSINK LOCKED · CPU 38°C OK', '#12291c', '#85f29f');
      }
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    if (!state.pasteDone && performance.now() - lastTelemetrySync >= 140) {
      lastTelemetrySync = performance.now();
      syncTelemetry();
    }

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, event);
    if (!state.pasteDone) {
      spraying = true;
      canvas.setPointerCapture(event.pointerId);
      applyPasteAt(pt, false);
    } else if (state.screwsLocked < 2) {
      const barHit: Box = {
        x: CLAMP_BAR.x - 16,
        y: CLAMP_BAR.y - 14,
        w: CLAMP_BAR.w + 32,
        h: CLAMP_BAR.h + 28,
      };
      if (pointInBox(pt, barHit)) {
        attemptTorqueLock();
      }
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!spraying || state.pasteDone) return;
    applyPasteAt(getCanvasPoint(canvas, event), true);
  };

  const onPointerUp = (event: PointerEvent): void => {
    spraying = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Space' && !isComplete()) {
      event.preventDefault();
      if (!event.repeat && state.pasteDone) {
        attemptTorqueLock();
      }
    }
  };

  const onCompleteClick = (): void => {
    if (isComplete()) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};

// --- UPS Power Surge Balancer ---
const BREAKERS: readonly { id: 'aux' | 'main' | 'battery'; label: string; sub: string; box: Box; tripped: boolean }[] = [
  { id: 'aux', label: 'AUX OUT', sub: 'NORMAL · ON', box: { x: 64, y: 120, w: 152, h: 124 }, tripped: false },
  { id: 'main', label: 'MAIN SURGE', sub: 'TRIPPED · RESET', box: { x: 244, y: 120, w: 152, h: 124 }, tripped: true },
  { id: 'battery', label: 'BATTERY', sub: 'NORMAL · ON', box: { x: 424, y: 120, w: 152, h: 124 }, tripped: false },
];

const UPS_BAR_X = 502;
const UPS_BAR_Y = 50;
const UPS_BAR_W = 46;
const UPS_BAR_H = 236;
const UPS_GRIP_H = 68;

export const renderUpsSurgePuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const diff = getDayDifficulty(day, hasToolkit);
  const rng = seededRng(`${ticket.id}_${day}_ups`);
  const summary: TicketFixSummary = {
    rootCause: 'Tripped UPS Breaker & Voltage Surge',
    actionTaken: 'Reset Main Surge Breaker & Balanced 120V AC Output',
    verification: 'UPS Online — Steady 120V Sine Wave',
  };

  const state = {
    breakerReset: Boolean(savedState.breakerReset),
    balanced: Boolean(savedState.balanced),
    mistakes: Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0),
  };

  const upsGripH = hasToolkit ? 78 : UPS_GRIP_H;
  let stability = state.balanced ? 100 : 0;
  let overload = 0;
  let grace = 1.4;
  let gripY = 0.5;
  let gripVel = 0;
  let targetY = 0.5;
  let targetGoalY = 0.2 + rng() * 0.6;
  let moveTimer = 1.8;
  let surgeTelegraph = 0;
  let pointerDown = false;
  let spaceHeld = false;
  let elapsed = 0;
  let shakeTime = 0;
  let shakeIntensity = 0;
  let lastSummaryShown = false;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let lastTelemetrySync = 0;
  let hint = '';
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  const persist = (): void => {
    saveState({
      breakerReset: state.breakerReset,
      balanced: state.balanced,
      mistakes: state.mistakes,
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-ups-step="1">1. Reset Tripped Breaker</li>
      <li class="puzzle-step" data-ups-step="2">2. Balance 120V AC Surge</li>
    </ul>
    <div class="puzzle-banner" data-ups-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-ups-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-ups-telemetry></div>
    <div data-ups-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-ups-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-ups-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-ups-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-ups-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-ups-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-ups-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-ups-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-ups-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    throw new Error('Failed to mount UPS Surge puzzle.');
  }

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    const volts = Math.round(120 + (targetY - gripY) * 28);
    telemetryEl.innerHTML = `
      <span>Line Voltage: <strong>${state.balanced ? '120V AC' : `${volts}V AC`}</strong></span>
      <span>Stability: <strong>${Math.round(stability)}%</strong></span>
      <span>Overload: <strong>${Math.round(overload)}%</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  const syncUi = (): void => {
    step1El?.classList.toggle('is-done', state.breakerReset);
    step1El?.classList.toggle('is-current', !state.breakerReset);
    step2El?.classList.toggle('is-done', state.balanced);
    step2El?.classList.toggle('is-current', state.breakerReset && !state.balanced);

    bannerEl.textContent =
      hint ||
      (!state.breakerReset
        ? 'Click the tripped red MAIN SURGE breaker to arm the UPS stabilizer!'
        : !state.balanced
          ? 'Hold Left-Click or Space to track the surging 120V AC marker until Stability hits 100%!'
          : 'UPS stabilized at a clean 120V AC! Ready to complete repair.');
    bannerEl.className = `puzzle-banner${state.balanced ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', !state.balanced);
    syncTelemetry();

    if (state.balanced && !lastSummaryShown) {
      lastSummaryShown = true;
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else if (!state.balanced) {
      completeBtn.disabled = true;
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05);
    lastTs = ts;
    elapsed += dt;
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    if (state.breakerReset && !state.balanced) {
      const lift = pointerDown || spaceHeld;
      gripVel += (lift ? -2.75 : 2.15) * dt;
      gripVel = clamp(gripVel, -2.1, 2.1);
      gripY += gripVel * dt;

      const minY = upsGripH / 2 / UPS_BAR_H;
      if (gripY < minY) {
        gripY = minY;
        gripVel = Math.abs(gripVel) * 0.25;
      } else if (gripY > 1 - minY) {
        gripY = 1 - minY;
        gripVel = -Math.abs(gripVel) * 0.35;
      }

      moveTimer -= dt;
      if (surgeTelegraph > 0) {
        surgeTelegraph = Math.max(0, surgeTelegraph - dt);
        if (surgeTelegraph === 0) {
          targetGoalY = 0.14 + rng() * 0.72;
          moveTimer = Math.max(1.25, 2.0 - (diff.speedMult - 1) * 0.8);
        }
      } else if (moveTimer <= 0) {
        surgeTelegraph = 0.35;
      }

      const targetDiff = targetGoalY - targetY;
      const moveSpeed = (surgeTelegraph > 0 ? 0.12 : 1.38 * diff.speedMult) * dt;
      targetY += Math.sign(targetDiff) * Math.min(Math.abs(targetDiff), moveSpeed);
      if (Math.abs(targetDiff) < 0.02 && surgeTelegraph === 0) {
        targetGoalY = clamp(targetY + (rng() - 0.5) * 0.5, 0.12, 0.88);
      }

      if (grace > 0) grace = Math.max(0, grace - dt);

      const onTarget = targetY >= gripY - minY && targetY <= gripY + minY;
      if (onTarget) {
        stability = Math.min(100, stability + 24 * dt);
        overload = Math.max(0, overload - 32 * dt);
      } else if (grace <= 0) {
        overload = Math.min(100, overload + 26 * diff.speedMult * dt);
        stability = Math.max(0, stability - 4 * dt);
      }

      if (overload >= 100) {
        state.mistakes += 1;
        stability = Math.max(0, stability - 30);
        overload = 0;
        grace = 0.7;
        hint = 'Surge overload! Keep the green bar over the amber 120V AC marker.';
        sfx.tear();
        triggerShake(8, 0.3);
        spawnParticles(particles, 240, 175, 18, ['#ffe07d', '#ff695e', '#ffffff']);
        spawnPopup(popups, 240, 126, 'OVERLOAD! -30%', '#ff9c94', 1.1);
        persist();
        syncUi();
      } else if (stability >= 100) {
        stability = 100;
        overload = 0;
        state.balanced = true;
        pointerDown = false;
        spaceHeld = false;
        hint = '';
        sfx.lock();
        spawnParticles(particles, 240, 175, 22, ['#5ce079', '#ffe07d', '#fffdf8']);
        spawnPopup(popups, 240, 122, '120V STABILIZED!', '#85f29f', 1.25);
        persist();
        syncUi();
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);

    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    ctx.fillStyle = '#1f242b';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (!state.breakerReset) {
      drawTag(ctx, 182, 38, 'UPS BREAKER PANEL — RESET FAULT', '#3b201e', '#ffb8ad');
      for (const br of BREAKERS) {
        ctx.fillStyle = br.tripped ? '#3d1e1d' : '#232c36';
        ctx.fillRect(br.box.x, br.box.y, br.box.w, br.box.h);
        ctx.strokeStyle = br.tripped && Math.sin(elapsed * 7) > 0 ? '#ff695e' : '#596675';
        ctx.lineWidth = 3;
        ctx.strokeRect(br.box.x, br.box.y, br.box.w, br.box.h);
        drawLed(ctx, br.box.x + br.box.w - 18, br.box.y + 18, br.tripped ? 'red' : 'green', 5.5);

        ctx.fillStyle = '#f2f5f7';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(br.label, br.box.x + br.box.w / 2, br.box.y + 52);

        // Toggle lever
        ctx.fillStyle = br.tripped ? '#e05248' : '#5ce079';
        ctx.fillRect(br.box.x + 48, br.tripped ? br.box.y + 74 : br.box.y + 62, 56, 22);
        ctx.fillStyle = br.tripped ? '#ffaaa3' : '#9df2b8';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.fillText(br.sub, br.box.x + br.box.w / 2, br.box.y + 112);
      }
      ctx.textAlign = 'left';
    } else {
      // Live Sine Wave Display (left side)
      ctx.fillStyle = '#12181f';
      ctx.fillRect(32, 34, 404, 272);
      ctx.strokeStyle = state.balanced ? '#5ce079' : '#4a5d6e';
      ctx.lineWidth = 3;
      ctx.strokeRect(32, 34, 404, 272);

      drawTag(
        ctx,
        52,
        48,
        state.balanced ? 'UPS ONLINE — 120V AC CLEAN' : 'UPS WAVEFORM MONITOR',
        state.balanced ? '#163622' : '#26303a',
        state.balanced ? '#85f29f' : '#ffe07d',
      );

      const minY = upsGripH / 2 / UPS_BAR_H;
      const onTarget = state.balanced || (targetY >= gripY - minY && targetY <= gripY + minY);
      const amp = onTarget ? 46 : 74;
      const freq = onTarget ? 0.045 : 0.085;
      ctx.strokeStyle = onTarget ? '#5ce079' : '#ff695e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= 372; x += 4) {
        const y = 176 + Math.sin(x * freq - elapsed * (onTarget ? 6 : 12)) * amp;
        if (x === 0) ctx.moveTo(48 + x, y);
        else ctx.lineTo(48 + x, y);
      }
      ctx.stroke();

      drawTag(
        ctx,
        122,
        266,
        state.balanced ? 'STABILITY: 100% — LOCKED' : `STABILITY: ${Math.round(stability)}%`,
        '#17242b',
        '#d8f2ff',
      );

      // Right Stardew Vertical Voltage Balancer Bar
      ctx.fillStyle = '#2d2621';
      ctx.fillRect(454, 24, 162, 292);
      ctx.strokeStyle = '#75604d';
      ctx.lineWidth = 3;
      ctx.strokeRect(454, 24, 162, 292);

      ctx.fillStyle = '#ffe8be';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('STAB', 480, 42);
      ctx.fillText('120V', UPS_BAR_X + UPS_BAR_W / 2, 42);
      ctx.fillText('OVR', 570, 42);
      ctx.textAlign = 'left';

      // Stability gauge
      ctx.fillStyle = '#15181c';
      ctx.fillRect(472, UPS_BAR_Y, 16, UPS_BAR_H);
      const stH = Math.round((stability / 100) * (UPS_BAR_H - 4));
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(474, UPS_BAR_Y + UPS_BAR_H - 2 - stH, 12, stH);
      ctx.strokeStyle = '#59483a';
      ctx.lineWidth = 2;
      ctx.strokeRect(472, UPS_BAR_Y, 16, UPS_BAR_H);

      // Overload gauge
      ctx.fillStyle = '#15181c';
      ctx.fillRect(562, UPS_BAR_Y, 16, UPS_BAR_H);
      const ovH = Math.round((overload / 100) * (UPS_BAR_H - 4));
      ctx.fillStyle = overload > 68 ? '#e8584d' : '#f5be49';
      ctx.fillRect(564, UPS_BAR_Y + UPS_BAR_H - 2 - ovH, 12, ovH);
      ctx.strokeStyle = '#59483a';
      ctx.lineWidth = 2;
      ctx.strokeRect(562, UPS_BAR_Y, 16, UPS_BAR_H);

      // Track
      ctx.fillStyle = '#161b20';
      ctx.fillRect(UPS_BAR_X, UPS_BAR_Y, UPS_BAR_W, UPS_BAR_H);
      ctx.strokeStyle = '#6e5842';
      ctx.lineWidth = 3;
      ctx.strokeRect(UPS_BAR_X, UPS_BAR_Y, UPS_BAR_W, UPS_BAR_H);

      const gripPxY = UPS_BAR_Y + gripY * UPS_BAR_H - upsGripH / 2;
      ctx.fillStyle = onTarget ? '#48b865' : grace > 0 ? '#688ea8' : '#d99036';
      ctx.fillRect(UPS_BAR_X + 4, gripPxY, UPS_BAR_W - 8, upsGripH);
      ctx.strokeStyle = '#121814';
      ctx.lineWidth = 2;
      ctx.strokeRect(UPS_BAR_X + 4, gripPxY, UPS_BAR_W - 8, upsGripH);

      const tx = UPS_BAR_X + UPS_BAR_W / 2;
      const ty = UPS_BAR_Y + targetY * UPS_BAR_H;
      if (surgeTelegraph > 0 && !state.balanced) {
        ctx.strokeStyle = '#ffbe4a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(tx, ty, 17 + Math.sin(elapsed * 26) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffe082';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('SURGE!', tx, ty - 22);
        ctx.textAlign = 'left';
      }
      ctx.fillStyle = '#f5be49';
      ctx.beginPath();
      ctx.arc(tx, ty, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2e1d08';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#f5e6c8';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('HOLD CLICK / SPACE', 535, 304);
      ctx.textAlign = 'left';
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    if (state.breakerReset && !state.balanced && performance.now() - lastTelemetrySync >= 120) {
      lastTelemetrySync = performance.now();
      syncTelemetry();
    }

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, event);
    hint = '';

    if (!state.breakerReset) {
      for (const br of BREAKERS) {
        if (pointInBox(pt, br.box)) {
          if (br.tripped) {
            state.breakerReset = true;
            grace = 1.4;
            gripY = 0.5;
            targetY = 0.5;
            gripVel = 0;
            sfx.lock();
            spawnParticles(particles, br.box.x + br.box.w / 2, br.box.y + 64, 14, ['#5ce079', '#ffe07d']);
            spawnPopup(popups, 320, 108, 'BREAKER RESET!', '#85f29f', 0.9);
          } else {
            state.mistakes += 1;
            hint = `${br.label} is healthy! Flip the tripped red MAIN SURGE breaker.`;
            sfx.miss();
            triggerShake(6, 0.22);
            spawnPopup(popups, br.box.x + br.box.w / 2, br.box.y + 38, 'NORMAL · OK', '#ff9c94', 0.8);
          }
          persist();
          syncUi();
          return;
        }
      }
      return;
    }

    if (!state.balanced) {
      pointerDown = true;
      canvas.setPointerCapture(event.pointerId);
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    pointerDown = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Space' && !state.balanced) {
      event.preventDefault();
      if (state.breakerReset) spaceHeld = true;
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') spaceHeld = false;
  };

  const onCompleteClick = (): void => {
    if (state.balanced) {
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
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
