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

type PartId = 'gpu' | 'nvme' | 'psu';

interface SpareOption {
  id: string;
  name: string;
  specLine: string;
  compatible: boolean;
  rejectReason: string;
}

interface ScenarioDef {
  faultPart: PartId;
  partLabel: string;
  latchLabel: string;
  postCode: string;
  bayReadouts: Readonly<Record<PartId, { rail: string; value: string; status: string }>>;
  specTitle: string;
  specLines: readonly string[];
  spares: readonly SpareOption[];
  summary: TicketFixSummary;
}

interface PcPartSwapState {
  probedPart: PartId | null;
  faultDiagnosed: boolean;
  latchReleased: boolean;
  screwProgress: [number, number, number];
  oldPartExtracted: boolean;
  sparePicked: boolean;
  boltsTorqued: number;
  latchLocked: boolean;
  burnInPassed: boolean;
  mistakes: number;
}

const CANVAS_W = 640;
const CANVAS_H = 340;

const BAY_DEFS: readonly { id: PartId; label: string; sub: string; box: Box; probePt: Point }[] = [
  {
    id: 'gpu',
    label: 'GPU (PCIe x16)',
    sub: 'Graphics Card Bay',
    box: { x: 58, y: 66, w: 312, h: 66 },
    probePt: { x: 332, y: 98 },
  },
  {
    id: 'nvme',
    label: 'M.2 NVMe SSD',
    sub: 'Storage Slot (2280)',
    box: { x: 58, y: 150, w: 312, h: 58 },
    probePt: { x: 332, y: 179 },
  },
  {
    id: 'psu',
    label: 'ATX PSU Bay',
    sub: 'Power Supply Unit',
    box: { x: 58, y: 226, w: 312, h: 68 },
    probePt: { x: 332, y: 260 },
  },
];

const CONFIRM_FAULT_BTN: Box = { x: 432, y: 244, w: 170, h: 40 };

// Stage 2: Mechanical disassembly
const LATCH_BTN: Box = { x: 248, y: 62, w: 174, h: 36 };
const SCREW_CENTERS: readonly Point[] = [
  { x: 108, y: 156 },
  { x: 238, y: 156 },
  { x: 368, y: 156 },
];
const EXTRACT_BTN: Box = { x: 138, y: 256, w: 204, h: 38 };

// Stage 3: Spec-sheet spare cards (4 shuffled on right)
const SPARE_CARD_BOXES: readonly Box[] = [
  { x: 274, y: 50, w: 332, h: 56 },
  { x: 274, y: 118, w: 332, h: 56 },
  { x: 274, y: 186, w: 332, h: 56 },
  { x: 274, y: 254, w: 332, h: 56 },
];

// Stage 4: Torque timing bar, Latch lock, Burn-In hold button
const TORQUE_BAR: Box = { x: 110, y: 234, w: 420, h: 36 };
const STAGE4_LATCH_BTN: Box = { x: 190, y: 208, w: 260, h: 46 };
const BURNIN_BTN: Box = { x: 192, y: 228, w: 256, h: 48 };

const SCENARIOS: Readonly<Record<PartId, ScenarioDef>> = {
  gpu: {
    faultPart: 'gpu',
    partLabel: 'Graphics Card (PCIe x16)',
    latchLabel: 'PCIe Retention Clip',
    postCode: 'd6',
    bayReadouts: {
      gpu: { rail: '12V PCIe / Sync', value: '0.3V SHORT', status: 'NO SYNC · FAULT' },
      nvme: { rail: 'M.2 3.3V / SMART', value: '3.31V · 98%', status: '41°C · NORMAL' },
      psu: { rail: 'ATX 12V / 5V', value: '12.04V · 5.02V', status: 'RIPPLE OK' },
    },
    specTitle: 'PCIe GPU SPEC SHEET',
    specLines: ['BUS: PCIe 4.0 x16', 'CLEARANCE: Dual-Slot', 'SYSTEM PSU: 550W', 'MAX DRAW: ≤ 550W'],
    spares: [
      {
        id: 'rtx4060',
        name: 'RTX-4060 Compact',
        specLine: 'PCIe 4.0 x16 · 2-Slot · 450W',
        compatible: true,
        rejectReason: '',
      },
      {
        id: 'rx6900',
        name: 'RX-6900 Beast',
        specLine: 'PCIe 4.0 x16 · 3-Slot · 750W',
        compatible: false,
        rejectReason: '3-Slot card exceeds Dual-Slot clearance & 550W PSU!',
      },
      {
        id: 'gt610',
        name: 'GT-610 Legacy',
        specLine: 'AGP 8x · 1-Slot · 300W',
        compatible: false,
        rejectReason: 'AGP bus will not fit a PCIe 4.0 x16 slot!',
      },
      {
        id: 'titan_quad',
        name: 'Titan Quad-Fan',
        specLine: 'PCIe 4.0 x16 · 2-Slot · 850W',
        compatible: false,
        rejectReason: '850W requirement overloads the 550W PSU!',
      },
    ],
    summary: {
      rootCause: 'Shorted PCIe Graphics Card (POST d6)',
      actionTaken: 'Probed, Unclipped, Unscrewed & Installed RTX-4060 Compact',
      verification: 'POST AA & Live 12V/5V/3.3V Burn-In Passed',
    },
  },
  nvme: {
    faultPart: 'nvme',
    partLabel: 'M.2 NVMe SSD (2280)',
    latchLabel: 'Heatsink Thermal Clip',
    postCode: 'A2',
    bayReadouts: {
      gpu: { rail: '12V PCIe / Sync', value: '12.01V · 60Hz', status: 'SYNC LOCKED' },
      nvme: { rail: 'M.2 SMART / Temp', value: '4% FAIL · 96°C', status: 'BAD NAND · FAULT' },
      psu: { rail: 'ATX 12V / 5V', value: '12.03V · 5.01V', status: 'RIPPLE OK' },
    },
    specTitle: 'M.2 BAY SPEC SHEET',
    specLines: ['SLOT: M.2 2280', 'INTERFACE: NVMe Key-M', 'SATA M.2: Unsupported', 'STANDOFF: 80mm Fixed'],
    spares: [
      {
        id: 'pixel_ssd',
        name: 'PixelSSD 1TB Pro',
        specLine: 'M.2 2280 · NVMe PCIe Key-M',
        compatible: true,
        rejectReason: '',
      },
      {
        id: 'mini_ssd',
        name: 'MiniSSD 512GB',
        specLine: 'M.2 2242 · NVMe Short',
        compatible: false,
        rejectReason: "2242 short drive won't reach the 2280 standoff!",
      },
      {
        id: 'budget_sata',
        name: 'BudgetSSD 1TB',
        specLine: 'M.2 2280 · SATA-Only B+M',
        compatible: false,
        rejectReason: 'SATA-only M.2 is unsupported on this NVMe slot!',
      },
      {
        id: 'old_hdd',
        name: 'OldHDD 2TB',
        specLine: '3.5" SATA · 7200 RPM',
        compatible: false,
        rejectReason: '3.5" mechanical drive won\'t mount in an M.2 bay!',
      },
    ],
    summary: {
      rootCause: 'Failing M.2 NVMe Boot SSD (POST A2)',
      actionTaken: 'Diagnosed SMART Failure, Unscrewed & Installed PixelSSD 1TB Pro',
      verification: 'POST AA & Live Storage Burn-In Passed',
    },
  },
  psu: {
    faultPart: 'psu',
    partLabel: 'ATX Power Supply Unit',
    latchLabel: '24-Pin Harness Latch',
    postCode: '00',
    bayReadouts: {
      gpu: { rail: '12V PCIe / Sync', value: '11.98V · IDLE', status: 'NO FAULT DETECTED' },
      nvme: { rail: 'M.2 3.3V / SMART', value: '3.29V · 99%', status: '39°C · NORMAL' },
      psu: { rail: 'ATX 12V Rail', value: '6.2V SAG', status: 'HIGH RIPPLE · FAULT' },
    },
    specTitle: 'ATX PSU SPEC SHEET',
    specLines: ['CASE BAY: Standard ATX', 'MIN LOAD: 600W+', 'EFFICIENCY: 80+ Gold', 'MOUNT: Full ATX Holes'],
    spares: [
      {
        id: 'corevolt650',
        name: 'CoreVolt 650W',
        specLine: 'ATX · 650W · 80+ Gold',
        compatible: true,
        rejectReason: '',
      },
      {
        id: 'ecopower400',
        name: 'EcoPower 400W',
        specLine: 'ATX · 400W · 80+ White',
        compatible: false,
        rejectReason: '400W is underpowered for a 600W+ workstation!',
      },
      {
        id: 'tinysfx650',
        name: 'TinySFX 650W',
        specLine: 'SFX Micro · 650W · 80+ Gold',
        compatible: false,
        rejectReason: "SFX form factor won't align with ATX screw holes!",
      },
      {
        id: 'noname500',
        name: 'NoName 500W',
        specLine: 'ATX · 500W · Unrated',
        compatible: false,
        rejectReason: '500W unrated unit falls short of 600W+ Gold spec!',
      },
    ],
    summary: {
      rootCause: 'Sagging 12V Rail on ATX Power Supply (POST 00)',
      actionTaken: 'Isolated PSU Fault, Unscrewed & Installed CoreVolt 650W',
      verification: 'POST AA & Live 12V/5V/3.3V Burn-In Passed',
    },
  },
};

function resolveScenario(templateId: string, rng: () => number): ScenarioDef {
  if (templateId === 'hw_priya_gpu_swap') return SCENARIOS.gpu;
  if (templateId === 'hw_lin_nvme_swap') return SCENARIOS.nvme;
  if (templateId === 'hw_devon_psu_swap') return SCENARIOS.psu;
  const keys: readonly PartId[] = ['gpu', 'nvme', 'psu'];
  const pick = keys[Math.floor(rng() * keys.length)] ?? 'gpu';
  return SCENARIOS[pick];
}

function readInitialState(saved: Record<string, unknown>): PcPartSwapState {
  const probedRaw = saved.probedPart;
  const probedPart: PartId | null =
    probedRaw === 'gpu' || probedRaw === 'nvme' || probedRaw === 'psu' ? probedRaw : null;

  const screwsRaw = saved.screwProgress;
  let screwProgress: [number, number, number] = [0, 0, 0];
  if (Array.isArray(screwsRaw) && screwsRaw.length === 3) {
    screwProgress = [
      clamp(Number(screwsRaw[0]) || 0, 0, 1),
      clamp(Number(screwsRaw[1]) || 0, 0, 1),
      clamp(Number(screwsRaw[2]) || 0, 0, 1),
    ];
  }

  return {
    probedPart,
    faultDiagnosed: Boolean(saved.faultDiagnosed),
    latchReleased: Boolean(saved.latchReleased),
    screwProgress,
    oldPartExtracted: Boolean(saved.oldPartExtracted),
    sparePicked: Boolean(saved.sparePicked),
    boltsTorqued: clamp(typeof saved.boltsTorqued === 'number' ? Math.floor(saved.boltsTorqued) : 0, 0, 2),
    latchLocked: Boolean(saved.latchLocked),
    burnInPassed: Boolean(saved.burnInPassed),
    mistakes: Math.max(0, typeof saved.mistakes === 'number' ? Math.floor(saved.mistakes) : 0),
  };
}

export const renderPcPartSwapPuzzle: PuzzleRenderer = ({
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
  const rng = seededRng(`${ticket.id}_${day}_partswap`);
  const scenario = resolveScenario(ticket.templateId, rng);
  const state = readInitialState(savedState);

  // Shuffle spare cards deterministically per ticket+day
  const spares = scenario.spares.slice();
  for (let i = spares.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = spares[i]!;
    spares[i] = spares[j]!;
    spares[j] = tmp;
  }

  // Seeded torque bar configs for Stage 4a
  const torqueConfigs = [
    { label: '1: LEFT MOUNT BOLT', speed: 1.08 * diff.speedMult, zoneWidth: clamp(0.22 * diff.zoneMult, 0.16, 0.28) },
    { label: '2: RIGHT MOUNT BOLT', speed: 1.24 * diff.speedMult, zoneWidth: clamp(0.19 * diff.zoneMult, 0.15, 0.24) },
  ].map((c) => ({
    ...c,
    zoneStart: clamp(0.1 + rng() * (0.8 - c.zoneWidth), 0.1, 0.9 - c.zoneWidth),
  }));

  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let elapsed = 0;
  let shakeTime = 0;
  let shakeIntensity = 0;
  let lastSummaryShown = false;
  let hint = '';

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  // Interactive hold states
  let heldScrewIdx: number | null = null;
  let spaceHeld = false;
  let holdingBurnIn = false;
  let burnInPct = state.burnInPassed ? 100 : 0;
  let torqueCursor = 0;
  let torqueDir = 1;
  let torqueGrace = 0;
  let screwSparkTimer = 0;
  let lastTelemetrySync = 0;

  const areAllScrewsOut = (): boolean => state.screwProgress.every((p) => p >= 1);

  const persist = (): void => {
    saveState({
      probedPart: state.probedPart,
      faultDiagnosed: state.faultDiagnosed,
      latchReleased: state.latchReleased,
      screwProgress: state.screwProgress,
      oldPartExtracted: state.oldPartExtracted,
      sparePicked: state.sparePicked,
      boltsTorqued: state.boltsTorqued,
      latchLocked: state.latchLocked,
      burnInPassed: state.burnInPassed,
      mistakes: state.mistakes,
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-ps-step="1">1. Probe &amp; Diagnose</li>
      <li class="puzzle-step" data-ps-step="2">2. Unclip &amp; Unscrew</li>
      <li class="puzzle-step" data-ps-step="3">3. Match Spec Spare</li>
      <li class="puzzle-step" data-ps-step="4">4. Torque &amp; Burn-In</li>
    </ul>
    <div class="puzzle-banner" data-ps-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-ps-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-ps-telemetry></div>
    <div data-ps-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-ps-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-ps-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-ps-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-ps-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-ps-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-ps-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-ps-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-ps-step="2"]');
  const step3El = container.querySelector<HTMLElement>('[data-ps-step="3"]');
  const step4El = container.querySelector<HTMLElement>('[data-ps-step="4"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    throw new Error('Failed to mount PC Part Swap puzzle.');
  }

  const getStageNum = (): 1 | 2 | 3 | 4 => {
    if (!state.faultDiagnosed) return 1;
    if (!state.oldPartExtracted) return 2;
    if (!state.sparePicked) return 3;
    return 4;
  };

  const getBannerText = (): string => {
    if (hint) return hint;
    if (state.burnInPassed) {
      return 'POST AA & Live Burn-In PASSED! Ready to complete this part swap.';
    }
    const stage = getStageNum();
    if (stage === 1) {
      return state.probedPart
        ? `Multimeter attached to ${state.probedPart.toUpperCase()}. Probe other bays or click CONFIRM FAULTY PART.`
        : `POST Code ${scenario.postCode} — Click each bay to probe with the multimeter and find the fault!`;
    }
    if (stage === 2) {
      if (!state.latchReleased) {
        return `Release the ${scenario.latchLabel} first before backing out the 3 screws!`;
      }
      if (!areAllScrewsOut()) {
        return 'Hold Left-Click on each retention screw (or hold Space) to spin it out!';
      }
      return 'All 3 screws in the magnetic tray! Click EXTRACT FAULTY PART (or press Space).';
    }
    if (stage === 3) {
      return 'Read the Spec Sheet on the left and pick the 100% compatible replacement part!';
    }
    if (state.boltsTorqued < 2) {
      const cfg = torqueConfigs[state.boltsTorqued];
      return `Tap Click or Space inside the green torque zone for ${cfg?.label ?? 'bolt'}!`;
    }
    if (!state.latchLocked) {
      return `Click the ${scenario.latchLabel} (or press Space) to lock the new part securely.`;
    }
    return 'Hold POWER / BURN-IN (or hold Space) for 1.5s to verify 12V/5V/3.3V rails!';
  };

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    const screwsOut = state.screwProgress.filter((p) => p >= 1).length;
    const postNow = state.burnInPassed
      ? 'AA (OK)'
      : holdingBurnIn || spaceHeld
        ? burnInPct < 33
          ? '00'
          : burnInPct < 66
            ? 'A2'
            : 'd6'
        : scenario.postCode;

    telemetryEl.innerHTML = `
      <span>POST: <strong>${postNow}</strong></span>
      <span>Screws Out: <strong>${state.oldPartExtracted ? 3 : screwsOut} / 3</strong></span>
      <span>Burn-In: <strong>${Math.round(burnInPct)}%</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  const syncUi = (): void => {
    const stage = getStageNum();
    step1El?.classList.toggle('is-done', state.faultDiagnosed);
    step1El?.classList.toggle('is-current', stage === 1);
    step2El?.classList.toggle('is-done', state.oldPartExtracted);
    step2El?.classList.toggle('is-current', stage === 2);
    step3El?.classList.toggle('is-done', state.sparePicked);
    step3El?.classList.toggle('is-current', stage === 3);
    step4El?.classList.toggle('is-done', state.burnInPassed);
    step4El?.classList.toggle('is-current', stage === 4 && !state.burnInPassed);

    bannerEl.textContent = getBannerText();
    bannerEl.className = `puzzle-banner${state.burnInPassed ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', !state.burnInPassed);

    syncTelemetry();

    if (state.burnInPassed && !lastSummaryShown) {
      lastSummaryShown = true;
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(scenario.summary, state.mistakes);
    } else if (!state.burnInPassed) {
      completeBtn.disabled = true;
    }
  };

  const confirmDiagnosedBay = (): void => {
    if (state.faultDiagnosed || !state.probedPart) return;
    if (state.probedPart === scenario.faultPart) {
      state.faultDiagnosed = true;
      hint = '';
      sfx.lock();
      spawnParticles(particles, 320, 170, 18, ['#5ce079', '#ffe07d', '#fffdf8']);
      spawnPopup(popups, 320, 140, 'FAULT CONFIRMED!', '#85f29f', 1.1);
      persist();
      syncUi();
    } else {
      state.mistakes += 1;
      hint = 'Readings look normal on that bay — probe the other bays with the multimeter!';
      sfx.miss();
      triggerShake(6, 0.24);
      spawnPopup(popups, 515, 224, 'BAY IS HEALTHY!', '#ff9c94', 0.95);
      persist();
      syncUi();
    }
  };

  const extractFaultyPart = (): void => {
    if (!state.faultDiagnosed || state.oldPartExtracted || !state.latchReleased || !areAllScrewsOut()) return;
    state.oldPartExtracted = true;
    heldScrewIdx = null;
    hint = '';
    sfx.lock();
    spawnParticles(particles, 240, 156, 20, ['#ffe07d', '#a6b8c4', '#5ce079']);
    spawnPopup(popups, 240, 128, 'OLD PART EJECTED!', '#85f29f', 1.1);
    persist();
    syncUi();
  };

  const attemptTorqueLock = (): void => {
    if (!state.sparePicked || state.boltsTorqued >= 2 || torqueGrace > 0) return;
    const cfg = torqueConfigs[state.boltsTorqued];
    if (!cfg) return;
    const hit = isTimingHit(torqueCursor, cfg.zoneStart, cfg.zoneWidth, TORQUE_BAR.w);
    const cx = TORQUE_BAR.x + torqueCursor * TORQUE_BAR.w;

    if (hit) {
      const idx = state.boltsTorqued;
      state.boltsTorqued += 1;
      hint = '';
      sfx.hit(idx);
      spawnParticles(particles, cx, TORQUE_BAR.y + 18, 16, ['#5ce079', '#ffe07d', '#fffdf8']);
      spawnPopup(popups, 320, 150, `${cfg.label} TORQUED!`, '#85f29f', 0.95);
      if (state.boltsTorqued >= 2) {
        sfx.lock();
        spawnPopup(popups, 320, 118, 'MOUNT TORQUED!', '#ffe07d', 1.1);
      } else {
        torqueCursor = 0;
        torqueDir = 1;
        torqueGrace = 0.35;
      }
      persist();
      syncUi();
    } else {
      state.mistakes += 1;
      hint = `Over-torqued! Wait for the marker to enter the green zone on ${cfg.label}.`;
      sfx.tear();
      triggerShake(7, 0.28);
      spawnParticles(particles, cx, TORQUE_BAR.y + 18, 14, ['#ff695e', '#f5be49']);
      spawnPopup(popups, 320, 214, 'TORQUE SLIP!', '#ff9c94', 0.95);
      persist();
      syncUi();
    }
  };

  // --- Drawing helpers ---
  const drawStage1Probe = (): void => {
    ctx.fillStyle = '#1d2126';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Open tower chassis
    ctx.fillStyle = '#14171c';
    ctx.fillRect(24, 18, 376, 304);
    ctx.fillStyle = '#2b313b';
    ctx.fillRect(32, 26, 360, 288);
    ctx.fillStyle = '#1f5443';
    ctx.fillRect(42, 36, 340, 268);
    ctx.strokeStyle = '#123328';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 36, 340, 268);

    drawTag(ctx, 56, 40, `TOWER BAY · POST ${scenario.postCode}`, '#10241d', '#ffe399');

    // All 3 component bays rendered in identical neutral styling (NO spoiler!)
    for (const bay of BAY_DEFS) {
      const selected = state.probedPart === bay.id;
      ctx.fillStyle = selected ? '#2a4654' : '#262d36';
      ctx.fillRect(bay.box.x, bay.box.y, bay.box.w, bay.box.h);
      ctx.strokeStyle = selected ? '#79e8ff' : '#657385';
      ctx.lineWidth = selected ? 3 : 2;
      ctx.strokeRect(bay.box.x, bay.box.y, bay.box.w, bay.box.h);

      drawLed(ctx, bay.box.x + bay.box.w - 18, bay.box.y + 18, selected ? 'amber' : 'off', 4.5);

      ctx.fillStyle = '#edf3f7';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(bay.label, bay.box.x + 14, bay.box.y + 28);
      ctx.fillStyle = '#b4c2ce';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(bay.sub, bay.box.x + 14, bay.box.y + 48);

      // Neutral contact pads
      ctx.fillStyle = '#c2a45c';
      for (let i = 0; i < 4; i += 1) {
        ctx.fillRect(bay.box.x + 216 + i * 16, bay.box.y + 38, 10, 12);
      }
    }

    // Animated multimeter probe leads reaching the probed bay
    if (state.probedPart) {
      const bay = BAY_DEFS.find((b) => b.id === state.probedPart);
      if (bay) {
        ctx.strokeStyle = '#e8584d';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(418, 126);
        ctx.quadraticCurveTo(392, bay.probePt.y - 16, bay.probePt.x, bay.probePt.y);
        ctx.stroke();

        ctx.strokeStyle = '#20242a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(418, 148);
        ctx.quadraticCurveTo(392, bay.probePt.y + 22, bay.probePt.x - 18, bay.probePt.y + 8);
        ctx.stroke();

        ctx.fillStyle = '#ffe07d';
        ctx.beginPath();
        ctx.arc(bay.probePt.x, bay.probePt.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Right-side Digital Multimeter
    ctx.fillStyle = '#d49a2a';
    ctx.fillRect(416, 22, 202, 296);
    ctx.strokeStyle = '#4f3709';
    ctx.lineWidth = 3;
    ctx.strokeRect(416, 22, 202, 296);

    drawTag(ctx, 434, 34, 'MULTIMETER DMM-90', '#2b200a', '#ffe8a8');

    // LCD Display
    ctx.fillStyle = '#233326';
    ctx.fillRect(430, 68, 174, 108);
    ctx.strokeStyle = '#121c14';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(430, 68, 174, 108);

    if (state.probedPart) {
      const ro = scenario.bayReadouts[state.probedPart];
      ctx.fillStyle = '#9df2b8';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(`BAY: ${state.probedPart.toUpperCase()}`, 442, 90);
      ctx.fillStyle = '#cbe8d3';
      ctx.fillText(ro.rail, 442, 108);
      ctx.fillStyle = '#ffe899';
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.fillText(ro.value, 442, 134);
      ctx.fillStyle = '#d4f7df';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(ro.status, 442, 158);
    } else {
      ctx.fillStyle = '#85b894';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO PROBE', 517, 114);
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText('CLICK A BAY', 517, 136);
      ctx.textAlign = 'left';
    }

    // Dial decoration
    ctx.fillStyle = '#292b30';
    ctx.beginPath();
    ctx.arc(517, 208, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(517, 208);
    ctx.lineTo(506, 192);
    ctx.stroke();

    // Confirm Faulty Part Button
    const ready = state.probedPart !== null;
    ctx.fillStyle = ready ? '#c95046' : '#5e5034';
    ctx.fillRect(CONFIRM_FAULT_BTN.x, CONFIRM_FAULT_BTN.y, CONFIRM_FAULT_BTN.w, CONFIRM_FAULT_BTN.h);
    ctx.strokeStyle = ready && Math.sin(elapsed * 6) > 0 ? '#ffe899' : '#261c08';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(CONFIRM_FAULT_BTN.x, CONFIRM_FAULT_BTN.y, CONFIRM_FAULT_BTN.w, CONFIRM_FAULT_BTN.h);
    ctx.fillStyle = ready ? '#fffaf0' : '#b8ad95';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CONFIRM FAULTY PART', CONFIRM_FAULT_BTN.x + CONFIRM_FAULT_BTN.w / 2, CONFIRM_FAULT_BTN.y + 24);
    ctx.textAlign = 'left';
  };

  const drawStage2Disassembly = (): void => {
    ctx.fillStyle = '#1d2126';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Zoomed component bay frame
    ctx.fillStyle = '#1f5443';
    ctx.fillRect(30, 26, 418, 288);
    ctx.strokeStyle = '#123328';
    ctx.lineWidth = 3;
    ctx.strokeRect(30, 26, 418, 288);

    drawTag(ctx, 48, 36, `REMOVE: ${scenario.partLabel.toUpperCase()}`, '#10241d', '#ffe399');

    // Safety latch toggle
    ctx.fillStyle = state.latchReleased ? '#264d36' : '#63372c';
    ctx.fillRect(LATCH_BTN.x, LATCH_BTN.y, LATCH_BTN.w, LATCH_BTN.h);
    ctx.strokeStyle = !state.latchReleased && Math.sin(elapsed * 6) > 0 ? '#ffe07d' : '#14171c';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(LATCH_BTN.x, LATCH_BTN.y, LATCH_BTN.w, LATCH_BTN.h);
    ctx.fillStyle = state.latchReleased ? '#9df2b8' : '#ffd8cc';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      state.latchReleased ? 'LATCH RELEASED ✓' : `RELEASE ${scenario.latchLabel.split(' ')[0]!.toUpperCase()} CLIP`,
      LATCH_BTN.x + LATCH_BTN.w / 2,
      LATCH_BTN.y + 22,
    );
    ctx.textAlign = 'left';

    // Component silhouette plate
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(62, 114, 354, 114);
    ctx.strokeStyle = '#5c6a7d';
    ctx.lineWidth = 3;
    ctx.strokeRect(62, 114, 354, 114);
    ctx.fillStyle = '#8b99ab';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HOLD CLICK ON EACH SCREW (OR HOLD SPACE) TO UNSCREW', 239, 214);
    ctx.textAlign = 'left';

    // 3 Spinning Retention Screws
    SCREW_CENTERS.forEach((pt, idx) => {
      const prog = state.screwProgress[idx] ?? 0;
      const done = prog >= 1;
      const active = heldScrewIdx === idx && !done;

      // Hole base
      ctx.fillStyle = '#14171c';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 24, 0, Math.PI * 2);
      ctx.fill();

      // Circular progress ring
      ctx.strokeStyle = done ? '#5ce079' : active ? '#ffe07d' : '#4f5d70';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 28, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      ctx.stroke();

      if (!done) {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(-prog * Math.PI * 5);
        ctx.fillStyle = active ? '#ffe07d' : '#d6b054';
        ctx.beginPath();
        ctx.arc(0, 0, 17 * (1 - prog * 0.2), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4f3a12';
        ctx.fillRect(-11, -3, 22, 6);
        ctx.fillRect(-3, -11, 6, 22);
        ctx.restore();
      } else {
        ctx.fillStyle = '#5ce079';
        ctx.font = 'bold 13px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('OUT', pt.x, pt.y + 5);
        ctx.textAlign = 'left';
      }
    });

    // Extract button
    const canExtract = state.latchReleased && areAllScrewsOut();
    ctx.fillStyle = canExtract ? '#3b8c5c' : '#3d454f';
    ctx.fillRect(EXTRACT_BTN.x, EXTRACT_BTN.y, EXTRACT_BTN.w, EXTRACT_BTN.h);
    ctx.strokeStyle = canExtract && Math.sin(elapsed * 6) > 0 ? '#ffe899' : '#181c20';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(EXTRACT_BTN.x, EXTRACT_BTN.y, EXTRACT_BTN.w, EXTRACT_BTN.h);
    ctx.fillStyle = canExtract ? '#fffdf8' : '#9aa4b0';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('EXTRACT FAULTY PART', EXTRACT_BTN.x + EXTRACT_BTN.w / 2, EXTRACT_BTN.y + 23);
    ctx.textAlign = 'left';

    // Right: Magnetic Screw Tray
    ctx.fillStyle = '#382a20';
    ctx.fillRect(466, 26, 148, 288);
    ctx.strokeStyle = '#7a5d46';
    ctx.lineWidth = 3;
    ctx.strokeRect(466, 26, 148, 288);
    drawTag(ctx, 480, 38, 'SCREW TRAY', '#241a13', '#ffe2b3');

    for (let i = 0; i < 3; i += 1) {
      const ty = 114 + i * 56;
      ctx.fillStyle = '#24292e';
      ctx.beginPath();
      ctx.arc(540, ty, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5f6973';
      ctx.lineWidth = 2;
      ctx.stroke();

      if ((state.screwProgress[i] ?? 0) >= 1) {
        ctx.fillStyle = '#e6b84c';
        ctx.beginPath();
        ctx.arc(540, ty, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4f3a12';
        ctx.fillRect(533, ty - 2, 14, 4);
        ctx.fillRect(538, ty - 7, 4, 14);
      }
    }
  };

  const drawStage3SparePicker = (): void => {
    ctx.fillStyle = '#1d2126';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Left: Spec Sheet Clipboard
    ctx.fillStyle = '#e8dcc3';
    ctx.fillRect(30, 34, 224, 272);
    ctx.strokeStyle = '#5c452d';
    ctx.lineWidth = 3;
    ctx.strokeRect(30, 34, 224, 272);
    ctx.fillStyle = '#4f3b28';
    ctx.fillRect(92, 24, 100, 18);

    ctx.fillStyle = '#24180f';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(scenario.specTitle, 46, 70);
    ctx.fillStyle = '#755c44';
    ctx.fillRect(46, 80, 190, 2);

    ctx.font = 'bold 11.5px Consolas, monospace';
    ctx.fillStyle = '#2b2016';
    scenario.specLines.forEach((line, idx) => {
      ctx.fillText(`• ${line}`, 46, 116 + idx * 34);
    });
    ctx.fillStyle = '#5c4a38';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('Verify all specs before', 46, 266);
    ctx.fillText('selecting a replacement.', 46, 282);

    // Right: 4 Neutral Spare Cards (NO spoiler colors!)
    drawTag(ctx, 274, 20, 'SPARE PARTS INVENTORY — SELECT COMPATIBLE UNIT', '#1b2630', '#ffe2b3');
    spares.forEach((sp, idx) => {
      const box = SPARE_CARD_BOXES[idx]!;
      ctx.fillStyle = '#29313b';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = '#6c7c8f';
      ctx.lineWidth = 2;
      ctx.strokeRect(box.x, box.y, box.w, box.h);

      ctx.fillStyle = '#eef4f7';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(sp.name, box.x + 14, box.y + 23);
      ctx.fillStyle = '#c4d2de';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(sp.specLine, box.x + 14, box.y + 43);
    });
  };

  const drawStage4TorqueAndBurnIn = (): void => {
    ctx.fillStyle = '#1d2126';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#212b33';
    ctx.fillRect(36, 24, 568, 292);
    ctx.strokeStyle = '#4f6d7a';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 24, 568, 292);

    if (state.boltsTorqued < 2) {
      drawTag(ctx, 186, 38, 'TORQUE NEW PART MOUNTING BOLTS', '#183324', '#9df2b8');
      for (let i = 0; i < 2; i += 1) {
        const cfg = torqueConfigs[i]!;
        const bx = 114 + i * 218;
        const done = i < state.boltsTorqued;
        const active = i === state.boltsTorqued;
        ctx.fillStyle = done ? '#1c3b26' : active ? '#3b2f18' : '#1f242b';
        ctx.fillRect(bx, 82, 194, 34);
        ctx.strokeStyle = done ? '#5ce079' : active ? '#f5be49' : '#4a525c';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, 82, 194, 34);
        ctx.fillStyle = done ? '#9df2b8' : active ? '#ffe299' : '#8b95a1';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(done ? `${cfg.label} ✓` : cfg.label, bx + 97, 103);
      }
      ctx.textAlign = 'left';

      // Mounted part graphic
      ctx.fillStyle = '#2f473d';
      ctx.fillRect(156, 140, 328, 66);
      ctx.strokeStyle = '#6ec295';
      ctx.lineWidth = 2;
      ctx.strokeRect(156, 140, 328, 66);
      ctx.fillStyle = '#e6f7ed';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${scenario.spares[0]!.name} — ${state.boltsTorqued}/2 BOLTS TORQUED`, 320, 178);
      ctx.textAlign = 'left';

      const cfg = torqueConfigs[state.boltsTorqued] ?? torqueConfigs[0]!;
      ctx.fillStyle = '#14171c';
      ctx.fillRect(TORQUE_BAR.x, TORQUE_BAR.y, TORQUE_BAR.w, TORQUE_BAR.h);
      const zx = TORQUE_BAR.x + Math.round(cfg.zoneStart * TORQUE_BAR.w);
      const zw = Math.round(cfg.zoneWidth * TORQUE_BAR.w);
      ctx.fillStyle = '#2e7a43';
      ctx.fillRect(zx, TORQUE_BAR.y + 3, zw, TORQUE_BAR.h - 6);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(zx + 4, TORQUE_BAR.y + 6, Math.max(4, zw - 8), TORQUE_BAR.h - 12);
      ctx.strokeStyle = '#8b96a3';
      ctx.lineWidth = 3;
      ctx.strokeRect(TORQUE_BAR.x, TORQUE_BAR.y, TORQUE_BAR.w, TORQUE_BAR.h);

      const cx = TORQUE_BAR.x + torqueCursor * TORQUE_BAR.w;
      ctx.fillStyle = '#ffe88a';
      ctx.fillRect(cx - 5, TORQUE_BAR.y - 6, 10, TORQUE_BAR.h + 12);
      ctx.strokeStyle = '#291d05';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 5, TORQUE_BAR.y - 6, 10, TORQUE_BAR.h + 12);

      ctx.fillStyle = '#dce6ef';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN TORQUE ZONE', 320, 294);
      ctx.textAlign = 'left';
      return;
    }

    if (!state.latchLocked) {
      drawTag(ctx, 198, 42, 'SECURE SAFETY RETENTION LATCH', '#183324', '#ffe29e');
      ctx.fillStyle = '#2e3a42';
      ctx.fillRect(140, 96, 360, 82);
      ctx.strokeStyle = '#5ce079';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(140, 96, 360, 82);
      ctx.fillStyle = '#e8f7ed';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${scenario.spares[0]!.name} — 2/2 BOLTS TORQUED`, 320, 142);

      ctx.fillStyle = '#b5762e';
      ctx.fillRect(STAGE4_LATCH_BTN.x, STAGE4_LATCH_BTN.y, STAGE4_LATCH_BTN.w, STAGE4_LATCH_BTN.h);
      ctx.strokeStyle = Math.sin(elapsed * 7) > 0 ? '#ffe899' : '#261a08';
      ctx.lineWidth = 3;
      ctx.strokeRect(STAGE4_LATCH_BTN.x, STAGE4_LATCH_BTN.y, STAGE4_LATCH_BTN.w, STAGE4_LATCH_BTN.h);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(`LOCK ${scenario.latchLabel.toUpperCase()}`, STAGE4_LATCH_BTN.x + STAGE4_LATCH_BTN.w / 2, STAGE4_LATCH_BTN.y + 27);
      ctx.textAlign = 'left';
      return;
    }

    // Sub-step 4c: Live POST & Voltage Rail Burn-In
    const postNow = state.burnInPassed
      ? 'AA'
      : holdingBurnIn || spaceHeld
        ? burnInPct < 33
          ? '00'
          : burnInPct < 66
            ? 'A2'
            : 'd6'
        : scenario.postCode;

    drawTag(ctx, 186, 38, 'LIVE POST & VOLTAGE RAIL BURN-IN', '#143322', state.burnInPassed ? '#85f29f' : '#ffe29e');

    // POST Hex display
    ctx.fillStyle = '#10151b';
    ctx.fillRect(68, 78, 128, 122);
    ctx.strokeStyle = state.burnInPassed ? '#5ce079' : '#4a6273';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(68, 78, 128, 122);
    ctx.fillStyle = '#8fa4b5';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('POST HEX', 132, 100);
    ctx.fillStyle = state.burnInPassed ? '#5ce079' : '#ffbd59';
    ctx.font = 'bold 40px Consolas, monospace';
    ctx.fillText(postNow, 132, 154);
    ctx.fillStyle = state.burnInPassed ? '#9df2b8' : '#b8c8d4';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(state.burnInPassed ? 'SYSTEM OK!' : 'HOLD TO TEST', 132, 184);
    ctx.textAlign = 'left';

    // 3 Voltage Rail Meters
    const rails = [
      { label: '+12V RAIL', target: 12.02, unit: 'V' },
      { label: '+5V RAIL', target: 5.01, unit: 'V' },
      { label: '+3.3V RAIL', target: 3.31, unit: 'V' },
    ];
    rails.forEach((rail, idx) => {
      const ry = 84 + idx * 40;
      const pct = clamp(burnInPct / 100, 0, 1);
      ctx.fillStyle = '#d4e2ed';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(rail.label, 224, ry + 14);

      ctx.fillStyle = '#12181f';
      ctx.fillRect(310, ry, 188, 20);
      ctx.fillStyle = state.burnInPassed ? '#5ce079' : '#4ad2f5';
      ctx.fillRect(312, ry + 2, Math.round(184 * pct), 16);
      ctx.strokeStyle = '#4a6273';
      ctx.lineWidth = 2;
      ctx.strokeRect(310, ry, 188, 20);

      ctx.fillStyle = '#ffe899';
      ctx.fillText(`${(rail.target * pct).toFixed(2)}${rail.unit}`, 510, ry + 14);
    });

    // Burn-in Hold Button
    ctx.fillStyle = state.burnInPassed ? '#2d7a47' : holdingBurnIn || spaceHeld ? '#4a8f58' : '#3a7eb8';
    ctx.fillRect(BURNIN_BTN.x, BURNIN_BTN.y, BURNIN_BTN.w, BURNIN_BTN.h);
    ctx.strokeStyle = state.burnInPassed ? '#85f29f' : Math.sin(elapsed * 6) > 0 ? '#ffe899' : '#14171c';
    ctx.lineWidth = 3;
    ctx.strokeRect(BURNIN_BTN.x, BURNIN_BTN.y, BURNIN_BTN.w, BURNIN_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      state.burnInPassed ? 'BURN-IN PASSED ✓' : 'HOLD: POWER / BURN-IN',
      BURNIN_BTN.x + BURNIN_BTN.w / 2,
      BURNIN_BTN.y + 29,
    );
    ctx.textAlign = 'left';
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

    // Stage 2: Spinning screw unscrew progress
    if (state.faultDiagnosed && !state.oldPartExtracted && state.latchReleased) {
      const targetIdx =
        heldScrewIdx !== null && state.screwProgress[heldScrewIdx]! < 1
          ? heldScrewIdx
          : spaceHeld
            ? state.screwProgress.findIndex((p) => p < 1)
            : -1;

      if (targetIdx >= 0) {
        const prev = state.screwProgress[targetIdx]!;
        const next = Math.min(1, prev + dt * 1.15);
        state.screwProgress[targetIdx] = next;
        screwSparkTimer -= dt;
        const pt = SCREW_CENTERS[targetIdx]!;
        if (screwSparkTimer <= 0) {
          screwSparkTimer = 0.08;
          spawnParticles(particles, pt.x, pt.y, 2, ['#ffe07d', '#fff8d6'], { speed: 70, gravity: 90, size: 2.5, life: 0.28 });
        }
        if (next >= 1 && prev < 1) {
          heldScrewIdx = null;
          sfx.hit(targetIdx);
          spawnParticles(particles, pt.x, pt.y, 12, ['#5ce079', '#ffe07d']);
          spawnPopup(popups, pt.x, pt.y - 26, 'OUT!', '#85f29f', 0.7);
          persist();
          syncUi();
        }
      }
    }

    // Stage 4a: Torque bar oscillation
    if (state.sparePicked && state.boltsTorqued < 2) {
      if (torqueGrace > 0) torqueGrace = Math.max(0, torqueGrace - dt);
      const cfg = torqueConfigs[state.boltsTorqued] ?? torqueConfigs[0]!;
      torqueCursor += torqueDir * cfg.speed * dt;
      if (torqueCursor >= 1) {
        torqueCursor = 1;
        torqueDir = -1;
      } else if (torqueCursor <= 0) {
        torqueCursor = 0;
        torqueDir = 1;
      }
    }

    // Stage 4c: Hold-to-Burn-In
    if (state.sparePicked && state.boltsTorqued >= 2 && state.latchLocked && !state.burnInPassed) {
      if (holdingBurnIn || spaceHeld) {
        burnInPct = Math.min(100, burnInPct + dt * 66);
        if (burnInPct >= 100) {
          burnInPct = 100;
          state.burnInPassed = true;
          holdingBurnIn = false;
          spaceHeld = false;
          hint = '';
          sfx.lock();
          spawnParticles(particles, 320, 140, 26, ['#5ce079', '#ffe07d', '#79e8ff', '#fffdf8'], { speed: 165, gravity: 110 });
          spawnPopup(popups, 320, 118, 'POST AA · ALL RAILS OK!', '#85f29f', 1.3);
          persist();
          syncUi();
        }
      } else if (burnInPct > 0) {
        burnInPct = Math.max(0, burnInPct - dt * 40);
      }

      if (performance.now() - lastTelemetrySync >= 100) {
        lastTelemetrySync = performance.now();
        syncTelemetry();
      }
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
    const stage = getStageNum();
    if (stage === 1) drawStage1Probe();
    else if (stage === 2) drawStage2Disassembly();
    else if (stage === 3) drawStage3SparePicker();
    else drawStage4TorqueAndBurnIn();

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
    hint = '';
    const stage = getStageNum();

    if (stage === 1) {
      for (const bay of BAY_DEFS) {
        if (pointInBox(pt, bay.box)) {
          state.probedPart = bay.id;
          sfx.hit(0);
          spawnParticles(particles, bay.probePt.x, bay.probePt.y, 6, ['#79e8ff', '#ffe07d'], { speed: 60, gravity: 40, size: 2.5 });
          persist();
          syncUi();
          return;
        }
      }
      if (pointInBox(pt, CONFIRM_FAULT_BTN)) {
        confirmDiagnosedBay();
      }
      return;
    }

    if (stage === 2) {
      if (pointInBox(pt, LATCH_BTN) && !state.latchReleased) {
        state.latchReleased = true;
        sfx.hit(1);
        spawnPopup(popups, LATCH_BTN.x + 87, LATCH_BTN.y - 8, 'CLIP RELEASED!', '#85f29f', 0.8);
        persist();
        syncUi();
        return;
      }
      for (let i = 0; i < SCREW_CENTERS.length; i += 1) {
        if (distance(pt, SCREW_CENTERS[i]!) <= 28 && state.screwProgress[i]! < 1) {
          if (!state.latchReleased) {
            hint = `Release the ${scenario.latchLabel} first!`;
            sfx.miss();
            triggerShake(5, 0.2);
            syncUi();
            return;
          }
          heldScrewIdx = i;
          canvas.setPointerCapture(event.pointerId);
          return;
        }
      }
      if (pointInBox(pt, EXTRACT_BTN)) {
        extractFaultyPart();
      }
      return;
    }

    if (stage === 3) {
      for (let i = 0; i < spares.length; i += 1) {
        const sp = spares[i]!;
        if (pointInBox(pt, SPARE_CARD_BOXES[i]!)) {
          if (sp.compatible) {
            state.sparePicked = true;
            torqueCursor = 0;
            torqueDir = 1;
            torqueGrace = 0.35;
            hint = '';
            sfx.lock();
            spawnPopup(popups, 320, 140, 'COMPATIBLE SPARE!', '#85f29f', 1.1);
          } else {
            state.mistakes += 1;
            hint = sp.rejectReason;
            sfx.miss();
            triggerShake(6, 0.24);
            spawnPopup(popups, 440, SPARE_CARD_BOXES[i]!.y + 24, 'INCOMPATIBLE!', '#ff9c94', 0.9);
          }
          persist();
          syncUi();
          return;
        }
      }
      return;
    }

    // Stage 4
    if (state.boltsTorqued < 2) {
      const barHit: Box = {
        x: TORQUE_BAR.x - 16,
        y: TORQUE_BAR.y - 16,
        w: TORQUE_BAR.w + 32,
        h: TORQUE_BAR.h + 32,
      };
      if (pointInBox(pt, barHit)) {
        attemptTorqueLock();
      }
      return;
    }
    if (!state.latchLocked) {
      if (pointInBox(pt, STAGE4_LATCH_BTN)) {
        state.latchLocked = true;
        sfx.hit(2);
        spawnPopup(popups, 320, 190, 'LATCH LOCKED!', '#85f29f', 0.85);
        persist();
        syncUi();
      }
      return;
    }
    if (!state.burnInPassed && pointInBox(pt, BURNIN_BTN)) {
      holdingBurnIn = true;
      canvas.setPointerCapture(event.pointerId);
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    heldScrewIdx = null;
    holdingBurnIn = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== 'Space') return;
    if (!state.burnInPassed) {
      event.preventDefault();
    }
    const stage = getStageNum();

    if (stage === 2 && state.latchReleased && !areAllScrewsOut()) {
      spaceHeld = true;
      return;
    }
    if (stage === 4 && state.boltsTorqued >= 2 && state.latchLocked && !state.burnInPassed) {
      spaceHeld = true;
      return;
    }
    if (event.repeat) return;

    if (stage === 2 && state.latchReleased && areAllScrewsOut()) {
      extractFaultyPart();
      return;
    }
    if (stage === 4) {
      if (state.boltsTorqued < 2) {
        attemptTorqueLock();
      } else if (!state.latchLocked) {
        state.latchLocked = true;
        sfx.hit(2);
        spawnPopup(popups, 320, 190, 'LATCH LOCKED!', '#85f29f', 0.85);
        persist();
        syncUi();
      }
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      spaceHeld = false;
    }
  };

  const onCompleteClick = (): void => {
    if (state.burnInPassed) {
      onSolved({
        ...scenario.summary,
        repairGrade: getRepairGrade(state.mistakes).grade,
        mistakes: state.mistakes,
      });
    }
  };

  const onWindowBlur = (): void => {
    spaceHeld = false;
    holdingBurnIn = false;
    heldScrewIdx = null;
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
