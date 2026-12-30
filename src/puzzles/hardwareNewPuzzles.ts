import type { TicketFixSummary } from '../types/ticket';
import {
  buildFixSummaryHtml,
  clamp,
  distance,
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
  type Point,
} from './puzzleCanvas';
import type { PuzzleRenderer } from './puzzleHost';

const CANVAS_W = 640;
const CANVAS_H = 340;

function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function drawBenchBg(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#181c24';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x < CANVAS_W; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, CANVAS_H);
    ctx.stroke();
  }
  for (let y = 0; y < CANVAS_H; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(CANVAS_W, y + 0.5);
    ctx.stroke();
  }
}

function drawCanvasButton(
  ctx: CanvasRenderingContext2D,
  box: Box,
  label: string,
  opts?: { bg?: string; fg?: string; border?: string; disabled?: boolean; active?: boolean },
): void {
  const disabled = opts?.disabled ?? false;
  const bg = disabled ? '#242934' : opts?.bg ?? '#2e4766';
  const fg = disabled ? '#687182' : opts?.fg ?? '#eef4ff';
  const border = disabled ? '#394050' : opts?.border ?? (opts?.active ? '#7ee098' : '#5e88b8');
  ctx.fillStyle = bg;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeStyle = border;
  ctx.lineWidth = opts?.active ? 2 : 1.5;
  ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  ctx.fillStyle = fg;
  ctx.font = 'bold 12px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 0.5);
}

// =============================================================================
// 1. LAPTOP TEARDOWN & ESD-SAFE REPAIR (laptop_repair)
// =============================================================================

type LaptopFault = 'edp_ribbon' | 'swollen_battery';

interface LaptopState {
  batDisconnected: boolean;
  clipOpened: boolean;
  screws: [number, number];
  faultRemoved: boolean;
  replacementSeated: boolean;
  batReconnected: boolean;
  poweredOn: boolean;
  mistakes: number;
}

const LAP_CHASSIS: Box = { x: 46, y: 46, w: 388, h: 250 };
const LAP_BAT_PLUG: Box = { x: 256, y: 184, w: 158, h: 42 };
const LAP_EDP_BOX: Box = { x: 96, y: 74, w: 164, h: 62 };
const LAP_BAT_PACK_BOX: Box = { x: 76, y: 214, w: 164, h: 62 };
const LAP_CLIP_BTN: Box = { x: 454, y: 76, w: 154, h: 38 };
const LAP_SCREWS: readonly Point[] = [
  { x: 118, y: 166 },
  { x: 210, y: 166 },
];
const LAP_SEAT_BTN: Box = { x: 454, y: 132, w: 154, h: 40 };
const LAP_POWER_BTN: Box = { x: 454, y: 222, w: 154, h: 44 };

export const renderLaptopRepairPuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_laptop`);
  const diff = getDayDifficulty(day, hasToolkit);
  const fault: LaptopFault = rng() < 0.5 ? 'edp_ribbon' : 'swollen_battery';
  const faultBox = fault === 'edp_ribbon' ? LAP_EDP_BOX : LAP_BAT_PACK_BOX;
  const faultLabel = fault === 'edp_ribbon' ? 'eDP DISPLAY RIBBON' : 'LI-ION BATTERY PACK';
  const summary: TicketFixSummary = {
    rootCause:
      fault === 'edp_ribbon'
        ? 'Laptop internal eDP display ribbon degraded after hinge flex'
        : 'Swollen laptop Li-Ion battery pack risking chassis pressure',
    actionTaken: 'Disconnected 11.4V battery, opened ZIF clip, unscrewed & swapped part',
    verification: 'Battery reconnected & laptop POST display check passed',
  };

  const rawScrews = Array.isArray(savedState.screws) ? savedState.screws : [0, 0];
  const state: LaptopState = {
    batDisconnected: Boolean(savedState.batDisconnected),
    clipOpened: Boolean(savedState.clipOpened),
    screws: [Number(rawScrews[0]) || 0, Number(rawScrews[1]) || 0],
    faultRemoved: Boolean(savedState.faultRemoved),
    replacementSeated: Boolean(savedState.replacementSeated),
    batReconnected: Boolean(savedState.batReconnected),
    poweredOn: Boolean(savedState.poweredOn),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  const persist = (): void => {
    saveState({ ...state, screws: [...state.screws] });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-lr-step="1">1. ESD Battery Cutoff</li>
      <li class="puzzle-step" data-lr-step="2">2. Unclip, Unscrew &amp; Swap</li>
      <li class="puzzle-step" data-lr-step="3">3. Reconnect &amp; Power On</li>
    </ul>
    <div class="puzzle-banner" data-lr-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-lr-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-lr-telemetry></div>
    <div data-lr-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-lr-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-lr-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-lr-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-lr-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-lr-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-lr-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-lr-step="1"]'),
    container.querySelector<HTMLElement>('[data-lr-step="2"]'),
    container.querySelector<HTMLElement>('[data-lr-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let pointerPos: Point = { x: -1, y: -1 };
  let holdingPointer = false;
  let holdingSpace = false;
  let activeScrewIdx = -1;
  let shakeTime = 0;
  let shakeMag = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const triggerShake = (mag = 5, dur = 0.22): void => {
    shakeMag = Math.max(shakeMag, mag);
    shakeTime = Math.max(shakeTime, dur);
  };

  const addMistake = (msg: string, pt?: Point): void => {
    state.mistakes += 1;
    statusMsg = msg;
    statusTone = 'warn';
    sfx.miss();
    triggerShake(6, 0.24);
    if (pt) {
      spawnParticles(particles, pt.x, pt.y, 12, ['#ffcf5c', '#ff6b6b', '#ffffff'], { speed: 130 });
      spawnPopup(popups, pt.x, pt.y - 12, 'LIVE SHORT!', '#ff7675');
    }
    persist();
    syncUi();
  };

  const getStage = (): 1 | 2 | 3 => {
    if (!state.batDisconnected) return 1;
    if (!state.replacementSeated) return 2;
    return 3;
  };

  const screwsDone = (): boolean => state.screws[0] >= 1 && state.screws[1] >= 1;

  const syncUi = (): void => {
    const stage = getStage();
    stepEls.forEach((el, idx) => {
      if (!el) return;
      el.classList.toggle('is-current', stage === idx + 1 && !state.poweredOn);
      el.classList.toggle('is-done', stage > idx + 1 || state.poweredOn);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = 'ESD Safety: Disconnect the LIVE 11.4V BATTERY PLUG before touching internal parts!';
    } else if (stage === 2) {
      if (!state.clipOpened) {
        bannerEl.textContent = `Stage 2: Open the ZIF/RETENTION CLIP on the right panel.`;
      } else if (!screwsDone()) {
        bannerEl.textContent = `Stage 2: Hold Left-Click (or Space) on BOTH micro-screws to remove them.`;
      } else if (!state.faultRemoved) {
        bannerEl.textContent = `Stage 2: Click the faulty ${faultLabel} to extract it.`;
      } else {
        bannerEl.textContent = `Stage 2: Click SEAT REPLACEMENT to install the new part.`;
      }
    } else if (!state.batReconnected) {
      bannerEl.textContent = 'Stage 3: Reconnect the 11.4V BATTERY PLUG inside the chassis.';
    } else if (!state.poweredOn) {
      bannerEl.textContent = 'Stage 3: Click POWER ON to run the laptop POST & display check.';
    } else {
      bannerEl.textContent = 'Laptop repaired! Display crisp & battery rails nominal.';
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.poweredOn);

    telemetryEl.innerHTML = `
      <span>Fault: <strong>${faultLabel}</strong></span>
      <span>Battery Rail: <strong>${state.batDisconnected && !state.batReconnected ? '0.0V SAFE' : '11.4V LIVE'}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;

    if (state.poweredOn) {
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else {
      completeBtn.disabled = true;
      summaryEl.innerHTML = '';
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    // Update screw unscrewing progress
    if (getStage() === 2 && state.clipOpened && !screwsDone()) {
      const holding = holdingPointer || holdingSpace;
      if (holding) {
        let targetIdx = activeScrewIdx;
        if (targetIdx === -1 && holdingSpace) {
          targetIdx = state.screws[0] < 1 ? 0 : 1;
        }
        if (targetIdx >= 0 && state.screws[targetIdx]! < 1) {
          const prev = state.screws[targetIdx]!;
          const rate = 0.95 / Math.max(0.85, diff.speedMult * 0.85);
          state.screws[targetIdx] = clamp(prev + dt * rate, 0, 1);
          if (state.screws[targetIdx]! >= 1 && prev < 1) {
            const p = LAP_SCREWS[targetIdx]!;
            sfx.lock();
            spawnParticles(particles, p.x, p.y, 10, ['#dfe6e9', '#74b9ff', '#ffeaa7']);
            spawnPopup(popups, p.x, p.y - 16, 'SCREW OUT!', '#7ee098');
            activeScrewIdx = -1;
            persist();
            syncUi();
          }
        }
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    ctx.save();
    if (shakeTime > 0) {
      const ox = (Math.random() - 0.5) * shakeMag * 2;
      const oy = (Math.random() - 0.5) * shakeMag * 2;
      ctx.translate(ox, oy);
    }

    drawBenchBg(ctx);

    // Header
    drawTag(ctx, 18, 12, 'LAPTOP TEARDOWN BENCH', '#253142', '#e8f1ff');
    drawTag(
      ctx,
      204,
      12,
      state.batDisconnected && !state.batReconnected ? 'ESD SAFE: 0.0V' : 'WARNING: 11.4V LIVE',
      state.batDisconnected && !state.batReconnected ? '#1e4a30' : '#632626',
      state.batDisconnected && !state.batReconnected ? '#7ef0a2' : '#ff9b9b',
    );
    drawTag(ctx, 454, 12, `FAULT: ${fault === 'edp_ribbon' ? 'eDP' : 'BATTERY'}`, '#362d47', '#f0d8ff');

    // Laptop Chassis
    ctx.fillStyle = '#252b36';
    ctx.fillRect(LAP_CHASSIS.x, LAP_CHASSIS.y, LAP_CHASSIS.w, LAP_CHASSIS.h);
    ctx.strokeStyle = '#536073';
    ctx.lineWidth = 2;
    ctx.strokeRect(LAP_CHASSIS.x + 0.5, LAP_CHASSIS.y + 0.5, LAP_CHASSIS.w - 1, LAP_CHASSIS.h - 1);

    // Motherboard PCB inside chassis
    ctx.fillStyle = '#1b3b34';
    ctx.fillRect(62, 62, 356, 150);
    ctx.strokeStyle = '#2d6859';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(62.5, 62.5, 355, 149);

    // Cooling fan decoration
    ctx.fillStyle = '#1a1e24';
    ctx.beginPath();
    ctx.arc(348, 118, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#485466';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#333c4a';
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3 + (state.poweredOn ? ts * 0.01 : 0);
      ctx.beginPath();
      ctx.arc(348 + Math.cos(a) * 18, 118 + Math.sin(a) * 18, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // eDP Ribbon component
    const edpFaulty = fault === 'edp_ribbon' && !state.replacementSeated;
    ctx.fillStyle = state.faultRemoved && fault === 'edp_ribbon' && !state.replacementSeated
      ? '#162824'
      : edpFaulty
        ? '#4a2e2e'
        : '#2b4754';
    ctx.fillRect(LAP_EDP_BOX.x, LAP_EDP_BOX.y, LAP_EDP_BOX.w, LAP_EDP_BOX.h);
    ctx.strokeStyle = edpFaulty ? '#ff7675' : '#63b8a6';
    ctx.lineWidth = 2;
    ctx.strokeRect(LAP_EDP_BOX.x + 0.5, LAP_EDP_BOX.y + 0.5, LAP_EDP_BOX.w - 1, LAP_EDP_BOX.h - 1);
    ctx.fillStyle = '#e8f4f8';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const edpText =
      fault === 'edp_ribbon' && state.faultRemoved && !state.replacementSeated
        ? '[ EMPTY eDP SLOT ]'
        : fault === 'edp_ribbon' && state.replacementSeated
          ? 'NEW eDP RIBBON ✓'
          : edpFaulty
            ? 'eDP RIBBON [FAULT]'
            : 'eDP RIBBON [OK]';
    ctx.fillText(edpText, LAP_EDP_BOX.x + LAP_EDP_BOX.w / 2, LAP_EDP_BOX.y + LAP_EDP_BOX.h / 2);

    // Battery pack component
    const batFaulty = fault === 'swollen_battery' && !state.replacementSeated;
    ctx.fillStyle =
      fault === 'swollen_battery' && state.faultRemoved && !state.replacementSeated
        ? '#181c24'
        : batFaulty
          ? '#523426'
          : '#252e3a';
    ctx.fillRect(LAP_BAT_PACK_BOX.x, LAP_BAT_PACK_BOX.y, LAP_BAT_PACK_BOX.w, LAP_BAT_PACK_BOX.h);
    ctx.strokeStyle = batFaulty ? '#ffa94d' : '#58677a';
    ctx.lineWidth = 2;
    ctx.strokeRect(LAP_BAT_PACK_BOX.x + 0.5, LAP_BAT_PACK_BOX.y + 0.5, LAP_BAT_PACK_BOX.w - 1, LAP_BAT_PACK_BOX.h - 1);
    ctx.fillStyle = '#f2ede0';
    const batText =
      fault === 'swollen_battery' && state.faultRemoved && !state.replacementSeated
        ? '[ EMPTY BAT BAY ]'
        : fault === 'swollen_battery' && state.replacementSeated
          ? 'NEW LI-ION 11.4V ✓'
          : batFaulty
            ? 'BATTERY [SWOLLEN!]'
            : 'LI-ION PACK 11.4V';
    ctx.fillText(batText, LAP_BAT_PACK_BOX.x + LAP_BAT_PACK_BOX.w / 2, LAP_BAT_PACK_BOX.y + LAP_BAT_PACK_BOX.h / 2);

    // Micro screws
    LAP_SCREWS.forEach((p, idx) => {
      const prog = state.screws[idx]!;
      const done = prog >= 1;
      ctx.fillStyle = done ? '#151920' : '#4a5568';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = done ? '#48c774' : '#cbd5e0';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (!done) {
        const angle = prog * Math.PI * 6;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-7, 0);
        ctx.lineTo(7, 0);
        ctx.moveTo(0, -7);
        ctx.lineTo(0, 7);
        ctx.stroke();
        ctx.restore();

        // progress arc
        if (prog > 0) {
          ctx.strokeStyle = '#5ce079';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 20, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#5ce079';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.fillText('OUT', p.x, p.y + 0.5);
      }
    });
    ctx.fillStyle = '#9aa8bd';
    ctx.font = '10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HOLD TO UNSCREW (x2)', 164, 196);

    // Battery plug button inside chassis
    const isPlugLive = !state.batDisconnected || state.batReconnected;
    drawCanvasButton(
      ctx,
      LAP_BAT_PLUG,
      isPlugLive ? 'BAT PLUG: LIVE 11.4V' : 'BAT PLUG: UNPLUGGED',
      {
        bg: isPlugLive ? '#662b2b' : '#244734',
        border: isPlugLive ? '#ff7675' : '#5ce079',
        fg: isPlugLive ? '#ffd6d6' : '#a8f7bf',
      },
    );
    drawLed(ctx, LAP_BAT_PLUG.x - 10, LAP_BAT_PLUG.y + LAP_BAT_PLUG.h / 2, isPlugLive ? 'red' : 'green', 4.5);

    // Right control column
    ctx.fillStyle = '#202632';
    ctx.fillRect(444, 54, 174, 242);
    ctx.strokeStyle = '#3f4b5e';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(444.5, 54.5, 173, 241);

    drawCanvasButton(
      ctx,
      LAP_CLIP_BTN,
      state.clipOpened ? 'ZIF CLIP: OPEN ✓' : 'OPEN ZIF CLIP',
      {
        disabled: !state.batDisconnected || state.clipOpened,
        active: state.clipOpened,
        bg: '#2c4c63',
      },
    );
    drawCanvasButton(
      ctx,
      LAP_SEAT_BTN,
      state.replacementSeated ? 'PART SEATED ✓' : 'SEAT REPLACEMENT',
      {
        disabled: !state.faultRemoved || state.replacementSeated,
        active: state.replacementSeated,
        bg: '#2a5a42',
      },
    );
    drawCanvasButton(
      ctx,
      LAP_POWER_BTN,
      state.poweredOn ? 'POST OK ✓' : 'POWER ON',
      {
        disabled: !state.replacementSeated || !state.batReconnected || state.poweredOn,
        active: state.poweredOn,
        bg: '#2e6141',
        border: '#6be893',
      },
    );

    ctx.fillStyle = '#a0aec0';
    ctx.font = '10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('1. Unplug Battery', 531, 192);
    ctx.fillText('2. Clip → Screws → Swap', 531, 206);
    ctx.fillText('3. Replug → Power On', 531, 280);

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (ev: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, ev);
    pointerPos = pt;
    holdingPointer = true;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId
    }
    statusTone = 'neutral';
    statusMsg = '';

    if (state.poweredOn) return;

    // Battery plug toggle
    if (pointInBox(pt, LAP_BAT_PLUG)) {
      if (!state.batDisconnected) {
        state.batDisconnected = true;
        sfx.lock();
        spawnParticles(particles, pt.x, pt.y, 12, ['#5ce079', '#a8f7bf']);
        spawnPopup(popups, pt.x, pt.y - 16, '0.0V ESD SAFE', '#7ee098');
        persist();
        syncUi();
      } else if (state.replacementSeated && !state.batReconnected) {
        state.batReconnected = true;
        sfx.lock();
        spawnParticles(particles, pt.x, pt.y, 12, ['#ffeaa7', '#5ce079']);
        spawnPopup(popups, pt.x, pt.y - 16, '11.4V LINKED', '#ffeaa7');
        persist();
        syncUi();
      } else if (!state.replacementSeated) {
        statusMsg = 'Keep the battery unplugged until the replacement part is seated!';
        statusTone = 'warn';
        sfx.miss();
        syncUi();
      }
      return;
    }

    // Check ESD trap before Stage 2 (ignore visually disabled side-panel button)
    if (!state.batDisconnected) {
      if (
        pointInBox(pt, faultBox) ||
        LAP_SCREWS.some((s) => distance(pt, s) <= 22)
      ) {
        addMistake('ZAP! You touched live circuitry before unplugging the 11.4V battery!', pt);
      }
      return;
    }

    // ZIF clip button
    if (pointInBox(pt, LAP_CLIP_BTN) && !state.clipOpened) {
      state.clipOpened = true;
      sfx.hit(1);
      spawnPopup(popups, pt.x, pt.y - 14, 'CLIP OPEN', '#74b9ff');
      persist();
      syncUi();
      return;
    }

    // Screws hold check
    for (let i = 0; i < LAP_SCREWS.length; i += 1) {
      if (distance(pt, LAP_SCREWS[i]!) <= 24 && state.screws[i]! < 1) {
        if (!state.clipOpened) {
          addMistake('Open the ZIF/RETENTION CLIP before unscrewing!', pt);
          return;
        }
        activeScrewIdx = i;
        return;
      }
    }

    // Faulty part extraction
    if (pointInBox(pt, faultBox) && !state.faultRemoved) {
      if (!state.clipOpened || !screwsDone()) {
        addMistake('Open the ZIF clip and remove BOTH micro-screws first!', pt);
        return;
      }
      state.faultRemoved = true;
      sfx.tear();
      spawnParticles(particles, pt.x, pt.y, 16, ['#ff9f43', '#dfe6e9', '#ff6b6b']);
      spawnPopup(popups, pt.x, pt.y - 16, 'EXTRACTED!', '#ffd166');
      persist();
      syncUi();
      return;
    }

    // Seat replacement
    if (pointInBox(pt, LAP_SEAT_BTN) && state.faultRemoved && !state.replacementSeated) {
      state.replacementSeated = true;
      sfx.lock();
      spawnParticles(particles, faultBox.x + faultBox.w / 2, faultBox.y + faultBox.h / 2, 16, ['#5ce079', '#ffffff']);
      spawnPopup(popups, faultBox.x + faultBox.w / 2, faultBox.y, 'NEW PART SEATED', '#7ee098');
      persist();
      syncUi();
      return;
    }

    // Power on
    if (pointInBox(pt, LAP_POWER_BTN) && state.replacementSeated && state.batReconnected) {
      state.poweredOn = true;
      statusTone = 'ok';
      sfx.lock();
      spawnParticles(particles, 240, 140, 26, ['#5ce079', '#74b9ff', '#ffeaa7']);
      spawnPopup(popups, 240, 120, 'POST DISPLAY OK!', '#7ee098');
      persist();
      syncUi();
    }
  };

  const onPointerMove = (ev: PointerEvent): void => {
    pointerPos = getCanvasPoint(canvas, ev);
    if (
      activeScrewIdx >= 0 &&
      distance(pointerPos, LAP_SCREWS[activeScrewIdx]!) > 28
    ) {
      activeScrewIdx = -1;
    }
    if (holdingPointer && activeScrewIdx === -1 && state.clipOpened && !screwsDone()) {
      for (let i = 0; i < LAP_SCREWS.length; i += 1) {
        if (distance(pointerPos, LAP_SCREWS[i]!) <= 24 && state.screws[i]! < 1) {
          activeScrewIdx = i;
        }
      }
    }
  };

  const onPointerUp = (ev?: PointerEvent): void => {
    holdingPointer = false;
    activeScrewIdx = -1;
    if (ev && canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
  };

  const onWindowBlur = (): void => {
    holdingPointer = false;
    holdingSpace = false;
    activeScrewIdx = -1;
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.code === 'Space' && !state.poweredOn) {
      ev.preventDefault();
      holdingSpace = true;
    }
  };

  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.code === 'Space') {
      holdingSpace = false;
    }
  };

  const onCompleteClick = (): void => {
    if (state.poweredOn) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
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
    canvas.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};

// =============================================================================
// 2. CPU REPLACEMENT & PIN-1 ALIGNMENT (cpu_replace)
// =============================================================================

type SocketId = 'am5' | 'lga1700';

interface CpuSpare {
  id: string;
  name: string;
  socket: SocketId;
  tdp: string;
  spec: string;
}

interface CpuState {
  leverLifted: boolean;
  deadRemoved: boolean;
  pickedId: string | null;
  rotation: number; // 0..3 (90 deg steps)
  seated: boolean;
  armLocked: boolean;
  postPassed: boolean;
  mistakes: number;
}

const CPU_SOCKET_BOX: Box = { x: 108, y: 92, w: 148, h: 148 };
const CPU_LEVER_BTN: Box = { x: 274, y: 106, w: 112, h: 42 };
const CPU_ROTATE_BTN: Box = { x: 274, y: 162, w: 112, h: 36 };
const CPU_SEAT_BTN: Box = { x: 274, y: 208, w: 112, h: 38 };
const CPU_POST_BTN: Box = { x: 210, y: 256, w: 220, h: 44 };
const CPU_TIMING_BAR: Box = { x: 112, y: 256, w: 416, h: 34 };
const CPU_SPARE_BOXES: readonly Box[] = [
  { x: 424, y: 74, w: 192, h: 60 },
  { x: 424, y: 148, w: 192, h: 60 },
  { x: 424, y: 222, w: 192, h: 60 },
];

function drawPin1Triangle(ctx: CanvasRenderingContext2D, box: Box, corner: number, color: string): void {
  const s = 18;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (corner === 0) {
    ctx.moveTo(box.x + 4, box.y + 4);
    ctx.lineTo(box.x + 4 + s, box.y + 4);
    ctx.lineTo(box.x + 4, box.y + 4 + s);
  } else if (corner === 1) {
    ctx.moveTo(box.x + box.w - 4, box.y + 4);
    ctx.lineTo(box.x + box.w - 4 - s, box.y + 4);
    ctx.lineTo(box.x + box.w - 4, box.y + 4 + s);
  } else if (corner === 2) {
    ctx.moveTo(box.x + box.w - 4, box.y + box.h - 4);
    ctx.lineTo(box.x + box.w - 4 - s, box.y + box.h - 4);
    ctx.lineTo(box.x + box.w - 4, box.y + box.h - 4 - s);
  } else {
    ctx.moveTo(box.x + 4, box.y + box.h - 4);
    ctx.lineTo(box.x + 4 + s, box.y + box.h - 4);
    ctx.lineTo(box.x + 4, box.y + box.h - 4 - s);
  }
  ctx.closePath();
  ctx.fill();
}

export const renderCpuReplacePuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_cpu`);
  const diff = getDayDifficulty(day, hasToolkit);
  const targetSocket: SocketId = rng() < 0.5 ? 'am5' : 'lga1700';
  const targetCorner = Math.floor(rng() * 4);
  const targetSocketLabel = targetSocket === 'am5' ? 'SOCKET AM5 · 65W' : 'SOCKET LGA1700 · 65W';
  const wrongSocket: SocketId = targetSocket === 'am5' ? 'lga1700' : 'am5';
  const spares = seededShuffle<CpuSpare>(
    [
      {
        id: 'cpu_match',
        name: targetSocket === 'am5' ? 'Ryzen 5 7600' : 'Core i5-14400',
        socket: targetSocket,
        tdp: '65W',
        spec: targetSocket === 'am5' ? 'AM5 · 65W · 6-Core' : 'LGA1700 · 65W · 10-Core',
      },
      {
        id: 'cpu_wrong_sock',
        name: wrongSocket === 'am5' ? 'Ryzen 7 7700' : 'Core i5-13500',
        socket: wrongSocket,
        tdp: '65W',
        spec: wrongSocket === 'am5' ? 'AM5 · 65W · 8-Core' : 'LGA1700 · 65W · 14-Core',
      },
      {
        id: 'cpu_wrong_tdp',
        name: targetSocket === 'am5' ? 'Ryzen 9 7950X' : 'Core i9-14900K',
        socket: targetSocket,
        tdp: '170W',
        spec: targetSocket === 'am5' ? 'AM5 · 170W (Over-TDP)' : 'LGA1700 · 253W (Over-TDP)',
      },
    ],
    rng,
  );

  const summary: TicketFixSummary = {
    rootCause: `Failed CPU in ${targetSocketLabel} causing POST failure`,
    actionTaken: 'Lifted ZIF lever, matched socket/TDP, aligned Pin-1 triangle & locked arm',
    verification: 'ZIF retention locked & POST CPU stress check passed',
  };

  const state: CpuState = {
    leverLifted: Boolean(savedState.leverLifted),
    deadRemoved: Boolean(savedState.deadRemoved),
    pickedId: typeof savedState.pickedId === 'string' ? savedState.pickedId : null,
    rotation: typeof savedState.rotation === 'number' ? savedState.rotation : (targetCorner + 2) % 4,
    seated: Boolean(savedState.seated),
    armLocked: Boolean(savedState.armLocked),
    postPassed: Boolean(savedState.postPassed),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  const persist = (): void => {
    saveState({ ...state });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-cpu-step="1">1. Open ZIF &amp; Eject</li>
      <li class="puzzle-step" data-cpu-step="2">2. Match &amp; Align Pin-1</li>
      <li class="puzzle-step" data-cpu-step="3">3. Lock Arm &amp; POST</li>
    </ul>
    <div class="puzzle-banner" data-cpu-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-cpu-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-cpu-telemetry></div>
    <div data-cpu-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-cpu-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-cpu-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-cpu-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-cpu-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-cpu-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-cpu-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-cpu-step="1"]'),
    container.querySelector<HTMLElement>('[data-cpu-step="2"]'),
    container.querySelector<HTMLElement>('[data-cpu-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let cursorT = 0;
  let cursorDir = 1;
  const zoneWidth = clamp(0.24 * diff.zoneMult, 0.14, 0.34);
  const zoneStart = 0.5 - zoneWidth / 2;
  let shakeTime = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const getStage = (): 1 | 2 | 3 => {
    if (!state.deadRemoved) return 1;
    if (!state.seated) return 2;
    return 3;
  };

  const addMistake = (msg: string, pt?: Point): void => {
    state.mistakes += 1;
    statusMsg = msg;
    statusTone = 'warn';
    shakeTime = 0.22;
    sfx.miss();
    if (pt) {
      spawnParticles(particles, pt.x, pt.y, 12, ['#ff6b6b', '#ffeaa7']);
      spawnPopup(popups, pt.x, pt.y - 14, 'MISTAKE!', '#ff7675');
    }
    persist();
    syncUi();
  };

  const syncUi = (): void => {
    const stage = getStage();
    stepEls.forEach((el, idx) => {
      if (!el) return;
      el.classList.toggle('is-current', stage === idx + 1 && !state.postPassed);
      el.classList.toggle('is-done', stage > idx + 1 || state.postPassed);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = !state.leverLifted
        ? 'Stage 1: Lift the ZIF LEVER before removing the dead CPU!'
        : 'Stage 1: Click the DEAD CPU inside the socket to eject it.';
    } else if (stage === 2) {
      bannerEl.textContent = !state.pickedId
        ? `Stage 2: Pick the matching spare for ${targetSocketLabel} on the right.`
        : 'Stage 2: Press ROTATE 90° (or R) to align the GOLD Pin-1 triangles, then click SEAT.';
    } else if (!state.armLocked) {
      bannerEl.textContent = 'Stage 3: Press SPACE or CLICK the timing bar inside the green zone to lock the ZIF arm!';
    } else if (!state.postPassed) {
      bannerEl.textContent = 'Stage 3: Click RUN POST to verify the new processor boots cleanly.';
    } else {
      bannerEl.textContent = 'CPU replacement complete! Temperatures & POST check OK.';
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.postPassed);

    const aligned = state.rotation === targetCorner;
    telemetryEl.innerHTML = `
      <span>Target: <strong>${targetSocketLabel}</strong></span>
      <span>Pin-1 Align: <strong>${aligned ? 'MATCHED ✓' : 'ROTATE'}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;

    if (state.postPassed) {
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else {
      completeBtn.disabled = true;
      summaryEl.innerHTML = '';
    }
  };

  const tryLockArm = (): void => {
    if (getStage() !== 3 || state.armLocked) return;
    if (isTimingHit(cursorT, zoneStart, zoneWidth, CPU_TIMING_BAR.w)) {
      state.armLocked = true;
      sfx.lock();
      spawnParticles(particles, CPU_TIMING_BAR.x + cursorT * CPU_TIMING_BAR.w, CPU_TIMING_BAR.y, 18, [
        '#5ce079',
        '#ffeaa7',
      ]);
      spawnPopup(popups, 320, CPU_TIMING_BAR.y - 14, 'ZIF LOCKED!', '#7ee098');
      persist();
      syncUi();
    } else {
      addMistake('Missed torque zone! Lock the ZIF arm inside the green band.', {
        x: CPU_TIMING_BAR.x + cursorT * CPU_TIMING_BAR.w,
        y: CPU_TIMING_BAR.y,
      });
    }
  };

  const rotateChip = (): void => {
    if (getStage() !== 2 || !state.pickedId) return;
    state.rotation = (state.rotation + 1) % 4;
    sfx.hit(1);
    persist();
    syncUi();
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (getStage() === 3 && !state.armLocked) {
      cursorT += cursorDir * dt * (1.1 * diff.speedMult);
      if (cursorT >= 1) {
        cursorT = 1;
        cursorDir = -1;
      } else if (cursorT <= 0) {
        cursorT = 0;
        cursorDir = 1;
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    ctx.save();
    if (shakeTime > 0) {
      ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    }

    drawBenchBg(ctx);
    drawTag(ctx, 18, 12, targetSocketLabel, '#203b4a', '#a8e8ff');
    drawTag(ctx, 424, 12, 'CPU SPARE TRAY (MATCH SPEC)', '#322b45', '#e4d8ff');

    // Motherboard area
    ctx.fillStyle = '#18362f';
    ctx.fillRect(46, 56, 356, 192);
    ctx.strokeStyle = '#2f6a5c';
    ctx.lineWidth = 2;
    ctx.strokeRect(46.5, 56.5, 355, 191);

    // Socket grid
    ctx.fillStyle = '#21262e';
    ctx.fillRect(CPU_SOCKET_BOX.x, CPU_SOCKET_BOX.y, CPU_SOCKET_BOX.w, CPU_SOCKET_BOX.h);
    ctx.strokeStyle = state.leverLifted ? '#ffeaa7' : '#8b9ab0';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(
      CPU_SOCKET_BOX.x + 0.5,
      CPU_SOCKET_BOX.y + 0.5,
      CPU_SOCKET_BOX.w - 1,
      CPU_SOCKET_BOX.h - 1,
    );

    // Pin array dots
    ctx.fillStyle = '#5f6b7a';
    for (let gx = 0; gx < 8; gx += 1) {
      for (let gy = 0; gy < 8; gy += 1) {
        ctx.fillRect(CPU_SOCKET_BOX.x + 22 + gx * 14, CPU_SOCKET_BOX.y + 22 + gy * 14, 3, 3);
      }
    }
    // Golden socket Pin-1 corner
    drawPin1Triangle(ctx, CPU_SOCKET_BOX, targetCorner, '#f5c542');

    // CPU inside socket
    if (!state.deadRemoved) {
      const inner: Box = {
        x: CPU_SOCKET_BOX.x + 14,
        y: CPU_SOCKET_BOX.y + 14,
        w: CPU_SOCKET_BOX.w - 28,
        h: CPU_SOCKET_BOX.h - 28,
      };
      ctx.fillStyle = '#523434';
      ctx.fillRect(inner.x, inner.y, inner.w, inner.h);
      ctx.strokeStyle = '#ff7675';
      ctx.lineWidth = 2;
      ctx.strokeRect(inner.x + 0.5, inner.y + 0.5, inner.w - 1, inner.h - 1);
      ctx.fillStyle = '#ffd6d6';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('DEAD CPU', inner.x + inner.w / 2, inner.y + inner.h / 2 - 8);
      ctx.font = '10px Consolas, monospace';
      ctx.fillText(state.leverLifted ? '[CLICK TO EJECT]' : '[ZIF LOCKED]', inner.x + inner.w / 2, inner.y + inner.h / 2 + 12);
    } else if (state.pickedId || state.seated) {
      const inner: Box = {
        x: CPU_SOCKET_BOX.x + 14,
        y: CPU_SOCKET_BOX.y + 14,
        w: CPU_SOCKET_BOX.w - 28,
        h: CPU_SOCKET_BOX.h - 28,
      };
      const aligned = state.rotation === targetCorner;
      ctx.fillStyle = state.seated ? '#274d3d' : '#2f455c';
      ctx.fillRect(inner.x, inner.y, inner.w, inner.h);
      ctx.strokeStyle = state.seated ? '#5ce079' : aligned ? '#f5c542' : '#74b9ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(inner.x + 0.5, inner.y + 0.5, inner.w - 1, inner.h - 1);
      drawPin1Triangle(ctx, inner, state.rotation, '#f5c542');
      ctx.fillStyle = '#eef4ff';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(state.seated ? 'SEATED ✓' : 'NEW CPU', inner.x + inner.w / 2, inner.y + inner.h / 2 - 6);
      ctx.font = '10px Consolas, monospace';
      ctx.fillStyle = aligned ? '#ffeaa7' : '#a0aec0';
      ctx.fillText(
        state.seated ? targetSocket.toUpperCase() : aligned ? 'PIN-1 ALIGNED' : 'ROTATE [R]',
        inner.x + inner.w / 2,
        inner.y + inner.h / 2 + 12,
      );
    }

    // Lever & action buttons
    drawCanvasButton(
      ctx,
      CPU_LEVER_BTN,
      state.armLocked ? 'ZIF LOCKED ✓' : state.leverLifted ? 'LEVER: OPEN' : 'LIFT LEVER',
      {
        disabled: state.leverLifted,
        bg: state.leverLifted ? '#2d5a42' : '#5e4322',
        border: state.leverLifted ? '#5ce079' : '#f5c542',
      },
    );
    drawCanvasButton(ctx, CPU_ROTATE_BTN, 'ROTATE 90° [R]', {
      disabled: getStage() !== 2 || !state.pickedId,
    });
    drawCanvasButton(ctx, CPU_SEAT_BTN, 'SEAT IN SOCKET', {
      disabled: getStage() !== 2 || !state.pickedId,
      bg: '#2a5a42',
      border: '#5ce079',
    });

    // Spare cards
    spares.forEach((sp, i) => {
      const box = CPU_SPARE_BOXES[i]!;
      const selected = state.pickedId === sp.id;
      ctx.fillStyle = selected ? '#234a3a' : '#242b38';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = selected ? '#5ce079' : '#4a566b';
      ctx.lineWidth = selected ? 2 : 1.5;
      ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
      ctx.fillStyle = '#eef4ff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(sp.name, box.x + 12, box.y + 20);
      ctx.fillStyle = '#b0bfd4';
      ctx.font = '10px Consolas, monospace';
      ctx.fillText(sp.spec, box.x + 12, box.y + 40);
    });

    // Stage 3 timing bar or POST button
    if (getStage() === 3 && !state.armLocked) {
      ctx.fillStyle = '#1d222c';
      ctx.fillRect(CPU_TIMING_BAR.x, CPU_TIMING_BAR.y, CPU_TIMING_BAR.w, CPU_TIMING_BAR.h);
      ctx.strokeStyle = '#55647a';
      ctx.lineWidth = 2;
      ctx.strokeRect(CPU_TIMING_BAR.x + 0.5, CPU_TIMING_BAR.y + 0.5, CPU_TIMING_BAR.w - 1, CPU_TIMING_BAR.h - 1);
      ctx.fillStyle = 'rgba(92, 224, 121, 0.35)';
      ctx.fillRect(
        CPU_TIMING_BAR.x + zoneStart * CPU_TIMING_BAR.w,
        CPU_TIMING_BAR.y + 2,
        zoneWidth * CPU_TIMING_BAR.w,
        CPU_TIMING_BAR.h - 4,
      );
      const cx = CPU_TIMING_BAR.x + cursorT * CPU_TIMING_BAR.w;
      ctx.fillStyle = '#ffeaa7';
      ctx.fillRect(cx - 4, CPU_TIMING_BAR.y - 3, 8, CPU_TIMING_BAR.h + 6);
      ctx.fillStyle = '#dce6f5';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK / SPACE TO LOCK ZIF ARM', 320, CPU_TIMING_BAR.y - 12);
    } else if (state.armLocked) {
      drawCanvasButton(
        ctx,
        CPU_POST_BTN,
        state.postPassed ? 'POST OK — CPU VERIFIED ✓' : 'RUN POST CHECK',
        {
          disabled: state.postPassed,
          active: state.postPassed,
          bg: '#2b5e3f',
          border: '#6be893',
        },
      );
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (ev: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, ev);
    statusMsg = '';
    statusTone = 'neutral';
    if (state.postPassed) return;

    if (getStage() === 1) {
      if (pointInBox(pt, CPU_LEVER_BTN) && !state.leverLifted) {
        state.leverLifted = true;
        sfx.hit(1);
        spawnPopup(popups, pt.x, pt.y - 14, 'ZIF OPEN', '#ffeaa7');
        persist();
        syncUi();
        return;
      }
      if (pointInBox(pt, CPU_SOCKET_BOX)) {
        if (!state.leverLifted) {
          addMistake('Lift the ZIF LEVER first before pulling the CPU!', pt);
          return;
        }
        state.deadRemoved = true;
        sfx.tear();
        spawnParticles(particles, pt.x, pt.y, 14, ['#ff7675', '#dfe6e9']);
        spawnPopup(popups, pt.x, pt.y - 14, 'DEAD CPU OUT', '#ffd166');
        persist();
        syncUi();
      }
      return;
    }

    if (getStage() === 2) {
      if (state.pickedId !== 'cpu_match') {
        for (let i = 0; i < spares.length; i += 1) {
          if (pointInBox(pt, CPU_SPARE_BOXES[i]!)) {
            const sp = spares[i]!;
            if (sp.socket !== targetSocket || sp.tdp !== '65W') {
              addMistake(
                sp.socket !== targetSocket
                  ? `Socket mismatch! Motherboard needs ${targetSocket.toUpperCase()}, not ${sp.socket.toUpperCase()}.`
                  : `TDP too high (${sp.tdp})! Motherboard VRM is rated for 65W.`,
                pt,
              );
              return;
            }
            state.pickedId = sp.id;
            sfx.hit(1);
            spawnPopup(popups, pt.x, pt.y - 14, 'SPEC MATCH!', '#7ee098');
            persist();
            syncUi();
            return;
          }
        }
      }
      if (pointInBox(pt, CPU_ROTATE_BTN)) {
        rotateChip();
        return;
      }
      if (pointInBox(pt, CPU_SEAT_BTN) && state.pickedId) {
        if (state.rotation !== targetCorner) {
          addMistake('Pin-1 triangle misaligned! Press ROTATE 90° (or R) to match the gold corners.', pt);
          return;
        }
        state.seated = true;
        sfx.lock();
        spawnParticles(particles, 182, 166, 18, ['#f5c542', '#5ce079']);
        spawnPopup(popups, 182, 130, 'CPU SEATED ✓', '#7ee098');
        persist();
        syncUi();
      }
      return;
    }

    if (getStage() === 3) {
      if (!state.armLocked) {
        if (pointInBox(pt, CPU_TIMING_BAR)) {
          tryLockArm();
        }
      } else if (pointInBox(pt, CPU_POST_BTN)) {
        state.postPassed = true;
        statusTone = 'ok';
        sfx.lock();
        spawnParticles(particles, 320, 200, 26, ['#5ce079', '#74b9ff', '#ffeaa7']);
        spawnPopup(popups, 320, 180, 'POST PASSED!', '#7ee098');
        persist();
        syncUi();
      }
    }
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.code === 'KeyR') {
      rotateChip();
    } else if (ev.code === 'Space' && getStage() === 3 && !state.armLocked) {
      ev.preventDefault();
      tryLockArm();
    }
  };

  const onCompleteClick = (): void => {
    if (state.postPassed) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
