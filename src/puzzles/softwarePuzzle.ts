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
import { renderBiosBootPuzzle, renderPhishingPuzzle } from './softwareSpecialPuzzles';
import { renderBiosUpdatePuzzle, renderOsInstallPuzzle } from './softwareNewPuzzles';
import type { PuzzleRenderer } from './puzzleHost';

interface TermEntry {
  text: string;
  kind: 'cmd' | 'info' | 'err' | 'ok';
}

interface ProcTile {
  name: string;
  isRogue: boolean;
  timer: number;
  maxTimer: number;
  flash: number;
}

interface PacketBlock {
  lane: number;
  y: number;
  speed: number;
  good: boolean;
  label: string;
}

interface SoftwareState {
  roguesKilled: number;
  driverPicked: boolean;
  packetsCaught: number;
  termStep: number;
  fixed: boolean;
  verified: boolean;
  mistakes: number;
}

const CANVAS_W = 640;
const CANVAS_H = 340;

const SAFE_PROC_NAMES: readonly string[] = [
  'DesktopShell.exe',
  'SystemAuthSvc.exe',
  'KernelCore.sys',
  'OfficeMail.exe',
  'PrintSpooler.exe',
  'ClockTray.exe',
  'WinAudio.dll',
  'NetHelper.exe',
  'FontCache.sys',
];

const DRIVER_BOXES: readonly Box[] = [
  { x: 64, y: 122, w: 244, h: 68 },
  { x: 332, y: 122, w: 244, h: 68 },
  { x: 64, y: 206, w: 244, h: 68 },
  { x: 332, y: 206, w: 244, h: 68 },
];

const DRIVER_DEFS: readonly { id: string; name: string; meta: string; correct: boolean; reason: string }[] = [
  { id: 'audio_ok', name: 'AudioHD_x64_WHQL.drv', meta: 'VEN_10EC · 64-bit · Signed', correct: true, reason: '' },
  { id: 'audio_x86', name: 'AudioHD_x86_WHQL.drv', meta: 'VEN_10EC · 32-bit · Signed', correct: false, reason: 'Architecture mismatch! PixelOS requires 64-bit (x64).' },
  { id: 'audio_beta', name: 'AudioHD_x64_Beta.drv', meta: 'VEN_10EC · 64-bit · Unsigned', correct: false, reason: 'Blocked: unsigned beta driver fails WHQL policy!' },
  { id: 'audio_ven', name: 'AudioChip_x64_WHQL.drv', meta: 'VEN_8086 · 64-bit · Signed', correct: false, reason: 'Vendor ID mismatch! Device requires VEN_10EC.' },
];

// 2x2 grid for shuffled terminal commands (includes destructive decoy!)
const TERM_BOXES: readonly Box[] = [
  { x: 52, y: 178, w: 256, h: 30 },
  { x: 332, y: 178, w: 256, h: 30 },
  { x: 52, y: 214, w: 256, h: 30 },
  { x: 332, y: 214, w: 256, h: 30 },
];

const TERM_DEFS: readonly { keyNum: 1 | 2 | 3 | 4; stepRequired: number; label: string; isDecoy?: boolean }[] = [
  { keyNum: 1, stepRequired: 0, label: 'svc status calendar-sync' },
  { keyNum: 2, stepRequired: 1, label: 'svc restart calendar-sync' },
  { keyNum: 3, stepRequired: 2, label: 'svc verify --sync' },
  { keyNum: 4, stepRequired: -1, label: 'svc purge --all', isDecoy: true },
];

const TERM_SYNC_BAR: Box = { x: 108, y: 248, w: 424, h: 36 };
const TERM_SYNC_CONFIGS: readonly { speed: number; zoneStart: number; zoneWidth: number }[] = [
  { speed: 1.0, zoneStart: 0.56, zoneWidth: 0.24 },
  { speed: 1.2, zoneStart: 0.24, zoneWidth: 0.2 },
  { speed: 1.34, zoneStart: 0.62, zoneWidth: 0.18 },
];

const LANE_COUNT = 4;
const BUS_X = 88;
const BUS_W = 464;
const LANE_W = BUS_W / LANE_COUNT;
const TRAY_W = 92;
const TRAY_Y = 266;

function readInitialState(saved: Record<string, unknown>): SoftwareState {
  const killsRaw = typeof saved.roguesKilled === 'number' ? saved.roguesKilled : 0;
  const packetsRaw = typeof saved.packetsCaught === 'number' ? saved.packetsCaught : 0;
  const termRaw = typeof saved.termStep === 'number' ? saved.termStep : 0;
  const mistakesRaw = typeof saved.mistakes === 'number' ? saved.mistakes : 0;

  return {
    roguesKilled: clamp(Math.floor(killsRaw), 0, 7),
    driverPicked: Boolean(saved.driverPicked),
    packetsCaught: clamp(Math.floor(packetsRaw), 0, 7),
    termStep: clamp(Math.floor(termRaw), 0, 3),
    fixed: Boolean(saved.fixed),
    verified: Boolean(saved.verified),
    mistakes: Math.max(0, Math.floor(mistakesRaw)),
  };
}

function getSummary(variant: string, templateId: string): TicketFixSummary {
  if (variant === 'install_driver') {
    return {
      rootCause: 'Missing Audio Device Driver',
      actionTaken: 'Installed AudioHD_x64_WHQL.drv via Kernel Packet Catch',
      verification: 'Audio Device Detected & Healthy',
    };
  }
  if (variant === 'restart_service') {
    return {
      rootCause: 'Stopped Background Sync Service',
      actionTaken: 'Diagnosed, Restarted & Synced calendar-sync in Terminal',
      verification: 'Service Running & 14 Events Synced',
    };
  }
  const processName = templateId === 'sw_toby_lag' ? 'FastPDFHelper.exe' : 'SpreadsheetPro.exe';
  return {
    rootCause: `Runaway High-CPU Process (${processName})`,
    actionTaken: 'Terminated Rogue Process Wave via Task Manager',
    verification: 'CPU Waveform Dropped to Normal (~11%)',
  };
}

function getTileBox(idx: number): Box {
  const col = idx % 3;
  const row = Math.floor(idx / 3);
  return {
    x: 42 + col * 190,
    y: 120 + row * 68,
    w: 176,
    h: 58,
  };
}

export const renderSoftwarePuzzle: PuzzleRenderer = (ctx) => {
  if (ctx.ticket.puzzleVariant === 'phishing_inspect') {
    return renderPhishingPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'bios_boot') {
    return renderBiosBootPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'bios_update') {
    return renderBiosUpdatePuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'os_install') {
    return renderOsInstallPuzzle(ctx);
  }
  return renderClassicSoftwarePuzzle(ctx);
};

const renderClassicSoftwarePuzzle: PuzzleRenderer = ({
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
  const hogName = ticket.templateId === 'sw_toby_lag' ? 'FastPDFHelper.exe' : 'SpreadsheetPro.exe';
  const summary = getSummary(variant, ticket.templateId);
  const diff = getDayDifficulty(day, hasToolkit);
  const rng = seededRng(`${ticket.id}_${day}`);

  // Seeded shuffle for driver cards & terminal command buttons
  const driverOrder = DRIVER_DEFS.slice();
  for (let i = driverOrder.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = driverOrder[i]!;
    driverOrder[i] = driverOrder[j]!;
    driverOrder[j] = tmp;
  }
  const driverFiles = driverOrder.map((d, idx) => ({ ...d, box: DRIVER_BOXES[idx]! }));

  const termOrder = TERM_DEFS.slice();
  for (let i = termOrder.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = termOrder[i]!;
    termOrder[i] = termOrder[j]!;
    termOrder[j] = tmp;
  }
  const termButtons = termOrder.map((t, idx) => ({
    ...t,
    keyNum: (idx + 1) as 1 | 2 | 3 | 4,
    label: `[${idx + 1}] ${t.label}`,
    box: TERM_BOXES[idx]!,
  }));

  const termSyncConfigs = TERM_SYNC_CONFIGS.map((cfg) => {
    const zoneWidth = clamp(cfg.zoneWidth * diff.zoneMult, 0.15, 0.28);
    const zoneStart = clamp(0.1 + rng() * (0.8 - zoneWidth), 0.1, 0.9 - zoneWidth);
    return {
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
  let lastSummaryShown = false;

  // Shared juice
  let shakeTime = 0;
  let shakeIntensity = 0;
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let hint = '';

  // Kill process state
  const tiles: (ProcTile & { expiredGrace: number })[] = Array.from({ length: 9 }, (_, i) => ({
    name: SAFE_PROC_NAMES[i] ?? 'System.exe',
    isRogue: false,
    timer: 0,
    maxTimer: 3.6,
    flash: 0,
    expiredGrace: 0,
  }));
  const cpuHistory: number[] = Array.from({ length: 48 }, () =>
    variant === 'kill_process' && !state.fixed ? 92 + Math.random() * 7 : 10 + Math.random() * 4,
  );
  let graphTick = 0;
  let rogueSpawnCooldown = 0.35;
  let killCombo = 0;
  let bsodFlash = 0;

  // Driver packet catcher state
  let trayX = 320;
  let leftHeld = false;
  let rightHeld = false;
  const packets: PacketBlock[] = [];
  let packetSpawnTimer = 0.4;
  let catchCombo = 0;

  // Terminal state
  const termLogs: TermEntry[] = [
    { text: 'PixelOS IT Console v2.1 ready. Pick commands in proper order.', kind: 'info' },
  ];
  if (state.termStep >= 1) {
    termLogs.push({ text: '> svc status calendar-sync', kind: 'cmd' });
    termLogs.push({ text: '[ERR] calendar-sync is STOPPED (code 143)', kind: 'err' });
  }
  if (state.termStep >= 2) {
    termLogs.push({ text: '> svc restart calendar-sync', kind: 'cmd' });
    termLogs.push({ text: '[INFO] Starting calendar-sync daemon... PID 614 active.', kind: 'info' });
  }
  if (state.termStep >= 3) {
    termLogs.push({ text: '> svc verify --sync', kind: 'cmd' });
    termLogs.push({ text: '[OK] Calendar sync healthy (14 events synced).', kind: 'ok' });
  }
  let termArmedStep: number | null = null;
  let termCursor = 0;
  let termDir = 1;

  const isKillActive = (): boolean => variant === 'kill_process' && !state.fixed;
  const isPacketActive = (): boolean =>
    variant === 'install_driver' && state.driverPicked && !state.fixed;
  const isTermTimingActive = (): boolean =>
    variant === 'restart_service' && termArmedStep !== null && !state.fixed;
  const isMinigameActive = (): boolean =>
    isKillActive() || isPacketActive() || isTermTimingActive();

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  const persist = (): void => {
    saveState({
      roguesKilled: state.roguesKilled,
      driverPicked: state.driverPicked,
      packetsCaught: state.packetsCaught,
      termStep: state.termStep,
      fixed: state.fixed,
      verified: state.verified,
      mistakes: state.mistakes,
    });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-sw-step="1">1. Diagnose &amp; Fix in PixelOS 98</li>
      <li class="puzzle-step" data-sw-step="2">2. Confirm Healthy Status</li>
    </ul>
    <div class="puzzle-banner" data-sw-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-sw-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-sw-telemetry></div>
    <div data-sw-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--primary" data-sw-verify disabled>
        Confirm Healthy Status
      </button>
      <button type="button" class="puzzle-btn puzzle-btn--success" data-sw-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-sw-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-sw-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-sw-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-sw-summary]');
  const verifyBtn = container.querySelector<HTMLButtonElement>('[data-sw-verify]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-sw-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-sw-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-sw-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !verifyBtn || !completeBtn) {
    throw new Error('Failed to mount Software puzzle canvas.');
  }

  const getBannerText = (): string => {
    if (hint) return hint;
    if (state.verified) return 'Desktop health confirmed! Review your grade and complete repair.';
    if (state.fixed) return 'Software fault resolved! Click Confirm Healthy Status (or press Space).';
    if (variant === 'kill_process') {
      return 'Snipe red rogue processes (Click or press 1–9) — avoid green system apps!';
    }
    if (variant === 'install_driver') {
      return !state.driverPicked
        ? 'Check hardware ID (VEN_10EC · x64 · WHQL Signed) and pick the exact driver!'
        : 'Catch 7 green AUDIO packets (Mouse or A/D / ← →) — dodge red corrupt blocks!';
    }
    return termArmedStep !== null
      ? 'Tap Click or Space inside the green [SYNC] window to execute the command!'
      : 'Inspect the daemon state, bring it back online, and verify sync (avoid destructive commands).';
  };

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    if (variant === 'kill_process') {
      const cpuNow = Math.round(cpuHistory[cpuHistory.length - 1] ?? (state.fixed ? 11 : 94));
      telemetryEl.innerHTML = `
        <span>CPU: <strong>${cpuNow}%</strong></span>
        <span>Terminated: <strong>${state.roguesKilled} / 7</strong></span>
        <span>Combo: <strong>x${killCombo}</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else if (variant === 'install_driver') {
      const pct = Math.round((state.packetsCaught / 7) * 100);
      telemetryEl.innerHTML = `
        <span>Driver: <strong>${state.driverPicked ? 'AudioHD_x64_WHQL' : 'Select Pack'}</strong></span>
        <span>Packets: <strong>${state.packetsCaught} / 7 (${pct}%)</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else {
      telemetryEl.innerHTML = `
        <span>Terminal Step: <strong>${state.termStep} / 3</strong></span>
        <span>Status: <strong>${state.fixed ? 'RUNNING · SYNCED' : termArmedStep !== null ? 'AWAITING SYNC' : 'STOPPED'}</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    }
  };

  const syncUiChrome = (): void => {
    step1El?.classList.toggle('is-done', state.fixed);
    step1El?.classList.toggle('is-current', !state.fixed);
    step2El?.classList.toggle('is-done', state.verified);
    step2El?.classList.toggle('is-current', state.fixed && !state.verified);

    bannerEl.textContent = getBannerText();
    bannerEl.className = `puzzle-banner${state.verified ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', !state.verified);

    syncTelemetry();

    verifyBtn.disabled = !state.fixed || state.verified;
    verifyBtn.textContent = state.verified ? 'Status Verified' : 'Confirm Healthy Status';
    completeBtn.disabled = !state.verified;

    if (state.verified && !lastSummaryShown) {
      lastSummaryShown = true;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else if (!state.verified && lastSummaryShown) {
      lastSummaryShown = false;
      summaryEl.innerHTML = '';
    }
  };

  const spawnRogue = (): void => {
    const activeCount = tiles.filter((t) => t.isRogue).length;
    if (activeCount >= 2) return;
    const freeIndices: number[] = [];
    tiles.forEach((t, idx) => {
      if (!t.isRogue) freeIndices.push(idx);
    });
    if (freeIndices.length === 0) return;
    const pick = freeIndices[Math.floor(Math.random() * freeIndices.length)]!;
    const tile = tiles[pick];
    if (!tile) return;
    tile.isRogue = true;
    tile.maxTimer = Math.max(1.9, 2.75 / diff.speedMult);
    tile.timer = tile.maxTimer;
  };

  const clickProcTile = (idx: number): void => {
    if (!isKillActive() || bsodFlash > 0) return;
    const tile = tiles[idx];
    const box = getTileBox(idx);
    if (!tile) return;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;

    if (tile.isRogue) {
      tile.isRogue = false;
      tile.timer = 0;
      tile.flash = 0.25;
      state.roguesKilled += 1;
      killCombo += 1;
      hint = '';
      sfx.hit(killCombo - 1);
      spawnParticles(particles, cx, cy, 16, ['#5ce079', '#ffe07d', '#ff695e']);
      spawnPopup(popups, cx, box.y + 10, killCombo >= 2 ? `KILLED! x${killCombo}` : 'KILLED!', '#85f29f', 0.85);
      if (state.roguesKilled >= 7) {
        state.fixed = true;
        for (const t of tiles) t.isRogue = false;
        sfx.lock();
        spawnPopup(popups, 320, 148, 'CPU NORMALIZED!', '#ffe07d', 1.25);
      }
      persist();
      syncUiChrome();
    } else {
      if (tile.expiredGrace > 0) return;
      state.mistakes += 1;
      killCombo = 0;
      bsodFlash = 0.6;
      hint = `Whoa! ${tile.name} is a safe system process — only kill red rogue tiles!`;
      sfx.miss();
      triggerShake(8, 0.28);
      spawnPopup(popups, cx, box.y + 12, 'SYSTEM APP!', '#ff9c94', 0.9);
      persist();
      syncUiChrome();
    }
  };

  const pickTermCommand = (btnIdx: number): void => {
    if (variant !== 'restart_service' || state.fixed || termArmedStep !== null) return;
    const btn = termButtons[btnIdx];
    if (!btn) return;
    if (btn.isDecoy) {
      state.mistakes += 1;
      const errMsg = '[ERR] Blocked destructive command! Never purge active service configs.';
      termLogs.push({ text: errMsg, kind: 'err' });
      if (termLogs.length > 5) termLogs.shift();
      hint = errMsg;
      sfx.tear();
      triggerShake(7, 0.25);
      spawnPopup(popups, btn.box.x + btn.box.w / 2, btn.box.y - 6, 'BLOCKED!', '#ff9c94', 0.9);
      persist();
      syncUiChrome();
      return;
    }
    if (btn.stepRequired < state.termStep) {
      return;
    }
    if (btn.stepRequired === state.termStep) {
      termArmedStep = state.termStep;
      termCursor = 0;
      termDir = 1;
      hint = '';
      sfx.hit(0);
      syncUiChrome();
    } else {
      state.mistakes += 1;
      const errMsg =
        state.termStep === 0
          ? '[ERR] Inspect service status before changing or verifying it!'
          : '[ERR] Service is still STOPPED — restart it before verifying!';
      termLogs.push({ text: errMsg, kind: 'err' });
      if (termLogs.length > 5) termLogs.shift();
      hint = errMsg;
      sfx.miss();
      triggerShake(6, 0.22);
      spawnPopup(popups, btn.box.x + btn.box.w / 2, btn.box.y - 8, 'WRONG ORDER!', '#ff9c94', 0.85);
      persist();
      syncUiChrome();
    }
  };

  const attemptTermSyncLock = (): void => {
    if (!isTermTimingActive() || termArmedStep === null) return;
    const cfg = termSyncConfigs[termArmedStep] ?? termSyncConfigs[0]!;
    const hit = isTimingHit(
      termCursor,
      cfg.zoneStart,
      cfg.zoneWidth,
      TERM_SYNC_BAR.w,
    );
    const cx = TERM_SYNC_BAR.x + termCursor * TERM_SYNC_BAR.w;

    if (hit) {
      const doneStep = termArmedStep;
      termArmedStep = null;
      state.termStep = doneStep + 1;
      hint = '';
      sfx.hit(doneStep);
      spawnParticles(particles, cx, TERM_SYNC_BAR.y + 18, 16, ['#5ce079', '#ffe07d', '#fffdf8']);
      if (doneStep === 0) {
        termLogs.push({ text: '> svc status calendar-sync', kind: 'cmd' });
        termLogs.push({ text: '[ERR] calendar-sync is STOPPED (code 143)', kind: 'err' });
        spawnPopup(popups, 320, 232, 'STATUS CHECKED!', '#85f29f', 0.85);
      } else if (doneStep === 1) {
        termLogs.push({ text: '> svc restart calendar-sync', kind: 'cmd' });
        termLogs.push({ text: '[INFO] Daemon restarted... PID 614 active.', kind: 'info' });
        spawnPopup(popups, 320, 232, 'RESTARTED!', '#85f29f', 0.85);
      } else {
        termLogs.push({ text: '> svc verify --sync', kind: 'cmd' });
        termLogs.push({ text: '[OK] Calendar sync healthy (14 events synced).', kind: 'ok' });
        state.fixed = true;
        sfx.lock();
        spawnPopup(popups, 320, 148, 'SYNC VERIFIED!', '#ffe07d', 1.2);
      }
      while (termLogs.length > 5) termLogs.shift();
      persist();
      syncUiChrome();
    } else {
      state.mistakes += 1;
      termLogs.push({ text: '[WARN] Sync timeout — retry lock!', kind: 'err' });
      while (termLogs.length > 5) termLogs.shift();
      hint = 'Missed the [SYNC] window — tap Click or Space inside the green zone!';
      sfx.miss();
      triggerShake(6, 0.24);
      spawnParticles(particles, cx, TERM_SYNC_BAR.y + 18, 12, ['#ff695e', '#f5be49']);
      spawnPopup(popups, 320, 232, 'SYNC TIMEOUT!', '#ff9c94', 0.85);
      persist();
      syncUiChrome();
    }
  };

  // --- Drawing helpers ---
  const drawCrtFrame = (title: string, statusLed: 'green' | 'amber' | 'red'): void => {
    ctx.fillStyle = '#18242b';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = '#2c4654';
    ctx.fillRect(14, 14, CANVAS_W - 28, CANVAS_H - 28);
    ctx.strokeStyle = '#10181d';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, CANVAS_W - 28, CANVAS_H - 28);

    // Title bar
    ctx.fillStyle = '#1c2b33';
    ctx.fillRect(20, 20, CANVAS_W - 40, 28);
    drawLed(ctx, 36, 34, statusLed, 5);
    ctx.fillStyle = '#e8f5fa';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(title, 50, 38);
  };

  const drawKillProcessScene = (): void => {
    drawCrtFrame(
      state.fixed ? 'PixelOS 98 — Task Manager [CPU NORMAL]' : 'PixelOS 98 — Process Defender',
      state.fixed ? 'green' : 'red',
    );

    // CPU Waveform strip
    ctx.fillStyle = '#0d1a16';
    ctx.fillRect(42, 54, 556, 56);
    ctx.strokeStyle = 'rgba(72, 168, 128, 0.2)';
    ctx.lineWidth = 1;
    for (let gx = 42; gx < 598; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, 54);
      ctx.lineTo(gx, 110);
      ctx.stroke();
    }
    const isHigh = !state.fixed;
    const stepX = 556 / Math.max(1, cpuHistory.length - 1);
    ctx.strokeStyle = isHigh ? '#ff695e' : '#5ce079';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    cpuHistory.forEach((v, i) => {
      const px = 42 + i * stepX;
      const py = 106 - (v / 100) * 46;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    const cpuNow = Math.round(cpuHistory[cpuHistory.length - 1] ?? 11);
    drawTag(ctx, 48, 60, `CPU ${cpuNow}%`, '#10241d', isHigh ? '#ff9c94' : '#85f29f');
    drawTag(ctx, 466, 60, `KILLED ${state.roguesKilled} / 7`, '#10241d', '#ffe07d');

    // 3x3 Process Grid
    for (let i = 0; i < 9; i += 1) {
      const tile = tiles[i]!;
      const box = getTileBox(i);
      const jitterX = tile.isRogue ? Math.sin(elapsed * 32 + i) * 2 : 0;

      ctx.fillStyle = tile.isRogue ? '#471e1e' : tile.flash > 0 ? '#27593c' : '#183028';
      ctx.fillRect(box.x + jitterX, box.y, box.w, box.h);
      ctx.strokeStyle = tile.isRogue ? '#ff695e' : '#4a8569';
      ctx.lineWidth = tile.isRogue ? 3 : 2;
      ctx.strokeRect(box.x + jitterX, box.y, box.w, box.h);

      // Key badge
      ctx.fillStyle = '#0e1a15';
      ctx.fillRect(box.x + 6 + jitterX, box.y + 6, 18, 18);
      ctx.fillStyle = tile.isRogue ? '#ffe07d' : '#85c9a7';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), box.x + 15 + jitterX, box.y + 19);
      ctx.textAlign = 'left';

      ctx.fillStyle = tile.isRogue ? '#ffd2ce' : '#d8f2e4';
      ctx.font = 'bold 10.5px Consolas, monospace';
      const label = tile.isRogue ? hogName : tile.name;
      ctx.fillText(label.length > 17 ? `${label.slice(0, 16)}…` : label, box.x + 28 + jitterX, box.y + 20);

      ctx.fillStyle = tile.isRogue ? '#ff8b80' : '#7ac29b';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.fillText(tile.isRogue ? '99% CPU · KILL!' : 'SYSTEM · OK', box.x + 10 + jitterX, box.y + 40);

      if (tile.isRogue) {
        const pct = clamp(tile.timer / tile.maxTimer, 0, 1);
        ctx.fillStyle = '#1f0d0d';
        ctx.fillRect(box.x + 8 + jitterX, box.y + 47, box.w - 16, 6);
        ctx.fillStyle = pct < 0.35 ? '#ff5247' : '#f5be49';
        ctx.fillRect(box.x + 8 + jitterX, box.y + 47, Math.round((box.w - 16) * pct), 6);
      }
    }

    if (bsodFlash > 0) {
      ctx.fillStyle = 'rgba(20, 62, 168, 0.9)';
      ctx.fillRect(42, 118, 556, 200);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(':(  BSOD RECOVERED', 320, 198);
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText('Protected system process restored — kill RED rogues only!', 320, 232);
      ctx.textAlign = 'left';
    }

    if (state.fixed) {
      drawTag(ctx, 184, 198, 'ALL ROGUES TERMINATED · HEALTHY', '#122e1d', '#85f29f');
    }
  };

  const drawInstallDriverScene = (): void => {
    drawCrtFrame(
      state.fixed
        ? 'PixelOS 98 — Audio Ready!'
        : state.driverPicked
          ? 'PixelOS 98 — Kernel Packet Catcher'
          : 'PixelOS 98 — Device Manager (E:\\Drivers)',
      state.fixed ? 'green' : 'amber',
    );

    if (!state.driverPicked) {
      ctx.fillStyle = '#3b211e';
      ctx.fillRect(64, 62, 512, 42);
      ctx.strokeStyle = '#e06c60';
      ctx.lineWidth = 2;
      ctx.strokeRect(64, 62, 512, 42);
      ctx.fillStyle = '#ffccc7';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.fillText('⚠ Audio Device · VEN_10EC · PixelOS x64 · WHQL Signed Only', 80, 87);

      for (const drv of driverFiles) {
        ctx.fillStyle = '#f2ede0';
        ctx.fillRect(drv.box.x, drv.box.y, drv.box.w, drv.box.h);
        ctx.strokeStyle = '#3b4f5c';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(drv.box.x, drv.box.y, drv.box.w, drv.box.h);

        // Identical slate floppy icon (no green giveaway!)
        ctx.fillStyle = '#4a6273';
        ctx.fillRect(drv.box.x + 12, drv.box.y + 14, 30, 38);
        ctx.fillStyle = '#dce6ed';
        ctx.fillRect(drv.box.x + 18, drv.box.y + 16, 18, 12);

        ctx.fillStyle = '#1f2930';
        ctx.font = 'bold 11.5px Consolas, monospace';
        ctx.fillText(drv.name, drv.box.x + 50, drv.box.y + 30);
        ctx.fillStyle = '#5a6870';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.fillText(drv.meta, drv.box.x + 50, drv.box.y + 50);
      }

      ctx.fillStyle = '#d4e8f2';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('MATCH VENDOR ID, ARCHITECTURE & SIGNATURE POLICY', 320, 302);
      ctx.textAlign = 'left';
      return;
    }

    if (state.fixed) {
      // Celebratory Audio Equalizer
      ctx.fillStyle = '#0e1f1c';
      ctx.fillRect(64, 68, 512, 224);
      ctx.strokeStyle = '#5ce079';
      ctx.lineWidth = 3;
      ctx.strokeRect(64, 68, 512, 224);
      for (let i = 0; i < 12; i += 1) {
        const bh = 32 + Math.abs(Math.sin(elapsed * 6 + i * 0.7)) * 108;
        ctx.fillStyle = i % 2 === 0 ? '#5ce079' : '#79e8b8';
        ctx.fillRect(102 + i * 37, 240 - bh, 24, bh);
      }
      drawTag(ctx, 198, 92, 'AUDIOHD_V2.4.DRV ACTIVE · 100%', '#143322', '#9df2b8');
      return;
    }

    // 4-Lane Kernel Packet Catcher
    ctx.fillStyle = '#101b21';
    ctx.fillRect(BUS_X, 58, BUS_W, 248);
    ctx.strokeStyle = '#3c5e6e';
    ctx.lineWidth = 2;
    ctx.strokeRect(BUS_X, 58, BUS_W, 248);

    // Lane dividers
    ctx.strokeStyle = 'rgba(110, 178, 204, 0.2)';
    ctx.lineWidth = 2;
    for (let l = 1; l < LANE_COUNT; l += 1) {
      const lx = BUS_X + l * LANE_W;
      ctx.beginPath();
      ctx.moveTo(lx, 58);
      ctx.lineTo(lx, 306);
      ctx.stroke();
    }

    // Progress bar at top
    drawTag(ctx, 24, 58, `${state.packetsCaught}/7`, '#10241d', '#85f29f');
    const barPct = state.packetsCaught / 7;
    ctx.fillStyle = '#10241d';
    ctx.fillRect(BUS_X + 8, 64, BUS_W - 16, 12);
    ctx.fillStyle = '#5ce079';
    ctx.fillRect(BUS_X + 10, 66, Math.round((BUS_W - 20) * barPct), 8);

    // Falling packets
    for (const pkt of packets) {
      const px = BUS_X + pkt.lane * LANE_W + 18;
      ctx.fillStyle = pkt.good ? '#2d7a47' : '#732926';
      ctx.fillRect(px, pkt.y, LANE_W - 36, 30);
      ctx.strokeStyle = pkt.good ? '#79f29b' : '#ff695e';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, pkt.y, LANE_W - 36, 30);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(pkt.label, px + (LANE_W - 36) / 2, pkt.y + 19);
      ctx.textAlign = 'left';
    }

    // Player Kernel Tray
    const tx = clamp(trayX - TRAY_W / 2, BUS_X + 4, BUS_X + BUS_W - TRAY_W - 4);
    ctx.fillStyle = '#3f968c';
    ctx.fillRect(tx, TRAY_Y, TRAY_W, 24);
    ctx.fillStyle = '#9df2e8';
    ctx.fillRect(tx + 6, TRAY_Y + 3, TRAY_W - 12, 5);
    ctx.strokeStyle = '#102624';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(tx, TRAY_Y, TRAY_W, 24);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 9.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('KERNEL TRAY', tx + TRAY_W / 2, TRAY_Y + 17);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#cde3ed';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MOVE MOUSE  OR  A / D (← / →)  TO CATCH GREEN AUDIO PACKETS', 320, 320);
    ctx.textAlign = 'left';
  };

  const drawRestartServiceScene = (): void => {
    drawCrtFrame(
      state.fixed ? 'PixelOS 98 — calendar-sync [RUNNING]' : 'PixelOS 98 — Services & IT Terminal',
      state.fixed ? 'green' : 'amber',
    );

    // Terminal screen
    ctx.fillStyle = '#10151b';
    ctx.fillRect(34, 58, 572, 114);
    ctx.strokeStyle = '#3d4f61';
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 58, 572, 114);

    ctx.font = 'bold 11.5px Consolas, monospace';
    termLogs.slice(-5).forEach((entry, idx) => {
      ctx.fillStyle =
        entry.kind === 'cmd'
          ? '#ffe29e'
          : entry.kind === 'err'
            ? '#ff9c94'
            : entry.kind === 'ok'
              ? '#79f29b'
              : '#b8d0e0';
      ctx.fillText(entry.text, 48, 80 + idx * 20);
    });

    // Shuffled 2x2 command buttons (includes decoy!)
    for (const btn of termButtons) {
      const done = !btn.isDecoy && btn.stepRequired < state.termStep;
      const armed = !btn.isDecoy && termArmedStep === btn.stepRequired;
      ctx.fillStyle = done ? '#1a3826' : armed ? '#3b3018' : '#24303c';
      ctx.fillRect(btn.box.x, btn.box.y, btn.box.w, btn.box.h);
      ctx.strokeStyle = done ? '#5ce079' : armed ? '#f5be49' : '#58718a';
      ctx.lineWidth = 2;
      ctx.strokeRect(btn.box.x, btn.box.y, btn.box.w, btn.box.h);
      ctx.fillStyle = done ? '#85f29f' : armed ? '#ffe299' : '#e6eef5';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(done ? `${btn.label} ✓` : btn.label, btn.box.x + btn.box.w / 2, btn.box.y + 19);
      ctx.textAlign = 'left';
    }

    // Bottom Daemon Clock Timing Bar
    if (isTermTimingActive() && termArmedStep !== null) {
      const cfg = termSyncConfigs[termArmedStep] ?? termSyncConfigs[0]!;
      ctx.fillStyle = '#14171c';
      ctx.fillRect(TERM_SYNC_BAR.x, TERM_SYNC_BAR.y, TERM_SYNC_BAR.w, TERM_SYNC_BAR.h);
      const zx = TERM_SYNC_BAR.x + Math.round(cfg.zoneStart * TERM_SYNC_BAR.w);
      const zw = Math.round(cfg.zoneWidth * TERM_SYNC_BAR.w);
      ctx.fillStyle = '#2e7a43';
      ctx.fillRect(zx, TERM_SYNC_BAR.y + 3, zw, TERM_SYNC_BAR.h - 6);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(zx + 4, TERM_SYNC_BAR.y + 6, Math.max(4, zw - 8), TERM_SYNC_BAR.h - 12);
      ctx.strokeStyle = '#8b96a3';
      ctx.lineWidth = 3;
      ctx.strokeRect(TERM_SYNC_BAR.x, TERM_SYNC_BAR.y, TERM_SYNC_BAR.w, TERM_SYNC_BAR.h);

      const cx = TERM_SYNC_BAR.x + termCursor * TERM_SYNC_BAR.w;
      ctx.fillStyle = '#ffe88a';
      ctx.fillRect(cx - 5, TERM_SYNC_BAR.y - 6, 10, TERM_SYNC_BAR.h + 12);
      ctx.strokeStyle = '#291d05';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 5, TERM_SYNC_BAR.y - 6, 10, TERM_SYNC_BAR.h + 12);

      ctx.fillStyle = '#ffe29e';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN [SYNC] WINDOW', 320, 306);
      ctx.textAlign = 'left';
    } else if (!state.fixed) {
      drawTag(ctx, 136, 260, 'DIAGNOSE → RECOVER → VERIFY (AVOID PURGE)', '#1d2b36', '#ffe29e');
    } else {
      drawTag(ctx, 198, 256, 'CALENDAR-SYNC RUNNING · 14 EVENTS', '#143322', '#85f29f');
    }
  };

  // --- Update loop ---
  const update = (dt: number): void => {
    elapsed += dt;
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);

    // Kill process updates
    if (variant === 'kill_process') {
      graphTick += dt;
      if (graphTick >= 0.14) {
        graphTick = 0;
        const nextVal = state.fixed ? 9 + Math.random() * 5 : 90 + Math.random() * 9;
        cpuHistory.push(nextVal);
        if (cpuHistory.length > 48) cpuHistory.shift();
      }
      if (bsodFlash > 0) bsodFlash = Math.max(0, bsodFlash - dt);
      for (const t of tiles) {
        if (t.flash > 0) t.flash = Math.max(0, t.flash - dt);
        if (t.expiredGrace > 0) t.expiredGrace = Math.max(0, t.expiredGrace - dt);
      }
      if (isKillActive() && bsodFlash <= 0) {
        rogueSpawnCooldown -= dt;
        if (rogueSpawnCooldown <= 0) {
          spawnRogue();
          rogueSpawnCooldown = Math.max(0.65, 0.95 / diff.speedMult);
        }
        for (const t of tiles) {
          if (!t.isRogue) continue;
          t.timer -= dt;
          if (t.timer <= 0) {
            t.isRogue = false;
            t.expiredGrace = 0.25;
            state.mistakes += 1;
            killCombo = 0;
            hint = 'A rogue process overloaded the CPU! Kill red tiles before their bar empties.';
            sfx.miss();
            triggerShake(6, 0.24);
            spawnPopup(popups, 320, 108, 'CPU SPIKE!', '#ff9c94', 0.9);
            persist();
            syncUiChrome();
          }
        }
      }
    }

    // Packet catcher updates
    if (isPacketActive()) {
      const moveSpeed = 340;
      if (leftHeld) trayX -= moveSpeed * dt;
      if (rightHeld) trayX += moveSpeed * dt;
      trayX = clamp(trayX, BUS_X + TRAY_W / 2 + 4, BUS_X + BUS_W - TRAY_W / 2 - 4);

      packetSpawnTimer -= dt;
      if (packetSpawnTimer <= 0) {
        packetSpawnTimer = Math.max(0.46, 0.62 / diff.speedMult);
        const openLanes = [0, 1, 2, 3].filter(
          (l) => !packets.some((p) => p.lane === l && p.y < 145),
        );
        const lane =
          openLanes.length > 0
            ? openLanes[Math.floor(Math.random() * openLanes.length)]!
            : Math.floor(Math.random() * LANE_COUNT);
        const good = Math.random() < 0.56;
        let speed = (140 + Math.random() * 50) * diff.speedMult;
        for (const p of packets) {
          if (p.lane === lane) {
            speed = Math.min(speed, p.speed);
          }
        }
        packets.push({
          lane,
          y: 78,
          speed,
          good,
          label: good ? 'AUDIO' : Math.random() < 0.5 ? 'CORRUPT' : 'BETA',
        });
      }

      const trayLeft = trayX - TRAY_W / 2;
      const trayRight = trayX + TRAY_W / 2;

      for (let i = packets.length - 1; i >= 0; i -= 1) {
        const pkt = packets[i]!;
        pkt.y += pkt.speed * dt;
        const pxCenter = BUS_X + pkt.lane * LANE_W + LANE_W / 2;
        const hitTray =
          pkt.y + 30 >= TRAY_Y && pkt.y <= TRAY_Y + 24 && pxCenter >= trayLeft - 2 && pxCenter <= trayRight + 2;

        if (hitTray) {
          packets.splice(i, 1);
          if (pkt.good) {
            state.packetsCaught += 1;
            catchCombo += 1;
            sfx.hit(catchCombo - 1);
            spawnParticles(particles, pxCenter, TRAY_Y, 12, ['#5ce079', '#ffe07d']);
            spawnPopup(popups, pxCenter, TRAY_Y - 12, '+PACKET', '#85f29f', 0.75);
            if (state.packetsCaught >= 7) {
              state.fixed = true;
              packets.length = 0;
              sfx.lock();
              spawnPopup(popups, 320, 148, 'AUDIO READY!', '#ffe07d', 1.2);
            }
          } else {
            state.mistakes += 1;
            catchCombo = 0;
            state.packetsCaught = Math.max(0, state.packetsCaught - 1);
            hint = 'Caught a corrupt/beta packet! Only catch green AUDIO blocks.';
            sfx.tear();
            triggerShake(7, 0.25);
            spawnParticles(particles, pxCenter, TRAY_Y, 14, ['#ff695e', '#f5be49']);
            spawnPopup(popups, pxCenter, TRAY_Y - 12, 'CHECKSUM ERR!', '#ff9c94', 0.9);
          }
          persist();
          syncUiChrome();
          continue;
        }

        if (pkt.y > 306) {
          packets.splice(i, 1);
        }
      }
    }

    // Terminal timing cursor
    if (isTermTimingActive() && termArmedStep !== null) {
      const cfg = termSyncConfigs[termArmedStep] ?? termSyncConfigs[0]!;
      termCursor += termDir * cfg.speed * dt;
      if (termCursor >= 1) {
        termCursor = 1;
        termDir = -1;
      } else if (termCursor <= 0) {
        termCursor = 0;
        termDir = 1;
      }
    }

    if (isKillActive() && performance.now() - lastTelemetrySync >= 140) {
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
    if (variant === 'install_driver') {
      drawInstallDriverScene();
    } else if (variant === 'restart_service') {
      drawRestartServiceScene();
    } else {
      drawKillProcessScene();
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  // --- Pointer & Keyboard handlers ---
  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const pt = getCanvasPoint(canvas, event);

    if (variant === 'kill_process' && isKillActive()) {
      for (let i = 0; i < 9; i += 1) {
        if (pointInBox(pt, getTileBox(i))) {
          clickProcTile(i);
          return;
        }
      }
      return;
    }

    if (variant === 'install_driver' && !state.driverPicked) {
      for (const drv of driverFiles) {
        if (pointInBox(pt, drv.box)) {
          if (drv.correct) {
            state.driverPicked = true;
            hint = '';
            sfx.lock();
            spawnPopup(popups, 320, 140, 'MOUNTING E:\\AudioHD...', '#85f29f', 1.0);
          } else {
            state.mistakes += 1;
            hint = drv.reason;
            sfx.miss();
            triggerShake(6, 0.24);
            spawnPopup(popups, drv.box.x + drv.box.w / 2, drv.box.y + 18, 'WRONG DRIVER!', '#ff9c94', 0.9);
          }
          persist();
          syncUiChrome();
          return;
        }
      }
      return;
    }

    if (variant === 'restart_service' && !state.fixed) {
      if (isTermTimingActive()) {
        const barHit: Box = {
          x: TERM_SYNC_BAR.x - 16,
          y: TERM_SYNC_BAR.y - 14,
          w: TERM_SYNC_BAR.w + 32,
          h: TERM_SYNC_BAR.h + 28,
        };
        if (pointInBox(pt, barHit)) {
          attemptTermSyncLock();
        }
        return;
      }
      for (let i = 0; i < termButtons.length; i += 1) {
        if (pointInBox(pt, termButtons[i]!.box)) {
          pickTermCommand(i);
          return;
        }
      }
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (isPacketActive()) {
      const pt = getCanvasPoint(canvas, event);
      trayX = clamp(pt.x, BUS_X + TRAY_W / 2 + 4, BUS_X + BUS_W - TRAY_W / 2 - 4);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (
      (isMinigameActive() &&
        (event.code === 'Space' || event.code === 'ArrowLeft' || event.code === 'ArrowRight')) ||
      (event.code === 'Space' && state.fixed && !state.verified)
    ) {
      event.preventDefault();
    }

    if (isPacketActive()) {
      if (event.code === 'ArrowLeft' || event.code === 'KeyA') leftHeld = true;
      if (event.code === 'ArrowRight' || event.code === 'KeyD') rightHeld = true;
    }

    if (event.repeat) return;

    if (
      variant === 'kill_process' &&
      isKillActive() &&
      (event.code.startsWith('Digit') || event.code.startsWith('Numpad'))
    ) {
      const num = Number(event.code.replace('Digit', '').replace('Numpad', ''));
      if (num >= 1 && num <= 9) {
        clickProcTile(num - 1);
        return;
      }
    }

    if (variant === 'restart_service' && !state.fixed && termArmedStep === null) {
      if (event.code === 'Digit1' || event.code === 'Numpad1') { pickTermCommand(0); return; }
      if (event.code === 'Digit2' || event.code === 'Numpad2') { pickTermCommand(1); return; }
      if (event.code === 'Digit3' || event.code === 'Numpad3') { pickTermCommand(2); return; }
      if (event.code === 'Digit4' || event.code === 'Numpad4') { pickTermCommand(3); return; }
    }

    if (event.code === 'Space') {
      if (isTermTimingActive()) {
        attemptTermSyncLock();
        return;
      }
      if (state.fixed && !state.verified) {
        state.verified = true;
        sfx.lock();
        persist();
        syncUiChrome();
      }
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') leftHeld = false;
    if (event.code === 'ArrowRight' || event.code === 'KeyD') rightHeld = false;
  };

  const onVerifyClick = (): void => {
    if (state.fixed && !state.verified) {
      state.verified = true;
      sfx.lock();
      persist();
      syncUiChrome();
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

  const onWindowBlur = (): void => {
    leftHeld = false;
    rightHeld = false;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  verifyBtn.addEventListener('click', onVerifyClick);
  completeBtn.addEventListener('click', onCompleteClick);

  syncUiChrome();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    verifyBtn.removeEventListener('click', onVerifyClick);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
