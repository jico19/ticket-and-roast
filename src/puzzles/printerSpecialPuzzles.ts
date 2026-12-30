import type { TicketFixSummary } from '../types/ticket';
import {
  buildFixSummaryHtml,
  clamp,
  drawLed,
  drawParticles,
  drawPopups,
  drawTag,
  getDayDifficulty,
  getRepairGrade,
  isTimingHit,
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
const ALIGN_BAR: Box = { x: 112, y: 238, w: 416, h: 36 };

const CHANNELS: readonly { name: string; color: string; baseSpeed: number; baseZone: number }[] = [
  { name: 'CYAN', color: '#29b6f6', baseSpeed: 1.0, baseZone: 0.24 },
  { name: 'MAGENTA', color: '#ec407a', baseSpeed: 1.18, baseZone: 0.2 },
  { name: 'YELLOW', color: '#fdd835', baseSpeed: 1.24, baseZone: 0.19 },
  { name: 'BLACK', color: '#262626', baseSpeed: 1.34, baseZone: 0.18 },
];

export const renderCmykAlignPuzzle: PuzzleRenderer = ({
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
  const rng = seededRng(`${ticket.id}_${day}_cmyk`);
  const summary: TicketFixSummary = {
    rootCause: 'Misaligned CMYK Printhead Nozzles',
    actionTaken: 'Aligned Cyan, Magenta, Yellow & Black Channels',
    verification: 'Crisp CMYK Test Page Printed — Zero Ghosting',
  };

  const configs = CHANNELS.map((ch) => {
    const zoneWidth = clamp(ch.baseZone * diff.zoneMult, 0.15, 0.28);
    const zoneStart = clamp(0.12 + rng() * (0.76 - zoneWidth), 0.12, 0.88 - zoneWidth);
    return {
      ...ch,
      speed: ch.baseSpeed * diff.speedMult,
      zoneStart,
      zoneWidth,
    };
  });

  const state = {
    alignedCount: clamp(typeof savedState.alignedCount === 'number' ? Math.floor(savedState.alignedCount) : 0, 0, 4),
    testPrinted: Boolean(savedState.testPrinted),
    mistakes: Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0),
  };

  let cursor = 0;
  let cursorDir = 1;
  let testPageAnim = state.testPrinted ? 1 : 0;
  let hint = '';
  let shakeTime = 0;
  let shakeIntensity = 0;
  let lastSummaryShown = false;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  const persist = (): void => {
    saveState({
      alignedCount: state.alignedCount,
      testPrinted: state.testPrinted,
      mistakes: state.mistakes,
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-cm-step="1">1. Align C / M / Y / K Heads</li>
      <li class="puzzle-step" data-cm-step="2">2. Print Test Page</li>
    </ul>
    <div class="puzzle-banner" data-cm-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-cm-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-cm-telemetry></div>
    <div data-cm-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--primary" data-cm-test disabled>
        Print Test Page
      </button>
      <button type="button" class="puzzle-btn puzzle-btn--success" data-cm-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-cm-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-cm-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-cm-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-cm-summary]');
  const testBtn = container.querySelector<HTMLButtonElement>('[data-cm-test]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-cm-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-cm-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-cm-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !testBtn || !completeBtn) {
    throw new Error('Failed to mount CMYK Alignment puzzle.');
  }

  const syncUi = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    const doneAlign = state.alignedCount >= 4;

    step1El?.classList.toggle('is-done', doneAlign);
    step1El?.classList.toggle('is-current', !doneAlign);
    step2El?.classList.toggle('is-done', state.testPrinted);
    step2El?.classList.toggle('is-current', doneAlign && !state.testPrinted);

    bannerEl.textContent =
      hint ||
      (!doneAlign
        ? `Tap Click or Space when the ${configs[state.alignedCount]?.name ?? 'ink'} layer snaps flush in the green zone!`
        : !state.testPrinted
          ? 'All 4 CMYK printheads aligned! Click Print Test Page (or press Space).'
          : 'Crisp CMYK test sheet printed! Ready to complete repair.');
    bannerEl.className = `puzzle-banner${state.testPrinted ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', !doneAlign);

    telemetryEl.innerHTML = `
      <span>Aligned: <strong>${state.alignedCount} / 4</strong></span>
      <span>Active Channel: <strong>${doneAlign ? 'ALL LOCKED' : configs[state.alignedCount]?.name ?? '—'}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;

    testBtn.disabled = !doneAlign || state.testPrinted;
    testBtn.textContent = state.testPrinted ? 'Test Page Printed' : 'Print Test Page';
    completeBtn.disabled = !state.testPrinted;

    if (state.testPrinted && !lastSummaryShown) {
      lastSummaryShown = true;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    }
  };

  const triggerTestPrint = (): void => {
    if (state.alignedCount < 4 || state.testPrinted) return;
    state.testPrinted = true;
    testPageAnim = 0.04;
    sfx.lock();
    spawnParticles(particles, 320, 210, 20, ['#29b6f6', '#ec407a', '#fdd835', '#5ce079'], {
      speed: 130,
      gravity: 110,
      rect: true,
    });
    spawnPopup(popups, 320, 174, 'CMYK TEST OK!', '#85f29f', 1.2);
    persist();
    syncUi();
  };

  const attemptAlign = (): void => {
    if (state.alignedCount >= 4) return;
    const cfg = configs[state.alignedCount]!;
    const hit = isTimingHit(cursor, cfg.zoneStart, cfg.zoneWidth, ALIGN_BAR.w);
    const cx = ALIGN_BAR.x + cursor * ALIGN_BAR.w;

    if (hit) {
      state.alignedCount += 1;
      hint = '';
      sfx.hit(state.alignedCount - 1);
      spawnParticles(particles, cx, ALIGN_BAR.y + 18, 16, [cfg.color, '#5ce079', '#ffffff']);
      spawnPopup(popups, 320, 198, `${cfg.name} LOCKED!`, '#85f29f', 0.9);
      if (state.alignedCount >= 4) {
        sfx.lock();
        spawnPopup(popups, 320, 118, 'ZERO GHOSTING!', '#ffe07d', 1.25);
      } else {
        cursor = 0;
        cursorDir = 1;
      }
      persist();
      syncUi();
    } else {
      state.mistakes += 1;
      hint = `${cfg.name} printhead slipped! Watch the live preview align as the marker enters green.`;
      sfx.tear();
      triggerShake(7, 0.25);
      spawnParticles(particles, cx, ALIGN_BAR.y + 18, 16, [cfg.color, '#ff695e']);
      spawnPopup(popups, 320, 218, 'MISALIGNED!', '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05);
    lastTs = ts;
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }
    if (state.testPrinted && testPageAnim < 1) {
      testPageAnim = Math.min(1, testPageAnim + dt * 1.6);
    }

    if (state.alignedCount < 4) {
      const cfg = configs[state.alignedCount]!;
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

    ctx.fillStyle = '#2d251f';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Header LCD
    ctx.fillStyle = state.alignedCount >= 4 ? '#1b3328' : '#3a2220';
    ctx.fillRect(46, 18, 548, 38);
    ctx.strokeStyle = '#14171c';
    ctx.lineWidth = 3;
    ctx.strokeRect(46, 18, 548, 38);
    drawLed(ctx, 68, 37, state.alignedCount >= 4 ? 'green' : 'amber', 5.5);
    ctx.fillStyle = state.alignedCount >= 4 ? '#9df2b8' : '#ffd2a8';
    ctx.font = 'bold 12.5px Consolas, monospace';
    ctx.fillText(
      state.alignedCount >= 4
        ? 'MFP-4200 — CMYK CALIBRATION COMPLETE'
        : `CALIBRATING ${configs[state.alignedCount]?.name ?? ''} PRINTHEAD`,
      86,
      41,
    );

    // Live CMYK Alignment Sheet Preview
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(150, 74, 340, 118);
    ctx.strokeStyle = '#4a4540';
    ctx.lineWidth = 3;
    ctx.strokeRect(150, 74, 340, 118);

    // Draw 4 overlapping ink registration bars
    configs.forEach((ch, idx) => {
      const locked = idx < state.alignedCount;
      const isCurrent = idx === state.alignedCount;
      let offsetX = 0;
      if (isCurrent) {
        const zoneMid = ch.zoneStart + ch.zoneWidth / 2;
        offsetX = (cursor - zoneMid) * 84;
      } else if (!locked) {
        offsetX = (idx % 2 === 0 ? -1 : 1) * 18;
      }

      const by = 92 + idx * 22;
      // Faint guide slot showing true zero alignment
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(210, by, 220, 14);

      ctx.fillStyle = ch.color;
      ctx.fillRect(210 + offsetX, by, 220, 14);

      ctx.fillStyle = idx === 2 ? '#362e10' : '#fffdf8';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.fillText(locked ? `${ch.name} ✓` : ch.name, 218 + offsetX, by + 10.5);
    });

    // Bottom Alignment Timing Bar OR Test Page Output
    if (state.alignedCount < 4) {
      // Channel indicator pills
      configs.forEach((ch, idx) => {
        const bx = 112 + idx * 106;
        const done = idx < state.alignedCount;
        const active = idx === state.alignedCount;
        ctx.fillStyle = done ? '#1c3b26' : active ? '#3b3018' : '#20242a';
        ctx.fillRect(bx, 204, 98, 24);
        ctx.strokeStyle = done ? '#5ce079' : active ? ch.color : '#4a525c';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, 204, 98, 24);
        ctx.fillStyle = done ? '#9df2b8' : active ? '#ffe299' : '#9aa4b0';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(done ? `${ch.name} ✓` : ch.name, bx + 49, 220);
      });
      ctx.textAlign = 'left';

      const cfg = configs[state.alignedCount]!;
      ctx.fillStyle = '#14171c';
      ctx.fillRect(ALIGN_BAR.x, ALIGN_BAR.y, ALIGN_BAR.w, ALIGN_BAR.h);
      const zx = ALIGN_BAR.x + Math.round(cfg.zoneStart * ALIGN_BAR.w);
      const zw = Math.round(cfg.zoneWidth * ALIGN_BAR.w);
      ctx.fillStyle = '#2e7a43';
      ctx.fillRect(zx, ALIGN_BAR.y + 3, zw, ALIGN_BAR.h - 6);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(zx + 4, ALIGN_BAR.y + 6, Math.max(4, zw - 8), ALIGN_BAR.h - 12);
      ctx.strokeStyle = '#8b96a3';
      ctx.lineWidth = 3;
      ctx.strokeRect(ALIGN_BAR.x, ALIGN_BAR.y, ALIGN_BAR.w, ALIGN_BAR.h);

      const cx = ALIGN_BAR.x + cursor * ALIGN_BAR.w;
      ctx.fillStyle = '#ffe88a';
      ctx.fillRect(cx - 5, ALIGN_BAR.y - 6, 10, ALIGN_BAR.h + 12);
      ctx.strokeStyle = '#291d05';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 5, ALIGN_BAR.y - 6, 10, ALIGN_BAR.h + 12);

      ctx.fillStyle = '#e6d8c3';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  WHEN THE COLOR BAR ALIGNS', 320, 302);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = '#211c18';
      ctx.fillRect(190, 214, 260, 14);
      if (testPageAnim > 0) {
        const pageH = Math.round(testPageAnim * 76);
        ctx.fillStyle = '#fffdf8';
        ctx.fillRect(236, 220, 168, pageH);
        ctx.strokeStyle = '#4a4540';
        ctx.lineWidth = 2;
        ctx.strokeRect(236, 220, 168, pageH);
        if (pageH > 28) {
          ctx.fillStyle = '#241f1c';
          ctx.font = 'bold 10px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('CMYK CALIBRATION OK', 320, 240);
          ctx.textAlign = 'left';
        }
        if (pageH > 46) {
          ctx.fillStyle = '#29b6f6'; ctx.fillRect(250, 250, 30, 12);
          ctx.fillStyle = '#ec407a'; ctx.fillRect(286, 250, 30, 12);
          ctx.fillStyle = '#fdd835'; ctx.fillRect(322, 250, 30, 12);
          ctx.fillStyle = '#262626'; ctx.fillRect(358, 250, 30, 12);
        }
      } else {
        drawTag(ctx, 200, 246, 'PRESS PRINT TEST PAGE BELOW', '#183324', '#9df2b8');
      }
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (state.alignedCount < 4) attemptAlign();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Space' && !state.testPrinted) {
      event.preventDefault();
      if (event.repeat) return;
      if (state.alignedCount < 4) attemptAlign();
      else triggerTestPrint();
    }
  };

  const onTestClick = (): void => triggerTestPrint();
  const onCompleteClick = (): void => {
    if (state.testPrinted) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
  testBtn.addEventListener('click', onTestClick);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
    testBtn.removeEventListener('click', onTestClick);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
