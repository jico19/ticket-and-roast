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
import { renderFirewallLockPuzzle, renderLanPipePuzzle } from './networkSpecialPuzzles';
import { renderCctvInstallPuzzle, renderRj45CrimpPuzzle } from './networkNewPuzzles';
import type { PuzzleRenderer } from './puzzleHost';

type CableColor = 'red' | 'yellow' | 'blue' | 'green';
type CycleStage = 'online_fault' | 'discharging' | 'ready_plug_in' | 'signal_lock' | 'rebooted';

interface NetworkState {
  matchedPorts: boolean[]; // 4 ports (PORT 1..4)
  cycleStage: CycleStage;
  selectedDevice: string | null;
  dhcpFixed: boolean;
  pingsDone: number;
  verified: boolean;
  mistakes: number;
}

const CANVAS_W = 640;
const CANVAS_H = 340;

const PORT_GEOM: readonly { label: string; box: Box; center: Point }[] = [
  { label: 'PORT 1', box: { x: 86, y: 120, w: 92, h: 52 }, center: { x: 132, y: 146 } },
  { label: 'PORT 2', box: { x: 204, y: 120, w: 92, h: 52 }, center: { x: 250, y: 146 } },
  { label: 'PORT 3', box: { x: 322, y: 120, w: 92, h: 52 }, center: { x: 368, y: 146 } },
  { label: 'PORT 4', box: { x: 440, y: 120, w: 92, h: 52 }, center: { x: 486, y: 146 } },
];

const VLAN_NAMES: readonly string[] = ['VoIP', 'Printer', 'HR/LAN', 'Uplink'];

const CABLE_COLORS: readonly { color: CableColor; label: string; short: string; hex: string }[] = [
  { color: 'red', label: 'RED', short: 'RED', hex: '#d45147' },
  { color: 'yellow', label: 'YELLOW', short: 'YEL', hex: '#d6a030' },
  { color: 'blue', label: 'BLUE', short: 'BLU', hex: '#3d88cc' },
  { color: 'green', label: 'GREEN', short: 'GRN', hex: '#4ca66b' },
];

// Power cycle geometry
const DC_JACK_POS: Point = { x: 416, y: 168 };
const DC_PLUG_OUT: Point = { x: 528, y: 168 };
const DC_WALL_ORIGIN: Point = { x: 632, y: 266 };
const SIG_BAR_X = 504;
const SIG_BAR_Y = 50;
const SIG_BAR_W = 46;
const SIG_BAR_H = 236;
const SIG_GRIP_H = 68;
const SYNC_GAUGE_X = 474;
const LOSS_GAUGE_X = 564;
const GAUGE_W = 16;

// IP Conflict geometry (5 shuffled neutral rows built per ticket)
const IP_ROW_BOXES: readonly Box[] = [
  { x: 48, y: 66, w: 544, h: 34 },
  { x: 48, y: 105, w: 544, h: 34 },
  { x: 48, y: 144, w: 544, h: 34 },
  { x: 48, y: 183, w: 544, h: 34 },
  { x: 48, y: 222, w: 544, h: 34 },
];
const SWITCH_DHCP_BTN: Box = { x: 204, y: 268, w: 232, h: 36 };
const PING_BAR_BOX: Box = { x: 112, y: 212, w: 416, h: 34 };
const PING_CONFIGS: readonly { speed: number; zoneStart: number; zoneWidth: number }[] = [
  { speed: 1.05, zoneStart: 0.56, zoneWidth: 0.22 },
  { speed: 1.2, zoneStart: 0.24, zoneWidth: 0.19 },
  { speed: 1.32, zoneStart: 0.62, zoneWidth: 0.18 },
];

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

function buildScrambledCables(
  seedKey: string,
  portDefs: readonly { color: CableColor }[],
): { color: CableColor; label: string; hex: string; origin: Point; rest: Point }[] {
  let seed = hashSeed(seedKey);
  const arr = CABLE_COLORS.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  // Guarantee not aligned straight up
  const aligned = arr.every((c, idx) => c.color === portDefs[idx]?.color);
  if (aligned) {
    const first = arr[0]!;
    arr[0] = arr[3]!;
    arr[3] = first;
  }
  return arr.map((c, idx) => {
    const x = 132 + idx * 118;
    return { ...c, origin: { x, y: 326 }, rest: { x, y: 256 } };
  });
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function readInitialState(saved: Record<string, unknown>): NetworkState {
  const portsRaw = saved.matchedPorts;
  const matchedPorts =
    Array.isArray(portsRaw) && portsRaw.length === 4
      ? portsRaw.map(Boolean)
      : [false, false, false, false];

  const rawStage = saved.cycleStage;
  let cycleStage: CycleStage =
    rawStage === 'discharging' ||
    rawStage === 'ready_plug_in' ||
    rawStage === 'signal_lock' ||
    rawStage === 'rebooted'
      ? rawStage
      : 'online_fault';
  if (cycleStage === 'discharging') cycleStage = 'ready_plug_in';

  const selectedDevice = typeof saved.selectedDevice === 'string' ? saved.selectedDevice : null;

  const pingsRaw = typeof saved.pingsDone === 'number' ? saved.pingsDone : 0;
  const mistakesRaw = typeof saved.mistakes === 'number' ? saved.mistakes : 0;

  return {
    matchedPorts,
    cycleStage,
    selectedDevice,
    dhcpFixed: Boolean(saved.dhcpFixed),
    pingsDone: clamp(Math.floor(pingsRaw), 0, 3),
    verified: Boolean(saved.verified),
    mistakes: Math.max(0, Math.floor(mistakesRaw)),
  };
}

function getSummary(
  variant: string,
  templateId: string,
  hostName = 'Workstation',
  conflictIp = '192.168.1.42',
): TicketFixSummary {
  if (variant === 'power_cycle') {
    return {
      rootCause: 'Unresponsive Router / Dropped WAN Session',
      actionTaken: 'Power-Cycled Router & Locked 4 Carrier Signal LEDs',
      verification: 'All Router LEDs Sequential Boot Green (PWR/WAN/LAN/WIFI)',
    };
  }
  if (variant === 'ip_conflict') {
    return {
      rootCause: `IP Address Conflict (Duplicate Static IP ${conflictIp})`,
      actionTaken: `Switched ${hostName} to DHCP & Verified 3 Gateway Pings`,
      verification: 'Clean Lease (192.168.1.108) & Ping Test 0% Loss',
    };
  }
  const portLabel = templateId === 'net_toby_switch' ? 'Port 3 (Shared LAN)' : 'Port 3 (HR LAN)';
  return {
    rootCause: 'Unplugged / Misrouted Ethernet Patch Cable',
    actionTaken: `Patched All 4 VLAN Cables Including ${portLabel}`,
    verification: 'Switch Port 1–4 Link LEDs Solid Green',
  };
}

export const renderNetworkPuzzle: PuzzleRenderer = (ctx) => {
  if (ctx.ticket.puzzleVariant === 'lan_pipe_router') {
    return renderLanPipePuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'firewall_lock') {
    return renderFirewallLockPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'cctv_install') {
    return renderCctvInstallPuzzle(ctx);
  }
  if (ctx.ticket.puzzleVariant === 'rj45_crimp') {
    return renderRj45CrimpPuzzle(ctx);
  }
  return renderClassicNetworkPuzzle(ctx);
};

const renderClassicNetworkPuzzle: PuzzleRenderer = ({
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

  // Seeded shuffled VLAN -> Color mapping AND shuffled port VLAN assignments
  const shuffledColors = seededShuffle(CABLE_COLORS, rng);
  const vlanRules = VLAN_NAMES.map((vlan, idx) => ({
    vlan,
    colorDef: shuffledColors[idx]!,
  }));
  const portRules = seededShuffle(vlanRules, rng);
  const portDefs = PORT_GEOM.map((geom, idx) => {
    const rule = portRules[idx]!;
    return {
      ...geom,
      vlan: rule.vlan,
      color: rule.colorDef.color,
      hex: rule.colorDef.hex,
    };
  });
  const vlanMapText = vlanRules.map((r) => `${r.vlan} [${r.colorDef.short}]`).join(' | ');
  const cables = buildScrambledCables(`${ticket.id}_${day}`, portDefs);

  // Seeded 5-row IP Conflict table (no spoilers!)
  const conflictOctet = [42, 67, 88][Math.floor(rng() * 3)] ?? 42;
  const conflictIp = `192.168.1.${conflictOctet}`;
  const reqHostName = `${ticket.requesterName.replaceAll(/[^A-Za-z0-9]/g, '') || 'User'}-PC`;
  const peerNames = ['Mara-PC', 'Toby-PC', 'Priya-PC', 'Sam-PC'].filter(
    (n) => n.toLowerCase() !== reqHostName.toLowerCase(),
  );
  const ipRowDefs = seededShuffle(
    [
      { id: 'gateway', name: 'Gateway-Router', ip: '192.168.1.1', meta: 'GATEWAY · STATIC' },
      { id: 'requester', name: reqHostName, ip: conflictIp, meta: 'STATIC' },
      { id: 'printer', name: 'Office-Printer', ip: conflictIp, meta: 'STATIC RESERVED' },
      { id: 'peer1', name: peerNames[0] ?? 'Mara-PC', ip: '192.168.1.104', meta: 'DHCP' },
      { id: 'peer2', name: peerNames[1] ?? 'Sam-PC', ip: '192.168.1.112', meta: 'DHCP' },
    ],
    rng,
  ).map((row, idx) => ({ ...row, box: IP_ROW_BOXES[idx]! }));

  const summary = getSummary(variant, ticket.templateId, reqHostName, conflictIp);
  const pingConfigs = PING_CONFIGS.map((cfg) => {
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

  // Shared input
  let pointerPos: Point = { x: 320, y: 200 };
  let pointerDown = false;
  let spaceHeld = false;

  // Patch cable state
  let draggingCable: CableColor | null = null;
  let selectedCable: CableColor | null = null;

  // Power cycle state
  const sigGripH = hasToolkit ? 78 : SIG_GRIP_H;
  let draggingPlug = false;
  let dischargeLeft = 1.5;
  let bootSync = state.cycleStage === 'rebooted' ? 100 : 0;
  let signalLoss = 0;
  let syncGrace = 1.4;
  let lastLedCount = state.cycleStage === 'rebooted' ? 4 : 0;
  let gripY = 0.56;
  let gripVel = 0;
  let targetY = 0.56;
  let targetGoalY = 0.28;
  let targetMoveTimer = 1.9;
  let driftTelegraph = 0;

  // IP Conflict state
  let pingCursor = 0;
  let pingDir = 1;
  let pingGrace = 0;
  let packetZip = 0; // 0..1 animation
  const pingLogs: string[] = [];
  if (state.pingsDone >= 1) pingLogs.push('Reply from 192.168.1.1: time=4ms TTL=64');
  if (state.pingsDone >= 2) pingLogs.push('Reply from 192.168.1.1: time=5ms TTL=64');
  if (state.pingsDone >= 3) {
    pingLogs.push('Reply from 192.168.1.1: time=4ms TTL=64');
    pingLogs.push('Ping stats: Sent=3, Received=3, Lost=0 (0% loss)');
  }

  const getMatchedCount = (): number => state.matchedPorts.filter(Boolean).length;

  const isFaultFixed = (): boolean => {
    if (variant === 'power_cycle') return state.cycleStage === 'rebooted';
    if (variant === 'ip_conflict') return state.dhcpFixed && state.pingsDone >= 3;
    return getMatchedCount() >= 4;
  };

  const isSignalLockActive = (): boolean =>
    variant === 'power_cycle' && state.cycleStage === 'signal_lock';

  const isPingActive = (): boolean =>
    variant === 'ip_conflict' && state.dhcpFixed && state.pingsDone < 3;

  const isMinigameActive = (): boolean => isSignalLockActive() || isPingActive();

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  const persist = (): void => {
    saveState({
      matchedPorts: state.matchedPorts,
      cycleStage: state.cycleStage,
      selectedDevice: state.selectedDevice,
      dhcpFixed: state.dhcpFixed,
      pingsDone: state.pingsDone,
      verified: state.verified,
      mistakes: state.mistakes,
    });
  };

  const step1Label =
    variant === 'power_cycle'
      ? '1. Power-Cycle & Lock 4 LEDs'
      : variant === 'ip_conflict'
        ? '1. Resolve Duplicate IP'
        : '1. Patch All 4 VLAN Cables';
  const step2Label =
    variant === 'ip_conflict' ? '2. 3-Pulse Gateway Ping' : '2. Verify Green Link LEDs';

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-net-step="1">${step1Label}</li>
      <li class="puzzle-step" data-net-step="2">${step2Label}</li>
    </ul>
    <div class="puzzle-banner" data-net-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-net-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-net-telemetry></div>
    <div data-net-summary></div>
    <div class="puzzle-actions">
      ${
        variant !== 'ip_conflict'
          ? `<button type="button" class="puzzle-btn puzzle-btn--primary" data-net-verify disabled>Verify Green Link LEDs</button>`
          : ''
      }
      <button type="button" class="puzzle-btn puzzle-btn--success" data-net-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-net-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-net-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-net-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-net-summary]');
  const verifyBtn = container.querySelector<HTMLButtonElement>('[data-net-verify]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-net-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-net-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-net-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    throw new Error('Failed to mount Network puzzle canvas.');
  }

  const getBannerText = (): string => {
    if (hint) return hint;
    if (variant === 'patch_cable') {
      if (getMatchedCount() < 4) {
        return 'Match all 4 scrambled patch cables to the VLAN Map (drag or click plug then port).';
      }
      return state.verified
        ? 'All 4 switch ports verified green! Ready to complete repair.'
        : 'All 4 ports connected! Click Verify Green Link LEDs (or press Space).';
    }
    if (variant === 'power_cycle') {
      if (state.cycleStage === 'online_fault') {
        return 'Router hung! Drag the black DC plug right out of the jack (or press Space).';
      }
      if (state.cycleStage === 'discharging') {
        return `Draining capacitors (${dischargeLeft.toFixed(1)}s)...`;
      }
      if (state.cycleStage === 'ready_plug_in') {
        return 'Fully discharged (0V)! Drag the DC plug back in (or press Space).';
      }
      if (state.cycleStage === 'signal_lock') {
        return 'Hold Left-Click or Space to track the cyan carrier signal & lock all 4 LEDs!';
      }
      return state.verified
        ? 'Connectivity confirmed! Complete the repair.'
        : 'All 4 router LEDs locked green! Click Verify Green Link LEDs (or press Space).';
    }
    if (!state.dhcpFixed) {
      return 'IP conflict detected on 192.168.1.0/24! Spot the duplicate IP and switch the non-reserved host to DHCP.';
    }
    if (state.pingsDone < 3) {
      return 'Tap Click or Space inside the green <15ms window to send 3 clean pings!';
    }
    return 'Gateway ping passed with 0% packet loss! Ready to complete repair.';
  };

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    if (variant === 'patch_cable') {
      telemetryEl.innerHTML = `
        <span>Patched: <strong>${getMatchedCount()} / 4</strong></span>
        <span>Links: <strong>${getMatchedCount() >= 4 ? '4× 1Gbps GREEN' : 'PATCHING'}</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else if (variant === 'power_cycle') {
      const ledsLit = Math.min(4, Math.floor(bootSync / 25));
      telemetryEl.innerHTML = `
        <span>Stage: <strong>${state.cycleStage.replaceAll('_', ' ').toUpperCase()}</strong></span>
        <span>Boot Sync: <strong>${Math.round(bootSync)}% (${ledsLit}/4 LEDs)</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    } else {
      telemetryEl.innerHTML = `
        <span>${reqHostName}: <strong>${state.dhcpFixed ? '192.168.1.108 (DHCP)' : `${conflictIp} (CONFLICT)`}</strong></span>
        <span>Pings: <strong>${state.pingsDone} / 3</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
      `;
    }
  };

  const syncUiChrome = (): void => {
    const fixed = isFaultFixed();
    step1El?.classList.toggle('is-done', variant === 'ip_conflict' ? state.dhcpFixed : fixed);
    step1El?.classList.toggle('is-current', variant === 'ip_conflict' ? !state.dhcpFixed : !fixed);
    step2El?.classList.toggle('is-done', state.verified);
    step2El?.classList.toggle('is-current', (variant === 'ip_conflict' ? state.dhcpFixed : fixed) && !state.verified);

    bannerEl.textContent = getBannerText();
    bannerEl.className = `puzzle-banner${state.verified ? ' puzzle-banner--ok' : ''}`;

    const isDragNow = draggingCable !== null || draggingPlug;
    canvas.classList.toggle('is-dragging', isDragNow);
    canvas.classList.toggle('is-interactive', !isDragNow && !state.verified);

    syncTelemetry();

    if (verifyBtn) verifyBtn.disabled = !fixed || state.verified;
    completeBtn.disabled = !state.verified;

    if (state.verified && !lastSummaryShown) {
      lastSummaryShown = true;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    } else if (!state.verified && lastSummaryShown) {
      lastSummaryShown = false;
      summaryEl.innerHTML = '';
    }
  };

  const tryPatchPort = (cableColor: CableColor, portIdx: number): void => {
    const port = portDefs[portIdx];
    if (!port || state.matchedPorts[portIdx]) return;

    if (port.color === cableColor) {
      state.matchedPorts[portIdx] = true;
      selectedCable = null;
      hint = '';
      const matched = getMatchedCount();
      sfx.hit(matched - 1);
      spawnParticles(particles, port.center.x, port.center.y, 14, ['#5ce079', port.hex, '#fffdf8']);
      spawnPopup(popups, port.center.x, port.box.y - 10, 'LINK 1Gbps ✓', '#85f29f', 0.85);
      if (matched === 4) {
        sfx.lock();
        spawnPopup(popups, 320, 96, 'ALL PORTS GREEN!', '#ffe07d', 1.2);
      }
      persist();
      syncUiChrome();
    } else {
      state.mistakes += 1;
      hint = `VLAN mismatch! ${port.label} (${port.vlan}) requires the ${port.color.toUpperCase()} cable.`;
      sfx.miss();
      triggerShake(6, 0.24);
      spawnParticles(particles, port.center.x, port.center.y, 12, ['#f5be49', '#ff695e']);
      spawnPopup(popups, port.center.x, port.box.y - 10, 'VLAN MISMATCH!', '#ff9c94', 0.9);
      persist();
      syncUiChrome();
    }
  };

  const startUnplug = (): void => {
    if (state.cycleStage !== 'online_fault') return;
    state.cycleStage = 'discharging';
    dischargeLeft = 1.5;
    sfx.hit(0);
    spawnPopup(popups, 468, 126, 'DISCHARGING...', '#ffe07d', 0.9);
    persist();
    syncUiChrome();
  };

  const plugBackIn = (): void => {
    if (state.cycleStage !== 'ready_plug_in') return;
    state.cycleStage = 'signal_lock';
    bootSync = 0;
    signalLoss = 0;
    syncGrace = 1.4;
    lastLedCount = 0;
    gripY = 0.56;
    targetY = 0.56;
    gripVel = 0;
    sfx.lock();
    spawnPopup(popups, 250, 112, 'LOCK CARRIER SIGNAL!', '#85f29f', 1.0);
    persist();
    syncUiChrome();
  };

  const attemptPingPulse = (): void => {
    if (!isPingActive() || pingGrace > 0) return;
    const cfg = pingConfigs[state.pingsDone] ?? pingConfigs[0]!;
    const hit = isTimingHit(pingCursor, cfg.zoneStart, cfg.zoneWidth, PING_BAR_BOX.w);
    const cx = PING_BAR_BOX.x + pingCursor * PING_BAR_BOX.w;

    if (hit) {
      const idx = state.pingsDone;
      state.pingsDone += 1;
      packetZip = 0.01;
      hint = '';
      sfx.hit(idx);
      const ms = 3 + idx;
      pingLogs.push(`Reply from 192.168.1.1: time=${ms}ms TTL=64`);
      spawnParticles(particles, cx, PING_BAR_BOX.y + 16, 14, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, 320, 198, `REPLY ${ms}ms!`, '#85f29f', 0.85);
      if (state.pingsDone >= 3) {
        state.verified = true;
        pingLogs.push('Ping stats: Sent=3, Received=3, Lost=0 (0% loss)');
        sfx.lock();
        spawnPopup(popups, 320, 142, '0% PACKET LOSS!', '#ffe07d', 1.2);
      } else {
        pingCursor = 0;
        pingDir = 1;
        pingGrace = 0.3;
      }
      while (pingLogs.length > 4) pingLogs.shift();
      persist();
      syncUiChrome();
    } else {
      state.mistakes += 1;
      pingLogs.push('Request timed out.');
      while (pingLogs.length > 4) pingLogs.shift();
      hint = 'Request timed out! Tap Click or Space inside the green <15ms window.';
      sfx.miss();
      triggerShake(6, 0.24);
      spawnParticles(particles, cx, PING_BAR_BOX.y + 16, 12, ['#ff695e', '#f5be49']);
      spawnPopup(popups, 320, 198, 'TIMED OUT!', '#ff9c94', 0.9);
      persist();
      syncUiChrome();
    }
  };

  // --- Drawing helpers ---
  const drawPatchCableScene = (): void => {
    ctx.fillStyle = '#1d2228';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Rack rails
    ctx.fillStyle = '#14171c';
    ctx.fillRect(24, 18, 16, 304);
    ctx.fillRect(600, 18, 16, 304);

    // VLAN Map Plate
    ctx.fillStyle = '#2b323d';
    ctx.fillRect(52, 22, 536, 52);
    ctx.strokeStyle = '#485466';
    ctx.lineWidth = 2;
    ctx.strokeRect(52, 22, 536, 52);
    drawTag(ctx, 64, 38, vlanMapText, '#171c22', '#ffe3a3');

    // Switch chassis
    ctx.fillStyle = '#2d3440';
    ctx.fillRect(52, 92, 536, 98);
    ctx.strokeStyle = '#536073';
    ctx.lineWidth = 3;
    ctx.strokeRect(52, 92, 536, 98);
    drawTag(ctx, 66, 98, 'SWITCH-24G · VLAN MATRIX', '#1b2026', '#cbd6e2');

    portDefs.forEach((p, idx) => {
      const connected = Boolean(state.matchedPorts[idx]);
      ctx.fillStyle = '#171b21';
      ctx.fillRect(p.box.x, p.box.y, p.box.w, p.box.h);
      ctx.strokeStyle = connected
        ? '#5ce079'
        : selectedCable && Math.sin(elapsed * 7) > 0
          ? '#f5be49'
          : '#5d697a';
      ctx.lineWidth = connected ? 3 : 2;
      ctx.strokeRect(p.box.x, p.box.y, p.box.w, p.box.h);

      drawLed(ctx, p.box.x + p.box.w - 12, p.box.y + 12, connected ? 'green' : Math.sin(elapsed * 6 + idx) > 0 ? 'amber' : 'off', 4.5);

      ctx.fillStyle = '#d8e2ed';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(p.label, p.box.x + 8, p.box.y + 24);
      ctx.fillStyle = '#9aa8b8';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.fillText(p.vlan, p.box.x + 8, p.box.y + 42);

      if (connected) {
        ctx.fillStyle = p.hex;
        ctx.fillRect(p.box.x + 56, p.box.y + 26, 24, 18);
      }
    });

    // Bottom cable tray
    ctx.fillStyle = '#252a33';
    ctx.fillRect(52, 224, 536, 98);
    ctx.strokeStyle = '#3f4959';
    ctx.lineWidth = 2;
    ctx.strokeRect(52, 224, 536, 98);

    // Draw cables & plugs
    for (const def of cables) {
      const matchedIdx = portDefs.findIndex((p, i) => state.matchedPorts[i] && p.color === def.color);
      const isSnapped = matchedIdx >= 0;
      const isDragging = draggingCable === def.color;
      const isSelected = selectedCable === def.color;
      const head = isSnapped
        ? portDefs[matchedIdx]!.center
        : isDragging
          ? pointerPos
          : def.rest;

      drawSaggingCable(ctx, def.origin, head, def.hex, '#14171c', isSnapped ? 18 : 26);

      ctx.fillStyle = '#20242a';
      ctx.fillRect(head.x - 16, head.y - 12, 32, 24);
      ctx.strokeStyle = isSelected ? '#ffe07d' : isSnapped ? '#5ce079' : '#14171c';
      ctx.lineWidth = 2;
      ctx.strokeRect(head.x - 16, head.y - 12, 32, 24);
      ctx.fillStyle = def.hex;
      ctx.fillRect(head.x - 12, head.y - 8, 24, 16);
      ctx.fillStyle = '#f5d27a';
      ctx.fillRect(head.x - 8, head.y - 14, 16, 4);

      if (!isSnapped && !isDragging) {
        ctx.fillStyle = '#f2f5f7';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(def.label, head.x, head.y + 30);
        ctx.textAlign = 'left';
      }
    }
  };

  const drawPowerCycleScene = (): void => {
    ctx.fillStyle = '#1d2228';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Router chassis
    const routerW = state.cycleStage === 'signal_lock' ? 390 : 370;
    ctx.fillStyle = '#2e3642';
    ctx.fillRect(52, 94, routerW, 134);
    ctx.strokeStyle = '#536175';
    ctx.lineWidth = 3;
    ctx.strokeRect(52, 94, routerW, 134);
    // Antennas
    ctx.fillStyle = '#232830';
    ctx.fillRect(98, 36, 14, 58);
    ctx.fillRect(348, 36, 14, 58);
    drawTag(ctx, 74, 108, 'OFFICE ROUTER AX-3000', '#1b2026', '#d8e6f2');

    // 4 LEDs
    const litCount = state.cycleStage === 'rebooted' ? 4 : state.cycleStage === 'signal_lock' ? Math.floor(bootSync / 25) : 0;
    const ledNames = ['PWR', 'WAN', 'LAN', 'WIFI'] as const;
    ledNames.forEach((lbl, idx) => {
      const lx = 104 + idx * 72;
      let color: 'green' | 'amber' | 'red' | 'off' = 'off';
      if (state.cycleStage === 'online_fault') {
        color = idx === 1 ? 'red' : idx === 3 && Math.sin(elapsed * 8) > 0 ? 'red' : idx === 0 || idx === 2 ? 'green' : 'off';
      } else if (state.cycleStage === 'signal_lock' || state.cycleStage === 'rebooted') {
        color = idx < litCount ? 'green' : idx === litCount ? 'amber' : 'off';
      }
      drawLed(ctx, lx, 168, color, 8);
      ctx.fillStyle = '#dce6ef';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, lx, 200);
    });
    ctx.textAlign = 'left';

    // Stage 1: DC plug drag OR fast discharge
    if (state.cycleStage !== 'signal_lock') {
      ctx.fillStyle = '#14171c';
      ctx.fillRect(DC_JACK_POS.x - 10, DC_JACK_POS.y - 16, 20, 32);
      ctx.strokeStyle = state.cycleStage === 'ready_plug_in' && Math.sin(elapsed * 6) > 0 ? '#5ce079' : '#586475';
      ctx.lineWidth = 3;
      ctx.strokeRect(DC_JACK_POS.x - 10, DC_JACK_POS.y - 16, 20, 32);

      const head = draggingPlug
        ? pointerPos
        : state.cycleStage === 'discharging' || state.cycleStage === 'ready_plug_in'
          ? DC_PLUG_OUT
          : DC_JACK_POS;
      drawSaggingCable(ctx, DC_WALL_ORIGIN, head, '#3a3f47', '#111317', 40);

      ctx.fillStyle = '#20242a';
      ctx.fillRect(head.x - 6, head.y - 14, 34, 28);
      ctx.strokeStyle =
        (state.cycleStage === 'online_fault' || state.cycleStage === 'ready_plug_in') && Math.sin(elapsed * 6) > 0
          ? '#f5be49'
          : '#6c7685';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(head.x - 6, head.y - 14, 34, 28);
      ctx.fillStyle = '#c9ced6';
      ctx.fillRect(head.x - 18, head.y - 5, 12, 10);

      if (state.cycleStage === 'online_fault') {
        drawTag(ctx, 444, 114, 'DRAG RIGHT (OR SPACE) →', '#3d2814', '#ffe29e');
      } else if (state.cycleStage === 'ready_plug_in') {
        drawTag(ctx, 444, 114, '← DRAG LEFT (OR SPACE)', '#183622', '#9df2b8');
      }

      // Voltage meter
      ctx.fillStyle = '#262d36';
      ctx.fillRect(52, 260, 440, 34);
      ctx.strokeStyle = '#485466';
      ctx.lineWidth = 2;
      ctx.strokeRect(52, 260, 440, 34);
      const pct = state.cycleStage === 'discharging' ? clamp(dischargeLeft / 1.5, 0, 1) : state.cycleStage === 'online_fault' ? 1 : 0;
      if (pct > 0) {
        ctx.fillStyle = state.cycleStage === 'discharging' ? '#f5be49' : '#e05a4f';
        ctx.fillRect(58, 266, Math.round(428 * pct), 22);
      }
      ctx.fillStyle = '#fff9ed';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(
        state.cycleStage === 'discharging'
          ? `DISCHARGING... ${(pct * 12).toFixed(1)}V`
          : state.cycleStage === 'ready_plug_in'
            ? 'DISCHARGED (0.0V) — RECONNECT POWER'
            : state.cycleStage === 'rebooted'
              ? 'REBOOT COMPLETE — ALL 4 LEDS GREEN'
              : 'SESSION HUNG — UNPLUG DC POWER',
        68,
        281,
      );
      return;
    }

    // Stage 2: Stardew Vertical Signal-Lock Bar
    drawTag(ctx, 84, 256, `BOOT SYNC: ${Math.round(bootSync)}% · HOLD TO LOCK CARRIER`, '#182b30', '#9df2ff');

    ctx.fillStyle = '#212b33';
    ctx.fillRect(458, 22, 162, 296);
    ctx.strokeStyle = '#4e7180';
    ctx.lineWidth = 3;
    ctx.strokeRect(458, 22, 162, 296);

    ctx.fillStyle = '#b8f0ff';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SYNC', SYNC_GAUGE_X + GAUGE_W / 2, 42);
    ctx.fillText('CARR', SIG_BAR_X + SIG_BAR_W / 2, 42);
    ctx.fillText('LOSS', LOSS_GAUGE_X + GAUGE_W / 2, 42);
    ctx.textAlign = 'left';

    // Sync gauge
    ctx.fillStyle = '#141a1e';
    ctx.fillRect(SYNC_GAUGE_X, SIG_BAR_Y, GAUGE_W, SIG_BAR_H);
    const sH = Math.round((bootSync / 100) * (SIG_BAR_H - 4));
    ctx.fillStyle = '#5ce079';
    ctx.fillRect(SYNC_GAUGE_X + 2, SIG_BAR_Y + SIG_BAR_H - 2 - sH, GAUGE_W - 4, sH);
    ctx.strokeStyle = '#496370';
    ctx.lineWidth = 2;
    ctx.strokeRect(SYNC_GAUGE_X, SIG_BAR_Y, GAUGE_W, SIG_BAR_H);

    // Loss gauge
    ctx.fillStyle = '#141a1e';
    ctx.fillRect(LOSS_GAUGE_X, SIG_BAR_Y, GAUGE_W, SIG_BAR_H);
    const lH = Math.round((signalLoss / 100) * (SIG_BAR_H - 4));
    ctx.fillStyle = signalLoss > 68 ? '#e8584d' : '#f5be49';
    ctx.fillRect(LOSS_GAUGE_X + 2, SIG_BAR_Y + SIG_BAR_H - 2 - lH, GAUGE_W - 4, lH);
    ctx.strokeStyle = '#496370';
    ctx.lineWidth = 2;
    ctx.strokeRect(LOSS_GAUGE_X, SIG_BAR_Y, GAUGE_W, SIG_BAR_H);

    // Track
    ctx.fillStyle = '#12181d';
    ctx.fillRect(SIG_BAR_X, SIG_BAR_Y, SIG_BAR_W, SIG_BAR_H);
    ctx.strokeStyle = '#5c7e8f';
    ctx.lineWidth = 3;
    ctx.strokeRect(SIG_BAR_X, SIG_BAR_Y, SIG_BAR_W, SIG_BAR_H);

    const minY = sigGripH / 2 / SIG_BAR_H;
    const onTarget = targetY >= gripY - minY && targetY <= gripY + minY;

    const gripPxY = SIG_BAR_Y + gripY * SIG_BAR_H - sigGripH / 2;
    ctx.fillStyle = onTarget ? '#48b865' : syncGrace > 0 ? '#688ea8' : '#3a86b8';
    ctx.fillRect(SIG_BAR_X + 4, gripPxY, SIG_BAR_W - 8, sigGripH);
    ctx.strokeStyle = '#0f1714';
    ctx.lineWidth = 2;
    ctx.strokeRect(SIG_BAR_X + 4, gripPxY, SIG_BAR_W - 8, sigGripH);

    const tx = SIG_BAR_X + SIG_BAR_W / 2;
    const ty = SIG_BAR_Y + targetY * SIG_BAR_H;
    if (driftTelegraph > 0) {
      ctx.strokeStyle = '#79e8ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(tx, ty, 17 + Math.sin(elapsed * 26) * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#9df2ff';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('DRIFT!', tx, ty - 22);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = '#52d6f5';
    ctx.beginPath();
    ctx.arc(tx, ty, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#102930';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#dff5fa';
    ctx.font = 'bold 9.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HOLD CLICK / SPACE', 539, 304);
    ctx.textAlign = 'left';
  };

  const drawIpConflictScene = (): void => {
    ctx.fillStyle = '#1d2228';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#2b323d';
    ctx.fillRect(28, 22, 584, 296);
    ctx.strokeStyle = '#4f5d70';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 22, 584, 296);

    drawTag(
      ctx,
      48,
      36,
      state.dhcpFixed ? 'ROUTER ADMIN — NO CONFLICTS' : 'ROUTER ADMIN — DUPLICATE IP ALERT',
      state.dhcpFixed ? '#143322' : '#401e1c',
      state.dhcpFixed ? '#85f29f' : '#ffaaa3',
    );

    if (!state.dhcpFixed) {
      // Neutral slate styling on ALL 5 rows so player must actually read the IPs!
      for (const row of ipRowDefs) {
        const isSelected = state.selectedDevice === row.id;
        ctx.fillStyle = isSelected ? '#2e4a63' : '#222b33';
        ctx.fillRect(row.box.x, row.box.y, row.box.w, row.box.h);
        ctx.strokeStyle = isSelected ? '#ffe07d' : '#4d5d6e';
        ctx.lineWidth = isSelected ? 3 : 2;
        ctx.strokeRect(row.box.x, row.box.y, row.box.w, row.box.h);

        drawLed(ctx, row.box.x + 18, row.box.y + 17, isSelected ? 'amber' : 'off', 4);
        ctx.fillStyle = '#f2f5f7';
        ctx.font = 'bold 11.5px Consolas, monospace';
        ctx.fillText(`${row.name} · ${row.ip}`, row.box.x + 34, row.box.y + 21);
        ctx.fillStyle = '#c2d0db';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(row.meta, row.box.x + row.box.w - 14, row.box.y + 21);
        ctx.textAlign = 'left';
      }

      const canSwitch = state.selectedDevice !== null;
      ctx.fillStyle = canSwitch ? '#3f968c' : '#3d454f';
      ctx.fillRect(SWITCH_DHCP_BTN.x, SWITCH_DHCP_BTN.y, SWITCH_DHCP_BTN.w, SWITCH_DHCP_BTN.h);
      ctx.strokeStyle = canSwitch ? '#9df2e8' : '#232830';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(SWITCH_DHCP_BTN.x, SWITCH_DHCP_BTN.y, SWITCH_DHCP_BTN.w, SWITCH_DHCP_BTN.h);
      ctx.fillStyle = canSwitch ? '#ffffff' : '#9aa4b0';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SWITCH TO DHCP', SWITCH_DHCP_BTN.x + SWITCH_DHCP_BTN.w / 2, SWITCH_DHCP_BTN.y + 22);
      ctx.textAlign = 'left';
      return;
    }

    // Stage 2: 3-Pulse Gateway Ping Timing Bar
    // Animated network link diagram
    ctx.fillStyle = '#1b2229';
    ctx.fillRect(48, 76, 544, 96);
    ctx.strokeStyle = '#435466';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 76, 544, 96);

    ctx.strokeStyle = '#5ce079';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(156, 124);
    ctx.lineTo(484, 124);
    ctx.stroke();

    if (packetZip > 0) {
      const px = 156 + packetZip * 328;
      ctx.fillStyle = '#ffe07d';
      ctx.beginPath();
      ctx.arc(px, 124, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    drawTag(ctx, 72, 112, `${reqHostName.toUpperCase()} (.108)`, '#143322', '#9df2b8');
    drawTag(ctx, 456, 112, 'GATEWAY (.1)', '#162d3d', '#9de2ff');

    if (state.pingsDone < 3) {
      const cfg = pingConfigs[state.pingsDone] ?? pingConfigs[0]!;
      ctx.fillStyle = '#14171c';
      ctx.fillRect(PING_BAR_BOX.x, PING_BAR_BOX.y, PING_BAR_BOX.w, PING_BAR_BOX.h);
      const zx = PING_BAR_BOX.x + Math.round(cfg.zoneStart * PING_BAR_BOX.w);
      const zw = Math.round(cfg.zoneWidth * PING_BAR_BOX.w);
      ctx.fillStyle = '#2e7a43';
      ctx.fillRect(zx, PING_BAR_BOX.y + 3, zw, PING_BAR_BOX.h - 6);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(zx + 4, PING_BAR_BOX.y + 6, Math.max(4, zw - 8), PING_BAR_BOX.h - 12);
      ctx.strokeStyle = '#8b96a3';
      ctx.lineWidth = 3;
      ctx.strokeRect(PING_BAR_BOX.x, PING_BAR_BOX.y, PING_BAR_BOX.w, PING_BAR_BOX.h);

      const cx = PING_BAR_BOX.x + pingCursor * PING_BAR_BOX.w;
      ctx.fillStyle = '#ffe88a';
      ctx.fillRect(cx - 5, PING_BAR_BOX.y - 6, 10, PING_BAR_BOX.h + 12);
      ctx.strokeStyle = '#291d05';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 5, PING_BAR_BOX.y - 6, 10, PING_BAR_BOX.h + 12);
      drawTag(ctx, 200, 182, `PING ${state.pingsDone + 1}/3 — HIT <15ms GREEN ZONE`, '#1b2630', '#ffe29e');
    }

    // Compact ping log
    ctx.fillStyle = '#11161b';
    ctx.fillRect(48, 258, 544, 52);
    ctx.strokeStyle = '#384654';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 258, 544, 52);
    ctx.font = 'bold 10.5px Consolas, monospace';
    pingLogs.slice(-2).forEach((line, idx) => {
      ctx.fillStyle = line.includes('timed out') ? '#ff9c94' : '#85f29f';
      ctx.fillText(line, 62, 280 + idx * 18);
    });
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

    if (variant === 'power_cycle') {
      if (state.cycleStage === 'discharging') {
        dischargeLeft = Math.max(0, dischargeLeft - dt);
        if (dischargeLeft <= 0) {
          state.cycleStage = 'ready_plug_in';
          sfx.lock();
          persist();
          syncUiChrome();
        }
      } else if (state.cycleStage === 'signal_lock') {
        const lift = pointerDown || spaceHeld;
        gripVel += (lift ? -2.45 : 1.95) * dt;
        gripVel = clamp(gripVel, -1.65, 1.65);
        gripY += gripVel * dt;

        const minY = sigGripH / 2 / SIG_BAR_H;
        const maxY = 1 - minY;
        if (gripY < minY) {
          gripY = minY;
          gripVel = Math.abs(gripVel) * 0.25;
        } else if (gripY > maxY) {
          gripY = maxY;
          gripVel = -Math.abs(gripVel) * 0.35;
        }

        targetMoveTimer -= dt;
        if (driftTelegraph > 0) {
          driftTelegraph = Math.max(0, driftTelegraph - dt);
          if (driftTelegraph === 0) {
            targetGoalY = 0.14 + Math.random() * 0.72;
            targetMoveTimer = 1.8 + Math.random() * 1.3;
          }
        } else if (targetMoveTimer <= 0) {
          driftTelegraph = 0.35;
        }

        const diff = targetGoalY - targetY;
        targetY += Math.sign(diff) * Math.min(Math.abs(diff), (driftTelegraph > 0 ? 0.12 : 1.45) * dt);
        if (Math.abs(diff) < 0.02 && driftTelegraph === 0) {
          targetGoalY = clamp(targetY + (Math.random() - 0.5) * 0.48, 0.12, 0.88);
        }

        if (syncGrace > 0) syncGrace = Math.max(0, syncGrace - dt);

        const onTarget = targetY >= gripY - minY && targetY <= gripY + minY;
        if (onTarget) {
          bootSync = Math.min(100, bootSync + 24 * dt);
          signalLoss = Math.max(0, signalLoss - 32 * dt);
        } else if (syncGrace <= 0) {
          signalLoss = Math.min(100, signalLoss + 28 * dt);
          bootSync = Math.max(0, bootSync - 3 * dt);
        }

        const ledNow = Math.min(4, Math.floor(bootSync / 25));
        if (ledNow > lastLedCount) {
          lastLedCount = ledNow;
          sfx.hit(ledNow - 1);
          spawnParticles(particles, 104 + (ledNow - 1) * 72, 168, 12, ['#5ce079', '#ffe07d']);
        } else if (ledNow < lastLedCount) {
          lastLedCount = ledNow;
        }

        if (signalLoss >= 100) {
          state.mistakes += 1;
          bootSync = Math.max(0, bootSync - 25);
          signalLoss = 0;
          syncGrace = 0.7;
          hint = 'Carrier sync dropped! Ease back onto the cyan marker.';
          sfx.tear();
          triggerShake(8, 0.3);
          spawnPopup(popups, 250, 124, 'SYNC DROPPED! -25%', '#ff9c94', 1.1);
          persist();
          syncUiChrome();
        } else if (bootSync >= 100) {
          bootSync = 100;
          signalLoss = 0;
          state.cycleStage = 'rebooted';
          pointerDown = false;
          spaceHeld = false;
          hint = '';
          sfx.lock();
          spawnParticles(particles, 240, 168, 22, ['#5ce079', '#79e8ff', '#ffe07d']);
          spawnPopup(popups, 240, 122, 'ALL 4 LEDS LOCKED!', '#85f29f', 1.2);
          persist();
          syncUiChrome();
        }
      }
    }

    if (isPingActive() && pingGrace > 0) {
      pingGrace = Math.max(0, pingGrace - dt);
    }
    if (variant === 'ip_conflict') {
      if (packetZip > 0) {
        packetZip += dt * 2.2;
        if (packetZip >= 1) packetZip = 0;
      }
      if (isPingActive()) {
        const cfg = pingConfigs[state.pingsDone] ?? pingConfigs[0]!;
        pingCursor += pingDir * cfg.speed * dt;
        if (pingCursor >= 1) {
          pingCursor = 1;
          pingDir = -1;
        } else if (pingCursor <= 0) {
          pingCursor = 0;
          pingDir = 1;
        }
      }
    }

    if (isSignalLockActive() && performance.now() - lastTelemetrySync >= 120) {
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
    if (variant === 'power_cycle') {
      drawPowerCycleScene();
    } else if (variant === 'ip_conflict') {
      drawIpConflictScene();
    } else {
      drawPatchCableScene();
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
    hint = '';

    if (variant === 'patch_cable' && getMatchedCount() < 4) {
      // Check cables in tray first
      for (const def of cables) {
        const matched = portDefs.some((p, i) => state.matchedPorts[i] && p.color === def.color);
        if (matched) continue;
        if (distance(pt, def.rest) <= 32) {
          draggingCable = def.color;
          selectedCable = def.color;
          canvas.setPointerCapture(event.pointerId);
          syncUiChrome();
          return;
        }
      }
      // If a cable is selected, allow click-on-port
      if (selectedCable) {
        for (let i = 0; i < portDefs.length; i += 1) {
          if (pointInBox(pt, portDefs[i]!.box)) {
            tryPatchPort(selectedCable, i);
            return;
          }
        }
      }
      return;
    }

    if (variant === 'power_cycle') {
      if (state.cycleStage === 'signal_lock') {
        pointerDown = true;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      const plugPosNow = state.cycleStage === 'ready_plug_in' ? DC_PLUG_OUT : DC_JACK_POS;
      if (
        (state.cycleStage === 'online_fault' || state.cycleStage === 'ready_plug_in') &&
        distance(pt, plugPosNow) <= 38
      ) {
        draggingPlug = true;
        canvas.setPointerCapture(event.pointerId);
        syncUiChrome();
      }
      return;
    }

    if (variant === 'ip_conflict') {
      if (!state.dhcpFixed) {
        for (const row of ipRowDefs) {
          if (pointInBox(pt, row.box)) {
            state.selectedDevice = row.id;
            sfx.hit(0);
            persist();
            syncUiChrome();
            return;
          }
        }
        if (pointInBox(pt, SWITCH_DHCP_BTN)) {
          if (state.selectedDevice === 'requester') {
            state.dhcpFixed = true;
            pingCursor = 0;
            pingDir = 1;
            pingGrace = 0.3;
            sfx.lock();
            spawnPopup(popups, 320, 148, 'LEASE 192.168.1.108!', '#85f29f', 1.1);
            persist();
            syncUiChrome();
          } else if (state.selectedDevice === 'printer') {
            state.mistakes += 1;
            hint = `Best practice: keep Office-Printer static reserved (${conflictIp}) and switch ${reqHostName} to DHCP!`;
            sfx.miss();
            triggerShake(6, 0.24);
            spawnPopup(popups, 320, 184, 'KEEP PRINTER STATIC!', '#ff9c94', 0.95);
            persist();
            syncUiChrome();
          } else if (state.selectedDevice !== null) {
            state.mistakes += 1;
            hint = 'That host has no IP conflict! Compare the IP addresses carefully.';
            sfx.miss();
            triggerShake(6, 0.24);
            spawnPopup(popups, 320, 184, 'NO CONFLICT HERE!', '#ff9c94', 0.95);
            persist();
            syncUiChrome();
          }
        }
        return;
      }
      if (isPingActive()) {
        const barHit: Box = {
          x: PING_BAR_BOX.x - 16,
          y: PING_BAR_BOX.y - 14,
          w: PING_BAR_BOX.w + 32,
          h: PING_BAR_BOX.h + 28,
        };
        if (pointInBox(pt, barHit)) {
          attemptPingPulse();
        }
      }
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    pointerPos = getCanvasPoint(canvas, event);
  };

  const onPointerUp = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    pointerPos = pt;
    pointerDown = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }

    if (draggingCable) {
      const color = draggingCable;
      draggingCable = null;
      for (let i = 0; i < portDefs.length; i += 1) {
        const b = portDefs[i]!.box;
        const dropHit: Box = { x: b.x - 6, y: b.y - 6, w: b.w + 12, h: b.h + 12 };
        if (pointInBox(pt, dropHit)) {
          tryPatchPort(color, i);
          syncUiChrome();
          return;
        }
      }
      syncUiChrome();
      return;
    }

    if (draggingPlug) {
      draggingPlug = false;
      if (state.cycleStage === 'online_fault' && pt.x >= DC_JACK_POS.x + 52) {
        startUnplug();
      } else if (state.cycleStage === 'ready_plug_in' && distance(pt, DC_JACK_POS) <= 48) {
        plugBackIn();
      } else {
        syncUiChrome();
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (
      (isMinigameActive() &&
        (event.code === 'Space' || event.code === 'ArrowLeft' || event.code === 'ArrowRight')) ||
      (event.code === 'Space' && !state.verified)
    ) {
      event.preventDefault();
    }

    if (event.code !== 'Space') return;

    if (isSignalLockActive()) {
      spaceHeld = true;
      return;
    }
    if (event.repeat) return;

    if (variant === 'power_cycle') {
      if (state.cycleStage === 'online_fault') {
        startUnplug();
        return;
      }
      if (state.cycleStage === 'ready_plug_in') {
        plugBackIn();
        spaceHeld = true;
        return;
      }
    }

    if (isPingActive()) {
      attemptPingPulse();
      return;
    }

    if (variant !== 'ip_conflict' && isFaultFixed() && !state.verified) {
      state.verified = true;
      sfx.lock();
      persist();
      syncUiChrome();
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      spaceHeld = false;
    }
  };

  const onVerifyClick = (): void => {
    if (isFaultFixed() && !state.verified) {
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
  verifyBtn?.addEventListener('click', onVerifyClick);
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
    verifyBtn?.removeEventListener('click', onVerifyClick);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
