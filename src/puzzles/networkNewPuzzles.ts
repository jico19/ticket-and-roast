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

function drawNetBg(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#131b24';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = 'rgba(80, 190, 210, 0.045)';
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

function drawBtn(
  ctx: CanvasRenderingContext2D,
  box: Box,
  label: string,
  opts?: { bg?: string; fg?: string; border?: string; disabled?: boolean; active?: boolean },
): void {
  const disabled = opts?.disabled ?? false;
  ctx.save();
  ctx.fillStyle = disabled ? '#202833' : opts?.bg ?? '#24465e';
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeStyle = disabled ? '#354354' : opts?.border ?? (opts?.active ? '#6be893' : '#56a6c7');
  ctx.lineWidth = opts?.active ? 2 : 1.5;
  ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  ctx.fillStyle = disabled ? '#627285' : opts?.fg ?? '#eef7ff';
  ctx.font = 'bold 11px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 0.5);
  ctx.restore();
}

// =============================================================================
// 1. CCTV CAMERA INSTALL & NVR PAIRING (cctv_install)
// =============================================================================

interface CctvState {
  bolts: [number, number];
  cableDone: boolean;
  presetsLocked: number; // 0, 1, 2
  nvrPaired: boolean;
  mistakes: number;
}

const CCTV_BOLTS: readonly Point[] = [
  { x: 112, y: 158 },
  { x: 244, y: 158 },
];
const CCTV_CABLE_BOXES: readonly Box[] = [
  { x: 344, y: 90, w: 252, h: 48 },
  { x: 344, y: 152, w: 252, h: 48 },
  { x: 344, y: 214, w: 252, h: 48 },
];

// Viewfinder
const CAM_VIEW: Box = { x: 42, y: 60, w: 320, h: 216 };
const PAN_LEFT: Box = { x: 386, y: 114, w: 60, h: 36 };
const PAN_RIGHT: Box = { x: 514, y: 114, w: 60, h: 36 };
const PAN_UP: Box = { x: 450, y: 74, w: 60, h: 36 };
const PAN_DOWN: Box = { x: 450, y: 154, w: 60, h: 36 };
const FOCUS_MINUS: Box = { x: 386, y: 202, w: 88, h: 32 };
const FOCUS_PLUS: Box = { x: 486, y: 202, w: 88, h: 32 };
const LOCK_GIMBAL_BTN: Box = { x: 386, y: 244, w: 188, h: 36 };

const NVR_BOXES: readonly Box[] = [
  { x: 88, y: 96, w: 464, h: 42 },
  { x: 88, y: 148, w: 464, h: 42 },
  { x: 88, y: 200, w: 464, h: 42 },
  { x: 88, y: 252, w: 464, h: 42 },
];

export const renderCctvInstallPuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_cctv`);
  const diff = getDayDifficulty(day, hasToolkit);

  const cables = seededShuffle(
    [
      { label: 'PoE Cat6 (48V Data+Power)', ok: true, reason: '' },
      { label: 'HDMI Video Cable (No Power)', ok: false, reason: 'HDMI carries no 48V PoE power or IP telemetry!' },
      { label: 'USB-A 5V Patch Cord', ok: false, reason: 'USB-A 5V cannot power or network a ceiling dome cam!' },
    ],
    rng,
  );

  const freeCh = rng() < 0.5 ? 'CH-04' : 'CH-07';
  const nvrChannels = seededShuffle(
    [
      { label: `${freeCh} · FREE · RTSP :554 (PoE OK)`, ok: true, reason: '' },
      { label: 'CH-01 · OCCUPIED · LOBBY_CAM', ok: false, reason: 'Channel already bound to Lobby Camera!' },
      { label: 'CH-02 · OCCUPIED · GARAGE_CAM', ok: false, reason: 'Channel already bound to Garage Camera!' },
      { label: `${freeCh === 'CH-04' ? 'CH-05' : 'CH-08'} · LEGACY HTTP :80`, ok: false, reason: 'Wrong protocol! Office NVR requires RTSP :554.' },
    ],
    rng,
  );

  const targets = [
    {
      name: 'EXIT DOOR',
      x: 0.22 + rng() * 0.16,
      y: 0.28 + rng() * 0.36,
      focus: 0.25 + rng() * 0.2,
    },
    {
      name: 'SERVER RACK',
      x: 0.62 + rng() * 0.18,
      y: 0.28 + rng() * 0.36,
      focus: 0.68 + rng() * 0.18,
    },
  ];

  const summary: TicketFixSummary = {
    rootCause: 'New security CCTV dome camera offline / unmounted',
    actionTaken: `Mounted ceiling bolts, ran PoE Cat6, aligned EXIT & RACK, paired ${freeCh}`,
    verification: `Live RTSP :554 stream locked on ${freeCh} with sharp focus`,
  };

  const rawBolts = Array.isArray(savedState.bolts) ? savedState.bolts : [0, 0];
  const state: CctvState = {
    bolts: [Number(rawBolts[0]) || 0, Number(rawBolts[1]) || 0],
    cableDone: Boolean(savedState.cableDone),
    presetsLocked: typeof savedState.presetsLocked === 'number' ? savedState.presetsLocked : 0,
    nvrPaired: Boolean(savedState.nvrPaired),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  const persist = (): void => {
    saveState({ ...state, bolts: [...state.bolts] });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-cv-step="1">1. Mount &amp; PoE Wire</li>
      <li class="puzzle-step" data-cv-step="2">2. Aim &amp; Focus Cam</li>
      <li class="puzzle-step" data-cv-step="3">3. Pair NVR Channel</li>
    </ul>
    <div class="puzzle-banner" data-cv-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-cv-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-cv-telemetry></div>
    <div data-cv-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-cv-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-cv-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-cv-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-cv-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-cv-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-cv-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-cv-step="1"]'),
    container.querySelector<HTMLElement>('[data-cv-step="2"]'),
    container.querySelector<HTMLElement>('[data-cv-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let holdingPointer = false;
  let holdingSpace = false;
  let activeBolt = -1;
  let camX = 0.5;
  let camY = 0.5;
  let camFocus = 0.5;
  const keys = new Set<string>();
  let shakeTime = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let lastCctvTelemetryHtml = '';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const boltsDone = (): boolean => state.bolts[0] >= 1 && state.bolts[1] >= 1;
  const getStage = (): 1 | 2 | 3 => {
    if (!state.cableDone) return 1;
    if (state.presetsLocked < 2) return 2;
    return 3;
  };

  const getSharpnessPct = (): number => {
    const tgt = targets[Math.min(1, state.presetsLocked)]!;
    const err = Math.abs(camFocus - tgt.focus);
    return clamp(Math.round((1 - err / 0.55) * 100), 10, 100);
  };

  const addMistake = (msg: string, pt?: Point): void => {
    state.mistakes += 1;
    statusMsg = msg;
    statusTone = 'warn';
    shakeTime = 0.22;
    sfx.miss();
    if (pt) {
      spawnParticles(particles, pt.x, pt.y, 12, ['#ff6b6b', '#ffeaa7']);
      spawnPopup(popups, pt.x, pt.y - 12, 'MISTAKE!', '#ff7675');
    }
    persist();
    syncUi();
  };

  const syncUi = (): void => {
    const stage = getStage();
    stepEls.forEach((el, idx) => {
      if (!el) return;
      el.classList.toggle('is-current', stage === idx + 1 && !state.nvrPaired);
      el.classList.toggle('is-done', stage > idx + 1 || state.nvrPaired);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = !boltsDone()
        ? 'Stage 1: HOLD Left-Click (or Space) on BOTH ceiling bracket anchor bolts.'
        : 'Stage 1: Choose the right power+data cable to feed the ceiling dome camera.';
    } else if (stage === 2) {
      const tgt = targets[state.presetsLocked]!;
      bannerEl.textContent = `Stage 2 (${state.presetsLocked + 1}/2): Pan/Tilt crosshair onto ${tgt.name}, sharpen Focus >= 92%, click LOCK GIMBAL.`;
    } else if (!state.nvrPaired) {
      bannerEl.textContent = `Stage 3: Pair the camera to the FREE RTSP :554 channel (${freeCh}) on the NVR.`;
    } else {
      bannerEl.textContent = `CCTV live on ${freeCh}! Recording crisp 1080p stream.`;
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.nvrPaired);

    lastCctvTelemetryHtml = `
      <span>Zone: <strong>${stage === 2 ? targets[state.presetsLocked]!.name : `${state.presetsLocked}/2 LOCKED`}</strong></span>
      <span>Focus: <strong>${stage === 2 ? `${getSharpnessPct()}%` : 'OK'}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;
    telemetryEl.innerHTML = lastCctvTelemetryHtml;

    if (state.nvrPaired) {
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

    // Stage 1 bolts hold
    if (getStage() === 1 && !boltsDone() && (holdingPointer || holdingSpace)) {
      let idx = activeBolt;
      if (idx === -1 && holdingSpace) idx = state.bolts[0] < 1 ? 0 : 1;
      if (idx >= 0 && state.bolts[idx]! < 1) {
        const prev = state.bolts[idx]!;
        state.bolts[idx] = clamp(prev + dt * (0.95 / Math.max(0.85, diff.speedMult * 0.85)), 0, 1);
        if (state.bolts[idx]! >= 1 && prev < 1) {
          const p = CCTV_BOLTS[idx]!;
          sfx.lock();
          spawnParticles(particles, p.x, p.y, 12, ['#5ce079', '#dfe6e9']);
          spawnPopup(popups, p.x, p.y - 16, 'TORQUED!', '#7ee098');
          activeBolt = -1;
          persist();
          syncUi();
        }
      }
    }

    // Stage 2 keyboard pan/tilt/focus
    if (getStage() === 2) {
      if (keys.has('KeyA') || keys.has('ArrowLeft')) camX = clamp(camX - dt * 0.55, 0.08, 0.92);
      if (keys.has('KeyD') || keys.has('ArrowRight')) camX = clamp(camX + dt * 0.55, 0.08, 0.92);
      if (keys.has('KeyW') || keys.has('ArrowUp')) camY = clamp(camY - dt * 0.55, 0.08, 0.92);
      if (keys.has('KeyS') || keys.has('ArrowDown')) camY = clamp(camY + dt * 0.55, 0.08, 0.92);
      if (keys.has('KeyQ')) camFocus = clamp(camFocus - dt * 0.45, 0.05, 0.95);
      if (keys.has('KeyE')) camFocus = clamp(camFocus + dt * 0.45, 0.05, 0.95);
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    ctx.save();
    if (shakeTime > 0) {
      ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    }

    drawNetBg(ctx);
    drawTag(ctx, 18, 12, 'CCTV INSTALL · DOME CAM 1080P', '#1e3c4c', '#a8f0ff');
    drawTag(ctx, 434, 12, `TARGET NVR: ${freeCh} :554`, '#2b314d', '#d8d8ff');

    if (getStage() === 1) {
      // Bracket panel
      ctx.fillStyle = '#1f2836';
      ctx.fillRect(36, 68, 284, 214);
      ctx.strokeStyle = '#48607a';
      ctx.lineWidth = 2;
      ctx.strokeRect(36.5, 68.5, 283, 213);
      ctx.fillStyle = '#d6e6f5';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CEILING MOUNT BRACKET', 178, 98);
      ctx.fillStyle = '#91a6bd';
      ctx.font = '10px Consolas, monospace';
      ctx.fillText('HOLD LEFT-CLICK / SPACE ON BOLTS', 178, 224);

      CCTV_BOLTS.forEach((p, idx) => {
        const prog = state.bolts[idx]!;
        const done = prog >= 1;
        ctx.fillStyle = done ? '#1c4230' : '#3a4659';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = done ? '#5ce079' : '#cbd5e0';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = done ? '#7ee098' : '#ffffff';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(done ? 'OK' : `${Math.round(prog * 100)}%`, p.x, p.y);
        if (prog > 0 && !done) {
          ctx.strokeStyle = '#5ce079';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 28, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
          ctx.stroke();
        }
      });

      // Right cable choices
      ctx.fillStyle = '#d6e6f5';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SELECT POWER + DATA CABLE', 470, 72);
      cables.forEach((c, i) => {
        drawBtn(ctx, CCTV_CABLE_BOXES[i]!, c.label, {
          disabled: !boltsDone(),
          bg: '#233b52',
        });
      });
    } else if (getStage() === 2) {
      // Viewfinder
      ctx.fillStyle = '#0d151d';
      ctx.fillRect(CAM_VIEW.x, CAM_VIEW.y, CAM_VIEW.w, CAM_VIEW.h);
      ctx.strokeStyle = '#4fb3cc';
      ctx.lineWidth = 2;
      ctx.strokeRect(CAM_VIEW.x + 0.5, CAM_VIEW.y + 0.5, CAM_VIEW.w - 1, CAM_VIEW.h - 1);

      const activeTgt = targets[state.presetsLocked]!;
      const sharp = getSharpnessPct();

      // Draw zones
      targets.forEach((t, idx) => {
        const tx = CAM_VIEW.x + t.x * CAM_VIEW.w;
        const ty = CAM_VIEW.y + t.y * CAM_VIEW.h;
        const isCurrent = idx === state.presetsLocked;
        const isDone = idx < state.presetsLocked;
        ctx.fillStyle = isDone
          ? 'rgba(92,224,121,0.22)'
          : isCurrent
            ? 'rgba(255,205,86,0.2)'
            : 'rgba(120,140,165,0.12)';
        ctx.fillRect(tx - 34, ty - 22, 68, 44);
        ctx.strokeStyle = isDone ? '#5ce079' : isCurrent ? '#ffd166' : '#58697c';
        ctx.lineWidth = isCurrent ? 2 : 1;
        ctx.strokeRect(tx - 34, ty - 22, 68, 44);
        ctx.fillStyle = isDone ? '#7ee098' : '#eef7ff';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(t.name, tx, ty + 2);
      });

      // Blur haze if out of focus
      if (sharp < 92) {
        const hazeAlpha = clamp((92 - sharp) / 140, 0.08, 0.55);
        ctx.fillStyle = `rgba(180, 220, 235, ${hazeAlpha})`;
        ctx.fillRect(CAM_VIEW.x + 2, CAM_VIEW.y + 2, CAM_VIEW.w - 4, CAM_VIEW.h - 4);
      }

      // Crosshair
      const cx = CAM_VIEW.x + camX * CAM_VIEW.w;
      const cy = CAM_VIEW.y + camY * CAM_VIEW.h;
      const onZone =
        Math.abs(cx - (CAM_VIEW.x + activeTgt.x * CAM_VIEW.w)) <= 32 &&
        Math.abs(cy - (CAM_VIEW.y + activeTgt.y * CAM_VIEW.h)) <= 22;
      ctx.strokeStyle = onZone && sharp >= 92 ? '#5ce079' : '#ffcf5c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.moveTo(cx - 24, cy);
      ctx.lineTo(cx + 24, cy);
      ctx.moveTo(cx, cy - 24);
      ctx.lineTo(cx, cy + 24);
      ctx.stroke();

      // Viewfinder overlays
      drawLed(ctx, CAM_VIEW.x + 16, CAM_VIEW.y + 16, 'red', 4);
      ctx.fillStyle = '#e8f5ff';
      ctx.font = '10px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`REC · FOCUS ${sharp}%`, CAM_VIEW.x + 26, CAM_VIEW.y + 19);

      // Controls on right
      drawBtn(ctx, PAN_UP, '▲ UP');
      drawBtn(ctx, PAN_DOWN, '▼ DN');
      drawBtn(ctx, PAN_LEFT, '◀ LT');
      drawBtn(ctx, PAN_RIGHT, 'RT ▶');
      drawBtn(ctx, FOCUS_MINUS, 'FOCUS - [Q]');
      drawBtn(ctx, FOCUS_PLUS, 'FOCUS + [E]');
      drawBtn(ctx, LOCK_GIMBAL_BTN, 'LOCK GIMBAL', {
        bg: onZone && sharp >= 92 ? '#296342' : '#2f3d4d',
        border: onZone && sharp >= 92 ? '#5ce079' : '#637a94',
      });
      ctx.fillStyle = '#9db4cc';
      ctx.font = '10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('WASD/Arrows + Q/E also work', 480, 298);
    } else {
      ctx.fillStyle = '#d6e6f5';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`SELECT FREE NVR CHANNEL (${freeCh} · RTSP :554)`, 320, 74);
      nvrChannels.forEach((ch, idx) => {
        drawBtn(ctx, NVR_BOXES[idx]!, ch.label, {
          disabled: state.nvrPaired,
          active: state.nvrPaired && ch.ok,
          bg: state.nvrPaired && ch.ok ? '#265c40' : '#20364c',
        });
      });
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    if (getStage() === 2) {
      const nextHtml = `
        <span>Zone: <strong>${targets[state.presetsLocked]!.name} (${state.presetsLocked + 1}/2)</strong></span>
        <span>Focus: <strong>${getSharpnessPct()}%</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong></span>
      `;
      if (nextHtml !== lastCctvTelemetryHtml) {
        lastCctvTelemetryHtml = nextHtml;
        telemetryEl.innerHTML = nextHtml;
      }
    }

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (ev: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, ev);
    holdingPointer = true;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic events
    }
    const hadStatus = statusMsg.length > 0;
    statusMsg = '';
    statusTone = 'neutral';
    if (hadStatus) syncUi();
    if (state.nvrPaired) return;

    if (getStage() === 1) {
      for (let i = 0; i < CCTV_BOLTS.length; i += 1) {
        if (distance(pt, CCTV_BOLTS[i]!) <= 30 && state.bolts[i]! < 1) {
          activeBolt = i;
          return;
        }
      }
      if (!boltsDone()) return; // Ignore visually disabled cable buttons
      for (let i = 0; i < cables.length; i += 1) {
        if (pointInBox(pt, CCTV_CABLE_BOXES[i]!)) {
          if (!cables[i]!.ok) {
            addMistake(cables[i]!.reason, pt);
            return;
          }
          state.cableDone = true;
          sfx.lock();
          spawnPopup(popups, 320, 140, 'PoE 48V ONLINE', '#7ee098');
          persist();
          syncUi();
          return;
        }
      }
      return;
    }

    if (getStage() === 2) {
      if (pointInBox(pt, PAN_LEFT)) camX = clamp(camX - 0.08, 0.08, 0.92);
      else if (pointInBox(pt, PAN_RIGHT)) camX = clamp(camX + 0.08, 0.08, 0.92);
      else if (pointInBox(pt, PAN_UP)) camY = clamp(camY - 0.08, 0.08, 0.92);
      else if (pointInBox(pt, PAN_DOWN)) camY = clamp(camY + 0.08, 0.08, 0.92);
      else if (pointInBox(pt, FOCUS_MINUS)) camFocus = clamp(camFocus - 0.06, 0.05, 0.95);
      else if (pointInBox(pt, FOCUS_PLUS)) camFocus = clamp(camFocus + 0.06, 0.05, 0.95);
      else if (pointInBox(pt, LOCK_GIMBAL_BTN)) {
        const activeTgt = targets[state.presetsLocked]!;
        const cx = CAM_VIEW.x + camX * CAM_VIEW.w;
        const cy = CAM_VIEW.y + camY * CAM_VIEW.h;
        const onZone =
          Math.abs(cx - (CAM_VIEW.x + activeTgt.x * CAM_VIEW.w)) <= 32 &&
          Math.abs(cy - (CAM_VIEW.y + activeTgt.y * CAM_VIEW.h)) <= 22;
        const sharp = getSharpnessPct();
        if (!onZone) {
          addMistake(`Aim the crosshair inside the ${activeTgt.name} zone first!`, pt);
          return;
        }
        if (sharp < 92) {
          addMistake(`Image too blurry (${sharp}%). Adjust Focus [Q/E] to >= 92%!`, pt);
          return;
        }
        state.presetsLocked += 1;
        sfx.lock();
        spawnParticles(particles, cx, cy, 18, ['#5ce079', '#ffeaa7']);
        spawnPopup(popups, cx, cy - 16, `${activeTgt.name} LOCKED ✓`, '#7ee098');
        persist();
        syncUi();
      }
      return;
    }

    if (getStage() === 3) {
      for (let i = 0; i < nvrChannels.length; i += 1) {
        if (pointInBox(pt, NVR_BOXES[i]!)) {
          if (!nvrChannels[i]!.ok) {
            addMistake(nvrChannels[i]!.reason, pt);
            return;
          }
          state.nvrPaired = true;
          statusTone = 'ok';
          sfx.lock();
          spawnParticles(particles, 320, 170, 26, ['#5ce079', '#74b9ff', '#ffeaa7']);
          spawnPopup(popups, 320, 140, 'NVR STREAM LIVE!', '#7ee098');
          persist();
          syncUi();
          return;
        }
      }
    }
  };

  const onPointerUp = (ev?: PointerEvent): void => {
    holdingPointer = false;
    activeBolt = -1;
    if (ev && canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
  };

  const onWindowBlur = (): void => {
    holdingPointer = false;
    holdingSpace = false;
    activeBolt = -1;
    keys.clear();
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    keys.add(ev.code);
    if (
      getStage() === 2 &&
      (ev.code === 'ArrowUp' || ev.code === 'ArrowDown' || ev.code === 'ArrowLeft' || ev.code === 'ArrowRight')
    ) {
      ev.preventDefault();
    }
    if (ev.code === 'Space' && getStage() === 1 && !boltsDone()) {
      ev.preventDefault();
      holdingSpace = true;
    }
  };

  const onKeyUp = (ev: KeyboardEvent): void => {
    keys.delete(ev.code);
    if (ev.code === 'Space') holdingSpace = false;
  };

  const onCompleteClick = (): void => {
    if (state.nvrPaired) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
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
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};

// =============================================================================
// 2. RJ45 T568B CABLE CRIMPING (rj45_crimp)
// =============================================================================

interface WireDef {
  id: string;
  label: string;
  hex: string;
  stripe: boolean;
}

const T568B_ORDER: readonly WireDef[] = [
  { id: 'worg', label: 'W-ORG', hex: '#f28b30', stripe: true },
  { id: 'org', label: 'ORG', hex: '#e66c1c', stripe: false },
  { id: 'wgrn', label: 'W-GRN', hex: '#48b86a', stripe: true },
  { id: 'blu', label: 'BLU', hex: '#2e78cc', stripe: false },
  { id: 'wblu', label: 'W-BLU', hex: '#5097e6', stripe: true },
  { id: 'grn', label: 'GRN', hex: '#2e8f4b', stripe: false },
];

interface Rj45State {
  wireOrder: string[];
  inserted: boolean;
  crimpsDone: number; // 0, 1, 2
  tested: boolean;
  mistakes: number;
}

const WIRE_SLOT_BOXES: readonly Box[] = [
  { x: 46, y: 122, w: 80, h: 126 },
  { x: 138, y: 122, w: 80, h: 126 },
  { x: 230, y: 122, w: 80, h: 126 },
  { x: 322, y: 122, w: 80, h: 126 },
  { x: 414, y: 122, w: 80, h: 126 },
  { x: 506, y: 122, w: 80, h: 126 },
];
const INSERT_RJ45_BTN: Box = { x: 170, y: 268, w: 300, h: 40 };
const CRIMP_BAR: Box = { x: 106, y: 214, w: 428, h: 36 };
const TESTER_BTN: Box = { x: 180, y: 244, w: 280, h: 42 };

export const renderRj45CrimpPuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_rj45`);
  const diff = getDayDifficulty(day, hasToolkit);

  const initialOrder = (): string[] => {
    const ids = T568B_ORDER.map((w) => w.id);
    let shuffled = seededShuffle(ids, rng);
    if (shuffled.every((id, i) => id === ids[i])) {
      shuffled = [ids[1]!, ids[0]!, ids[2]!, ids[4]!, ids[3]!, ids[5]!];
    }
    return shuffled;
  };

  const savedOrder = Array.isArray(savedState.wireOrder) && savedState.wireOrder.length === 6
    ? (savedState.wireOrder as string[])
    : initialOrder();

  const state: Rj45State = {
    wireOrder: savedOrder,
    inserted: Boolean(savedState.inserted),
    crimpsDone: typeof savedState.crimpsDone === 'number' ? savedState.crimpsDone : 0,
    tested: Boolean(savedState.tested),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  const summary: TicketFixSummary = {
    rootCause: 'Broken RJ45 connector tab & intermittent Ethernet wire pairs',
    actionTaken: 'Sorted T568B pairs (1→6), inserted plug, crimped pins & strain clamp',
    verification: 'LAN cable tester confirmed pins 1–6 pass green',
  };

  const persist = (): void => {
    saveState({ ...state, wireOrder: [...state.wireOrder] });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-rj-step="1">1. T568B Wire Order</li>
      <li class="puzzle-step" data-rj-step="2">2. Dual Crimp Tool</li>
      <li class="puzzle-step" data-rj-step="3">3. LAN Cable Tester</li>
    </ul>
    <div class="puzzle-banner" data-rj-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-rj-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-rj-telemetry></div>
    <div data-rj-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-rj-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-rj-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-rj-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-rj-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-rj-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-rj-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-rj-step="1"]'),
    container.querySelector<HTMLElement>('[data-rj-step="2"]'),
    container.querySelector<HTMLElement>('[data-rj-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let selectedWireIdx = -1;
  let cursorT = 0;
  let cursorDir = 1;
  let crimpGrace = 0;
  const crimpConfigs = [
    { label: '1: GOLD PINS CRIMP', start: 0.44, width: clamp(0.24 * diff.zoneMult, 0.16, 0.32), speed: 1.05 * diff.speedMult },
    { label: '2: STRAIN CLAMP', start: 0.24, width: clamp(0.19 * diff.zoneMult, 0.15, 0.26), speed: 1.24 * diff.speedMult },
  ];
  let testingAnim = -1;
  let shakeTime = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const getStage = (): 1 | 2 | 3 => {
    if (!state.inserted) return 1;
    if (state.crimpsDone < 2) return 2;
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
      spawnPopup(popups, pt.x, pt.y - 12, 'MISTAKE!', '#ff7675');
    }
    persist();
    syncUi();
  };

  const syncUi = (): void => {
    const stage = getStage();
    stepEls.forEach((el, idx) => {
      if (!el) return;
      el.classList.toggle('is-current', stage === idx + 1 && !state.tested);
      el.classList.toggle('is-done', stage > idx + 1 || state.tested);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = 'Stage 1: Click two wires to SWAP them into T568B order (1→6), then click INSERT INTO RJ45 PLUG.';
    } else if (stage === 2) {
      const cfg = crimpConfigs[state.crimpsDone]!;
      bannerEl.textContent = `Stage 2: Press SPACE or CLICK inside the green zone for ${cfg.label}!`;
    } else if (!state.tested) {
      bannerEl.textContent = 'Stage 3: Click RUN TESTER (1→6) to verify continuity across all pins.';
    } else {
      bannerEl.textContent = 'RJ45 T568B cable passed continuity check (Pins 1–6 GREEN)!';
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.tested);

    const matchedCount = state.wireOrder.filter((id, i) => id === T568B_ORDER[i]!.id).length;
    telemetryEl.innerHTML = `
      <span>T568B Match: <strong>${matchedCount}/6</strong></span>
      <span>Crimps: <strong>${state.crimpsDone}/2</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;

    if (state.tested) {
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else {
      completeBtn.disabled = true;
      summaryEl.innerHTML = '';
    }
  };

  const tryCrimp = (): void => {
    if (getStage() !== 2 || crimpGrace > 0) return;
    const cfg = crimpConfigs[state.crimpsDone]!;
    if (isTimingHit(cursorT, cfg.start, cfg.width, CRIMP_BAR.w)) {
      state.crimpsDone += 1;
      statusMsg = '';
      statusTone = 'neutral';
      cursorT = 0;
      cursorDir = 1;
      crimpGrace = 0.3;
      sfx.lock();
      spawnParticles(particles, CRIMP_BAR.x + cursorT * CRIMP_BAR.w, CRIMP_BAR.y, 18, ['#5ce079', '#ffeaa7']);
      spawnPopup(popups, 320, CRIMP_BAR.y - 16, 'CRIMPED ✓', '#7ee098');
      persist();
      syncUi();
    } else {
      addMistake(`Missed crimp zone for ${cfg.label}!`, {
        x: CRIMP_BAR.x + cursorT * CRIMP_BAR.w,
        y: CRIMP_BAR.y,
      });
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (getStage() === 2) {
      if (crimpGrace > 0) crimpGrace = Math.max(0, crimpGrace - dt);
      const cfg = crimpConfigs[state.crimpsDone]!;
      cursorT += cursorDir * dt * cfg.speed;
      if (cursorT >= 1) {
        cursorT = 1;
        cursorDir = -1;
      } else if (cursorT <= 0) {
        cursorT = 0;
        cursorDir = 1;
      }
    }

    if (testingAnim >= 0 && !state.tested) {
      testingAnim += dt * 3.8;
      if (testingAnim >= 6) {
        testingAnim = 6;
        state.tested = true;
        statusTone = 'ok';
        sfx.lock();
        spawnParticles(particles, 320, 170, 26, ['#5ce079', '#ffeaa7', '#74b9ff']);
        spawnPopup(popups, 320, 130, 'PINS 1–6 PASS!', '#7ee098');
        persist();
        syncUi();
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    ctx.save();
    if (shakeTime > 0) {
      ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    }

    drawNetBg(ctx);
    drawTag(ctx, 18, 12, 'RJ45 T568B CRIMP BENCH', '#1d3c4d', '#a8f0ff');
    drawTag(ctx, 214, 12, 'REF: 1:W-ORG  2:ORG  3:W-GRN  4:BLU  5:W-BLU  6:GRN', '#263345', '#ffd899');

    if (getStage() === 1) {
      state.wireOrder.forEach((id, i) => {
        const wDef = T568B_ORDER.find((w) => w.id === id)!;
        const b = WIRE_SLOT_BOXES[i]!;
        const sel = selectedWireIdx === i;
        ctx.fillStyle = sel ? '#294863' : '#1b2430';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = sel ? '#ffeaa7' : '#4a5c73';
        ctx.lineWidth = sel ? 2.5 : 1.5;
        ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);

        // Pin number
        ctx.fillStyle = '#c8d6e8';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`PIN ${i + 1}`, b.x + b.w / 2, b.y + 18);

        // Wire stripe graphic
        const wx = b.x + b.w / 2 - 12;
        ctx.fillStyle = wDef.hex;
        ctx.fillRect(wx, b.y + 32, 24, 62);
        if (wDef.stripe) {
          ctx.fillStyle = '#f4f6f9';
          for (let sy = 0; sy < 62; sy += 16) {
            ctx.fillRect(wx, b.y + 32 + sy, 24, 7);
          }
        }
        ctx.strokeStyle = '#11161d';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(wx, b.y + 32, 24, 62);

        ctx.fillStyle = '#eef4ff';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.fillText(wDef.label, b.x + b.w / 2, b.y + 110);
      });

      drawBtn(ctx, INSERT_RJ45_BTN, 'INSERT INTO RJ45 PLUG', {
        bg: '#2b5e3f',
        border: '#6be893',
      });
    } else if (getStage() === 2) {
      const cfg = crimpConfigs[state.crimpsDone]!;
      ctx.fillStyle = '#1e2836';
      ctx.fillRect(106, 68, 428, 114);
      ctx.strokeStyle = '#4e6f94';
      ctx.lineWidth = 2;
      ctx.strokeRect(106.5, 68.5, 427, 113);
      ctx.fillStyle = '#eef4ff';
      ctx.font = 'bold 15px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('T568B PLUG SEATED · READY TO CRIMP', 320, 108);
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(cfg.label, 320, 144);

      ctx.fillStyle = '#151c26';
      ctx.fillRect(CRIMP_BAR.x, CRIMP_BAR.y, CRIMP_BAR.w, CRIMP_BAR.h);
      ctx.strokeStyle = '#5a7391';
      ctx.lineWidth = 2;
      ctx.strokeRect(CRIMP_BAR.x + 0.5, CRIMP_BAR.y + 0.5, CRIMP_BAR.w - 1, CRIMP_BAR.h - 1);
      ctx.fillStyle = 'rgba(92, 224, 121, 0.36)';
      ctx.fillRect(CRIMP_BAR.x + cfg.start * CRIMP_BAR.w, CRIMP_BAR.y + 2, cfg.width * CRIMP_BAR.w, CRIMP_BAR.h - 4);
      const cx = CRIMP_BAR.x + cursorT * CRIMP_BAR.w;
      ctx.fillStyle = '#ffeaa7';
      ctx.fillRect(cx - 4, CRIMP_BAR.y - 3, 8, CRIMP_BAR.h + 6);
      ctx.fillStyle = '#cbd9eb';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText('CLICK / SPACE TO CRIMP', 320, CRIMP_BAR.y + 58);
    } else {
      ctx.fillStyle = '#1b2430';
      ctx.fillRect(72, 74, 496, 146);
      ctx.strokeStyle = '#4e7894';
      ctx.lineWidth = 2;
      ctx.strokeRect(72.5, 74.5, 495, 145);
      ctx.fillStyle = '#dcebfa';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('LAN CONTINUITY TESTER (PINS 1 → 6)', 320, 106);

      for (let i = 0; i < 6; i += 1) {
        const px = 132 + i * 74;
        const lit = state.tested || testingAnim > i;
        drawLed(ctx, px, 152, lit ? 'green' : 'off', 10);
        ctx.fillStyle = lit ? '#7ee098' : '#7b8c9f';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.fillText(`P${i + 1}`, px, 184);
      }

      drawBtn(
        ctx,
        TESTER_BTN,
        state.tested ? 'PINS 1–6 PASS ✓' : testingAnim >= 0 ? 'TESTING...' : 'RUN TESTER (1→6)',
        {
          disabled: state.tested || testingAnim >= 0,
          active: state.tested,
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
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, ev);
    const hadStatus = statusMsg.length > 0;
    statusMsg = '';
    statusTone = 'neutral';
    if (hadStatus) syncUi();
    if (state.tested) return;

    if (getStage() === 1) {
      for (let i = 0; i < WIRE_SLOT_BOXES.length; i += 1) {
        if (pointInBox(pt, WIRE_SLOT_BOXES[i]!)) {
          if (selectedWireIdx === -1) {
            selectedWireIdx = i;
            sfx.hit(1);
          } else if (selectedWireIdx === i) {
            selectedWireIdx = -1;
          } else {
            const tmp = state.wireOrder[selectedWireIdx]!;
            state.wireOrder[selectedWireIdx] = state.wireOrder[i]!;
            state.wireOrder[i] = tmp;
            selectedWireIdx = -1;
            sfx.hit(1);
            persist();
            syncUi();
          }
          return;
        }
      }
      if (pointInBox(pt, INSERT_RJ45_BTN)) {
        const allOk = state.wireOrder.every((id, i) => id === T568B_ORDER[i]!.id);
        if (!allOk) {
          addMistake('Wire order does not match T568B (W-ORG, ORG, W-GRN, BLU, W-BLU, GRN)!', pt);
          return;
        }
        state.inserted = true;
        sfx.lock();
        spawnPopup(popups, 320, 220, 'PLUG SEATED!', '#7ee098');
        persist();
        syncUi();
      }
      return;
    }

    if (getStage() === 2) {
      const crimpHit: Box = {
        x: CRIMP_BAR.x - 16,
        y: CRIMP_BAR.y - 24,
        w: CRIMP_BAR.w + 32,
        h: CRIMP_BAR.h + 52,
      };
      if (pointInBox(pt, crimpHit)) {
        tryCrimp();
      }
      return;
    }

    if (getStage() === 3 && pointInBox(pt, TESTER_BTN) && testingAnim < 0) {
      testingAnim = 0;
      sfx.hit(1);
    }
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.code === 'Space' && getStage() === 2) {
      ev.preventDefault();
      tryCrimp();
    }
  };

  const onCompleteClick = (): void => {
    if (state.tested) {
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
