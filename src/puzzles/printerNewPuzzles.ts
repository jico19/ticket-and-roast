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

function drawPrintBg(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#1d1c22';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = 'rgba(255, 230, 200, 0.04)';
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
  ctx.fillStyle = disabled ? '#28252e' : opts?.bg ?? '#34465e';
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeStyle = disabled ? '#403b4a' : opts?.border ?? (opts?.active ? '#6be893' : '#7a9ec2');
  ctx.lineWidth = opts?.active ? 2 : 1.5;
  ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  ctx.fillStyle = disabled ? '#627285' : opts?.fg ?? '#f5f2eb';
  ctx.font = 'bold 11px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 0.5);
  ctx.restore();
}

// =============================================================================
// 1. CONNECT PRINTER TO NETWORK (printer_network)
// =============================================================================

interface PnState {
  pickSsid: string | null;
  pickIp: string | null;
  pickProto: string | null;
  configApplied: boolean;
  locksDone: number;
  pagePrinted: boolean;
  mistakes: number;
}

const PN_ROW_BOXES: readonly (readonly Box[])[] = [
  [
    { x: 214, y: 74, w: 130, h: 36 },
    { x: 352, y: 74, w: 130, h: 36 },
    { x: 490, y: 74, w: 120, h: 36 },
  ],
  [
    { x: 214, y: 138, w: 130, h: 36 },
    { x: 352, y: 138, w: 130, h: 36 },
    { x: 490, y: 138, w: 120, h: 36 },
  ],
  [
    { x: 214, y: 202, w: 130, h: 36 },
    { x: 352, y: 202, w: 130, h: 36 },
    { x: 490, y: 202, w: 120, h: 36 },
  ],
];
const PN_APPLY_BTN: Box = { x: 214, y: 256, w: 396, h: 42 };
const PN_BAR: Box = { x: 106, y: 214, w: 428, h: 36 };
const PN_TEST_BTN: Box = { x: 170, y: 222, w: 300, h: 44 };

export const renderPrinterNetworkPuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_prn_net`);
  const diff = getDayDifficulty(day, hasToolkit);
  const reservedIp = rng() < 0.5 ? '192.168.1.50' : '192.168.1.60';
  const wrongIp = reservedIp === '192.168.1.50' ? '192.168.1.1' : '192.168.1.99';

  const ssids = seededShuffle(['PixelOffice-5G', 'PixelGuest-Open', 'Corp_Old_2.4'], rng);
  const ips = seededShuffle([reservedIp, wrongIp, '10.0.0.14'], rng);
  const protos = seededShuffle(['TCP/IP 9100', 'USB Local', 'IPP Guest :80'], rng);

  const summary: TicketFixSummary = {
    rootCause: 'Printer disconnected from PixelOffice-5G / wrong static IP & port',
    actionTaken: `Configured PixelOffice-5G, static IP ${reservedIp}, TCP/IP 9100 handshake`,
    verification: 'Network config test page printed with ONLINE status',
  };

  const state: PnState = {
    pickSsid: typeof savedState.pickSsid === 'string' ? savedState.pickSsid : null,
    pickIp: typeof savedState.pickIp === 'string' ? savedState.pickIp : null,
    pickProto: typeof savedState.pickProto === 'string' ? savedState.pickProto : null,
    configApplied: Boolean(savedState.configApplied),
    locksDone: typeof savedState.locksDone === 'number' ? savedState.locksDone : 0,
    pagePrinted: Boolean(savedState.pagePrinted),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  const persist = (): void => {
    saveState({ ...state });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-pn-step="1">1. Wi-Fi, IP &amp; Port</li>
      <li class="puzzle-step" data-pn-step="2">2. TCP 9100 Handshake</li>
      <li class="puzzle-step" data-pn-step="3">3. Print Config Page</li>
    </ul>
    <div class="puzzle-banner" data-pn-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-pn-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-pn-telemetry></div>
    <div data-pn-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-pn-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-pn-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-pn-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-pn-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-pn-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-pn-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-pn-step="1"]'),
    container.querySelector<HTMLElement>('[data-pn-step="2"]'),
    container.querySelector<HTMLElement>('[data-pn-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let cursorT = 0;
  let cursorDir = 1;
  let lockGrace = 0;
  const lockConfigs = [
    { label: '1: SYN / ACK PORT 9100', start: 0.42, width: clamp(0.24 * diff.zoneMult, 0.16, 0.32), speed: 1.05 * diff.speedMult },
    { label: '2: SPOOLER QUEUE BIND', start: 0.22, width: clamp(0.19 * diff.zoneMult, 0.15, 0.26), speed: 1.24 * diff.speedMult },
  ];
  let shakeTime = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const getStage = (): 1 | 2 | 3 => {
    if (!state.configApplied) return 1;
    if (state.locksDone < 2) return 2;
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
      el.classList.toggle('is-current', stage === idx + 1 && !state.pagePrinted);
      el.classList.toggle('is-done', stage > idx + 1 || state.pagePrinted);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = 'Stage 1: Match the Subnet Sheet (left) on the printer touchscreen, then click APPLY CONFIG.';
    } else if (stage === 2) {
      bannerEl.textContent = `Stage 2: Press SPACE or CLICK inside the green zone for ${lockConfigs[state.locksDone]!.label}!`;
    } else if (!state.pagePrinted) {
      bannerEl.textContent = 'Stage 3: Click PRINT CONFIG PAGE to verify the networked printer.';
    } else {
      bannerEl.textContent = `Printer ONLINE at ${reservedIp}:9100! Test sheet printed.`;
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.pagePrinted);

    telemetryEl.innerHTML = `
      <span>Reserved IP: <strong>${reservedIp}</strong></span>
      <span>Handshake: <strong>${state.locksDone}/2</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;

    if (state.pagePrinted) {
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else {
      completeBtn.disabled = true;
      summaryEl.innerHTML = '';
    }
  };

  const tryLock = (): void => {
    if (getStage() !== 2 || lockGrace > 0) return;
    const cfg = lockConfigs[state.locksDone]!;
    if (isTimingHit(cursorT, cfg.start, cfg.width, PN_BAR.w)) {
      state.locksDone += 1;
      statusMsg = '';
      statusTone = 'neutral';
      cursorT = 0;
      cursorDir = 1;
      lockGrace = 0.3;
      sfx.lock();
      spawnParticles(particles, PN_BAR.x + cursorT * PN_BAR.w, PN_BAR.y, 18, ['#5ce079', '#ffeaa7']);
      spawnPopup(popups, 320, PN_BAR.y - 16, 'LOCKED ✓', '#7ee098');
      persist();
      syncUi();
    } else {
      addMistake(`Missed handshake window for ${cfg.label}!`, {
        x: PN_BAR.x + cursorT * PN_BAR.w,
        y: PN_BAR.y,
      });
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (getStage() === 2) {
      if (lockGrace > 0) lockGrace = Math.max(0, lockGrace - dt);
      const cfg = lockConfigs[state.locksDone]!;
      cursorT += cursorDir * dt * cfg.speed;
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

    drawPrintBg(ctx);
    drawTag(ctx, 18, 12, 'PRINTER NETWORK SETUP', '#362e47', '#f0e1ff');
    drawTag(ctx, 434, 12, `PORT: TCP/IP 9100`, '#1f3e4d', '#a8f0ff');

    if (getStage() === 1) {
      // Left sticky subnet sheet
      ctx.fillStyle = '#e8dfa8';
      ctx.fillRect(24, 68, 172, 214);
      ctx.strokeStyle = '#b5a960';
      ctx.lineWidth = 2;
      ctx.strokeRect(24.5, 68.5, 171, 213);
      ctx.fillStyle = '#292418';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('IT SUBNET SHEET', 36, 94);
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText('SSID:', 36, 126);
      ctx.fillText('PixelOffice-5G', 36, 142);
      ctx.fillText('GATEWAY:', 36, 172);
      ctx.fillText('192.168.1.1', 36, 188);
      ctx.fillText('RESERVED IP:', 36, 218);
      ctx.fillText(reservedIp, 36, 234);
      ctx.fillText('PORT: TCP/IP 9100', 36, 264);

      // Right selection rows
      const labels = ['WI-FI SSID', 'STATIC IP', 'PROTOCOL / PORT'];
      const lists = [ssids, ips, protos];
      const picks = [state.pickSsid, state.pickIp, state.pickProto];
      labels.forEach((lbl, r) => {
        ctx.fillStyle = '#d4d0e0';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(lbl, 214, 62 + r * 64);
        lists[r]!.forEach((val, c) => {
          const active = picks[r] === val;
          drawBtn(ctx, PN_ROW_BOXES[r]![c]!, val, {
            bg: active ? '#275942' : '#2a3342',
            border: active ? '#5ce079' : '#586d8a',
            active,
          });
        });
      });

      drawBtn(ctx, PN_APPLY_BTN, 'APPLY CONFIG', {
        disabled: !state.pickSsid || !state.pickIp || !state.pickProto,
        bg: '#2b5e3f',
        border: '#6be893',
      });
    } else if (getStage() === 2) {
      const cfg = lockConfigs[state.locksDone]!;
      ctx.fillStyle = '#252330';
      ctx.fillRect(106, 68, 428, 114);
      ctx.strokeStyle = '#5e88b5';
      ctx.lineWidth = 2;
      ctx.strokeRect(106.5, 68.5, 427, 113);
      ctx.fillStyle = '#eef4ff';
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`CONNECTING TO ${reservedIp}:9100`, 320, 108);
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(cfg.label, 320, 144);

      ctx.fillStyle = '#14131c';
      ctx.fillRect(PN_BAR.x, PN_BAR.y, PN_BAR.w, PN_BAR.h);
      ctx.strokeStyle = '#6c7c96';
      ctx.lineWidth = 2;
      ctx.strokeRect(PN_BAR.x + 0.5, PN_BAR.y + 0.5, PN_BAR.w - 1, PN_BAR.h - 1);
      ctx.fillStyle = 'rgba(92, 224, 121, 0.36)';
      ctx.fillRect(PN_BAR.x + cfg.start * PN_BAR.w, PN_BAR.y + 2, cfg.width * PN_BAR.w, PN_BAR.h - 4);
      const cx = PN_BAR.x + cursorT * PN_BAR.w;
      ctx.fillStyle = '#ffeaa7';
      ctx.fillRect(cx - 4, PN_BAR.y - 3, 8, PN_BAR.h + 6);
      ctx.fillStyle = '#d4dce8';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText('CLICK / SPACE TO LOCK HANDSHAKE', 320, PN_BAR.y + 58);
    } else {
      ctx.fillStyle = '#f2ede0';
      ctx.fillRect(148, 66, 344, 134);
      ctx.strokeStyle = '#5ce079';
      ctx.lineWidth = 3;
      ctx.strokeRect(148.5, 66.5, 343, 133);
      ctx.fillStyle = '#1f2833';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PRINTER NETWORK CONFIG REPORT', 320, 98);
      ctx.font = '11px Consolas, monospace';
      ctx.fillText(`SSID: PixelOffice-5G · STATUS: ONLINE`, 320, 128);
      ctx.fillText(`IP: ${reservedIp} · PORT: TCP 9100`, 320, 150);
      drawLed(ctx, 180, 174, 'green', 5);
      ctx.textAlign = 'left';
      ctx.fillText('SPOOLER HANDSHAKE VERIFIED', 194, 178);

      drawBtn(
        ctx,
        PN_TEST_BTN,
        state.pagePrinted ? 'CONFIG PAGE PRINTED ✓' : 'PRINT CONFIG PAGE',
        { disabled: state.pagePrinted, active: state.pagePrinted, bg: '#2b5e3f', border: '#6be893' },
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
    if (state.pagePrinted) return;

    if (getStage() === 1) {
      const lists = [ssids, ips, protos];
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          if (pointInBox(pt, PN_ROW_BOXES[r]![c]!)) {
            const val = lists[r]![c]!;
            if (r === 0) state.pickSsid = val;
            else if (r === 1) state.pickIp = val;
            else state.pickProto = val;
            sfx.hit(1);
            persist();
            syncUi();
            return;
          }
        }
      }
      if (pointInBox(pt, PN_APPLY_BTN) && state.pickSsid && state.pickIp && state.pickProto) {
        if (state.pickSsid !== 'PixelOffice-5G') {
          addMistake('Wrong Wi-Fi SSID! Check the IT Subnet Sheet (PixelOffice-5G).', pt);
          return;
        }
        if (state.pickIp !== reservedIp) {
          addMistake(`IP mismatch or conflict! Use reserved printer IP ${reservedIp}.`, pt);
          return;
        }
        if (state.pickProto !== 'TCP/IP 9100') {
          addMistake('Wrong port/protocol! Select TCP/IP 9100.', pt);
          return;
        }
        state.configApplied = true;
        sfx.lock();
        spawnPopup(popups, 410, 238, 'CONFIG APPLIED ✓', '#7ee098');
        persist();
        syncUi();
      }
      return;
    }

    if (getStage() === 2 && pointInBox(pt, PN_BAR)) {
      tryLock();
      return;
    }

    if (getStage() === 3 && pointInBox(pt, PN_TEST_BTN)) {
      state.pagePrinted = true;
      statusTone = 'ok';
      sfx.lock();
      spawnParticles(particles, 320, 160, 26, ['#5ce079', '#ffeaa7', '#74b9ff']);
      spawnPopup(popups, 320, 140, 'PRINT OK!', '#7ee098');
      persist();
      syncUi();
    }
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.code === 'Space' && getStage() === 2) {
      ev.preventDefault();
      tryLock();
    }
  };

  const onCompleteClick = (): void => {
    if (state.pagePrinted) {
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

// =============================================================================
// 2. SCANNER GLASS & ADF REPAIR (scanner_adf)
// =============================================================================

interface Smudge {
  x: number;
  y: number;
  r: number;
  clean: number; // 0..1
}

interface ScannerState {
  smudgesCleaned: number;
  clipsLocked: number;
  scanPassed: boolean;
  mistakes: number;
}

const GLASS_BOX: Box = { x: 86, y: 66, w: 486, h: 214 };
const DANGER_RAIL: Box = { x: 86, y: 66, w: 44, h: 214 };
const ADF_BAR: Box = { x: 106, y: 214, w: 428, h: 36 };
const SCAN_BTN: Box = { x: 170, y: 236, w: 300, h: 42 };

export const renderScannerAdfPuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_scan_adf`);
  const diff = getDayDifficulty(day, hasToolkit);

  const smudges: Smudge[] = [];
  for (let i = 0; i < 6; i += 1) {
    smudges.push({
      x: 196 + (i % 3) * 124 + (rng() - 0.5) * 44,
      y: 120 + Math.floor(i / 3) * 96 + (rng() - 0.5) * 32,
      r: 22 + rng() * 6,
      clean: 0,
    });
  }

  const state: ScannerState = {
    smudgesCleaned: typeof savedState.smudgesCleaned === 'number' ? savedState.smudgesCleaned : 0,
    clipsLocked: typeof savedState.clipsLocked === 'number' ? savedState.clipsLocked : 0,
    scanPassed: Boolean(savedState.scanPassed),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  if (state.smudgesCleaned >= 6) {
    smudges.forEach((s) => {
      s.clean = 1;
    });
  } else if (Array.isArray(savedState.smudgeVals)) {
    smudges.forEach((s, idx) => {
      const v = savedState.smudgeVals instanceof Array ? savedState.smudgeVals[idx] : undefined;
      if (typeof v === 'number' && Number.isFinite(v)) {
        s.clean = clamp(v, 0, 1);
      }
    });
    state.smudgesCleaned = smudges.filter((s) => s.clean >= 1).length;
  }

  const summary: TicketFixSummary = {
    rootCause: 'Toner smudges on scanner glass & loose ADF feed roller clips',
    actionTaken: 'Scrubbed glass avoiding optical rail, locked 2 ADF roller clips',
    verification: 'Test scan swept cleanly with 0 streaks',
  };

  const persist = (): void => {
    saveState({
      ...state,
      smudgeVals: smudges.map((s) => Number(s.clean.toFixed(2))),
    });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-sc-step="1">1. Scrub Scanner Glass</li>
      <li class="puzzle-step" data-sc-step="2">2. ADF Roller Clips</li>
      <li class="puzzle-step" data-sc-step="3">3. Run Test Scan</li>
    </ul>
    <div class="puzzle-banner" data-sc-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-sc-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-sc-telemetry></div>
    <div data-sc-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-sc-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-sc-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-sc-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-sc-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-sc-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-sc-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-sc-step="1"]'),
    container.querySelector<HTMLElement>('[data-sc-step="2"]'),
    container.querySelector<HTMLElement>('[data-sc-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let scrubbing = false;
  let railCooldown = 0;
  let cursorT = 0;
  let cursorDir = 1;
  let clipGrace = 0;
  const clipConfigs = [
    { label: '1: TOP ROLLER CLIP', start: 0.45, width: clamp(0.24 * diff.zoneMult, 0.16, 0.32), speed: 1.05 * diff.speedMult },
    { label: '2: BOTTOM ROLLER CLIP', start: 0.22, width: clamp(0.19 * diff.zoneMult, 0.15, 0.26), speed: 1.24 * diff.speedMult },
  ];
  let scanProg = -1;
  let shakeTime = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const getStage = (): 1 | 2 | 3 => {
    if (state.smudgesCleaned < 6) return 1;
    if (state.clipsLocked < 2) return 2;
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
      spawnPopup(popups, pt.x, pt.y - 12, 'SENSOR HIT!', '#ff7675');
    }
    persist();
    syncUi();
  };

  const syncUi = (): void => {
    const stage = getStage();
    stepEls.forEach((el, idx) => {
      if (!el) return;
      el.classList.toggle('is-current', stage === idx + 1 && !state.scanPassed);
      el.classList.toggle('is-done', stage > idx + 1 || state.scanPassed);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = 'Stage 1: HOLD & SCRUB all 6 ink smudges to 100% — avoid the red Optical Sensor Rail on the left!';
    } else if (stage === 2) {
      bannerEl.textContent = `Stage 2: Press SPACE or CLICK inside the green zone for ${clipConfigs[state.clipsLocked]!.label}!`;
    } else if (!state.scanPassed) {
      bannerEl.textContent = 'Stage 3: Click RUN TEST SCAN to sweep the glass platen.';
    } else {
      bannerEl.textContent = 'Test scan crystal clear! ADF feeds smoothly.';
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.scanPassed);

    telemetryEl.innerHTML = `
      <span>Smudges Clean: <strong>${state.smudgesCleaned}/6</strong></span>
      <span>ADF Clips: <strong>${state.clipsLocked}/2</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;

    if (state.scanPassed) {
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else {
      completeBtn.disabled = true;
      summaryEl.innerHTML = '';
    }
  };

  const scrubAt = (pt: Point): void => {
    if (getStage() !== 1 || !scrubbing) return;
    if (pointInBox(pt, DANGER_RAIL)) {
      if (railCooldown <= 0) {
        railCooldown = 0.85;
        addMistake('Avoid the left red Optical Sensor Rail while scrubbing!', pt);
      }
      return;
    }
    let cleanedNow = 0;
    smudges.forEach((s) => {
      if (s.clean >= 1) {
        cleanedNow += 1;
        return;
      }
      if (distance(pt, { x: s.x, y: s.y }) <= s.r + 16) {
        const prev = s.clean;
        s.clean = clamp(s.clean + 0.14, 0, 1);
        if (s.clean >= 1 && prev < 1) {
          sfx.hit(1);
          spawnParticles(particles, s.x, s.y, 10, ['#74b9ff', '#ffffff', '#5ce079']);
          spawnPopup(popups, s.x, s.y - 16, 'CLEAN ✓', '#7ee098');
        }
      }
      if (s.clean >= 1) cleanedNow += 1;
    });
    if (cleanedNow !== state.smudgesCleaned) {
      state.smudgesCleaned = cleanedNow;
      persist();
      syncUi();
    }
  };

  const tryLockClip = (): void => {
    if (getStage() !== 2 || clipGrace > 0) return;
    const cfg = clipConfigs[state.clipsLocked]!;
    if (isTimingHit(cursorT, cfg.start, cfg.width, ADF_BAR.w)) {
      state.clipsLocked += 1;
      statusMsg = '';
      statusTone = 'neutral';
      cursorT = 0;
      cursorDir = 1;
      clipGrace = 0.3;
      sfx.lock();
      spawnParticles(particles, ADF_BAR.x + cursorT * ADF_BAR.w, ADF_BAR.y, 18, ['#5ce079', '#ffeaa7']);
      spawnPopup(popups, 320, ADF_BAR.y - 16, 'CLIP LOCKED ✓', '#7ee098');
      persist();
      syncUi();
    } else {
      addMistake(`Missed zone for ${cfg.label}!`, {
        x: ADF_BAR.x + cursorT * ADF_BAR.w,
        y: ADF_BAR.y,
      });
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    if (railCooldown > 0) railCooldown = Math.max(0, railCooldown - dt);

    if (getStage() === 2) {
      if (clipGrace > 0) clipGrace = Math.max(0, clipGrace - dt);
      const cfg = clipConfigs[state.clipsLocked]!;
      cursorT += cursorDir * dt * cfg.speed;
      if (cursorT >= 1) {
        cursorT = 1;
        cursorDir = -1;
      } else if (cursorT <= 0) {
        cursorT = 0;
        cursorDir = 1;
      }
    }

    if (scanProg >= 0 && !state.scanPassed) {
      scanProg += dt * 0.72;
      if (scanProg >= 1) {
        scanProg = 1;
        state.scanPassed = true;
        statusTone = 'ok';
        sfx.lock();
        spawnParticles(particles, 320, 140, 26, ['#5ce079', '#74b9ff', '#ffeaa7']);
        spawnPopup(popups, 320, 120, 'SCAN CRISP ✓', '#7ee098');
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

    drawPrintBg(ctx);
    drawTag(ctx, 18, 12, 'SCANNER GLASS & ADF BENCH', '#332940', '#eed8ff');
    drawTag(ctx, 444, 12, `STAGE ${getStage()}/3`, '#1e3c4c', '#a8f0ff');

    if (getStage() === 1) {
      // Scanner glass platen
      ctx.fillStyle = '#243440';
      ctx.fillRect(GLASS_BOX.x, GLASS_BOX.y, GLASS_BOX.w, GLASS_BOX.h);
      ctx.strokeStyle = '#6da7bd';
      ctx.lineWidth = 2;
      ctx.strokeRect(GLASS_BOX.x + 0.5, GLASS_BOX.y + 0.5, GLASS_BOX.w - 1, GLASS_BOX.h - 1);

      // Danger rail
      ctx.fillStyle = '#692626';
      ctx.fillRect(DANGER_RAIL.x, DANGER_RAIL.y, DANGER_RAIL.w, DANGER_RAIL.h);
      ctx.strokeStyle = '#ff7675';
      ctx.lineWidth = 2;
      ctx.strokeRect(DANGER_RAIL.x + 0.5, DANGER_RAIL.y + 0.5, DANGER_RAIL.w - 1, DANGER_RAIL.h - 1);
      ctx.save();
      ctx.translate(DANGER_RAIL.x + 22, DANGER_RAIL.y + DANGER_RAIL.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#ffd6d6';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OPTICAL SENSOR RAIL — AVOID', 0, 3);
      ctx.restore();

      // Smudges
      smudges.forEach((s) => {
        if (s.clean >= 1) return;
        ctx.fillStyle = `rgba(38, 32, 36, ${0.85 * (1 - s.clean)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(180, 150, 120, ${0.7 * (1 - s.clean)})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#f2ede0';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${Math.round(s.clean * 100)}%`, s.x, s.y + 3);
      });
    } else if (getStage() === 2) {
      const cfg = clipConfigs[state.clipsLocked]!;
      ctx.fillStyle = '#252330';
      ctx.fillRect(106, 68, 428, 114);
      ctx.strokeStyle = '#6da7bd';
      ctx.lineWidth = 2;
      ctx.strokeRect(106.5, 68.5, 427, 113);
      ctx.fillStyle = '#eef4ff';
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('ADF PAPER FEED ROLLER ASSEMBLY', 320, 108);
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(cfg.label, 320, 144);

      ctx.fillStyle = '#14131c';
      ctx.fillRect(ADF_BAR.x, ADF_BAR.y, ADF_BAR.w, ADF_BAR.h);
      ctx.strokeStyle = '#6c7c96';
      ctx.lineWidth = 2;
      ctx.strokeRect(ADF_BAR.x + 0.5, ADF_BAR.y + 0.5, ADF_BAR.w - 1, ADF_BAR.h - 1);
      ctx.fillStyle = 'rgba(92, 224, 121, 0.36)';
      ctx.fillRect(ADF_BAR.x + cfg.start * ADF_BAR.w, ADF_BAR.y + 2, cfg.width * ADF_BAR.w, ADF_BAR.h - 4);
      const cx = ADF_BAR.x + cursorT * ADF_BAR.w;
      ctx.fillStyle = '#ffeaa7';
      ctx.fillRect(cx - 4, ADF_BAR.y - 3, 8, ADF_BAR.h + 6);
    } else {
      ctx.fillStyle = '#1e2c36';
      ctx.fillRect(96, 68, 448, 146);
      ctx.strokeStyle = '#63d2e8';
      ctx.lineWidth = 2;
      ctx.strokeRect(96.5, 68.5, 447, 145);

      // Animated document preview lines
      ctx.fillStyle = 'rgba(235, 245, 250, 0.25)';
      for (let i = 0; i < 6; i += 1) {
        ctx.fillRect(134, 92 + i * 18, 368 - (i % 2) * 58, 7);
      }

      if (scanProg >= 0) {
        const bx = 96 + clamp(scanProg, 0, 1) * 442;
        ctx.fillStyle = 'rgba(99, 232, 255, 0.85)';
        ctx.fillRect(bx, 69, 8, 144);
      }

      drawBtn(
        ctx,
        SCAN_BTN,
        state.scanPassed ? 'TEST SCAN PASSED ✓' : scanProg >= 0 ? 'SCANNING...' : 'RUN TEST SCAN',
        {
          disabled: state.scanPassed || scanProg >= 0,
          active: state.scanPassed,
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
    scrubbing = true;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic events
    }
    const hadStatus = statusMsg.length > 0;
    statusMsg = '';
    statusTone = 'neutral';
    if (hadStatus) syncUi();
    if (state.scanPassed) return;

    if (getStage() === 1) {
      scrubAt(pt);
      return;
    }
    if (getStage() === 2 && pointInBox(pt, ADF_BAR)) {
      tryLockClip();
      return;
    }
    if (getStage() === 3 && pointInBox(pt, SCAN_BTN) && scanProg < 0) {
      scanProg = 0;
      sfx.hit(1);
    }
  };

  const onPointerMove = (ev: PointerEvent): void => {
    if (!scrubbing || getStage() !== 1) return;
    scrubAt(getCanvasPoint(canvas, ev));
  };

  const onPointerUp = (ev?: PointerEvent): void => {
    if (scrubbing && getStage() === 1) {
      persist();
    }
    scrubbing = false;
    if (ev && canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
  };

  const onWindowBlur = (): void => {
    if (scrubbing && getStage() === 1) {
      persist();
    }
    scrubbing = false;
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.code === 'Space' && getStage() === 2) {
      ev.preventDefault();
      tryLockClip();
    }
  };

  const onCompleteClick = (): void => {
    if (state.scanPassed) {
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
    window.removeEventListener('blur', onWindowBlur);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
