import type { TicketFixSummary } from '../types/ticket';
import {
  buildFixSummaryHtml,
  clamp,
  distance,
  drawLed,
  drawParticles,
  drawPopups,
  drawSaggingCable,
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
import { renderThermalPastePuzzle, renderUpsSurgePuzzle } from './hardwareSpecialPuzzles';
import { renderPcPartSwapPuzzle } from './pcPartSwapPuzzle';
import { renderCpuReplacePuzzle, renderLaptopRepairPuzzle } from './hardwareNewPuzzles';
import type { PuzzleRenderer } from './puzzleHost';

interface DustBunny {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  vented: boolean;
  seed: number;
}

interface HardwareState {
  screwsRemoved: boolean[];
  panelOpen: boolean;
  dustCleared: boolean;
  ramUnlatched: boolean;
  faultyRamRemoved: boolean;
  ramPicked: boolean;
  ramLatchesLocked: number;
  cablePlugged: boolean;
  cableSeated: boolean;
  psuOn: boolean;
  powerTested: boolean;
  mistakes: number;
}

const CANVAS_W = 640;
const CANVAS_H = 340;
const TOTAL_DUST = 14;

const SCREW_POSITIONS: readonly Point[] = [
  { x: 48, y: 42 },
  { x: 436, y: 42 },
  { x: 48, y: 298 },
  { x: 436, y: 298 },
];

// Dust Clean geometry
const CASE_INNER: Box = { x: 36, y: 32, w: 410, h: 276 };
const EXHAUST_VENT_TOP = 66;
const EXHAUST_VENT_BOTTOM = 210;
const CPU_FAN_CENTER: Point = { x: 176, y: 152 };

// RAM Swap geometry (faulty slot & DDR spec are seeded per ticket!)
const RAM_SLOT_GEOM: readonly { id: 'A' | 'B' | 'C'; label: string; box: Box; latchBox: Box }[] = [
  { id: 'A', label: 'SLOT A', box: { x: 162, y: 66, w: 44, h: 118 }, latchBox: { x: 158, y: 46, w: 52, h: 20 } },
  { id: 'B', label: 'SLOT B', box: { x: 242, y: 66, w: 44, h: 118 }, latchBox: { x: 238, y: 46, w: 52, h: 20 } },
  { id: 'C', label: 'SLOT C', box: { x: 322, y: 66, w: 44, h: 118 }, latchBox: { x: 318, y: 46, w: 52, h: 20 } },
];
const FAULTY_BIN_BOX: Box = { x: 478, y: 54, w: 134, h: 102 };
const RAM_OPTION_BOXES: readonly Box[] = [
  { x: 478, y: 66, w: 134, h: 66 },
  { x: 478, y: 146, w: 134, h: 66 },
  { x: 478, y: 226, w: 134, h: 66 },
];
const RAM_SPECS: readonly { id: 'ddr3' | 'ddr4' | 'ddr5'; label: string; sub: string; tag: string }[] = [
  { id: 'ddr3', label: 'DDR3 8GB', sub: '240-pin · 1.5V', tag: 'DDR3 · 240p · 1.5V' },
  { id: 'ddr4', label: 'DDR4 8GB', sub: '288-pin · 1.2V', tag: 'DDR4 · 288p · 1.2V' },
  { id: 'ddr5', label: 'DDR5 16GB', sub: '288-pin · 1.1V', tag: 'DDR5 · 288p · 1.1V' },
];
const RAM_TIMING_BAR: Box = { x: 116, y: 244, w: 408, h: 36 };
const RAM_LATCH_CONFIGS: readonly { label: string; speed: number; zoneStart: number; zoneWidth: number }[] = [
  { label: '1: TOP LATCH', speed: 1.1, zoneStart: 0.56, zoneWidth: 0.22 },
  { label: '2: BOTTOM LATCH', speed: 1.35, zoneStart: 0.24, zoneWidth: 0.17 },
];

// Loose Cable geometry
const CABLE_HEADERS: readonly { id: 'cpu_fan' | 'sata' | 'atx'; label: string; box: Box }[] = [
  { id: 'cpu_fan', label: 'CPU_FAN 4P', box: { x: 280, y: 62, w: 120, h: 38 } },
  { id: 'sata', label: 'SATA_PWR 15P', box: { x: 280, y: 118, w: 120, h: 38 } },
  { id: 'atx', label: 'ATX_24P MAIN', box: { x: 280, y: 174, w: 120, h: 38 } },
];
const CABLE_ORIGIN: Point = { x: 158, y: 256 };
const CABLE_REST: Point = { x: 204, y: 266 };
const V12_BAR_X = 502;
const V12_BAR_Y = 50;
const V12_BAR_W = 46;
const V12_BAR_H = 236;
const V12_GRIP_H = 68;
const LOCK_GAUGE_X = 472;
const SPARK_GAUGE_X = 562;
const GAUGE_W = 16;

// Power Test geometry
const PSU_BOX: Box = { x: 42, y: 214, w: 132, h: 78 };
const PSU_SWITCH_BOX: Box = { x: 64, y: 242, w: 40, h: 24 };
const POWER_BTN_CENTER: Point = { x: 408, y: 268 };

function buildDustBunnies(): DustBunny[] {
  const list: DustBunny[] = [];
  for (let i = 0; i < TOTAL_DUST; i += 1) {
    const angle = (i / TOTAL_DUST) * Math.PI * 2 + (i % 3) * 0.35;
    const dist = 28 + (i % 4) * 28;
    const x = clamp(Math.round(CPU_FAN_CENTER.x + Math.cos(angle) * dist), 68, 340);
    const y = clamp(Math.round(CPU_FAN_CENTER.y + Math.sin(angle) * dist), 64, 184);
    list.push({
      x,
      y,
      vx: 0,
      vy: 0,
      r: 10 + (i % 3) * 3,
      vented: false,
      seed: i * 1.9,
    });
  }
  return list;
}

function readInitialState(saved: Record<string, unknown>): HardwareState {
  const screwsRaw = saved.screwsRemoved;
  const screwsRemoved =
    Array.isArray(screwsRaw) && screwsRaw.length === 4
      ? screwsRaw.map(Boolean)
      : [false, false, false, false];
  const latchesRaw = typeof saved.ramLatchesLocked === 'number' ? saved.ramLatchesLocked : 0;
  const mistakesRaw = typeof saved.mistakes === 'number' ? saved.mistakes : 0;

  return {
    screwsRemoved,
    panelOpen: Boolean(saved.panelOpen),
    dustCleared: Boolean(saved.dustCleared),
    ramUnlatched: Boolean(saved.ramUnlatched),
    faultyRamRemoved: Boolean(saved.faultyRamRemoved),
    ramPicked: Boolean(saved.ramPicked),
    ramLatchesLocked: clamp(Math.floor(latchesRaw), 0, 2),
    cablePlugged: Boolean(saved.cablePlugged),
    cableSeated: Boolean(saved.cableSeated),
    psuOn: Boolean(saved.psuOn),
    powerTested: Boolean(saved.powerTested),
    mistakes: Math.max(0, Math.floor(mistakesRaw)),
  };
}

function getSummary(variant: string, templateId: string): TicketFixSummary {
  if (variant === 'dust_clean') {
    return {
      rootCause: 'Dust Buildup on CPU Fan & Vents',
      actionTaken: 'Cleared Dust Buildup with Compressed Air',
      verification: 'Power Test Passed — Temps Normal (39°C)',
    };
  }
  if (variant === 'ram_swap') {
    return {
      rootCause: 'Faulty RAM Module (Slot B)',
      actionTaken: 'Unclipped & Replaced Faulty RAM with Spare 8GB Stick',
      verification: 'POST Check Passed — 16GB Detected',
    };
  }
  const isSata = templateId === 'hw_mara_hdd';
  return {
    rootCause: isSata ? 'Loose SATA Drive Cable' : 'Loose Power / Drive Cable',
    actionTaken: 'Matched Header & Stabilized Internal Cable Firmly',
    verification: 'Power Test Passed — System Booted',
  };
}

export const renderHardwarePuzzle: PuzzleRenderer = (ctx) => {
  if (ctx.ticket.puzzleVariant === 'thermal_paste') {
    return renderThermalPastePuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'ups_surge') {
    return renderUpsSurgePuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'pc_part_swap') {
    return renderPcPartSwapPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'laptop_repair') {
    return renderLaptopRepairPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'cpu_replace') {
    return renderCpuReplacePuzzle(ctx);
  }
  return renderClassicHardwarePuzzle(ctx);
};

const renderClassicHardwarePuzzle: PuzzleRenderer = ({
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
  const diff = getDayDifficulty(day, hasToolkit);
  const rng = seededRng(`${ticket.id}_${day}`);
  const isSata =
    ticket.templateId === 'hw_mara_hdd' ||
    ticket.templateId === 'hw_priya_cable' ||
    (ticket.templateId !== 'hw_ken_cable' && rng() < 0.5);
  const expectedHeaderId: 'sata' | 'atx' = isSata ? 'sata' : 'atx';
  const expectedHeaderLabel = isSata ? 'SATA_PWR 15P' : 'ATX_24P MAIN';

  // Seeded faulty RAM slot (A / B / C) and board memory spec (DDR3 / DDR4 / DDR5)
  const faultySlotIdx = Math.floor(rng() * 3);
  const ramSlots = RAM_SLOT_GEOM.map((geom, idx) => ({
    ...geom,
    errs: idx === faultySlotIdx ? `${320 + Math.floor(rng() * 190)} ERR` : '0 ERR',
    faulty: idx === faultySlotIdx,
  }));
  const faultySlot = ramSlots[faultySlotIdx] ?? ramSlots[1]!;

  const targetSpec = RAM_SPECS[Math.floor(rng() * RAM_SPECS.length)] ?? RAM_SPECS[1]!;
  const shuffledSpecs = RAM_SPECS.slice();
  for (let i = shuffledSpecs.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffledSpecs[i]!;
    shuffledSpecs[i] = shuffledSpecs[j]!;
    shuffledSpecs[j] = tmp;
  }
  const ramPartOptions = shuffledSpecs.map((spec, idx) => ({
    id: spec.id,
    label: spec.label,
    sub: spec.sub,
    box: RAM_OPTION_BOXES[idx]!,
    correct: spec.id === targetSpec.id,
  }));

  const summary: TicketFixSummary =
    variant === 'ram_swap'
      ? {
          rootCause: `Faulty RAM Module (${faultySlot.label})`,
          actionTaken: `Unclipped & Replaced Faulty RAM with Spare ${targetSpec.label}`,
          verification: `POST Check Passed — ${targetSpec.label} Detected`,
        }
      : variant === 'loose_cable'
        ? {
            rootCause: isSata ? 'Loose SATA Drive Cable' : 'Loose Power / Drive Cable',
            actionTaken: 'Matched Header & Stabilized Internal Cable Firmly',
            verification: 'Power Test Passed — System Booted',
          }
        : getSummary(variant, ticket.templateId);

  const ramLatchConfigs = RAM_LATCH_CONFIGS.map((cfg) => {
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
  let lastSummaryShown = false;

  // Shared juice
  let shakeTime = 0;
  let shakeIntensity = 0;
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  // Shared input
  let pointerPos: Point = { x: 240, y: 160 };
  let pointerDown = false;
  let spaceHeld = false;
  let fanAngle = 0;
  let hintMsg = '';

  // Dust clean state
  const dustBunnies = buildDustBunnies();
  if (variant === 'dust_clean') {
    for (let i = 0; i < dustBunnies.length; i += 1) {
      if (state.dustCleared) {
        dustBunnies[i]!.vented = true;
      } else if (Array.isArray(savedState.ventedMask) && savedState.ventedMask[i]) {
        dustBunnies[i]!.vented = true;
      }
    }
  }
  let canFrost = 0; // 0..100
  let ventCombo = 0;

  // RAM swap state
  let draggingFaultyRam = false;
  let faultySelected = false;
  let ramTimingCursor = 0;
  let ramTimingDir = 1;
  let ramTimingGrace = 0;

  // Loose cable state
  const v12GripH = hasToolkit ? 78 : V12_GRIP_H;
  let draggingCable = false;
  let cableSelected = false;
  let plugPos: Point = { ...CABLE_REST };
  let lockProgress = state.cableSeated ? 100 : 0;
  let sparkRisk = 0;
  let v12Grace = 1.4;
  let gripY = 0.52;
  let gripVel = 0;
  let targetY = 0.52;
  let targetGoalY = 0.3;
  let targetMoveTimer = 1.9;
  let snagTelegraph = 0;
  let onTargetTick = 0;

  const isFaultFixed = (): boolean => {
    if (variant === 'dust_clean') return state.dustCleared;
    if (variant === 'ram_swap') return state.ramLatchesLocked >= 2;
    return state.cableSeated;
  };

  const isV12Active = (): boolean =>
    state.panelOpen && variant === 'loose_cable' && state.cablePlugged && !state.cableSeated;

  const isRamTimingActive = (): boolean =>
    state.panelOpen &&
    variant === 'ram_swap' &&
    state.ramUnlatched &&
    state.faultyRamRemoved &&
    state.ramPicked &&
    state.ramLatchesLocked < 2;

  const isDustActive = (): boolean =>
    state.panelOpen && variant === 'dust_clean' && !state.dustCleared;

  const isMinigameActive = (): boolean =>
    isDustActive() || isRamTimingActive() || isV12Active();

  const getVentedCount = (): number => dustBunnies.filter((d) => d.vented).length;

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  const persist = (): void => {
    saveState({
      screwsRemoved: state.screwsRemoved,
      panelOpen: state.panelOpen,
      dustCleared: state.dustCleared,
      ramUnlatched: state.ramUnlatched,
      faultyRamRemoved: state.faultyRamRemoved,
      ramPicked: state.ramPicked,
      ramLatchesLocked: state.ramLatchesLocked,
      cablePlugged: state.cablePlugged,
      cableSeated: state.cableSeated,
      psuOn: state.psuOn,
      powerTested: state.powerTested,
      mistakes: state.mistakes,
      ...(variant === 'dust_clean' ? { ventedMask: dustBunnies.map((d) => d.vented) } : {}),
    });
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-hw-step="1">1. Unscrew Panel</li>
      <li class="puzzle-step" data-hw-step="2">2. Hands-On Repair</li>
      <li class="puzzle-step" data-hw-step="3">3. PSU &amp; Power Test</li>
    </ul>
    <div class="puzzle-banner" data-hw-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-hw-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-hw-telemetry></div>
    <div data-hw-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-hw-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-hw-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-hw-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-hw-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-hw-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-hw-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-hw-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-hw-step="2"]');
  const step3El = container.querySelector<HTMLElement>('[data-hw-step="3"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    throw new Error('Failed to mount Hardware puzzle elements.');
  }

  const getBannerText = (): string => {
    if (!state.panelOpen) {
      const left = state.screwsRemoved.filter((v) => !v).length;
      return `Click all 4 brass thumbscrews (or press Space) to open the tower (${left} left).`;
    }
    if (!isFaultFixed()) {
      if (hintMsg) return hintMsg;
      if (variant === 'dust_clean') {
        return 'Hold Left-Click and sweep dust bunnies out the glowing cyan Exhaust Vent!';
      }
      if (variant === 'ram_swap') {
        if (!state.ramUnlatched) return 'Read the MemTest86 ERR table and click the latch on the failing RAM slot!';
        if (!state.faultyRamRemoved) return `Drag the unlatched ${faultySlot.label} stick into the Faulty Bin (or click both).`;
        if (!state.ramPicked) return 'Check the motherboard SPEC tag and pick the matching memory module!';
        const cfg = ramLatchConfigs[state.ramLatchesLocked];
        return `Tap Click or Space in the green zone to lock ${cfg?.label ?? 'latch'}!`;
      }
      if (!state.cablePlugged) {
        return "Inspect the loose plug's pinout and seat it into the matching motherboard header!";
      }
      return 'Hold Left-Click or Space to hold the 12.0V clamp inside the green bar!';
    }
    if (!state.psuOn) return 'Repair done! Flip the PSU switch (O -> I) or press Space.';
    if (!state.powerTested) return 'PSU is ON! Press the glowing PWR button (or Space) to run POST.';
    return 'POST OK — Green boot verified! Ready to complete this repair.';
  };

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    if (variant === 'dust_clean') {
      const vented = getVentedCount();
      const cpuTemp = Math.round(94 - (vented / TOTAL_DUST) * 55);
      telemetryEl.innerHTML = `
        <span>CPU Temp: <strong>${cpuTemp}°C</strong></span>
        <span>Vented: <strong>${vented} / ${TOTAL_DUST}</strong></span>
        <span>Can Frost: <strong>${Math.round(canFrost)}%</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else if (variant === 'ram_swap') {
      const stageText = state.powerTested
        ? `POST OK (${targetSpec.label})`
        : state.ramLatchesLocked >= 2
          ? 'SEATED · TEST PWR'
          : state.ramPicked
            ? `LATCH ${state.ramLatchesLocked}/2`
            : state.faultyRamRemoved
              ? 'MATCH BOARD SPEC'
              : state.ramUnlatched
                ? 'EJECT FAULTY'
                : 'CHECK MEMTEST';
      telemetryEl.innerHTML = `
        <span>RAM: <strong>${stageText}</strong></span>
        <span>PSU: <strong>${state.psuOn ? 'ON (I)' : 'OFF (O)'}</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else {
      const stageText = state.powerTested
        ? 'POST OK · BOOTED'
        : state.cableSeated
          ? 'LOCKED · TEST PWR'
          : state.cablePlugged
            ? `12V LOCK ${Math.round(lockProgress)}%`
            : `SEAT ${isSata ? '15-PIN' : '24-PIN'} PLUG`;
      telemetryEl.innerHTML = `
        <span>Cable: <strong>${stageText}</strong></span>
        <span>PSU: <strong>${state.psuOn ? 'ON (I)' : 'OFF (O)'}</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    }
  };

  const syncUiChrome = (): void => {
    const fixed = isFaultFixed();
    step1El?.classList.toggle('is-done', state.panelOpen);
    step1El?.classList.toggle('is-current', !state.panelOpen);
    step2El?.classList.toggle('is-done', fixed);
    step2El?.classList.toggle('is-current', state.panelOpen && !fixed);
    step3El?.classList.toggle('is-done', state.powerTested);
    step3El?.classList.toggle('is-current', fixed && !state.powerTested);

    bannerEl.textContent = getBannerText();
    bannerEl.className = `puzzle-banner${state.powerTested ? ' puzzle-banner--ok' : ''}`;

    const isDragNow = draggingFaultyRam || draggingCable;
    canvas.classList.toggle('is-dragging', isDragNow);
    canvas.classList.toggle('is-spray', isDustActive());
    canvas.classList.toggle('is-interactive', !isDragNow && !isDustActive() && !state.powerTested);

    syncTelemetry();

    if (state.powerTested && !lastSummaryShown) {
      lastSummaryShown = true;
      completeBtn.disabled = false;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else if (!state.powerTested && lastSummaryShown) {
      lastSummaryShown = false;
      completeBtn.disabled = true;
      summaryEl.innerHTML = '';
    } else {
      completeBtn.disabled = !state.powerTested;
    }
  };

  const removeScrewAt = (idx: number): void => {
    const pt = SCREW_POSITIONS[idx];
    if (!pt || state.screwsRemoved[idx]) return;
    state.screwsRemoved[idx] = true;
    const removedCount = state.screwsRemoved.filter(Boolean).length;
    sfx.hit(removedCount - 1);
    spawnParticles(particles, pt.x, pt.y, 12, ['#ffd966', '#fff8d6', '#b8943d'], { speed: 120, gravity: 180 });
    spawnPopup(popups, pt.x, pt.y - 14, `${removedCount}/4`, '#ffe07d', 0.65);
    if (removedCount === 4) {
      state.panelOpen = true;
      sfx.lock();
      spawnPopup(popups, 242, 162, 'COVER OPENED!', '#85f29f', 1.0);
    }
    persist();
    syncUiChrome();
  };

  const triggerPowerAdvance = (): void => {
    if (!isFaultFixed() || state.powerTested) return;
    if (!state.psuOn) {
      state.psuOn = true;
      sfx.hit(0);
      spawnParticles(particles, PSU_SWITCH_BOX.x + 20, PSU_SWITCH_BOX.y + 12, 10, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, PSU_SWITCH_BOX.x + 20, PSU_SWITCH_BOX.y - 12, 'PSU ON!', '#85f29f', 0.8);
    } else {
      state.powerTested = true;
      sfx.lock();
      spawnParticles(particles, POWER_BTN_CENTER.x, POWER_BTN_CENTER.y, 20, ['#5ce079', '#ffe07d', '#fffdf8'], {
        speed: 155,
        gravity: 110,
      });
      spawnPopup(popups, 240, 232, 'POST OK · BOOTED!', '#85f29f', 1.3);
    }
    persist();
    syncUiChrome();
  };

  const attemptRamLatchLock = (): void => {
    if (!isRamTimingActive() || ramTimingGrace > 0) return;
    const cfg = ramLatchConfigs[state.ramLatchesLocked];
    if (!cfg) return;
    const hit = isTimingHit(
      ramTimingCursor,
      cfg.zoneStart,
      cfg.zoneWidth,
      RAM_TIMING_BAR.w,
    );
    const cx = RAM_TIMING_BAR.x + ramTimingCursor * RAM_TIMING_BAR.w;

    if (hit) {
      const idx = state.ramLatchesLocked;
      state.ramLatchesLocked += 1;
      hintMsg = '';
      sfx.hit(idx);
      spawnParticles(particles, cx, RAM_TIMING_BAR.y + 18, 16, ['#5ce079', '#ffe07d', '#fffdf8']);
      spawnPopup(popups, 320, 142, `${cfg.label} CLICKED!`, '#85f29f', 0.95);
      if (state.ramLatchesLocked >= 2) {
        sfx.lock();
        spawnPopup(popups, 320, 108, `${targetSpec.label} SEATED!`, '#ffe07d', 1.2);
      } else {
        ramTimingCursor = 0;
        ramTimingDir = 1;
        ramTimingGrace = 0.35;
      }
      persist();
      syncUiChrome();
    } else {
      state.mistakes += 1;
      hintMsg = `Bent pin! Wait for the marker to hit the green zone on ${cfg.label}.`;
      sfx.tear();
      triggerShake(7, 0.28);
      spawnParticles(particles, cx, RAM_TIMING_BAR.y + 18, 16, ['#ff695e', '#f5be49', '#fff4d4']);
      spawnPopup(popups, 320, 224, 'BENT PIN! RE-ALIGN', '#ff9c94', 1.0);
      persist();
      syncUiChrome();
    }
  };

  // --- Drawing helpers ---
  const drawClosedChassis = (): void => {
    ctx.fillStyle = '#25211e';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#181c22';
    ctx.fillRect(24, 18, 436, 304);
    ctx.fillStyle = '#38404c';
    ctx.fillRect(30, 24, 424, 292);

    ctx.fillStyle = '#252b33';
    for (let y = 76; y <= 246; y += 16) {
      ctx.fillRect(92, y, 298, 7);
    }
    drawTag(ctx, 134, 146, 'SIDE COVER — REMOVE 4 SCREWS', '#1c2026', '#ffe4ad');

    SCREW_POSITIONS.forEach((pt, idx) => {
      if (state.screwsRemoved[idx]) {
        ctx.fillStyle = '#191d22';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      const pulse = 1 + Math.sin(elapsed * 5 + idx) * 0.14;
      ctx.fillStyle = 'rgba(245, 198, 92, 0.32)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 15 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3b2912';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e6b84c';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5c4116';
      ctx.fillRect(pt.x - 6, pt.y - 1.5, 12, 3);
      ctx.fillRect(pt.x - 1.5, pt.y - 6, 3, 12);
    });

    ctx.fillStyle = '#3b2d23';
    ctx.fillRect(472, 24, 148, 292);
    ctx.strokeStyle = '#6e523d';
    ctx.lineWidth = 3;
    ctx.strokeRect(472, 24, 148, 292);
    drawTag(ctx, 488, 42, 'PARTS TRAY', '#241a13', '#ffe2b3');
    ctx.fillStyle = '#d8c5a8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText('Screws Out:', 492, 98);
    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 24px Consolas, monospace';
    ctx.fillText(`${state.screwsRemoved.filter(Boolean).length} / 4`, 512, 132);
    ctx.fillStyle = '#d8c5a8';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CLICK SCREWS', 546, 232);
    ctx.fillText('OR PRESS SPACE', 546, 250);
    ctx.textAlign = 'left';
  };

  const drawPowerControlsBar = (): void => {
    // PSU block
    ctx.fillStyle = '#22262e';
    ctx.fillRect(PSU_BOX.x, PSU_BOX.y, PSU_BOX.w, PSU_BOX.h);
    ctx.strokeStyle = '#4e5663';
    ctx.lineWidth = 2;
    ctx.strokeRect(PSU_BOX.x, PSU_BOX.y, PSU_BOX.w, PSU_BOX.h);
    ctx.fillStyle = '#dce3eb';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillText('PSU 550W', PSU_BOX.x + 12, PSU_BOX.y + 20);

    // Rocker switch
    const fixed = isFaultFixed();
    ctx.fillStyle = state.psuOn ? '#4a8f58' : '#733834';
    ctx.fillRect(PSU_SWITCH_BOX.x, PSU_SWITCH_BOX.y, PSU_SWITCH_BOX.w, PSU_SWITCH_BOX.h);
    ctx.strokeStyle = fixed && !state.psuOn && Math.sin(elapsed * 6) > 0 ? '#ffe280' : '#121518';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(PSU_SWITCH_BOX.x, PSU_SWITCH_BOX.y, PSU_SWITCH_BOX.w, PSU_SWITCH_BOX.h);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(state.psuOn ? 'I' : 'O', PSU_SWITCH_BOX.x + 16, PSU_SWITCH_BOX.y + 16);
    drawLed(ctx, 148, 254, state.psuOn ? 'green' : 'off', 5);

    // Power button
    const btnGlow = fixed && state.psuOn && !state.powerTested;
    if (btnGlow) {
      ctx.fillStyle = 'rgba(92, 224, 121, 0.35)';
      ctx.beginPath();
      ctx.arc(POWER_BTN_CENTER.x, POWER_BTN_CENTER.y, 24 + Math.sin(elapsed * 6) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = state.powerTested ? '#4f9e60' : fixed && state.psuOn ? '#64b875' : '#4a525c';
    ctx.beginPath();
    ctx.arc(POWER_BTN_CENTER.x, POWER_BTN_CENTER.y, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#14171c';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fffef7';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PWR', POWER_BTN_CENTER.x, POWER_BTN_CENTER.y + 3);
    ctx.textAlign = 'left';

    if (state.powerTested) {
      drawTag(
        ctx,
        192,
        258,
        variant === 'ram_swap' ? `POST OK · BOOTED · ${targetSpec.label}` : 'POST OK · BOOTED',
        '#12291c',
        '#85f29f',
      );
    } else if (fixed) {
      drawTag(
        ctx,
        192,
        258,
        state.psuOn ? 'PRESS PWR (OR SPACE) →' : '← FLIP PSU SWITCH (O→I)',
        '#1b2a22',
        '#ffe280',
      );
    }
  };

  const drawDustCleanScene = (): void => {
    ctx.fillStyle = '#1e2126';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Tower case interior
    ctx.fillStyle = '#14171c';
    ctx.fillRect(26, 22, 430, 296);
    ctx.fillStyle = '#2b313b';
    ctx.fillRect(CASE_INNER.x, CASE_INNER.y, CASE_INNER.w, CASE_INNER.h);

    // Motherboard PCB
    ctx.fillStyle = '#1f5443';
    ctx.fillRect(50, 44, 340, 162);
    ctx.strokeStyle = '#123328';
    ctx.lineWidth = 3;
    ctx.strokeRect(50, 44, 340, 162);

    // CPU Cooler fan
    ctx.fillStyle = '#363b42';
    ctx.fillRect(118, 94, 116, 116);
    ctx.fillStyle = '#1c2024';
    ctx.beginPath();
    ctx.arc(CPU_FAN_CENTER.x, CPU_FAN_CENTER.y, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(CPU_FAN_CENTER.x, CPU_FAN_CENTER.y);
    ctx.rotate(fanAngle);
    for (let b = 0; b < 7; b += 1) {
      ctx.rotate((Math.PI * 2) / 7);
      ctx.fillStyle = state.powerTested ? '#66b888' : '#4a525c';
      ctx.fillRect(-5, -42, 10, 30);
    }
    ctx.fillStyle = '#2c3138';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawLed(ctx, 130, 106, state.dustCleared ? 'green' : 'red', 4.5);

    // Glowing Exhaust Vent opening on right wall (x: 446, y: 66..210)
    const ventOpenColor = state.dustCleared ? '#5ce079' : '#4ad2f5';
    ctx.fillStyle = '#121b22';
    ctx.fillRect(438, EXHAUST_VENT_TOP, 26, EXHAUST_VENT_BOTTOM - EXHAUST_VENT_TOP);
    ctx.strokeStyle = ventOpenColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(438, EXHAUST_VENT_TOP, 26, EXHAUST_VENT_BOTTOM - EXHAUST_VENT_TOP);

    // Animated airflow arrows pulling toward Exhaust Vent
    const arrowShift = (elapsed * 32) % 18;
    ctx.strokeStyle = state.dustCleared ? 'rgba(92, 224, 121, 0.55)' : 'rgba(74, 210, 245, 0.5)';
    ctx.lineWidth = 2;
    for (let ay = 94; ay <= 186; ay += 30) {
      const ax = 412 + arrowShift * 0.6;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + 14, ay);
      ctx.lineTo(ax + 9, ay - 5);
      ctx.moveTo(ax + 14, ay);
      ctx.lineTo(ax + 9, ay + 5);
      ctx.stroke();
    }

    // Physics Dust Bunnies
    for (const d of dustBunnies) {
      if (d.vented) continue;
      const wobble = Math.sin(elapsed * 4 + d.seed) * 1.2;
      ctx.fillStyle = 'rgba(130, 118, 105, 0.94)';
      ctx.beginPath();
      ctx.arc(d.x, d.y + wobble, d.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(196, 184, 168, 0.8)';
      ctx.beginPath();
      ctx.arc(d.x - d.r * 0.25, d.y - d.r * 0.25 + wobble, d.r * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(65, 56, 48, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Air nozzle ring when spraying
    if (pointerDown && isDustActive()) {
      const radius = canFrost > 80 ? 48 : 66;
      ctx.strokeStyle = canFrost > 75 ? '#88cfff' : '#cceeff';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(pointerPos.x, pointerPos.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    drawPowerControlsBar();

    // Right panel: Exhaust Vent label & Air Can Pressure/Frost Gauge
    ctx.fillStyle = '#2d2621';
    ctx.fillRect(472, 22, 148, 296);
    ctx.strokeStyle = '#6e523d';
    ctx.lineWidth = 3;
    ctx.strokeRect(472, 22, 148, 296);

    drawTag(ctx, 484, 38, 'EXHAUST VENT →', '#14262e', ventOpenColor);
    ctx.fillStyle = '#cfe6f2';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`VENTED: ${getVentedCount()} / ${TOTAL_DUST}`, 546, 86);

    // Can Frost Gauge
    ctx.fillStyle = '#e8d8be';
    ctx.fillText('AIR CAN PRESSURE', 546, 128);
    ctx.fillStyle = '#15191d';
    ctx.fillRect(524, 140, 44, 118);
    const pressurePct = 1 - canFrost / 100;
    const fillH = Math.round(pressurePct * 112);
    ctx.fillStyle = canFrost > 75 ? '#6da9db' : canFrost > 45 ? '#7ed4e6' : '#5ce079';
    ctx.fillRect(527, 255 - fillH, 38, fillH);
    ctx.strokeStyle = '#5a6673';
    ctx.lineWidth = 2;
    ctx.strokeRect(524, 140, 44, 118);

    ctx.fillStyle = canFrost > 75 ? '#9ed4ff' : '#d8c5a8';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(canFrost > 75 ? 'FROSTED! PULSE' : 'HOLD & SWEEP', 546, 282);
    ctx.textAlign = 'left';
  };

  const drawRamSwapScene = (): void => {
    ctx.fillStyle = '#1e2126';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Stage C: Stardew Horizontal Dual-Latch Timing Bar
    if (isRamTimingActive()) {
      ctx.fillStyle = '#263036';
      ctx.fillRect(46, 22, 548, 296);
      ctx.strokeStyle = '#52707a';
      ctx.lineWidth = 3;
      ctx.strokeRect(46, 22, 548, 296);

      drawTag(ctx, 184, 38, `LOCK ${targetSpec.label} RETENTION LATCHES`, '#183324', '#9df2b8');

      // Latch pills
      for (let i = 0; i < RAM_LATCH_CONFIGS.length; i += 1) {
        const cfg = RAM_LATCH_CONFIGS[i];
        if (!cfg) continue;
        const bx = 136 + i * 204;
        const done = i < state.ramLatchesLocked;
        const active = i === state.ramLatchesLocked;
        ctx.fillStyle = done ? '#1c3b26' : active ? '#3b2f18' : '#1f242b';
        ctx.fillRect(bx, 76, 164, 30);
        ctx.strokeStyle = done ? '#5ce079' : active ? '#f5be49' : '#4a525c';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, 76, 164, 30);
        ctx.fillStyle = done ? '#9df2b8' : active ? '#ffe299' : '#8b95a1';
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(done ? `${cfg.label} ✓` : cfg.label, bx + 82, 95);
      }
      ctx.textAlign = 'left';

      // Slot B visual & descending RAM stick
      ctx.fillStyle = '#181c20';
      ctx.fillRect(156, 174, 328, 44);
      ctx.strokeStyle = '#53606e';
      ctx.lineWidth = 2;
      ctx.strokeRect(156, 174, 328, 44);

      const dropY = 128 + state.ramLatchesLocked * 19;
      ctx.fillStyle = '#3da369';
      ctx.fillRect(198, dropY, 244, 38);
      ctx.strokeStyle = '#b4f5c7';
      ctx.lineWidth = 2;
      ctx.strokeRect(198, dropY, 244, 38);
      ctx.fillStyle = '#f5fff6';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`NEW ${targetSpec.label} — ${state.ramLatchesLocked}/2 LOCKED`, 320, dropY + 23);
      ctx.textAlign = 'left';

      // Timing bar
      const cfg = ramLatchConfigs[state.ramLatchesLocked] ?? ramLatchConfigs[0];
      if (cfg) {
        ctx.fillStyle = '#14171c';
        ctx.fillRect(RAM_TIMING_BAR.x, RAM_TIMING_BAR.y, RAM_TIMING_BAR.w, RAM_TIMING_BAR.h);
        const zx = RAM_TIMING_BAR.x + Math.round(cfg.zoneStart * RAM_TIMING_BAR.w);
        const zw = Math.round(cfg.zoneWidth * RAM_TIMING_BAR.w);
        ctx.fillStyle = '#2e7a43';
        ctx.fillRect(zx, RAM_TIMING_BAR.y + 3, zw, RAM_TIMING_BAR.h - 6);
        ctx.fillStyle = '#5ce079';
        ctx.fillRect(zx + 4, RAM_TIMING_BAR.y + 6, Math.max(4, zw - 8), RAM_TIMING_BAR.h - 12);
        ctx.strokeStyle = '#8b96a3';
        ctx.lineWidth = 3;
        ctx.strokeRect(RAM_TIMING_BAR.x, RAM_TIMING_BAR.y, RAM_TIMING_BAR.w, RAM_TIMING_BAR.h);

        const cx = RAM_TIMING_BAR.x + ramTimingCursor * RAM_TIMING_BAR.w;
        ctx.fillStyle = '#ffe88a';
        ctx.fillRect(cx - 5, RAM_TIMING_BAR.y - 6, 10, RAM_TIMING_BAR.h + 12);
        ctx.strokeStyle = '#291d05';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - 5, RAM_TIMING_BAR.y - 6, 10, RAM_TIMING_BAR.h + 12);
      }

      ctx.fillStyle = '#dce6ef';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN ZONE', 320, 302);
      ctx.textAlign = 'left';
      return;
    }

    // Motherboard view (Stages A, B, and PSU/POST)
    ctx.fillStyle = '#14171c';
    ctx.fillRect(24, 18, 436, 304);
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(30, 24, 424, 292);

    ctx.fillStyle = '#1f5443';
    ctx.fillRect(42, 34, 398, 172);
    ctx.strokeStyle = '#123328';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 34, 398, 172);

    drawTag(ctx, 54, 48, `SPEC: ${targetSpec.tag}`, '#10241d', '#9df2b8');
    ctx.fillStyle = '#cce8d8';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('MEMTEST86', 58, 92);
    ramSlots.forEach((s, idx) => {
      ctx.fillStyle = state.ramLatchesLocked >= 2 ? '#85f29f' : '#e0f0e6';
      ctx.fillText(state.ramLatchesLocked >= 2 ? `${s.id}: 0 ERR` : `${s.id}: ${s.errs}`, 58, 114 + idx * 20);
    });

    // 3 RAM Slots (all neutral before unlatching so player MUST read MemTest86!)
    for (const slot of ramSlots) {
      const latchUnlocked = slot.faulty && state.ramUnlatched && !state.faultyRamRemoved;
      ctx.fillStyle = latchUnlocked ? '#f5be49' : '#d6d1c6';
      ctx.fillRect(slot.latchBox.x, slot.latchBox.y, slot.latchBox.w, slot.latchBox.h - 4);
      ctx.strokeStyle = '#1e2226';
      ctx.lineWidth = 2;
      ctx.strokeRect(slot.latchBox.x, slot.latchBox.y, slot.latchBox.w, slot.latchBox.h - 4);

      ctx.fillStyle = '#10241d';
      ctx.fillRect(slot.box.x, slot.box.y, slot.box.w, slot.box.h);

      if (!slot.faulty || state.ramLatchesLocked >= 2) {
        ctx.fillStyle = '#3da369';
        ctx.fillRect(slot.box.x + 8, slot.box.y + 8, 28, 102);
        drawLed(ctx, slot.box.x + 22, slot.box.y + 128, state.ramLatchesLocked >= 2 ? 'green' : 'off', 4);
      } else if (!state.faultyRamRemoved && !draggingFaultyRam) {
        // Keep identical neutral look until unlatched — no color/LED giveaway!
        ctx.fillStyle = state.ramUnlatched ? '#c94f44' : '#3da369';
        ctx.fillRect(slot.box.x + 8, slot.box.y + 8, 28, 102);
        if (faultySelected) {
          ctx.strokeStyle = '#ffe07d';
          ctx.lineWidth = 3;
          ctx.strokeRect(slot.box.x + 6, slot.box.y + 6, 32, 106);
        }
        if (state.ramUnlatched) {
          ctx.fillStyle = '#ffe4e1';
          ctx.font = 'bold 9px Consolas, monospace';
          ctx.save();
          ctx.translate(slot.box.x + 25, slot.box.y + 80);
          ctx.rotate(-Math.PI / 2);
          ctx.fillText('EJECT', 0, 0);
          ctx.restore();
        }
        drawLed(ctx, slot.box.x + 22, slot.box.y + 128, state.ramUnlatched ? 'amber' : 'off', 4);
      } else {
        ctx.strokeStyle = Math.sin(elapsed * 6) > 0 ? '#f5be49' : '#668f7c';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(slot.box.x + 4, slot.box.y + 4, slot.box.w - 8, slot.box.h - 8);
        drawLed(ctx, slot.box.x + 22, slot.box.y + 128, 'amber', 4);
      }

      ctx.fillStyle = '#e6f5ec';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(slot.label, slot.box.x + slot.box.w / 2, slot.box.y + 114 + 28);
      ctx.textAlign = 'left';
    }

    drawPowerControlsBar();

    // Right Parts Tray
    ctx.fillStyle = '#3b2d23';
    ctx.fillRect(468, 24, 152, 292);
    ctx.strokeStyle = '#6e523d';
    ctx.lineWidth = 3;
    ctx.strokeRect(468, 24, 152, 292);
    drawTag(ctx, 486, 32, 'PARTS TRAY', '#241a13', '#ffe2b3');

    if (!state.faultyRamRemoved) {
      ctx.fillStyle = '#2d1c1b';
      ctx.fillRect(FAULTY_BIN_BOX.x, FAULTY_BIN_BOX.y, FAULTY_BIN_BOX.w, FAULTY_BIN_BOX.h);
      ctx.strokeStyle =
        (draggingFaultyRam || faultySelected) && Math.sin(elapsed * 8) > 0 ? '#f5be49' : '#c95046';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(FAULTY_BIN_BOX.x, FAULTY_BIN_BOX.y, FAULTY_BIN_BOX.w, FAULTY_BIN_BOX.h);
      ctx.fillStyle = '#f2b8b3';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FAULTY BIN', FAULTY_BIN_BOX.x + FAULTY_BIN_BOX.w / 2, FAULTY_BIN_BOX.y + 32);
      ctx.fillStyle = '#d9b5b2';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText('DROP BAD RAM', FAULTY_BIN_BOX.x + FAULTY_BIN_BOX.w / 2, FAULTY_BIN_BOX.y + 62);
      ctx.fillText('HERE', FAULTY_BIN_BOX.x + FAULTY_BIN_BOX.w / 2, FAULTY_BIN_BOX.y + 78);
      ctx.textAlign = 'left';
    } else if (!state.ramPicked) {
      for (const opt of ramPartOptions) {
        ctx.fillStyle = '#262b30';
        ctx.fillRect(opt.box.x, opt.box.y, opt.box.w, opt.box.h);
        ctx.strokeStyle = '#9aa89e';
        ctx.lineWidth = 2;
        ctx.strokeRect(opt.box.x, opt.box.y, opt.box.w, opt.box.h);
        ctx.fillStyle = '#e6dfd3';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.fillText(opt.label, opt.box.x + 12, opt.box.y + 26);
        ctx.fillStyle = '#bfc7c0';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.fillText(opt.sub, opt.box.x + 12, opt.box.y + 46);
      }
    } else {
      ctx.fillStyle = '#1d3024';
      ctx.fillRect(478, 88, 132, 120);
      ctx.strokeStyle = '#5ce079';
      ctx.lineWidth = 2;
      ctx.strokeRect(478, 88, 132, 120);
      ctx.fillStyle = '#9df2b8';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${faultySlot.label} OK`, 544, 134);
      ctx.fillText(targetSpec.label, 544, 158);
      ctx.textAlign = 'left';
    }

    if (draggingFaultyRam) {
      ctx.fillStyle = '#c94f44';
      ctx.fillRect(pointerPos.x - 14, pointerPos.y - 52, 28, 104);
      ctx.strokeStyle = '#fff8e7';
      ctx.lineWidth = 2;
      ctx.strokeRect(pointerPos.x - 14, pointerPos.y - 52, 28, 104);
    }
  };

  const drawLooseCableScene = (): void => {
    ctx.fillStyle = '#1e2126';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Outer steel case
    ctx.fillStyle = '#14171c';
    ctx.fillRect(24, 18, 424, 304);
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(30, 24, 412, 292);

    // Green PCB Motherboard
    ctx.fillStyle = '#1f5443';
    ctx.fillRect(42, 34, 388, 186);
    ctx.strokeStyle = '#123328';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 34, 388, 186);

    // Decorative CPU cooler on left
    ctx.fillStyle = '#363b42';
    ctx.fillRect(62, 66, 98, 98);
    ctx.fillStyle = '#1c2024';
    ctx.beginPath();
    ctx.arc(111, 115, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(111, 115);
    ctx.rotate(fanAngle);
    for (let b = 0; b < 6; b += 1) {
      ctx.rotate((Math.PI * 2) / 6);
      ctx.fillStyle = state.powerTested ? '#66b888' : '#4a525c';
      ctx.fillRect(-4, -33, 9, 24);
    }
    ctx.restore();

    // Header sockets (neutral styling — no flashing spoiler!)
    for (const hdr of CABLE_HEADERS) {
      const isExpected = hdr.id === expectedHeaderId;
      const connected = isExpected && state.cablePlugged;
      ctx.fillStyle = connected ? '#1c3b26' : '#181c22';
      ctx.fillRect(hdr.box.x, hdr.box.y, hdr.box.w, hdr.box.h);
      ctx.strokeStyle = connected ? '#5ce079' : '#6f857a';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(hdr.box.x, hdr.box.y, hdr.box.w, hdr.box.h);
      ctx.fillStyle = connected ? '#9df2b8' : '#e6eef2';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(hdr.label, hdr.box.x + 10, hdr.box.y + 23);
      drawLed(ctx, hdr.box.x + hdr.box.w + 14, hdr.box.y + hdr.box.h / 2, connected ? 'green' : 'off', 4.5);
    }

    // Loose or connected cable
    const targetHdr = CABLE_HEADERS.find((h) => h.id === expectedHeaderId) ?? CABLE_HEADERS[2];
    const headPt: Point = state.cablePlugged && targetHdr
      ? { x: targetHdr.box.x + 16, y: targetHdr.box.y + targetHdr.box.h / 2 }
      : draggingCable
        ? pointerPos
        : plugPos;

    drawSaggingCable(ctx, CABLE_ORIGIN, headPt, '#e08f34', '#14171c', state.cablePlugged ? 26 : 38);

    // Plug body labeled only by pin count (cross-reference Pinout Guide!)
    ctx.fillStyle = '#252930';
    ctx.fillRect(headPt.x - 19, headPt.y - 12, 38, 24);
    ctx.strokeStyle = cableSelected ? '#ffe07d' : state.cableSeated ? '#5ce079' : '#f5be49';
    ctx.lineWidth = 2;
    ctx.strokeRect(headPt.x - 19, headPt.y - 12, 38, 24);
    ctx.fillStyle = '#fff5e0';
    ctx.font = 'bold 8px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isSata ? '15-PIN' : '24-PIN', headPt.x, headPt.y + 3);
    ctx.textAlign = 'left';

    drawPowerControlsBar();

    // Right panel: Stage A Pinout Guide OR Stage B Stardew Vertical 12V Stability Bar
    ctx.fillStyle = '#382a20';
    ctx.fillRect(456, 22, 162, 296);
    ctx.strokeStyle = '#806247';
    ctx.lineWidth = 3;
    ctx.strokeRect(456, 22, 162, 296);

    if (!state.cablePlugged) {
      drawTag(ctx, 474, 40, 'PINOUT GUIDE', '#241a13', '#ffe2b3');
      ctx.fillStyle = '#f2e4c9';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText('4-Pin  = Fan PWM', 468, 96);
      ctx.fillText('15-Pin = Drive PWR', 468, 122);
      ctx.fillText('24-Pin = Mainboard', 468, 148);
      ctx.fillStyle = '#d8c5a8';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Check the plug label', 537, 200);
      ctx.fillText('& drag to matching', 537, 218);
      ctx.fillText('motherboard socket', 537, 236);
      ctx.textAlign = 'left';
    } else if (!state.cableSeated) {
      ctx.fillStyle = '#ffe8be';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('LOCK', LOCK_GAUGE_X + GAUGE_W / 2, 42);
      ctx.fillText('12.0V', V12_BAR_X + V12_BAR_W / 2, 42);
      ctx.fillText('ARC', SPARK_GAUGE_X + GAUGE_W / 2, 42);
      ctx.textAlign = 'left';

      // Lock gauge
      ctx.fillStyle = '#17191c';
      ctx.fillRect(LOCK_GAUGE_X, V12_BAR_Y, GAUGE_W, V12_BAR_H);
      const lH = Math.round((lockProgress / 100) * (V12_BAR_H - 4));
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(LOCK_GAUGE_X + 2, V12_BAR_Y + V12_BAR_H - 2 - lH, GAUGE_W - 4, lH);
      ctx.strokeStyle = '#59483a';
      ctx.lineWidth = 2;
      ctx.strokeRect(LOCK_GAUGE_X, V12_BAR_Y, GAUGE_W, V12_BAR_H);

      // Spark gauge
      ctx.fillStyle = '#17191c';
      ctx.fillRect(SPARK_GAUGE_X, V12_BAR_Y, GAUGE_W, V12_BAR_H);
      const sH = Math.round((sparkRisk / 100) * (V12_BAR_H - 4));
      ctx.fillStyle = sparkRisk > 68 ? '#e8584d' : '#f5be49';
      ctx.fillRect(SPARK_GAUGE_X + 2, V12_BAR_Y + V12_BAR_H - 2 - sH, GAUGE_W - 4, sH);
      ctx.strokeStyle = '#59483a';
      ctx.lineWidth = 2;
      ctx.strokeRect(SPARK_GAUGE_X, V12_BAR_Y, GAUGE_W, V12_BAR_H);

      // Track
      ctx.fillStyle = '#161b20';
      ctx.fillRect(V12_BAR_X, V12_BAR_Y, V12_BAR_W, V12_BAR_H);
      ctx.strokeStyle = '#6e5842';
      ctx.lineWidth = 3;
      ctx.strokeRect(V12_BAR_X, V12_BAR_Y, V12_BAR_W, V12_BAR_H);

      const minY = v12GripH / 2 / V12_BAR_H;
      const onTarget = targetY >= gripY - minY && targetY <= gripY + minY;

      const gripPxY = V12_BAR_Y + gripY * V12_BAR_H - v12GripH / 2;
      ctx.fillStyle = onTarget ? '#48b865' : v12Grace > 0 ? '#688ea8' : '#d99036';
      ctx.fillRect(V12_BAR_X + 4, gripPxY, V12_BAR_W - 8, v12GripH);
      ctx.strokeStyle = '#121814';
      ctx.lineWidth = 2;
      ctx.strokeRect(V12_BAR_X + 4, gripPxY, V12_BAR_W - 8, v12GripH);

      const tx = V12_BAR_X + V12_BAR_W / 2;
      const ty = V12_BAR_Y + targetY * V12_BAR_H;
      if (snagTelegraph > 0) {
        ctx.strokeStyle = '#ffbe4a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(tx, ty, 17 + Math.sin(elapsed * 26) * 3, 0, Math.PI * 2);
        ctx.stroke();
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
      ctx.fillText('HOLD CLICK / SPACE', 537, 304);
      ctx.textAlign = 'left';
    } else {
      drawTag(ctx, 474, 42, '12.0V LOCKED', '#163622', '#85f29f');
      ctx.fillStyle = '#9df2b8';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('STABLE!', 537, 146);
      ctx.fillStyle = '#d8e8dc';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText('Turn PSU ON', 537, 192);
      ctx.fillText('& press PWR', 537, 210);
      ctx.textAlign = 'left';
    }
  };

  // --- Update loop ---
  const update = (dt: number): void => {
    elapsed += dt;
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    if (state.powerTested) fanAngle += dt * 11;
    else if (state.psuOn && isFaultFixed()) fanAngle += dt * 2.5;

    updateParticles(particles, dt);
    updatePopups(popups, dt);

    // Dust clean physics
    if (isDustActive()) {
      if (pointerDown) {
        canFrost = Math.min(100, canFrost + 28 * dt);
        if (Math.random() < 0.7) {
          spawnParticles(particles, pointerPos.x, pointerPos.y, 2, ['#cceeff', '#ffffff'], {
            speed: 95,
            gravity: 0,
            size: 2.8,
            life: 0.25,
          });
        }
      } else {
        canFrost = Math.max(0, canFrost - 46 * dt);
      }

      const pushPower = canFrost > 80 ? 440 : canFrost > 50 ? 740 : 1020;
      const pushRadius = canFrost > 80 ? 64 : 88;
      let justVented = false;

      for (const d of dustBunnies) {
        if (d.vented) continue;

        if (pointerDown) {
          const dx = d.x - pointerPos.x;
          const dy = d.y - pointerPos.y;
          const dist = Math.hypot(dx, dy);
          if (dist < pushRadius && dist > 1) {
            const falloff = 1 - dist / pushRadius;
            d.vx += (dx / dist) * pushPower * falloff * dt;
            d.vy += (dy / dist) * pushPower * falloff * dt;
          }
        }

        // Gentle pull right once very close to exhaust vent
        if (d.x > 382 && d.y > EXHAUST_VENT_TOP && d.y < EXHAUST_VENT_BOTTOM) {
          d.vx += 240 * dt;
        }

        d.vx *= Math.pow(0.22, dt);
        d.vy *= Math.pow(0.22, dt);
        d.x += d.vx * dt;
        d.y += d.vy * dt;

        // Check Exhaust Vent exit on right wall (before right-wall bounce for all bunny radii)
        if (d.x >= CASE_INNER.x + CASE_INNER.w - d.r - 4 && d.y >= EXHAUST_VENT_TOP && d.y <= EXHAUST_VENT_BOTTOM) {
          d.vented = true;
          ventCombo += 1;
          justVented = true;
          sfx.hit(ventCombo - 1);
          spawnParticles(particles, 444, d.y, 12, ['#5ce079', '#a6f2ff', '#d6c8b6'], { speed: 140, gravity: 90 });
          spawnPopup(popups, 412, d.y - 10, 'VENTED!', '#85f29f', 0.75);
          continue;
        }

        // Bounce inside case walls
        if (d.x < CASE_INNER.x + d.r) {
          d.x = CASE_INNER.x + d.r;
          d.vx = Math.abs(d.vx) * 0.55;
        }
        if (d.x > CASE_INNER.x + CASE_INNER.w - d.r) {
          d.x = CASE_INNER.x + CASE_INNER.w - d.r;
          d.vx = -Math.abs(d.vx) * 0.55;
        }
        if (d.y < CASE_INNER.y + d.r) {
          d.y = CASE_INNER.y + d.r;
          d.vy = Math.abs(d.vy) * 0.55;
        }
        if (d.y > 206 - d.r) {
          d.y = 206 - d.r;
          d.vy = -Math.abs(d.vy) * 0.55;
        }
      }

      if (justVented) {
        if (getVentedCount() >= TOTAL_DUST) {
          state.dustCleared = true;
          pointerDown = false;
          sfx.lock();
          spawnPopup(popups, 240, 148, 'AIRFLOW 100%!', '#ffe07d', 1.2);
        }
        persist();
        syncUiChrome();
      }
    }

    // RAM swap timing cursor
    if (isRamTimingActive()) {
      if (ramTimingGrace > 0) ramTimingGrace = Math.max(0, ramTimingGrace - dt);
      const cfg = ramLatchConfigs[state.ramLatchesLocked] ?? ramLatchConfigs[0];
      ramTimingCursor += ramTimingDir * (cfg?.speed ?? 1.1) * dt;
      if (ramTimingCursor >= 1) {
        ramTimingCursor = 1;
        ramTimingDir = -1;
      } else if (ramTimingCursor <= 0) {
        ramTimingCursor = 0;
        ramTimingDir = 1;
      }
    }

    // Loose cable Stardew Vertical 12V bar
    if (isV12Active()) {
      const lift = pointerDown || spaceHeld;
      gripVel += (lift ? -2.45 : 1.95) * dt;
      gripVel = clamp(gripVel, -1.65, 1.65);
      gripY += gripVel * dt;

      const minY = v12GripH / 2 / V12_BAR_H;
      const maxY = 1 - minY;
      if (gripY < minY) {
        gripY = minY;
        gripVel = Math.abs(gripVel) * 0.25;
      } else if (gripY > maxY) {
        gripY = maxY;
        gripVel = -Math.abs(gripVel) * 0.35;
      }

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

      const diff = targetGoalY - targetY;
      targetY += Math.sign(diff) * Math.min(Math.abs(diff), (snagTelegraph > 0 ? 0.1 : 1.45) * dt);
      if (Math.abs(diff) < 0.02 && snagTelegraph === 0) {
        targetGoalY = clamp(targetY + (Math.random() - 0.5) * 0.48, 0.12, 0.88);
      }

      if (v12Grace > 0) v12Grace = Math.max(0, v12Grace - dt);

      const onTarget = targetY >= gripY - minY && targetY <= gripY + minY;
      if (onTarget) {
        lockProgress = Math.min(100, lockProgress + 26 * dt);
        sparkRisk = Math.max(0, sparkRisk - 32 * dt);
        onTargetTick += dt;
        if (onTargetTick >= 0.25) {
          onTargetTick = 0;
          spawnParticles(particles, 340, 146, 2, ['#9df2b8', '#ffe07d'], { speed: 45, gravity: -20, size: 2.8, life: 0.3 });
        }
      } else if (v12Grace <= 0) {
        sparkRisk = Math.min(100, sparkRisk + 28 * dt);
        lockProgress = Math.max(0, lockProgress - 4 * dt);
      }

      if (sparkRisk >= 100) {
        state.mistakes += 1;
        lockProgress = Math.max(0, lockProgress - 30);
        sparkRisk = 0;
        v12Grace = 0.7;
        hintMsg = 'Arc fault! Ease the clamp back onto the 12.0V marker.';
        sfx.tear();
        triggerShake(8, 0.3);
        spawnParticles(particles, 340, 148, 18, ['#ffe07d', '#ff695e', '#ffffff'], { speed: 170, gravity: 180 });
        spawnPopup(popups, 340, 118, 'ARC FAULT! -30%', '#ff9c94', 1.1);
        persist();
        syncUiChrome();
      } else if (lockProgress >= 100) {
        lockProgress = 100;
        sparkRisk = 0;
        state.cableSeated = true;
        pointerDown = false;
        spaceHeld = false;
        hintMsg = '';
        sfx.lock();
        spawnParticles(particles, 340, 148, 22, ['#5ce079', '#ffe07d', '#fffdf8']);
        spawnPopup(popups, 340, 112, '12V LOCKED!', '#85f29f', 1.2);
        persist();
        syncUiChrome();
      }
    }

    if ((isDustActive() || isV12Active()) && performance.now() - lastTelemetrySync >= 120) {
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
    if (!state.panelOpen) {
      drawClosedChassis();
    } else if (variant === 'dust_clean') {
      drawDustCleanScene();
    } else if (variant === 'ram_swap') {
      drawRamSwapScene();
    } else {
      drawLooseCableScene();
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
    pointerPos = pt;
    hintMsg = '';

    // Closed chassis screws
    if (!state.panelOpen) {
      for (let i = 0; i < SCREW_POSITIONS.length; i += 1) {
        const s = SCREW_POSITIONS[i];
        if (s && !state.screwsRemoved[i] && distance(pt, s) <= 22) {
          removeScrewAt(i);
          return;
        }
      }
      return;
    }

    // PSU switch & PWR button once fault is fixed
    if (isFaultFixed()) {
      if (pointInBox(pt, PSU_SWITCH_BOX)) {
        state.psuOn = !state.psuOn;
        if (!state.psuOn) state.powerTested = false;
        sfx.hit(0);
        persist();
        syncUiChrome();
        return;
      }
      if (state.psuOn && !state.powerTested && distance(pt, POWER_BTN_CENTER) <= 24) {
        state.powerTested = true;
        sfx.lock();
        spawnParticles(particles, POWER_BTN_CENTER.x, POWER_BTN_CENTER.y, 20, ['#5ce079', '#ffe07d', '#fffdf8']);
        spawnPopup(popups, 240, 232, 'POST OK · BOOTED!', '#85f29f', 1.3);
        persist();
        syncUiChrome();
        return;
      }
    }

    if (isDustActive()) {
      pointerDown = true;
      canvas.setPointerCapture(event.pointerId);
      return;
    }

    if (variant === 'ram_swap') {
      if (isRamTimingActive()) {
        const barHit: Box = {
          x: RAM_TIMING_BAR.x - 16,
          y: RAM_TIMING_BAR.y - 14,
          w: RAM_TIMING_BAR.w + 32,
          h: RAM_TIMING_BAR.h + 28,
        };
        if (pointInBox(pt, barHit)) {
          attemptRamLatchLock();
        }
        return;
      }
      if (!state.ramUnlatched) {
        for (const slot of ramSlots) {
          if (pointInBox(pt, slot.latchBox) || pointInBox(pt, slot.box)) {
            if (slot.faulty) {
              state.ramUnlatched = true;
              sfx.hit(0);
              spawnPopup(popups, slot.box.x + 22, slot.box.y - 8, 'UNLATCHED!', '#ffe07d', 0.8);
              persist();
              syncUiChrome();
            } else {
              state.mistakes += 1;
              hintMsg = `${slot.label} is healthy (0 ERR)! Check MemTest86 for the failing slot.`;
              sfx.miss();
              triggerShake(6, 0.22);
              spawnPopup(popups, slot.box.x + 22, slot.box.y + 42, '0 ERR · OK', '#ff9c94', 0.9);
              persist();
              syncUiChrome();
            }
            return;
          }
        }
        return;
      }
      if (!state.faultyRamRemoved) {
        if (pointInBox(pt, faultySlot.box)) {
          draggingFaultyRam = true;
          faultySelected = true;
          canvas.setPointerCapture(event.pointerId);
          syncUiChrome();
          return;
        }
        if (faultySelected && pointInBox(pt, FAULTY_BIN_BOX)) {
          state.faultyRamRemoved = true;
          faultySelected = false;
          sfx.lock();
          spawnPopup(popups, FAULTY_BIN_BOX.x + 66, FAULTY_BIN_BOX.y + 30, 'REMOVED!', '#85f29f');
          persist();
          syncUiChrome();
        }
        return;
      }
      if (!state.ramPicked) {
        for (const opt of ramPartOptions) {
          if (pointInBox(pt, opt.box)) {
            if (opt.correct) {
              state.ramPicked = true;
              ramTimingCursor = 0;
              ramTimingDir = 1;
              ramTimingGrace = 0.35;
              sfx.hit(0);
              spawnPopup(popups, 320, 120, `${opt.label} LOADED!`, '#85f29f');
              persist();
              syncUiChrome();
            } else {
              state.mistakes += 1;
              hintMsg = `${opt.label} (${opt.sub}) won't match board spec ${targetSpec.tag}!`;
              sfx.miss();
              triggerShake(6, 0.24);
              spawnPopup(popups, opt.box.x + 66, opt.box.y + 20, 'WRONG SPEC!', '#ff9c94', 0.9);
              persist();
              syncUiChrome();
            }
            return;
          }
        }
      }
      return;
    }

    if (variant === 'loose_cable') {
      if (isV12Active()) {
        pointerDown = true;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (!state.cablePlugged) {
        if (distance(pt, plugPos) <= 34) {
          draggingCable = true;
          cableSelected = true;
          canvas.setPointerCapture(event.pointerId);
          syncUiChrome();
          return;
        }
        if (cableSelected) {
          for (const hdr of CABLE_HEADERS) {
            if (pointInBox(pt, hdr.box)) {
              if (hdr.id === expectedHeaderId) {
                state.cablePlugged = true;
                cableSelected = false;
                v12Grace = 1.4;
                gripY = 0.52;
                targetY = 0.52;
                gripVel = 0;
                sfx.lock();
                spawnPopup(popups, hdr.box.x + 60, hdr.box.y - 6, 'HEADER MATCHED!', '#85f29f');
              } else {
                state.mistakes += 1;
                hintMsg = `Wrong socket (${hdr.label})! Match the ${expectedHeaderLabel} plug.`;
                sfx.miss();
                triggerShake(6, 0.24);
                spawnParticles(particles, hdr.box.x + 60, hdr.box.y + 18, 10, ['#f5be49', '#ff695e']);
                spawnPopup(popups, hdr.box.x + 60, hdr.box.y - 6, 'WRONG HEADER!', '#ff9c94', 0.85);
              }
              persist();
              syncUiChrome();
              return;
            }
          }
        }
      }
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    pointerPos = getCanvasPoint(canvas, event);
    if (draggingCable) {
      plugPos = { ...pointerPos };
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    pointerPos = pt;
    pointerDown = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }

    if (draggingFaultyRam) {
      draggingFaultyRam = false;
      if (pointInBox(pt, FAULTY_BIN_BOX)) {
        state.faultyRamRemoved = true;
        faultySelected = false;
        sfx.lock();
        spawnPopup(popups, FAULTY_BIN_BOX.x + 66, FAULTY_BIN_BOX.y + 30, 'REMOVED!', '#85f29f');
      } else {
        hintMsg = 'Drop the red FAULTY RAM stick into the Faulty Bin on the right.';
      }
      persist();
      syncUiChrome();
      return;
    }

    if (draggingCable) {
      draggingCable = false;
      let hitHeader: (typeof CABLE_HEADERS)[number] | null = null;
      for (const hdr of CABLE_HEADERS) {
        if (pointInBox(pt, hdr.box)) {
          hitHeader = hdr;
          break;
        }
      }
      if (hitHeader) {
        if (hitHeader.id === expectedHeaderId) {
          state.cablePlugged = true;
          cableSelected = false;
          v12Grace = 1.4;
          gripY = 0.52;
          targetY = 0.52;
          gripVel = 0;
          sfx.lock();
          spawnPopup(popups, hitHeader.box.x + 60, hitHeader.box.y - 6, 'HEADER MATCHED!', '#85f29f');
        } else {
          state.mistakes += 1;
          cableSelected = false;
          plugPos = { ...CABLE_REST };
          hintMsg = `Wrong socket (${hitHeader.label})! Match the ${expectedHeaderLabel} plug.`;
          sfx.miss();
          triggerShake(6, 0.24);
          spawnParticles(particles, hitHeader.box.x + 60, hitHeader.box.y + 18, 10, ['#f5be49', '#ff695e']);
          spawnPopup(popups, hitHeader.box.x + 60, hitHeader.box.y - 6, 'WRONG HEADER!', '#ff9c94', 0.85);
        }
      } else {
        cableSelected = false;
        plugPos = { ...CABLE_REST };
      }
      persist();
      syncUiChrome();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (
      (isMinigameActive() &&
        (event.code === 'Space' || event.code === 'ArrowLeft' || event.code === 'ArrowRight')) ||
      (event.code === 'Space' && !state.powerTested)
    ) {
      event.preventDefault();
    }

    if (event.code !== 'Space') return;

    if (isV12Active()) {
      spaceHeld = true;
      return;
    }
    if (event.repeat) return;

    if (!state.panelOpen) {
      const nextIdx = state.screwsRemoved.findIndex((v) => !v);
      if (nextIdx >= 0) removeScrewAt(nextIdx);
      return;
    }
    if (isRamTimingActive()) {
      attemptRamLatchLock();
      return;
    }
    if (isFaultFixed() && !state.powerTested) {
      triggerPowerAdvance();
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      spaceHeld = false;
    }
  };

  const onCompleteClick = (): void => {
    if (state.powerTested) {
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
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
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
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
