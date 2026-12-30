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

// --- LAN Circuit Pipe Router ---
// Direction bits: TOP=1, RIGHT=2, BOTTOM=4, LEFT=8
const TOP = 1;
const RIGHT = 2;
const BOTTOM = 4;
const LEFT = 8;

function rotateMask(mask: number, steps: number): number {
  let m = mask & 15;
  for (let i = 0; i < ((steps % 4) + 4) % 4; i += 1) {
    m = ((m << 1) | (m >> 3)) & 15;
  }
  return m;
}

interface PipeTile {
  baseMask: number;
  rot: number; // 0..3
  isHazard: boolean;
  isFiller: boolean;
}

interface PipeLayout {
  solution: number[]; // 16 baseMasks in solved orientation
  hazards: number[]; // indices of red dead-end short hazards
}

const PIPE_LAYOUTS: readonly PipeLayout[] = [
  {
    solution: [
      6, 4, 12, 6,
      10, 12, 10, 5,
      12, 3, 10, 10,
      3, 10, 1, 9,
    ],
    hazards: [1, 14],
  },
  {
    solution: [
      6, 10, 12, 12,
      9, 1, 5, 6,
      6, 12, 3, 10,
      3, 9, 1, 10,
    ],
    hazards: [5, 14],
  },
  {
    solution: [
      6, 10, 12, 12,
      12, 10, 4, 5,
      5, 2, 6, 10,
      3, 10, 9, 9,
    ],
    hazards: [6, 9],
  },
  {
    solution: [
      6, 12, 8, 6,
      9, 5, 6, 5,
      12, 3, 10, 10,
      3, 1, 12, 9,
    ],
    hazards: [2, 13],
  },
];

const GRID_X = 160;
const GRID_Y = 48;
const TILE_SIZE = 60;
const GRID_GAP = 6;
const WAN_IDX = 4; // row 1, col 0
const DESK_IDX = 11; // row 2, col 3

function tileBox(idx: number): Box {
  const r = Math.floor(idx / 4);
  const c = idx % 4;
  return {
    x: GRID_X + c * (TILE_SIZE + GRID_GAP),
    y: GRID_Y + r * (TILE_SIZE + GRID_GAP),
    w: TILE_SIZE,
    h: TILE_SIZE,
  };
}

function evaluatePipeCircuit(tiles: readonly PipeTile[]): {
  lit: boolean[];
  activeShorts: number[];
  reachedDesk: boolean;
} {
  const lit = Array.from({ length: 16 }, () => false);
  const activeShorts: number[] = [];
  const queue: number[] = [];

  if ((rotateMask(tiles[WAN_IDX]!.baseMask, tiles[WAN_IDX]!.rot) & LEFT) !== 0) {
    lit[WAN_IDX] = true;
    queue.push(WAN_IDX);
  }

  while (queue.length > 0) {
    const idx = queue.shift()!;
    const mask = rotateMask(tiles[idx]!.baseMask, tiles[idx]!.rot);
    if (tiles[idx]!.isHazard) {
      activeShorts.push(idx);
      continue;
    }

    const r = Math.floor(idx / 4);
    const c = idx % 4;

    const neighbors: { nr: number; nc: number; outBit: number; inBit: number }[] = [
      { nr: r - 1, nc: c, outBit: TOP, inBit: BOTTOM },
      { nr: r, nc: c + 1, outBit: RIGHT, inBit: LEFT },
      { nr: r + 1, nc: c, outBit: BOTTOM, inBit: TOP },
      { nr: r, nc: c - 1, outBit: LEFT, inBit: RIGHT },
    ];

    for (const n of neighbors) {
      if (n.nr < 0 || n.nr >= 4 || n.nc < 0 || n.nc >= 4) continue;
      if ((mask & n.outBit) === 0) continue;
      const nIdx = n.nr * 4 + n.nc;
      if (lit[nIdx]) continue;
      const nMask = rotateMask(tiles[nIdx]!.baseMask, tiles[nIdx]!.rot);
      if ((nMask & n.inBit) !== 0) {
        lit[nIdx] = true;
        queue.push(nIdx);
      }
    }
  }

  const deskMask = rotateMask(tiles[DESK_IDX]!.baseMask, tiles[DESK_IDX]!.rot);
  const reachedDesk = Boolean(lit[DESK_IDX] && (deskMask & RIGHT) !== 0);
  return { lit, activeShorts, reachedDesk };
}

export const renderLanPipePuzzle: PuzzleRenderer = ({
  ticket,
  day,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_pipes`);
  const layoutIdx = Math.floor(rng() * PIPE_LAYOUTS.length);
  const layout = PIPE_LAYOUTS[layoutIdx] ?? PIPE_LAYOUTS[0]!;
  const summary: TicketFixSummary = {
    rootCause: 'Broken Patch Routing Across LAN Backplane',
    actionTaken: 'Rotated 4×4 Fiber Circuit Tiles to Connect WAN → Desk',
    verification: '1Gbps Signal Path Verified — Zero Shorts',
  };

  const state = {
    routed: Boolean(savedState.routed),
    verified: Boolean(savedState.verified),
    mistakes: Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0),
  };

  const tiles: PipeTile[] = layout.solution.map((baseMask, idx) => {
    const isHazard = layout.hazards.includes(idx);
    if (Array.isArray(savedState.tileRots) && typeof savedState.tileRots[idx] === 'number') {
      return { baseMask, rot: isHazard ? 0 : ((savedState.tileRots[idx] as number) % 4 + 4) % 4, isHazard, isFiller: false };
    }
    // Keep hazard tiles in solved safe direction initially; scramble path tiles
    const rot = state.routed || isHazard ? 0 : (1 + Math.floor(rng() * 3)) % 4;
    return { baseMask, rot, isHazard, isFiller: false };
  });

  // Ensure freshly scrambled board isn't accidentally solved OR pre-shorted on frame 1
  if (!state.routed && !Array.isArray(savedState.tileRots)) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const ev0 = evaluatePipeCircuit(tiles);
      if (!ev0.reachedDesk && ev0.activeShorts.length === 0) break;
      for (let idx = 0; idx < tiles.length; idx += 1) {
        const t = tiles[idx]!;
        if (!t.isHazard) t.rot = (1 + Math.floor(rng() * 3)) % 4;
      }
    }
    if (evaluatePipeCircuit(tiles).reachedDesk) {
      tiles[WAN_IDX]!.rot = (tiles[WAN_IDX]!.rot + 1) % 4;
    }
  }

  let prevShortCount = evaluatePipeCircuit(tiles).activeShorts.length;
  let elapsed = 0;
  let shakeTime = 0;
  let shakeIntensity = 0;
  let lastSummaryShown = false;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let hint = '';
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  const persist = (): void => {
    saveState({
      routed: state.routed,
      verified: state.verified,
      mistakes: state.mistakes,
      tileRots: tiles.map((t) => t.rot),
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-lp-step="1">1. Route WAN → Desk</li>
      <li class="puzzle-step" data-lp-step="2">2. Verify Green Link LEDs</li>
    </ul>
    <div class="puzzle-banner" data-lp-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-lp-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-lp-telemetry></div>
    <div data-lp-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--primary" data-lp-verify disabled>
        Verify Green Link LEDs
      </button>
      <button type="button" class="puzzle-btn puzzle-btn--success" data-lp-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-lp-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-lp-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-lp-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-lp-summary]');
  const verifyBtn = container.querySelector<HTMLButtonElement>('[data-lp-verify]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-lp-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-lp-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-lp-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !verifyBtn || !completeBtn) {
    throw new Error('Failed to mount LAN Pipe Router puzzle.');
  }

  const syncUi = (): void => {
    const evalRes = evaluatePipeCircuit(tiles);
    const { grade } = getRepairGrade(state.mistakes);

    step1El?.classList.toggle('is-done', state.routed);
    step1El?.classList.toggle('is-current', !state.routed);
    step2El?.classList.toggle('is-done', state.verified);
    step2El?.classList.toggle('is-current', state.routed && !state.verified);

    bannerEl.textContent =
      hint ||
      (!state.routed
        ? 'Click tiles to rotate 90° and route cyan signal from WAN IN to DESK OUT (avoid red stubs!).'
        : !state.verified
          ? 'Route connected cleanly! Click Verify Green Link LEDs (or press Space).'
          : 'All link LEDs solid green! Ready to complete repair.');
    bannerEl.className = `puzzle-banner${state.verified ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', !state.routed);

    telemetryEl.innerHTML = `
      <span>Signal: <strong>${state.routed ? '1Gbps CONNECTED' : evalRes.activeShorts.length > 0 ? 'SHORT FAULT' : 'ROUTING'}</strong></span>
      <span>Active Shorts: <strong>${evalRes.activeShorts.length}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;

    verifyBtn.disabled = !state.routed || state.verified;
    completeBtn.disabled = !state.verified;

    if (state.verified && !lastSummaryShown) {
      lastSummaryShown = true;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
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

    updateParticles(particles, dt);
    updatePopups(popups, dt);

    const evalRes = evaluatePipeCircuit(tiles);

    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    ctx.fillStyle = '#181e24';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Backplane frame
    ctx.fillStyle = '#242d36';
    ctx.fillRect(142, 34, 300, 278);
    ctx.strokeStyle = state.routed ? '#5ce079' : '#4a5a6a';
    ctx.lineWidth = 3;
    ctx.strokeRect(142, 34, 300, 278);

    // WAN IN & DESK OUT tags
    const wanBox = tileBox(WAN_IDX);
    drawTag(ctx, 28, wanBox.y + 20, 'WAN IN →', '#14333d', '#6be6ff');
    ctx.fillStyle = '#6be6ff';
    ctx.fillRect(112, wanBox.y + 27, 48, 6);

    const deskBox = tileBox(DESK_IDX);
    drawTag(ctx, 486, deskBox.y + 20, '→ DESK OUT', state.routed ? '#143822' : '#2a3038', state.routed ? '#85f29f' : '#cbd6e2');
    ctx.fillStyle = state.routed ? '#5ce079' : '#536070';
    ctx.fillRect(422, deskBox.y + 27, 64, 6);

    // Draw 4x4 tiles
    for (let i = 0; i < 16; i += 1) {
      const tile = tiles[i]!;
      const box = tileBox(i);
      const mask = rotateMask(tile.baseMask, tile.rot);
      const isLit = evalRes.lit[i];
      const isShort = evalRes.activeShorts.includes(i);

      ctx.fillStyle = tile.isHazard
        ? isShort
          ? '#4f1e1e'
          : '#331d1d'
        : isLit
          ? '#163638'
          : '#1b222a';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = isShort
        ? '#ff695e'
        : tile.isHazard
          ? '#a84740'
          : isLit
            ? '#52d6f5'
            : '#485666';
      ctx.lineWidth = isShort ? 3 : 2;
      ctx.strokeRect(box.x, box.y, box.w, box.h);

      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      const pipeColor = isShort
        ? '#ff695e'
        : tile.isHazard
          ? '#cf5e55'
          : isLit
            ? '#6be6ff'
            : '#8d9aa8';

      ctx.strokeStyle = '#101417';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (mask & TOP) { ctx.moveTo(cx, cy); ctx.lineTo(cx, box.y); }
      if (mask & RIGHT) { ctx.moveTo(cx, cy); ctx.lineTo(box.x + box.w, cy); }
      if (mask & BOTTOM) { ctx.moveTo(cx, cy); ctx.lineTo(cx, box.y + box.h); }
      if (mask & LEFT) { ctx.moveTo(cx, cy); ctx.lineTo(box.x, cy); }
      ctx.stroke();

      ctx.strokeStyle = pipeColor;
      ctx.lineWidth = 8;
      ctx.beginPath();
      if (mask & TOP) { ctx.moveTo(cx, cy); ctx.lineTo(cx, box.y); }
      if (mask & RIGHT) { ctx.moveTo(cx, cy); ctx.lineTo(box.x + box.w, cy); }
      if (mask & BOTTOM) { ctx.moveTo(cx, cy); ctx.lineTo(cx, box.y + box.h); }
      if (mask & LEFT) { ctx.moveTo(cx, cy); ctx.lineTo(box.x, cy); }
      ctx.stroke();

      // Center hub / hazard badge
      ctx.fillStyle = tile.isHazard ? '#e05248' : isLit ? '#a8f4ff' : '#cfd8e3';
      ctx.beginPath();
      ctx.arc(cx, cy, tile.isHazard ? 8 : 5, 0, Math.PI * 2);
      ctx.fill();
      if (tile.isHazard) {
        ctx.fillStyle = '#fff5f2';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('!', cx, cy + 3.5);
        ctx.textAlign = 'left';
      }
    }

    drawTag(ctx, 198, 10, 'ROTATE TILES: CLICK 90° CLOCKWISE', '#131a21', '#ffe29e');
    if (evalRes.activeShorts.length > 0 && Math.sin(elapsed * 14) > 0) {
      drawTag(ctx, 480, 74, '⚡ SHORT!', '#4d1a1a', '#ff9c94');
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (state.routed) return;
    const pt = getCanvasPoint(canvas, event);

    for (let i = 0; i < 16; i += 1) {
      if (pointInBox(pt, tileBox(i))) {
        const tile = tiles[i]!;
        if (tile.isHazard) {
          hint = 'Red hazard stubs cause shorts — rotate the blue/gray pipes around them!';
          sfx.miss();
          syncUi();
          return;
        }
        tile.rot = (tile.rot + 1) % 4;
        hint = '';
        sfx.hit(0);

        const evalRes = evaluatePipeCircuit(tiles);
        if (evalRes.activeShorts.length > prevShortCount) {
          const r = Math.floor(i / 4);
          const c = i % 4;
          const directlyAdjacentShort = evalRes.activeShorts.some((sIdx) => {
            const sr = Math.floor(sIdx / 4);
            const sc = sIdx % 4;
            return Math.abs(sr - r) + Math.abs(sc - c) === 1;
          });
          if (directlyAdjacentShort) {
            state.mistakes += 1;
            const sIdx = evalRes.activeShorts[0]!;
            const sb = tileBox(sIdx);
            hint = 'Short circuit! You routed live power into a red dead-end stub.';
            sfx.miss();
            triggerShake(6, 0.24);
            spawnParticles(particles, sb.x + 30, sb.y + 30, 14, ['#ff695e', '#f5be49']);
            spawnPopup(popups, sb.x + 30, sb.y + 12, 'SHORT!', '#ff9c94', 0.85);
          } else {
            hint = 'Warning: live signal reached a downstream red hazard stub — rotate it clear!';
          }
        }
        prevShortCount = evalRes.activeShorts.length;

        if (evalRes.reachedDesk && evalRes.activeShorts.length === 0) {
          state.routed = true;
          sfx.lock();
          spawnParticles(particles, 422, tileBox(DESK_IDX).y + 30, 22, ['#5ce079', '#6be6ff', '#ffe07d']);
          spawnPopup(popups, 320, 154, 'ROUTE CONNECTED 1Gbps!', '#85f29f', 1.25);
        }
        persist();
        syncUi();
        return;
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Space' && state.routed && !state.verified) {
      event.preventDefault();
      if (!event.repeat) {
        state.verified = true;
        sfx.lock();
        persist();
        syncUi();
      }
    }
  };

  const onVerifyClick = (): void => {
    if (state.routed && !state.verified) {
      state.verified = true;
      sfx.lock();
      persist();
      syncUi();
    }
  };

  const onCompleteClick = (): void => {
    if (state.verified) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
  verifyBtn.addEventListener('click', onVerifyClick);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
    verifyBtn.removeEventListener('click', onVerifyClick);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};

// --- Firewall Port Sequence Lock ---
const FW_PADS: readonly { label: string; port: string; key: string; color: string; glow: string; box: Box }[] = [
  { label: 'SSH', port: 'PORT 22', key: '1', color: '#3b6691', glow: '#78b8f5', box: { x: 84, y: 108, w: 226, h: 86 } },
  { label: 'HTTP', port: 'PORT 80', key: '2', color: '#8f6c28', glow: '#ffd670', box: { x: 330, y: 108, w: 226, h: 86 } },
  { label: 'HTTPS', port: 'PORT 443', key: '3', color: '#2b7a55', glow: '#6ff2b0', box: { x: 84, y: 210, w: 226, h: 86 } },
  { label: 'RDP', port: 'PORT 3389', key: '4', color: '#8a3d3b', glow: '#ff908a', box: { x: 330, y: 210, w: 226, h: 86 } },
];

const FW_COMMIT_BAR: Box = { x: 112, y: 214, w: 416, h: 38 };

export const renderFirewallLockPuzzle: PuzzleRenderer = ({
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
  const rng = seededRng(`${ticket.id}_${day}_fw`);
  const summary: TicketFixSummary = {
    rootCause: 'Firewall Port Rule Out of Sync',
    actionTaken: 'Verified 3 Port Sequences & Committed Firewall Rules',
    verification: 'All Critical Ports Secured & Verified Green',
  };

  const seqLengths = [3, 4, day >= 3 ? 5 : 4];
  const sequences: number[][] = seqLengths.map((len) =>
    Array.from({ length: len }, () => Math.floor(rng() * 4)),
  );

  const zoneWidth = clamp(0.22 * diff.zoneMult, 0.13, 0.28);
  const zoneStart = clamp(0.12 + rng() * (0.76 - zoneWidth), 0.12, 0.88 - zoneWidth);
  const commitSpeed = 1.15 * diff.speedMult;

  const state = {
    roundsDone: clamp(typeof savedState.roundsDone === 'number' ? Math.floor(savedState.roundsDone) : 0, 0, 3),
    committed: Boolean(savedState.committed),
    verified: Boolean(savedState.verified),
    mistakes: Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0),
  };

  let phase: 'watch' | 'repeat' | 'commit' | 'done' = state.committed
    ? 'done'
    : state.roundsDone >= 3
      ? 'commit'
      : 'watch';
  let watchIdx = 0;
  let watchTimer = 0.55;
  let activeFlashPad: number | null = null;
  let flashTimer = 0;
  let inputIdx = 0;
  let cursor = 0;
  let cursorDir = 1;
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
      roundsDone: state.roundsDone,
      committed: state.committed,
      verified: state.verified,
      mistakes: state.mistakes,
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  const startWatch = (): void => {
    phase = 'watch';
    watchIdx = 0;
    watchTimer = 0.45;
    inputIdx = 0;
    activeFlashPad = null;
    flashTimer = 0;
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-fw-step="1">1. Match 3 Port Sequences</li>
      <li class="puzzle-step" data-fw-step="2">2. Commit &amp; Verify Links</li>
    </ul>
    <div class="puzzle-banner" data-fw-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-fw-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-fw-telemetry></div>
    <div data-fw-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--primary" data-fw-verify disabled>
        Verify Green Link LEDs
      </button>
      <button type="button" class="puzzle-btn puzzle-btn--success" data-fw-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-fw-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-fw-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-fw-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-fw-summary]');
  const verifyBtn = container.querySelector<HTMLButtonElement>('[data-fw-verify]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-fw-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-fw-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-fw-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !verifyBtn || !completeBtn) {
    throw new Error('Failed to mount Firewall Lock puzzle.');
  }

  const syncUi = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    step1El?.classList.toggle('is-done', state.roundsDone >= 3);
    step1El?.classList.toggle('is-current', state.roundsDone < 3);
    step2El?.classList.toggle('is-done', state.verified);
    step2El?.classList.toggle('is-current', state.roundsDone >= 3 && !state.verified);

    bannerEl.textContent =
      hint ||
      (phase === 'watch'
        ? `Round ${state.roundsDone + 1}/3 — Watch the firewall port flash sequence carefully...`
        : phase === 'repeat'
          ? `Your turn! Click or press 1–4 to replay the ${sequences[state.roundsDone]?.length ?? 3}-port sequence.`
          : phase === 'commit'
            ? 'Tap Click or Space inside the green [COMMIT] window to lock firewall rules!'
            : !state.verified
              ? 'Firewall rules committed! Click Verify Green Link LEDs (or press Space).'
              : 'All firewall links verified green! Ready to complete repair.');
    bannerEl.className = `puzzle-banner${state.verified ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', phase === 'repeat' || phase === 'commit');

    telemetryEl.innerHTML = `
      <span>Round: <strong>${Math.min(state.roundsDone + 1, 3)} / 3</strong></span>
      <span>Phase: <strong>${phase.toUpperCase()}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;

    verifyBtn.disabled = !state.committed || state.verified;
    completeBtn.disabled = !state.verified;

    if (state.verified && !lastSummaryShown) {
      lastSummaryShown = true;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    }
  };

  const pressPad = (padIdx: number): void => {
    if (phase !== 'repeat') return;
    const seq = sequences[state.roundsDone] ?? [];
    const pad = FW_PADS[padIdx];
    if (!pad) return;

    activeFlashPad = padIdx;
    flashTimer = 0.22;

    if (seq[inputIdx] === padIdx) {
      sfx.hit(inputIdx);
      spawnParticles(particles, pad.box.x + pad.box.w / 2, pad.box.y + pad.box.h / 2, 10, [pad.glow, '#ffffff']);
      inputIdx += 1;
      hint = '';
      if (inputIdx >= seq.length) {
        state.roundsDone += 1;
        sfx.lock();
        spawnPopup(popups, 320, 92, `ROUND ${state.roundsDone} OK!`, '#85f29f', 0.9);
        if (state.roundsDone >= 3) {
          phase = 'commit';
          cursor = 0;
          cursorDir = 1;
          commitGrace = 0.35;
        } else {
          startWatch();
        }
        persist();
      }
      syncUi();
    } else {
      state.mistakes += 1;
      hint = 'Rule mismatch! Replaying the port sequence...';
      sfx.miss();
      triggerShake(7, 0.26);
      spawnPopup(popups, 320, 92, 'MISMATCH! REPLAYING', '#ff9c94', 0.95);
      startWatch();
      persist();
      syncUi();
    }
  };

  let commitGrace = 0;
  const attemptCommit = (): void => {
    if (phase !== 'commit' || commitGrace > 0) return;
    const hit = isTimingHit(cursor, zoneStart, zoneWidth, FW_COMMIT_BAR.w);
    const cx = FW_COMMIT_BAR.x + cursor * FW_COMMIT_BAR.w;
    if (hit) {
      state.committed = true;
      phase = 'done';
      hint = '';
      sfx.lock();
      spawnParticles(particles, cx, FW_COMMIT_BAR.y + 18, 22, ['#5ce079', '#ffe07d', '#fffdf8']);
      spawnPopup(popups, 320, 148, 'FIREWALL LOCKED!', '#85f29f', 1.25);
      persist();
      syncUi();
    } else {
      state.mistakes += 1;
      hint = 'Commit missed — tap Click or Space inside the green zone!';
      sfx.tear();
      triggerShake(7, 0.24);
      spawnParticles(particles, cx, FW_COMMIT_BAR.y + 18, 12, ['#ff695e', '#f5be49']);
      spawnPopup(popups, 320, 198, 'RETRY COMMIT!', '#ff9c94', 0.9);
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
    if (flashTimer > 0) {
      flashTimer = Math.max(0, flashTimer - dt);
      if (flashTimer === 0) activeFlashPad = null;
    }

    if (phase === 'watch') {
      watchTimer -= dt;
      if (watchTimer <= 0) {
        const seq = sequences[state.roundsDone] ?? [];
        if (watchIdx < seq.length) {
          const padIdx = seq[watchIdx]!;
          activeFlashPad = padIdx;
          flashTimer = 0.36;
          sfx.hit(padIdx);
          watchIdx += 1;
          watchTimer = 0.56;
        } else {
          phase = 'repeat';
          inputIdx = 0;
          syncUi();
        }
      }
    } else if (phase === 'commit') {
      if (commitGrace > 0) commitGrace = Math.max(0, commitGrace - dt);
      cursor += cursorDir * commitSpeed * dt;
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

    ctx.fillStyle = '#1b2026';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Header
    ctx.fillStyle = '#28303b';
    ctx.fillRect(42, 22, 556, 48);
    ctx.strokeStyle = '#505e70';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 22, 556, 48);
    drawLed(ctx, 64, 46, state.committed ? 'green' : phase === 'watch' ? 'amber' : 'green', 5.5);
    ctx.fillStyle = '#edf3f8';
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.fillText(
      phase === 'watch'
        ? 'WATCH PORT SEQUENCE...'
        : phase === 'repeat'
          ? `REPEAT SEQUENCE (${inputIdx} / ${sequences[state.roundsDone]?.length ?? 3})`
          : phase === 'commit'
            ? 'COMMIT FIREWALL RULESET'
            : 'FIREWALL SECURED · GREEN',
      82,
      50,
    );
    drawTag(ctx, 478, 36, `ROUND ${Math.min(state.roundsDone + 1, 3)} / 3`, '#14191f', '#ffe07d');

    if (phase === 'watch' || phase === 'repeat') {
      FW_PADS.forEach((pad, idx) => {
        const lit = activeFlashPad === idx;
        ctx.fillStyle = lit ? pad.glow : pad.color;
        ctx.fillRect(pad.box.x, pad.box.y, pad.box.w, pad.box.h);
        ctx.strokeStyle = lit ? '#ffffff' : '#13181e';
        ctx.lineWidth = lit ? 4 : 3;
        ctx.strokeRect(pad.box.x, pad.box.y, pad.box.w, pad.box.h);

        ctx.fillStyle = lit ? '#14171c' : '#fffdf8';
        ctx.font = 'bold 18px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(pad.label, pad.box.x + pad.box.w / 2, pad.box.y + 42);
        ctx.font = 'bold 11.5px Consolas, monospace';
        ctx.fillText(`[${pad.key}] ${pad.port}`, pad.box.x + pad.box.w / 2, pad.box.y + 66);
        ctx.textAlign = 'left';
      });
    } else if (phase === 'commit') {
      drawTag(ctx, 198, 128, 'LOCK NEW FIREWALL RULE SET', '#183324', '#9df2b8');
      ctx.fillStyle = '#12161b';
      ctx.fillRect(FW_COMMIT_BAR.x, FW_COMMIT_BAR.y, FW_COMMIT_BAR.w, FW_COMMIT_BAR.h);
      const zx = FW_COMMIT_BAR.x + Math.round(zoneStart * FW_COMMIT_BAR.w);
      const zw = Math.round(zoneWidth * FW_COMMIT_BAR.w);
      ctx.fillStyle = '#2e7a43';
      ctx.fillRect(zx, FW_COMMIT_BAR.y + 3, zw, FW_COMMIT_BAR.h - 6);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(zx + 4, FW_COMMIT_BAR.y + 6, Math.max(4, zw - 8), FW_COMMIT_BAR.h - 12);
      ctx.strokeStyle = '#8b96a3';
      ctx.lineWidth = 3;
      ctx.strokeRect(FW_COMMIT_BAR.x, FW_COMMIT_BAR.y, FW_COMMIT_BAR.w, FW_COMMIT_BAR.h);

      const cx = FW_COMMIT_BAR.x + cursor * FW_COMMIT_BAR.w;
      ctx.fillStyle = '#ffe88a';
      ctx.fillRect(cx - 5, FW_COMMIT_BAR.y - 6, 10, FW_COMMIT_BAR.h + 12);
      ctx.strokeStyle = '#291d05';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 5, FW_COMMIT_BAR.y - 6, 10, FW_COMMIT_BAR.h + 12);

      ctx.fillStyle = '#dce6ef';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN [COMMIT] ZONE', 320, 286);
      ctx.textAlign = 'left';
    } else {
      drawTag(ctx, 184, 174, 'ALL 4 PORTS LOCKED & VERIFIED', '#143322', '#85f29f');
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, event);
    if (phase === 'repeat') {
      for (let i = 0; i < FW_PADS.length; i += 1) {
        if (pointInBox(pt, FW_PADS[i]!.box)) {
          pressPad(i);
          return;
        }
      }
      return;
    }
    if (phase === 'commit') {
      const barHit: Box = {
        x: FW_COMMIT_BAR.x - 16,
        y: FW_COMMIT_BAR.y - 14,
        w: FW_COMMIT_BAR.w + 32,
        h: FW_COMMIT_BAR.h + 28,
      };
      if (pointInBox(pt, barHit)) {
        attemptCommit();
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (phase === 'repeat') {
      if (event.code === 'Digit1' || event.code === 'Numpad1') pressPad(0);
      else if (event.code === 'Digit2' || event.code === 'Numpad2') pressPad(1);
      else if (event.code === 'Digit3' || event.code === 'Numpad3') pressPad(2);
      else if (event.code === 'Digit4' || event.code === 'Numpad4') pressPad(3);
      return;
    }
    if (event.code === 'Space' && !state.verified) {
      event.preventDefault();
      if (phase === 'commit') attemptCommit();
      else if (state.committed) {
        state.verified = true;
        sfx.lock();
        persist();
        syncUi();
      }
    }
  };

  const onVerifyClick = (): void => {
    if (state.committed && !state.verified) {
      state.verified = true;
      sfx.lock();
      persist();
      syncUi();
    }
  };

  const onCompleteClick = (): void => {
    if (state.verified) {
      onSolved({
        ...summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
  verifyBtn.addEventListener('click', onVerifyClick);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
    verifyBtn.removeEventListener('click', onVerifyClick);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
