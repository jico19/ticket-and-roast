import type { CrisisPuzzleRenderer } from './crisisPuzzles';
import {
  clamp,
  drawLed,
  drawParticles,
  drawPopups,
  drawTag,
  getCanvasPoint,
  getDayDifficulty,
  getRepairGrade,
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

interface BsodScenario {
  file: string;
  ver: string;
  cleanVer: string;
  channel: string;
  stopCode: string;
}

const BSOD_SCENARIOS: readonly BsodScenario[] = [
  {
    file: 'cguard_291.sys',
    ver: 'v4.8.291',
    cleanVer: 'v4.7.100',
    channel: 'CH-291',
    stopCode: 'PAGE_FAULT_IN_NONPAGED_AREA',
  },
  {
    file: 'edr_k314.sys',
    ver: 'v5.2.314',
    cleanVer: 'v5.1.090',
    channel: 'CH-314',
    stopCode: 'IRQL_NOT_LESS_OR_EQUAL',
  },
  {
    file: 'avflt_109.sys',
    ver: 'v3.9.109',
    cleanVer: 'v3.8.044',
    channel: 'CH-109',
    stopCode: 'SYSTEM_THREAD_EXCEPTION',
  },
];

// --- Phase 4: 4x4 Boot-Chain Tile Router (same verified topology as networkSpecialPuzzles) ---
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

interface BootTile {
  baseMask: number;
  rot: number;
  isHazard: boolean;
}

interface BootLayout {
  solution: number[];
  hazards: number[];
}

const BOOT_LAYOUTS: readonly BootLayout[] = [
  {
    solution: [6, 4, 12, 6, 10, 12, 10, 5, 12, 3, 10, 10, 3, 10, 1, 9],
    hazards: [1, 14],
  },
  {
    solution: [6, 10, 12, 12, 9, 1, 5, 6, 6, 12, 3, 10, 3, 9, 1, 10],
    hazards: [5, 14],
  },
  {
    solution: [6, 10, 12, 12, 12, 10, 4, 5, 5, 2, 6, 10, 3, 10, 9, 9],
    hazards: [6, 9],
  },
];

const BOOT_GRID_X = 214;
const BOOT_GRID_Y = 48;
const BOOT_TILE_SIZE = 58;
const BOOT_GRID_GAP = 6;
const UEFI_IDX = 4; // row 1, col 0 (enters LEFT)
const OS_IDX = 11; // row 2, col 3 (exits RIGHT)

function bootTileBox(idx: number): Box {
  const r = Math.floor(idx / 4);
  const c = idx % 4;
  return {
    x: BOOT_GRID_X + c * (BOOT_TILE_SIZE + BOOT_GRID_GAP),
    y: BOOT_GRID_Y + r * (BOOT_TILE_SIZE + BOOT_GRID_GAP),
    w: BOOT_TILE_SIZE,
    h: BOOT_TILE_SIZE,
  };
}

function evaluateBootCircuit(tiles: readonly BootTile[]): {
  lit: boolean[];
  activeShorts: number[];
  reachedOs: boolean;
} {
  const lit = Array.from({ length: 16 }, () => false);
  const activeShorts: number[] = [];
  const queue: number[] = [];

  if ((rotateMask(tiles[UEFI_IDX]!.baseMask, tiles[UEFI_IDX]!.rot) & LEFT) !== 0) {
    lit[UEFI_IDX] = true;
    queue.push(UEFI_IDX);
  }

  while (queue.length > 0) {
    const idx = queue.shift()!;
    const mask = rotateMask(tiles[idx]!.baseMask, tiles[idx]!.rot);
    const r = Math.floor(idx / 4);
    const c = idx % 4;

    const neighbors: [number, number, number, number][] = [
      [r - 1, c, TOP, BOTTOM],
      [r, c + 1, RIGHT, LEFT],
      [r + 1, c, BOTTOM, TOP],
      [r, c - 1, LEFT, RIGHT],
    ];

    for (const [nr, nc, outBit, inBit] of neighbors) {
      if (nr < 0 || nr > 3 || nc < 0 || nc > 3) continue;
      if ((mask & outBit) === 0) continue;
      const nIdx = nr * 4 + nc;
      const nMask = rotateMask(tiles[nIdx]!.baseMask, tiles[nIdx]!.rot);
      if ((nMask & inBit) === 0) continue;

      if (tiles[nIdx]!.isHazard) {
        if (!activeShorts.includes(nIdx)) activeShorts.push(nIdx);
        continue;
      }
      if (!lit[nIdx]) {
        lit[nIdx] = true;
        queue.push(nIdx);
      }
    }
  }

  const reachedOs =
    lit[OS_IDX]! && (rotateMask(tiles[OS_IDX]!.baseMask, tiles[OS_IDX]!.rot) & RIGHT) !== 0;

  return { lit, activeShorts, reachedOs };
}

// --- Phase 5: Live Fleet Triage Cards ---
interface FleetCard {
  id: number;
  host: string;
  x: number;
  lane: number; // 0 or 1
  speed: number;
  driverVer: string;
  bsod: boolean;
  needsPatch: boolean;
  patched: boolean;
  resolved: boolean;
}

const FLEET_HOSTS = [
  'TOBY-PC',
  'KEN-PC',
  'MARA-PC',
  'REYES-PC',
  'PRIYA-PC',
  'DEVON-PC',
  'LIN-PC',
  'SAM-PC',
] as const;

const PHASE_NAMES = [
  '1. Dump Forensics',
  '2. BitLocker PIN',
  '3. Safe-Mode Cmd',
  '4. Policy Matrix',
  '5. Boot Router',
  '6. Fleet Triage',
] as const;

const PHASE_DRAIN_PER_SEC = [0.85, 0.85, 0.85, 0.85, 1.0, 1.2] as const;

export const renderBsodStormBoss: CrisisPuzzleRenderer = ({
  crisisId,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const diff = getDayDifficulty(day, hasToolkit);
  const rng = seededRng(`${crisisId}_${day}_bsod`);
  const scenario = BSOD_SCENARIOS[Math.floor(rng() * BSOD_SCENARIOS.length)] ?? BSOD_SCENARIOS[0]!;

  let phase = clamp(typeof savedState.phase === 'number' ? Math.floor(savedState.phase) : 0, 0, 5);
  let mistakes = Math.max(
    0,
    typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0,
  );
  let downtime = 0;

  // --- Phase 0: Multi-PC Crash Dump Cross-Check ---
  const pcNames = ['TOBY-PC', 'KEN-PC', 'MARA-PC'] as const;
  const pcDrivers: { name: string; addr: string; ver: string }[][] = [
    seededShuffle(
      [
        { name: 'gpu_dx12.sys', addr: '0xFFFFF801', ver: 'v31.0.15' },
        { name: 'wacom_usb.sys', addr: '0xFFFFF804', ver: 'v6.3.46' },
        { name: 'audio_hd.sys', addr: '0xFFFFF809', ver: 'v10.0.22' },
        { name: scenario.file, addr: '0xFFFFF80C', ver: scenario.ver },
      ],
      rng,
    ),
    seededShuffle(
      [
        { name: 'nvme_ctrl.sys', addr: '0xFFFFF802', ver: 'v10.0.19' },
        { name: 'excel_add.sys', addr: '0xFFFFF806', ver: 'v2.4.11' },
        { name: 'lan_e1000.sys', addr: '0xFFFFF808', ver: 'v12.19.2' },
        { name: scenario.file, addr: '0xFFFFF80E', ver: scenario.ver },
      ],
      rng,
    ),
    seededShuffle(
      [
        { name: 'print_pcl.sys', addr: '0xFFFFF803', ver: 'v8.1.04' },
        { name: 'cam_uvc.sys', addr: '0xFFFFF805', ver: 'v10.0.22' },
        { name: 'bt_hid.sys', addr: '0xFFFFF80A', ver: 'v4.2.18' },
        { name: scenario.file, addr: '0xFFFFF80D', ver: scenario.ver },
      ],
      rng,
    ),
  ];
  const suspectChoices = seededShuffle(
    [scenario.file, 'gpu_dx12.sys', 'nvme_ctrl.sys', 'print_pcl.sys'],
    rng,
  );
  let activePcTab = 0;
  let selectedDriver: string | null = null;

  // --- Phase 1: BitLocker Recovery PIN Solver ---
  const secretPin: [number, number, number, number] = [
    1 + Math.floor(rng() * 4),
    1 + Math.floor(rng() * 5),
    1 + Math.floor(rng() * 6),
    1 + Math.floor(rng() * 7),
  ];
  const pinSum = secretPin[0] + secretPin[1] + secretPin[2] + secretPin[3];
  const enteredPin: [number, number, number, number] = [0, 0, 0, 0];
  let activePinDigit = 0;

  // --- Phase 2: Safe-Mode Command Builder ---
  const cmdOptions = seededShuffle(['del', 'format', 'copy', 'attrib'], rng);
  const targetOptions = seededShuffle([scenario.file, 'ntoskrnl.exe', 'hal.dll', '*.*'], rng);
  const flagOptions = seededShuffle(['/f', '/s', '/q', '--keep'], rng);
  let selCmd: string | null = null;
  let selTarget: string | null = null;
  let selFlag: string | null = null;

  // --- Phase 3: Update Policy Matrix (6-Switch Board) ---
  interface PolicySwitch {
    id: string;
    label: string;
    target: boolean;
    memo: string;
    on: boolean;
  }
  const basePolicies: Omit<PolicySwitch, 'on'>[] = [
    { id: 'bad_ch', label: scenario.channel, target: false, memo: `${scenario.channel}: OFF (BLOCK)` },
    { id: 'whql', label: 'WHQL SIGN', target: true, memo: 'WHQL SIGN: ON' },
    { id: 'autopush', label: 'AUTO-PUSH', target: false, memo: 'AUTO-PUSH: OFF' },
    { id: 'rollback', label: 'ROLLBACK HOLD', target: true, memo: 'ROLLBACK HOLD: ON' },
    { id: 'canary', label: 'CANARY RING', target: true, memo: 'CANARY RING: ON' },
    { id: 'bypass', label: 'SKIP VERIFY', target: false, memo: 'SKIP VERIFY: OFF' },
  ];
  let policySwitches: PolicySwitch[] = [];
  const initPolicySwitches = (): void => {
    policySwitches = basePolicies.map((p) => ({ ...p, on: p.target }));
    // Force at least 3 switches into the wrong state so the board always requires thought
    const wrongIndices = seededShuffle([0, 1, 2, 3, 4, 5], rng).slice(0, 3 + Math.floor(rng() * 2));
    for (const idx of wrongIndices) {
      policySwitches[idx]!.on = !policySwitches[idx]!.target;
    }
  };
  initPolicySwitches();
  const policyMemoLines = seededShuffle(
    basePolicies.map((p) => p.memo),
    rng,
  );

  // --- Phase 4: Boot-Chain 4x4 Tile Router ---
  const bootLayout = BOOT_LAYOUTS[Math.floor(rng() * BOOT_LAYOUTS.length)] ?? BOOT_LAYOUTS[0]!;
  let bootTiles: BootTile[] = [];
  let bootEval = { lit: Array.from({ length: 16 }, () => false), activeShorts: [] as number[], reachedOs: false };
  const initBootGrid = (): void => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      bootTiles = bootLayout.solution.map((baseMask, idx) => {
        const isHazard = bootLayout.hazards.includes(idx);
        const rot = isHazard ? 0 : 1 + Math.floor(rng() * 3);
        return { baseMask, rot, isHazard };
      });
      // Ensure start & end aren't trivially aligned right away
      bootTiles[UEFI_IDX]!.rot = 1 + Math.floor(rng() * 3);
      bootTiles[OS_IDX]!.rot = 1 + Math.floor(rng() * 3);
      bootEval = evaluateBootCircuit(bootTiles);
      if (!bootEval.reachedOs && bootEval.activeShorts.length === 0) {
        return;
      }
    }
    if (bootEval.reachedOs && bootEval.activeShorts.length === 0) {
      bootTiles[UEFI_IDX]!.rot = (bootTiles[UEFI_IDX]!.rot + 1) % 4;
      bootEval = evaluateBootCircuit(bootTiles);
    }
  };
  initBootGrid();

  // --- Phase 5: Live Fleet Triage Console ---
  let fleetCards: FleetCard[] = [];
  let fleetPatched = 0;
  let fleetSpawnTimer = 0.25;
  let fleetNextId = 1;
  let fleetHostIdx = Math.floor(rng() * FLEET_HOSTS.length);
  let fleetNeedsStreak = 0;
  let fleetCleanStreak = 0;
  const FLEET_GOAL = 6;
  const BAY_BOX: Box = { x: 24, y: 72, w: 592, h: 196 };
  const GATE_X = 250;
  const GATE_W = 156;
  const CARD_W = 132;
  const CARD_H = 66;

  const resetFleet = (): void => {
    fleetCards = [];
    fleetPatched = 0;
    fleetSpawnTimer = 0.25;
    fleetNeedsStreak = 0;
    fleetCleanStreak = 0;
  };

  const spawnFleetCard = (): void => {
    let needsPatch = rng() < 0.65;
    if (fleetCleanStreak >= 2) needsPatch = true;
    if (fleetNeedsStreak >= 3) needsPatch = false;
    if (needsPatch) {
      fleetNeedsStreak += 1;
      fleetCleanStreak = 0;
    } else {
      fleetCleanStreak += 1;
      fleetNeedsStreak = 0;
    }

    const bsod = needsPatch ? rng() < 0.58 : false;
    const driverVer = needsPatch ? scenario.ver : scenario.cleanVer;
    const host = FLEET_HOSTS[fleetHostIdx % FLEET_HOSTS.length]!;
    fleetHostIdx += 1;

    // Pick least crowded lane and cap speed to prevent same-lane overtaking
    const lane0Right = fleetCards.filter((c) => c.lane === 0).reduce((m, c) => Math.min(m, c.x), 999);
    const lane1Right = fleetCards.filter((c) => c.lane === 1).reduce((m, c) => Math.min(m, c.x), 999);
    const lane = lane0Right >= lane1Right ? 0 : 1;
    let speed = (68 + rng() * 14) * diff.speedMult;
    for (const c of fleetCards) {
      if (c.lane === lane) {
        speed = Math.min(speed, c.speed);
      }
    }

    fleetCards.push({
      id: fleetNextId++,
      host,
      x: BAY_BOX.x - CARD_W + 6,
      lane,
      speed,
      driverVer,
      bsod,
      needsPatch,
      patched: false,
      resolved: false,
    });
  };

  let hint = '';
  let shakeTime = 0;
  let shakeIntensity = 0;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let lastSync = 0;
  let bootSolvedLock = false;
  let bootSolvedTimer = 0;
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  const persist = (): void => {
    saveState({ phase, mistakes });
  };

  const triggerShake = (intensity: number, duration = 0.26): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  const resetCurrentPhase = (reason: string): void => {
    mistakes += 1;
    downtime = 0;
    if (phase === 0) {
      selectedDriver = null;
    } else if (phase === 1) {
      enteredPin.fill(0);
      activePinDigit = 0;
    } else if (phase === 2) {
      selCmd = null;
      selTarget = null;
      selFlag = null;
    } else if (phase === 3) {
      initPolicySwitches();
    } else if (phase === 4) {
      bootSolvedLock = false;
      bootSolvedTimer = 0;
      initBootGrid();
    } else {
      resetFleet();
    }
    hint = reason;
    sfx.tear();
    triggerShake(9, 0.34);
    spawnPopup(popups, 320, 152, 'PHASE RESET! CHECKPOINT HELD', '#ff9c94', 1.2);
    persist();
    syncUi();
  };

  const advancePhase = (msg: string): void => {
    hint = '';
    downtime = 0;
    sfx.lock();
    spawnParticles(particles, 320, 152, 24, ['#5ce079', '#ffe07d', '#79e8ff']);
    spawnPopup(popups, 320, 128, msg, '#85f29f', 1.15);
    if (phase >= 5) {
      persist();
      const { grade } = getRepairGrade(mistakes);
      onSolved({ grade, mistakes });
      return;
    }
    phase += 1;
    if (phase === 5) {
      resetFleet();
    }
    persist();
    syncUi();
  };

  const stepListHtml = PHASE_NAMES.map(
    (label, idx) => `<li class="puzzle-step" data-bsod-step="${idx}">${label}</li>`,
  ).join('');

  container.innerHTML = `
    <ul class="puzzle-step-list">${stepListHtml}</ul>
    <div class="puzzle-banner" data-bsod-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-bsod-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-bsod-telemetry></div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-bsod-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-bsod-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-bsod-telemetry]');
  const stepEls = PHASE_NAMES.map((_, i) =>
    container.querySelector<HTMLElement>(`[data-bsod-step="${i}"]`),
  );

  if (!canvas || !ctx || !bannerEl || !telemetryEl) {
    throw new Error('Failed to mount BSOD Fleet Storm boss puzzle.');
  }

  const syncUi = (): void => {
    stepEls.forEach((el, idx) => {
      el?.classList.toggle('is-done', idx < phase);
      el?.classList.toggle('is-current', idx === phase);
    });
    const prompts = [
      'Flip between TOBY-PC, KEN-PC & MARA-PC crash dumps — isolate the ONE driver loaded on all 3!',
      'Solve the 4 BitLocker recovery equations and punch in the 4-digit PIN (keys 0–9 or arrows)!',
      `Build the Safe-Mode command to force-delete ${scenario.file} (avoid format, ntoskrnl, and /s)!`,
      'Toggle all 6 policy switches to match the Security Advisory Memo, then click COMMIT POLICY!',
      'Rotate 4×4 boot tiles (Click CW / Right-Click CCW) to connect UEFI → PIXELOS safely!',
      `Click (or press Space at the gate) to PATCH ${scenario.ver}/BSOD PCs — let ${scenario.cleanVer} CLEAN pass!`,
    ];
    bannerEl.textContent = hint || prompts[phase] || '';
    bannerEl.className = 'puzzle-banner puzzle-banner--danger';
    const { grade } = getRepairGrade(mistakes);
    telemetryEl.innerHTML = `
      <span>SLA Downtime: <strong>${Math.round(downtime)}%</strong></span>
      <span>Phase Checkpoint: <strong>${phase + 1} / 6</strong></span>
      <span>Mistakes: <strong>${mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  // --- Hitboxes ---
  const PC_TAB_BOX = (i: number): Box => ({ x: 34 + i * 116, y: 52, w: 110, h: 28 });
  const SUSPECT_BTN_BOX = (i: number): Box => ({ x: 416, y: 84 + i * 42, w: 186, h: 34 });
  const ISOLATE_BTN: Box = { x: 416, y: 266, w: 186, h: 40 };

  const PIN_UP_BOX = (i: number): Box => ({ x: 324 + i * 70, y: 102, w: 54, h: 26 });
  const PIN_VAL_BOX = (i: number): Box => ({ x: 324 + i * 70, y: 134, w: 54, h: 52 });
  const PIN_DN_BOX = (i: number): Box => ({ x: 324 + i * 70, y: 192, w: 54, h: 26 });
  const UNLOCK_PIN_BTN: Box = { x: 342, y: 244, w: 234, h: 42 };

  const CMD_CHIP_BOX = (row: number, col: number): Box => ({
    x: 24 + col * 150,
    y: 124 + row * 48,
    w: 140,
    h: 34,
  });
  const EXEC_CMD_BTN: Box = { x: 208, y: 278, w: 224, h: 40 };

  const POLICY_SWITCH_BOX = (i: number): Box => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    return { x: 288 + col * 168, y: 66 + row * 68, w: 158, h: 56 };
  };
  const COMMIT_POLICY_BTN: Box = { x: 326, y: 280, w: 248, h: 38 };

  const fleetCardBox = (card: FleetCard): Box => ({
    x: card.x,
    y: BAY_BOX.y + (card.lane === 0 ? 22 : 108),
    w: CARD_W,
    h: CARD_H,
  });

  // --- Shared Chrome ---
  const drawDowntimeBar = (): void => {
    ctx.fillStyle = '#0e1f33';
    ctx.fillRect(24, 12, 592, 20);
    ctx.fillStyle = downtime > 75 ? '#ff3f34' : downtime > 45 ? '#f59f3d' : '#3d95f5';
    ctx.fillRect(26, 14, Math.round(588 * clamp(downtime / 100, 0, 1)), 16);
    ctx.strokeStyle = '#99ccff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 12, 592, 20);
    ctx.fillStyle = '#fff9ed';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`WORKSTATIONS CRASHED / SLA DOWNTIME: ${Math.round(downtime)}%`, 320, 26);
    ctx.textAlign = 'left';
  };

  const drawClueStrip = (): void => {
    if (phase < 2) return;
    ctx.fillStyle = '#11253a';
    ctx.fillRect(24, 323, 592, 14);
    ctx.fillStyle = '#8ad4ff';
    ctx.font = 'bold 9.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `CASE CLUE — CULPRIT: ${scenario.file}  ·  BAD VER: ${scenario.ver}  ·  CHANNEL: ${scenario.channel}  ·  CLEAN: ${scenario.cleanVer}`,
      320,
      333,
    );
    ctx.textAlign = 'left';
  };

  // --- Phase Renderers ---
  const drawPhase0 = (): void => {
    // Blue BSOD Crash Dump Viewer
    ctx.fillStyle = '#0b4d96';
    ctx.fillRect(24, 42, 366, 280);
    ctx.strokeStyle = '#7ec0ff';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 42, 366, 280);

    pcNames.forEach((name, i) => {
      const b = PC_TAB_BOX(i);
      const active = activePcTab === i;
      ctx.fillStyle = active ? '#1b6dc4' : '#08366b';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = active ? '#ffe07d' : '#4a88cc';
      ctx.lineWidth = active ? 2.5 : 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = active ? '#fffdf5' : '#a9d0f5';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(name, b.x + b.w / 2, b.y + 18);
    });
    ctx.textAlign = 'left';

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px Consolas, monospace';
    ctx.fillText(':(', 38, 122);
    ctx.font = 'bold 11.5px Consolas, monospace';
    ctx.fillText(`${pcNames[activePcTab]} RAN INTO A PROBLEM`, 86, 108);
    ctx.fillStyle = '#cbe7ff';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(`STOP: ${scenario.stopCode}`, 86, 125);

    ctx.fillStyle = '#08366b';
    ctx.fillRect(36, 144, 342, 162);
    ctx.strokeStyle = '#5fa4eb';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(36, 144, 342, 162);
    drawTag(ctx, 46, 150, `LOADED DRIVERS AT CRASH (${pcNames[activePcTab]})`, '#0d4585', '#ffe399');

    const rows = pcDrivers[activePcTab] ?? [];
    rows.forEach((d, idx) => {
      const y = 194 + idx * 28;
      ctx.fillStyle = '#0e4987';
      ctx.fillRect(46, y - 16, 322, 23);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(d.name, 54, y);
      ctx.fillStyle = '#9fd3ff';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.fillText(d.ver, 212, y);
      ctx.fillText(d.addr, 286, y);
    });

    // Right Suspect Picker Panel
    ctx.fillStyle = '#13202e';
    ctx.fillRect(402, 42, 214, 280);
    ctx.strokeStyle = '#4e6f91';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(402, 42, 214, 280);
    drawTag(ctx, 422, 52, 'COMMON CULPRIT (.SYS)', '#1d3247', '#ffe399');

    suspectChoices.forEach((file, i) => {
      const b = SUSPECT_BTN_BOX(i);
      const sel = selectedDriver === file;
      ctx.fillStyle = sel ? '#1d4d7a' : '#202f3d';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = sel ? '#ffe07d' : '#4e6b87';
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#f5f8fc';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(file, b.x + b.w / 2, b.y + 21);
    });
    ctx.textAlign = 'left';

    const ready = selectedDriver !== null;
    ctx.fillStyle = ready ? '#2e7cc9' : '#334252';
    ctx.fillRect(ISOLATE_BTN.x, ISOLATE_BTN.y, ISOLATE_BTN.w, ISOLATE_BTN.h);
    ctx.strokeStyle = ready ? '#ffe07d' : '#222b33';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(ISOLATE_BTN.x, ISOLATE_BTN.y, ISOLATE_BTN.w, ISOLATE_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ISOLATE CULPRIT', ISOLATE_BTN.x + ISOLATE_BTN.w / 2, ISOLATE_BTN.y + 24);
    ctx.textAlign = 'left';
  };

  const drawPhase1 = (): void => {
    ctx.fillStyle = '#122030';
    ctx.fillRect(24, 42, 264, 280);
    ctx.strokeStyle = '#537ea8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 42, 264, 280);
    drawTag(ctx, 40, 52, 'BITLOCKER KEY EQUATIONS', '#1c324a', '#ffe399');

    const clues = [
      { text: `P1 × 2 = ${secretPin[0] * 2}`, ok: enteredPin[0] * 2 === secretPin[0] * 2 },
      {
        text: `P1 + P2 = ${secretPin[0] + secretPin[1]}`,
        ok: enteredPin[0] + enteredPin[1] === secretPin[0] + secretPin[1],
      },
      {
        text: `P2 + P3 = ${secretPin[1] + secretPin[2]}`,
        ok: enteredPin[1] + enteredPin[2] === secretPin[1] + secretPin[2],
      },
      {
        text: `SUM(P1..P4) = ${pinSum}`,
        ok: enteredPin[0] + enteredPin[1] + enteredPin[2] + enteredPin[3] === pinSum,
      },
    ];
    ctx.font = 'bold 13.5px Consolas, monospace';
    clues.forEach((c, i) => {
      ctx.fillStyle = c.ok ? '#85f29f' : '#e3f1ff';
      ctx.fillText(c.ok ? `${c.text} ✓` : c.text, 44, 126 + i * 44);
    });

    ctx.fillStyle = '#142333';
    ctx.fillRect(302, 42, 314, 280);
    ctx.strokeStyle = '#537ea8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(302, 42, 314, 280);
    drawTag(ctx, 336, 52, 'RECOVERY PIN KEYPAD (0–9)', '#1b2d40', '#9fd3ff');

    for (let i = 0; i < 4; i += 1) {
      const up = PIN_UP_BOX(i);
      const val = PIN_VAL_BOX(i);
      const dn = PIN_DN_BOX(i);

      ctx.fillStyle = '#ffe399';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`P${i + 1}`, up.x + up.w / 2, 95);

      ctx.fillStyle = '#243a52';
      ctx.fillRect(up.x, up.y, up.w, up.h);
      ctx.strokeStyle = '#6c95bd';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(up.x, up.y, up.w, up.h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText('▲', up.x + up.w / 2, up.y + 17);

      ctx.fillStyle = activePinDigit === i ? '#1b4754' : '#0f1821';
      ctx.fillRect(val.x, val.y, val.w, val.h);
      ctx.strokeStyle = activePinDigit === i ? '#ffe07d' : '#52708f';
      ctx.lineWidth = activePinDigit === i ? 3 : 2;
      ctx.strokeRect(val.x, val.y, val.w, val.h);
      ctx.fillStyle = '#79e8ff';
      ctx.font = 'bold 26px Consolas, monospace';
      ctx.fillText(String(enteredPin[i] ?? 0), val.x + val.w / 2, val.y + 35);

      ctx.fillStyle = '#243a52';
      ctx.fillRect(dn.x, dn.y, dn.w, dn.h);
      ctx.strokeStyle = '#6c95bd';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(dn.x, dn.y, dn.w, dn.h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText('▼', dn.x + dn.w / 2, dn.y + 17);
      ctx.textAlign = 'left';
    }

    ctx.fillStyle = '#2e7cc9';
    ctx.fillRect(UNLOCK_PIN_BTN.x, UNLOCK_PIN_BTN.y, UNLOCK_PIN_BTN.w, UNLOCK_PIN_BTN.h);
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(UNLOCK_PIN_BTN.x, UNLOCK_PIN_BTN.y, UNLOCK_PIN_BTN.w, UNLOCK_PIN_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('UNLOCK SAFE MODE', UNLOCK_PIN_BTN.x + UNLOCK_PIN_BTN.w / 2, UNLOCK_PIN_BTN.y + 25);
    ctx.textAlign = 'left';
  };

  const drawPhase2 = (): void => {
    ctx.fillStyle = '#0c1117';
    ctx.fillRect(24, 42, 592, 58);
    ctx.strokeStyle = '#5c93c9';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 42, 592, 58);
    ctx.fillStyle = '#8ad4ff';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('WIN-RE SAFE-MODE CONSOLE  ·  ASSEMBLE FORCE-DELETE SYNTAX', 38, 59);
    ctx.fillStyle = '#85f29f';
    ctx.font = 'bold 15px Consolas, monospace';
    ctx.fillText(
      `C:\\Drivers> ${selCmd ?? '[CMD]'}  ${selTarget ?? '[FILE]'}  ${selFlag ?? '[FLAG]'}`,
      38,
      85,
    );

    const rowDefs: { label: string; items: string[]; selected: string | null }[] = [
      { label: '1. ACTION COMMAND:', items: cmdOptions, selected: selCmd },
      { label: '2. TARGET DRIVER:', items: targetOptions, selected: selTarget },
      { label: '3. FORCE FLAG:', items: flagOptions, selected: selFlag },
    ];
    rowDefs.forEach((row, rIdx) => {
      ctx.fillStyle = '#ffe399';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(row.label, 24, 118 + rIdx * 48);
      row.items.forEach((item, cIdx) => {
        const b = CMD_CHIP_BOX(rIdx, cIdx);
        const sel = row.selected === item;
        ctx.fillStyle = sel ? '#1d4f6e' : '#1b2633';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = sel ? '#ffe07d' : '#4a6580';
        ctx.lineWidth = sel ? 2.5 : 1.5;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = '#f5f8fc';
        ctx.font = 'bold 11.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(item, b.x + b.w / 2, b.y + 21);
        ctx.textAlign = 'left';
      });
    });

    const ready = selCmd !== null && selTarget !== null && selFlag !== null;
    ctx.fillStyle = ready ? '#2e7cc9' : '#334252';
    ctx.fillRect(EXEC_CMD_BTN.x, EXEC_CMD_BTN.y, EXEC_CMD_BTN.w, EXEC_CMD_BTN.h);
    ctx.strokeStyle = ready ? '#ffe07d' : '#222b33';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(EXEC_CMD_BTN.x, EXEC_CMD_BTN.y, EXEC_CMD_BTN.w, EXEC_CMD_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('EXECUTE COMMAND', EXEC_CMD_BTN.x + EXEC_CMD_BTN.w / 2, EXEC_CMD_BTN.y + 24);
    ctx.textAlign = 'left';
  };

  const drawPhase3 = (): void => {
    // Advisory Memo
    ctx.fillStyle = '#182433';
    ctx.fillRect(24, 42, 248, 276);
    ctx.strokeStyle = '#5c82a8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 42, 248, 276);
    drawTag(ctx, 38, 52, 'SECURITY ADVISORY MEMO', '#1f334a', '#ffe399');

    ctx.fillStyle = '#dceeff';
    ctx.font = 'bold 11px Consolas, monospace';
    policyMemoLines.forEach((line, i) => {
      ctx.fillText(`• ${line}`, 36, 108 + i * 32);
    });

    // Switchboard
    drawTag(ctx, 336, 42, 'CLICK SWITCHES TO TOGGLE ON / OFF', '#152536', '#9fd3ff');
    policySwitches.forEach((sw, i) => {
      const b = POLICY_SWITCH_BOX(i);
      ctx.fillStyle = sw.on ? '#1c422c' : '#3d2020';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = sw.on ? '#5ce079' : '#df5a4f';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      drawLed(ctx, b.x + 18, b.y + 28, sw.on ? 'green' : 'red', 5.5);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(sw.label, b.x + 32, b.y + 24);
      ctx.fillStyle = sw.on ? '#9df2b8' : '#ffb3ac';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(sw.on ? '[ ON  ]' : '[ OFF ]', b.x + 32, b.y + 42);
    });

    ctx.fillStyle = '#3b8c5c';
    ctx.fillRect(COMMIT_POLICY_BTN.x, COMMIT_POLICY_BTN.y, COMMIT_POLICY_BTN.w, COMMIT_POLICY_BTN.h);
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(COMMIT_POLICY_BTN.x, COMMIT_POLICY_BTN.y, COMMIT_POLICY_BTN.w, COMMIT_POLICY_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('COMMIT POLICY', COMMIT_POLICY_BTN.x + COMMIT_POLICY_BTN.w / 2, COMMIT_POLICY_BTN.y + 23);
    ctx.textAlign = 'left';
  };

  const drawPhase4 = (): void => {
    // Left Info Panel
    ctx.fillStyle = '#13202e';
    ctx.fillRect(24, 46, 150, 260);
    ctx.strokeStyle = '#4e7399';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 46, 150, 260);
    drawTag(ctx, 34, 56, 'BOOT TRACE', '#1d3247', '#ffe399');

    ctx.fillStyle = '#d4e8fa';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.fillText('ROUTE SIGNAL:', 36, 102);
    ctx.fillStyle = '#79e8ff';
    ctx.fillText('UEFI ▶ PIXELOS', 36, 120);
    ctx.fillStyle = '#d4e8fa';
    ctx.fillText('CONTROLS:', 36, 156);
    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 9.5px Consolas, monospace';
    ctx.fillText('L-Click: Rotate CW', 36, 174);
    ctx.fillText('R-Click: Rotate CCW', 36, 190);
    ctx.fillStyle = '#ff9c94';
    ctx.fillText('AVOID RED HAZARDS!', 36, 224);

    if (bootEval.activeShorts.length > 0) {
      ctx.fillStyle = '#ff695e';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.fillText('SHORTED!', 36, 264);
    } else if (bootEval.reachedOs) {
      ctx.fillStyle = '#5ce079';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.fillText('BOOT OK! ✓', 36, 264);
    }

    // UEFI Entry & PIXELOS Exit Markers
    const uefiBox = bootTileBox(UEFI_IDX);
    ctx.fillStyle = '#1b5d70';
    ctx.fillRect(uefiBox.x - 36, uefiBox.y + 18, 34, 22);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('UEFI', uefiBox.x - 19, uefiBox.y + 32);

    const osBox = bootTileBox(OS_IDX);
    ctx.fillStyle = bootEval.reachedOs ? '#2f7a47' : '#26394a';
    ctx.fillRect(osBox.x + osBox.w + 2, osBox.y + 18, 56, 22);
    ctx.strokeStyle = bootEval.reachedOs ? '#5ce079' : '#4e6f8c';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(osBox.x + osBox.w + 2, osBox.y + 18, 56, 22);
    ctx.fillStyle = '#fffdf8';
    ctx.fillText('PIXELOS', osBox.x + osBox.w + 30, osBox.y + 32);
    ctx.textAlign = 'left';

    // Draw 4x4 grid
    bootTiles.forEach((tile, idx) => {
      const b = bootTileBox(idx);
      const isLit = bootEval.lit[idx]!;
      const isShorted = bootEval.activeShorts.includes(idx);

      ctx.fillStyle = tile.isHazard
        ? isShorted
          ? '#6e1d1a'
          : '#381919'
        : isLit
          ? '#163d47'
          : '#1c2836';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = tile.isHazard
        ? isShorted
          ? '#ff5e54'
          : '#a8423b'
        : isLit
          ? '#79e8ff'
          : '#49627a';
      ctx.lineWidth = tile.isHazard || isLit ? 2.5 : 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);

      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const mask = rotateMask(tile.baseMask, tile.rot);
      ctx.strokeStyle = tile.isHazard ? '#ff6b61' : isLit ? '#79f2e8' : '#7b93ab';
      ctx.lineWidth = 8;
      ctx.lineCap = 'square';
      ctx.beginPath();
      if ((mask & TOP) !== 0) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx, b.y + 4);
      }
      if ((mask & RIGHT) !== 0) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(b.x + b.w - 4, cy);
      }
      if ((mask & BOTTOM) !== 0) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx, b.y + b.h - 4);
      }
      if ((mask & LEFT) !== 0) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(b.x + 4, cy);
      }
      ctx.stroke();

      ctx.fillStyle = tile.isHazard ? '#ff8f87' : isLit ? '#e8fffb' : '#b2c8db';
      ctx.beginPath();
      ctx.arc(cx, cy, tile.isHazard ? 8 : 5, 0, Math.PI * 2);
      ctx.fill();
      if (tile.isHazard) {
        ctx.fillStyle = '#290808';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('✕', cx, cy + 3);
        ctx.textAlign = 'left';
      }
    });
  };

  const drawPhase5 = (): void => {
    // Top Rules Strip
    ctx.fillStyle = '#13263a';
    ctx.fillRect(24, 40, 592, 24);
    ctx.strokeStyle = '#5386ba';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 40, 592, 24);
    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `PATCH: ${scenario.ver} OR BSOD  ·  SKIP: ${scenario.cleanVer} CLEAN  ·  PATCHED: ${fleetPatched} / ${FLEET_GOAL}`,
      320,
      56,
    );
    ctx.textAlign = 'left';

    // Fleet Conveyor Bay
    ctx.save();
    ctx.beginPath();
    ctx.rect(BAY_BOX.x, BAY_BOX.y, BAY_BOX.w, BAY_BOX.h);
    ctx.clip();

    ctx.fillStyle = '#0f1821';
    ctx.fillRect(BAY_BOX.x, BAY_BOX.y, BAY_BOX.w, BAY_BOX.h);

    // Hotfix Gate Zone
    ctx.fillStyle = 'rgba(61, 149, 245, 0.16)';
    ctx.fillRect(GATE_X, BAY_BOX.y, GATE_W, BAY_BOX.h);
    ctx.strokeStyle = '#54a9ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(GATE_X, BAY_BOX.y + 1, GATE_W, BAY_BOX.h - 2);
    ctx.setLineDash([]);

    // Lane rails
    ctx.strokeStyle = '#243647';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(BAY_BOX.x, BAY_BOX.y + 98);
    ctx.lineTo(BAY_BOX.x + BAY_BOX.w, BAY_BOX.y + 98);
    ctx.stroke();

    // Cards
    for (const card of fleetCards) {
      const b = fleetCardBox(card);
      const isOk = card.patched;
      const fill = isOk ? '#1a472a' : card.bsod ? '#0b4d96' : '#263442';
      const border = isOk ? '#5ce079' : card.bsod ? '#7ec0ff' : '#7a94ad';
      ctx.fillStyle = fill;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = border;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(card.host, b.x + 8, b.y + 20);
      ctx.fillStyle = isOk ? '#9df2b8' : card.bsod ? '#cbe7ff' : '#d2e2f0';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.fillText(isOk ? 'PATCHED ✓' : card.bsod ? 'STATUS: BSOD' : 'STATUS: RUNNING', b.x + 8, b.y + 38);
      ctx.fillStyle = '#ffe899';
      ctx.fillText(`DRV: ${card.driverVer}`, b.x + 8, b.y + 54);
    }

    ctx.restore();

    ctx.strokeStyle = '#4e7399';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(BAY_BOX.x, BAY_BOX.y, BAY_BOX.w, BAY_BOX.h);

    ctx.fillStyle = '#b9d8f5';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      'CLICK ANY INFECTED CARD  OR  PRESS SPACE FOR THE HOTFIX GATE',
      320,
      298,
    );
    ctx.textAlign = 'left';
  };

  // --- Phase Actions ---
  const checkPin = (): void => {
    if (secretPin.every((d, i) => enteredPin[i] === d)) {
      advancePhase('BITLOCKER UNLOCKED!');
    } else {
      mistakes += 1;
      downtime = Math.min(100, downtime + 8);
      hint = 'Wrong BitLocker PIN! Recheck all 4 equations on the left.';
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 456, 234, 'BAD PIN (+8%)', '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const checkCommand = (): void => {
    if (!selCmd || !selTarget || !selFlag) return;
    if (selCmd === 'del' && selTarget === scenario.file && selFlag === '/f') {
      advancePhase('BAD DRIVER PURGED!');
      return;
    }
    mistakes += 1;
    downtime = Math.min(100, downtime + 10);
    if (selCmd === 'format' || selTarget === '*.*' || selTarget === 'ntoskrnl.exe' || selTarget === 'hal.dll') {
      hint = 'DANGER! That would wipe Windows OS files! Use del + culprit .sys + /f.';
    } else if (selFlag === '/s') {
      hint = 'Watch out: /s deletes recursively across subfolders! Use /f (force) only.';
    } else {
      hint = `Syntax mismatch! Force-delete ONLY ${scenario.file} using del ${scenario.file} /f.`;
    }
    sfx.miss();
    triggerShake(8, 0.28);
    spawnPopup(popups, 320, 266, 'BAD COMMAND (+10%)', '#ff9c94', 0.95);
    persist();
    syncUi();
  };

  const checkPolicies = (): void => {
    const wrongCount = policySwitches.filter((sw) => sw.on !== sw.target).length;
    if (wrongCount === 0) {
      advancePhase('POLICY LOCKED!');
    } else {
      mistakes += 1;
      downtime = Math.min(100, downtime + 9);
      hint = `${wrongCount} switch(es) still disagree with the Security Advisory Memo!`;
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 450, 268, `${wrongCount} MISMATCH (+9%)`, '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const patchFleetCard = (card: FleetCard): void => {
    if (card.patched || card.resolved) return;
    const b = fleetCardBox(card);
    if (card.needsPatch) {
      card.patched = true;
      fleetPatched += 1;
      sfx.hit(fleetPatched);
      spawnParticles(particles, b.x + b.w / 2, b.y + b.h / 2, 14, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, b.x + b.w / 2, b.y - 6, `PATCHED ${fleetPatched}/${FLEET_GOAL}!`, '#85f29f', 0.85);
      if (fleetPatched >= FLEET_GOAL) {
        advancePhase('FLEET RESTORED!');
        return;
      }
      syncUi();
    } else {
      card.resolved = true;
      mistakes += 1;
      downtime = Math.min(100, downtime + 9);
      hint = `Oops! ${card.host} was already clean (${scenario.cleanVer}) — only patch ${scenario.ver} or BSOD!`;
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, b.x + b.w / 2, b.y - 6, 'HEALTHY PC REBOOTED! (+9%)', '#ff9c94', 0.95);
      persist();
      syncUi();
    }
  };

  const patchGateCard = (): void => {
    const gateCenter = GATE_X + GATE_W / 2;
    const candidates = fleetCards
      .filter((c) => !c.patched && !c.resolved)
      .filter((c) => {
        const mid = c.x + CARD_W / 2;
        return mid >= GATE_X - 24 && mid <= GATE_X + GATE_W + 24;
      })
      .sort((a, b) => {
        if (a.needsPatch !== b.needsPatch) return a.needsPatch ? -1 : 1;
        return Math.abs(a.x + CARD_W / 2 - gateCenter) - Math.abs(b.x + CARD_W / 2 - gateCenter);
      });
    const target = candidates[0];
    if (target) {
      patchFleetCard(target);
    }
  };

  const rotateBootTile = (pt: Point, delta: number): boolean => {
    if (bootSolvedLock) return false;
    for (let idx = 0; idx < 16; idx += 1) {
      if (pointInBox(pt, bootTileBox(idx))) {
        const tile = bootTiles[idx]!;
        if (tile.isHazard) {
          sfx.miss();
          spawnPopup(popups, pt.x, pt.y - 10, 'CORRUPT MODULE!', '#ff9c94', 0.7);
          return true;
        }
        tile.rot = (tile.rot + delta + 4) % 4;
        const prevShortCount = bootEval.activeShorts.length;
        bootEval = evaluateBootCircuit(bootTiles);
        if (bootEval.activeShorts.length > prevShortCount) {
          const r = Math.floor(idx / 4);
          const c = idx % 4;
          const directlyAdjacentShort = bootEval.activeShorts.some((sIdx) => {
            const sr = Math.floor(sIdx / 4);
            const sc = sIdx % 4;
            return Math.abs(sr - r) + Math.abs(sc - c) === 1;
          });
          if (directlyAdjacentShort) {
            mistakes += 1;
            downtime = Math.min(100, downtime + 6);
            sfx.miss();
            triggerShake(6, 0.2);
            spawnPopup(popups, pt.x, pt.y - 10, 'SHORT (+6%)', '#ff9c94', 0.8);
            persist();
            syncUi();
          } else {
            hint = 'Warning: live signal touched a downstream corrupt module — rotate it clear!';
            syncUi();
          }
        } else {
          sfx.hit(bootEval.reachedOs ? 3 : 0);
          if (bootEval.reachedOs && bootEval.activeShorts.length === 0) {
            bootSolvedLock = true;
            bootSolvedTimer = 0.45;
            spawnParticles(particles, 360, 175, 22, ['#5ce079', '#79e8ff', '#ffe07d']);
            spawnPopup(popups, 360, 160, 'BOOT CHAIN VERIFIED!', '#85f29f', 1.0);
          }
        }
        return true;
      }
    }
    return false;
  };

  // --- Loop ---
  const update = (dt: number): void => {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }
    updateParticles(particles, dt);
    updatePopups(popups, dt);

    if (bootSolvedLock && phase === 4) {
      bootSolvedTimer -= dt;
      if (bootSolvedTimer <= 0) {
        bootSolvedLock = false;
        advancePhase('BOOT CHAIN ONLINE!');
      }
      return;
    }

    const drain = PHASE_DRAIN_PER_SEC[phase] ?? 1.0;
    downtime = Math.min(100, downtime + drain * dt);
    if (downtime >= 100) {
      resetCurrentPhase('SLA downtime hit 100%! Phase reset — checkpoint saved.');
      return;
    }

    if (phase === 5) {
      fleetSpawnTimer -= dt;
      if (fleetSpawnTimer <= 0) {
        spawnFleetCard();
        fleetSpawnTimer = clamp(2.15 - fleetPatched * 0.08, 1.35, 2.2);
      }

      const remaining: FleetCard[] = [];
      for (const card of fleetCards) {
        card.x += card.speed * dt;
        if (card.x > BAY_BOX.x + BAY_BOX.w + 8) {
          if (!card.patched && !card.resolved) {
            if (card.needsPatch) {
              mistakes += 1;
              downtime = Math.min(100, downtime + 9);
              hint = `${card.host} escaped unpatched! Watch for ${scenario.ver} even if RUNNING!`;
              sfx.miss();
              triggerShake(6, 0.22);
              spawnPopup(popups, 540, 160, 'INFECTED ESCAPED (+9%)', '#ff9c94', 0.9);
              persist();
            } else {
              spawnPopup(popups, 545, 160, 'CLEAN PASSED ✓', '#85f29f', 0.75);
            }
            syncUi();
          }
          continue;
        }
        remaining.push(card);
      }
      fleetCards = remaining;
    }

    if (performance.now() - lastSync >= 140) {
      lastSync = performance.now();
      syncUi();
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05);
    lastTs = ts;
    update(dt);
    if (disposed) return;

    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }
    ctx.fillStyle = '#0e1721';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawDowntimeBar();
    if (phase === 0) drawPhase0();
    else if (phase === 1) drawPhase1();
    else if (phase === 2) drawPhase2();
    else if (phase === 3) drawPhase3();
    else if (phase === 4) drawPhase4();
    else drawPhase5();
    drawClueStrip();
    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  // --- Input Handlers ---
  const onPointerDown = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    hint = '';

    if (phase === 0) {
      pcNames.forEach((_, i) => {
        if (pointInBox(pt, PC_TAB_BOX(i))) {
          activePcTab = i;
          sfx.hit(0);
        }
      });
      suspectChoices.forEach((file, i) => {
        if (pointInBox(pt, SUSPECT_BTN_BOX(i))) {
          selectedDriver = file;
          sfx.hit(0);
        }
      });
      if (pointInBox(pt, ISOLATE_BTN) && selectedDriver) {
        if (selectedDriver === scenario.file) {
          advancePhase('CULPRIT ISOLATED!');
        } else {
          mistakes += 1;
          downtime = Math.min(100, downtime + 10);
          hint = `${selectedDriver} only appears on 1 crashed PC. Check all 3 tabs for the shared driver!`;
          sfx.miss();
          triggerShake(7, 0.25);
          spawnPopup(popups, 509, 256, 'WRONG DRIVER (+10%)', '#ff9c94', 0.9);
          persist();
          syncUi();
        }
      }
      return;
    }

    if (phase === 1) {
      for (let i = 0; i < 4; i += 1) {
        if (pointInBox(pt, PIN_UP_BOX(i))) {
          enteredPin[i] = (enteredPin[i]! + 1) % 10;
          activePinDigit = i;
          sfx.hit(0);
          return;
        }
        if (pointInBox(pt, PIN_DN_BOX(i))) {
          enteredPin[i] = (enteredPin[i]! + 9) % 10;
          activePinDigit = i;
          sfx.hit(0);
          return;
        }
        if (pointInBox(pt, PIN_VAL_BOX(i))) {
          activePinDigit = i;
          return;
        }
      }
      if (pointInBox(pt, UNLOCK_PIN_BTN)) {
        checkPin();
      }
      return;
    }

    if (phase === 2) {
      cmdOptions.forEach((item, c) => {
        if (pointInBox(pt, CMD_CHIP_BOX(0, c))) {
          selCmd = item;
          sfx.hit(0);
        }
      });
      targetOptions.forEach((item, c) => {
        if (pointInBox(pt, CMD_CHIP_BOX(1, c))) {
          selTarget = item;
          sfx.hit(0);
        }
      });
      flagOptions.forEach((item, c) => {
        if (pointInBox(pt, CMD_CHIP_BOX(2, c))) {
          selFlag = item;
          sfx.hit(0);
        }
      });
      if (pointInBox(pt, EXEC_CMD_BTN)) {
        checkCommand();
      }
      return;
    }

    if (phase === 3) {
      for (let i = 0; i < policySwitches.length; i += 1) {
        if (pointInBox(pt, POLICY_SWITCH_BOX(i))) {
          policySwitches[i]!.on = !policySwitches[i]!.on;
          sfx.hit(0);
          return;
        }
      }
      if (pointInBox(pt, COMMIT_POLICY_BTN)) {
        checkPolicies();
      }
      return;
    }

    if (phase === 4) {
      rotateBootTile(pt, event.button === 2 ? -1 : 1);
      return;
    }

    // Phase 5: click directly on an unpatched PC card (clipped to BAY_BOX)
    if (!pointInBox(pt, BAY_BOX)) return;
    for (let i = fleetCards.length - 1; i >= 0; i -= 1) {
      const card = fleetCards[i]!;
      if (!card.patched && !card.resolved && pointInBox(pt, fleetCardBox(card))) {
        patchFleetCard(card);
        return;
      }
    }
  };

  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (phase === 1) {
      if (event.key >= '0' && event.key <= '9') {
        enteredPin[activePinDigit] = Number(event.key);
        activePinDigit = Math.min(3, activePinDigit + 1);
        sfx.hit(0);
        return;
      }
      if (event.code === 'Backspace') {
        event.preventDefault();
        activePinDigit = Math.max(0, activePinDigit - 1);
        return;
      }
      if (event.code === 'Enter') {
        event.preventDefault();
        checkPin();
        return;
      }
    }
    if (phase === 2 && event.code === 'Enter') {
      event.preventDefault();
      checkCommand();
      return;
    }
    if (phase === 5 && event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      patchGateCard();
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
  };
};
