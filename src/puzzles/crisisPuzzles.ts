import type { RepairGrade } from '../types/ticket';
import {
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
  type Point,
} from './puzzleCanvas';
import type { PuzzleSfx } from './puzzleHost';

export interface CrisisPuzzleContext {
  crisisId: string;
  day: number;
  hasToolkit: boolean;
  container: HTMLElement;
  savedState: Record<string, unknown>;
  saveState: (next: Record<string, unknown>) => void;
  onSolved: (result: { grade: RepairGrade; mistakes: number }) => void;
  sfx: PuzzleSfx;
}

export type CrisisPuzzleRenderer = (ctx: CrisisPuzzleContext) => () => void;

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

// =====================================================================
// BOSS #1: CYBER BREACH / RANSOMWARE ATTACK (4 Phases vs Encryption %)
// =====================================================================

interface GraphEdge {
  a: string;
  b: string;
  cut: boolean;
}

const NODE_POS: Readonly<Record<string, Point>> = {
  INTRUDER: { x: 88, y: 170 },
  DMZ: { x: 222, y: 102 },
  OFFICE_LAN: { x: 222, y: 238 },
  GATEWAY: { x: 374, y: 102 },
  CLEAN_DESKS: { x: 526, y: 102 },
  PAYROLL_CORE: { x: 468, y: 238 },
};

const NODE_LABELS: Readonly<Record<string, string>> = {
  INTRUDER: 'INTRUDER',
  DMZ: 'DMZ NODE',
  OFFICE_LAN: 'OFF-LAN',
  GATEWAY: 'GATEWAY',
  CLEAN_DESKS: 'DESKS',
  PAYROLL_CORE: 'PAYROLL',
};

function canReach(
  edges: readonly GraphEdge[],
  start: string,
  goal: string,
): boolean {
  const visited = new Set<string>([start]);
  const queue: string[] = [start];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === goal) return true;
    for (const e of edges) {
      if (e.cut) continue;
      let next: string | null = null;
      if (e.a === cur) next = e.b;
      else if (e.b === cur) next = e.a;
      if (next && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

function pointToSegmentDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.001) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const IP_POOL = ['185.44.91.17', '103.88.14.9', '91.214.124.5', '192.168.1.14', '10.0.4.22', '172.16.0.8'] as const;
const PORT_POOL = ['4444', '8443', '6667', '443', '80', '22'] as const;

export const renderCyberBreachBoss: CrisisPuzzleRenderer = ({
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
  const rng = seededRng(`${crisisId}_${day}_breach`);

  let phase = clamp(typeof savedState.phase === 'number' ? Math.floor(savedState.phase) : 0, 0, 3);
  let mistakes = Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0);
  let encryption = 0;

  // Phase 0: Forensic Packet Trace
  const attackerIp = ['185.44.91.17', '103.88.14.9', '91.214.124.5'][Math.floor(rng() * 3)]!;
  const attackerPort = ['4444', '8443', '6667'][Math.floor(rng() * 3)]!;
  const logLines = seededShuffle(
    [
      `09:41:02 | ${attackerIp} | :${attackerPort} | BURST CRYPT_HDR`,
      `09:41:03 | ${attackerIp} | :${attackerPort} | BURST EXFIL_KEY`,
      `09:41:04 | 192.168.1.14 | :443  | TLS HANDSHAKE`,
      `09:41:05 | 10.0.4.22    | :80   | GET /intranet`,
      `09:41:06 | 172.16.0.8   | :22   | SSH ADMIN OK`,
      `09:41:07 | 192.168.1.14 | :443  | SYNC TOKEN OK`,
    ],
    rng,
  );
  const ipChoices = seededShuffle(
    [attackerIp, ...seededShuffle(IP_POOL.filter((ip) => ip !== attackerIp), rng).slice(0, 3)],
    rng,
  );
  const portChoices = seededShuffle(
    [attackerPort, ...seededShuffle(PORT_POOL.filter((p) => p !== attackerPort), rng).slice(0, 3)],
    rng,
  );
  let selectedIp: string | null = null;
  let selectedPort: string | null = null;

  // Phase 1: Network Bridge Quarantine
  const graphLayouts: readonly [string, string][][] = [
    [
      ['INTRUDER', 'DMZ'],
      ['INTRUDER', 'OFFICE_LAN'],
      ['DMZ', 'GATEWAY'],
      ['OFFICE_LAN', 'PAYROLL_CORE'],
      ['GATEWAY', 'CLEAN_DESKS'],
      ['GATEWAY', 'PAYROLL_CORE'],
      ['OFFICE_LAN', 'CLEAN_DESKS'],
    ],
    [
      ['INTRUDER', 'DMZ'],
      ['INTRUDER', 'OFFICE_LAN'],
      ['DMZ', 'GATEWAY'],
      ['OFFICE_LAN', 'PAYROLL_CORE'],
      ['GATEWAY', 'CLEAN_DESKS'],
      ['GATEWAY', 'PAYROLL_CORE'],
      ['CLEAN_DESKS', 'PAYROLL_CORE'],
    ],
    [
      ['INTRUDER', 'DMZ'],
      ['INTRUDER', 'OFFICE_LAN'],
      ['DMZ', 'OFFICE_LAN'],
      ['DMZ', 'GATEWAY'],
      ['OFFICE_LAN', 'PAYROLL_CORE'],
      ['GATEWAY', 'CLEAN_DESKS'],
      ['CLEAN_DESKS', 'PAYROLL_CORE'],
    ],
  ];
  const baseEdges = graphLayouts[Math.floor(rng() * graphLayouts.length)] ?? graphLayouts[0]!;
  let edges: GraphEdge[] = baseEdges.map(([a, b]) => ({ a, b, cut: false }));

  // Phase 2: 4-Byte Decryption Key
  const secretKey: [number, number, number, number] = [
    1 + Math.floor(rng() * 4), // B1: 1..4
    2 + Math.floor(rng() * 5), // B2: 2..6
    1 + Math.floor(rng() * 6), // B3: 1..6
    1 + Math.floor(rng() * 7), // B4: 1..7
  ];
  const clue1 = `B1 × 2 = ${secretKey[0] * 2}`;
  const clue2 = `B1 + B2 = ${secretKey[0] + secretKey[1]}`;
  const clue3 = `B2 + B3 = ${secretKey[1] + secretKey[2]}`;
  const clue4 = `B3 + B4 = ${secretKey[2] + secretKey[3]}`;
  const enteredKey: [number, number, number, number] = [0, 0, 0, 0];
  let activeDigit = 0;

  // Phase 3: Perimeter Firewall Lockout (3 fast kill-switches)
  const lockConfigs = [
    { label: 'KILL-SWITCH 1', speed: 1.2 * diff.speedMult, zoneWidth: clamp(0.2 * diff.zoneMult, 0.15, 0.25) },
    { label: 'KILL-SWITCH 2', speed: 1.32 * diff.speedMult, zoneWidth: clamp(0.18 * diff.zoneMult, 0.14, 0.22) },
    { label: 'KILL-SWITCH 3', speed: 1.42 * diff.speedMult, zoneWidth: clamp(0.16 * diff.zoneMult, 0.13, 0.19) },
  ].map((c) => ({
    ...c,
    zoneStart: clamp(0.1 + rng() * (0.8 - c.zoneWidth), 0.1, 0.9 - c.zoneWidth),
  }));
  let locksDone = 0;
  let cursor = 0;
  let cursorDir = 1;

  let hint = '';
  let shakeTime = 0;
  let shakeIntensity = 0;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let lastSync = 0;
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
    encryption = 0;
    if (phase === 0) {
      selectedIp = null;
      selectedPort = null;
    } else if (phase === 1) {
      edges = baseEdges.map(([a, b]) => ({ a, b, cut: false }));
    } else if (phase === 2) {
      enteredKey.fill(0);
      activeDigit = 0;
    } else {
      locksDone = 0;
      cursor = 0;
      cursorDir = 1;
    }
    hint = reason;
    sfx.tear();
    triggerShake(9, 0.34);
    spawnPopup(popups, 320, 150, 'PHASE RESET! CHECKPOINT HELD', '#ff9c94', 1.2);
    persist();
    syncUi();
  };

  const advancePhase = (msg: string): void => {
    hint = '';
    encryption = 0;
    sfx.lock();
    spawnParticles(particles, 320, 150, 22, ['#5ce079', '#ffe07d', '#79f2e8']);
    spawnPopup(popups, 320, 128, msg, '#85f29f', 1.15);
    if (phase >= 3) {
      persist();
      const { grade } = getRepairGrade(mistakes);
      onSolved({ grade, mistakes });
      return;
    }
    phase += 1;
    persist();
    syncUi();
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-cb-step="0">1. Log Trace</li>
      <li class="puzzle-step" data-cb-step="1">2. Quarantine</li>
      <li class="puzzle-step" data-cb-step="2">3. Cipher Key</li>
      <li class="puzzle-step" data-cb-step="3">4. Firewall Lock</li>
    </ul>
    <div class="puzzle-banner" data-cb-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-cb-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-cb-telemetry></div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-cb-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-cb-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-cb-telemetry]');
  const stepEls = [0, 1, 2, 3].map((i) => container.querySelector<HTMLElement>(`[data-cb-step="${i}"]`));

  if (!canvas || !ctx || !bannerEl || !telemetryEl) {
    throw new Error('Failed to mount Cyber Breach boss puzzle.');
  }

  const syncUi = (): void => {
    stepEls.forEach((el, idx) => {
      el?.classList.toggle('is-done', idx < phase);
      el?.classList.toggle('is-current', idx === phase);
    });
    const phasePrompt =
      phase === 0
        ? 'Spot the repeating BURST attacker IP & port in the access logs, then click LOCK TRACE!'
        : phase === 1
          ? 'Cut bridges to isolate INTRUDER from PAYROLL & DESKS — keep GATEWAY connected to both!'
          : phase === 2
            ? 'Solve the 4 cipher clues to enter the 4-digit decryption key, then click INJECT KEY!'
            : `Tap Click or Space inside the green zone for ${lockConfigs[locksDone]?.label ?? 'KILL-SWITCH'}!`;
    bannerEl.textContent = hint || phasePrompt;
    bannerEl.className = 'puzzle-banner puzzle-banner--danger';
    const { grade } = getRepairGrade(mistakes);
    telemetryEl.innerHTML = `
      <span>Encryption: <strong>${Math.round(encryption)}%</strong></span>
      <span>Phase Checkpoint: <strong>${phase + 1} / 4</strong></span>
      <span>Mistakes: <strong>${mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  // Hitboxes
  const IP_BTN_BOX = (i: number): Box => ({ x: 36 + i * 144, y: 196, w: 136, h: 30 });
  const PORT_BTN_BOX = (i: number): Box => ({ x: 36 + i * 144, y: 244, w: 136, h: 30 });
  const LOCK_TRACE_BTN: Box = { x: 220, y: 288, w: 200, h: 34 };
  const COMMIT_QUAR_BTN: Box = { x: 200, y: 286, w: 240, h: 36 };
  const DIGIT_UP_BOX = (i: number): Box => ({ x: 314 + i * 70, y: 96, w: 54, h: 26 });
  const DIGIT_VAL_BOX = (i: number): Box => ({ x: 314 + i * 70, y: 128, w: 54, h: 50 });
  const DIGIT_DN_BOX = (i: number): Box => ({ x: 314 + i * 70, y: 184, w: 54, h: 26 });
  const INJECT_KEY_BTN: Box = { x: 334, y: 236, w: 226, h: 40 };
  const FW_BAR: Box = { x: 96, y: 210, w: 448, h: 38 };

  const drawEncryptionBar = (): void => {
    ctx.fillStyle = '#241114';
    ctx.fillRect(24, 14, 592, 20);
    ctx.fillStyle = encryption > 75 ? '#ff3f34' : encryption > 45 ? '#f59f3d' : '#df5a4f';
    ctx.fillRect(26, 16, Math.round(588 * clamp(encryption / 100, 0, 1)), 16);
    ctx.strokeStyle = '#ff9c94';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 14, 592, 20);
    ctx.fillStyle = '#fff9ed';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`RANSOMWARE ENCRYPTION: ${Math.round(encryption)}%`, 320, 28);
    ctx.textAlign = 'left';
  };

  const drawPhase0 = (): void => {
    ctx.fillStyle = '#121820';
    ctx.fillRect(28, 44, 584, 138);
    ctx.strokeStyle = '#4e6378';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 44, 584, 138);
    drawTag(ctx, 40, 48, 'ACCESS.LOG — LIVE BURST STREAM', '#1b2633', '#ffd29e');

    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillStyle = '#d4e2ed';
    logLines.forEach((line, idx) => {
      ctx.fillText(line, 44, 84 + idx * 16);
    });

    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('ATTACKER IP:', 36, 192);
    ipChoices.forEach((ip, i) => {
      const b = IP_BTN_BOX(i);
      const sel = selectedIp === ip;
      ctx.fillStyle = sel ? '#5e2824' : '#252d36';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = sel ? '#ffe07d' : '#58697a';
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#f5f0e6';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(ip, b.x + b.w / 2, b.y + 19);
    });

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('COMPROMISED PORT:', 36, 240);
    portChoices.forEach((port, i) => {
      const b = PORT_BTN_BOX(i);
      const sel = selectedPort === port;
      ctx.fillStyle = sel ? '#5e2824' : '#252d36';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = sel ? '#ffe07d' : '#58697a';
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#f5f0e6';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`:${port}`, b.x + b.w / 2, b.y + 19);
    });
    ctx.textAlign = 'left';

    const ready = selectedIp !== null && selectedPort !== null;
    ctx.fillStyle = ready ? '#c95046' : '#3d454f';
    ctx.fillRect(LOCK_TRACE_BTN.x, LOCK_TRACE_BTN.y, LOCK_TRACE_BTN.w, LOCK_TRACE_BTN.h);
    ctx.strokeStyle = ready ? '#ffe07d' : '#22262b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(LOCK_TRACE_BTN.x, LOCK_TRACE_BTN.y, LOCK_TRACE_BTN.w, LOCK_TRACE_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('LOCK TRACE', LOCK_TRACE_BTN.x + LOCK_TRACE_BTN.w / 2, LOCK_TRACE_BTN.y + 21);
    ctx.textAlign = 'left';
  };

  const drawPhase1 = (): void => {
    ctx.fillStyle = '#151c24';
    ctx.fillRect(28, 44, 584, 232);
    ctx.strokeStyle = '#485b6e';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 44, 584, 232);
    drawTag(ctx, 40, 48, 'CLICK BRIDGES TO CUT / RESTORE LAN LINKS', '#1d2733', '#ffe399');

    // Draw edges
    edges.forEach((e) => {
      const a = NODE_POS[e.a]!;
      const b = NODE_POS[e.b]!;
      ctx.save();
      if (e.cut) {
        ctx.strokeStyle = '#6e4242';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 7]);
      } else {
        ctx.strokeStyle = '#5ee6c5';
        ctx.lineWidth = 5;
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();

      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.fillStyle = e.cut ? '#c95046' : '#1b3633';
      ctx.fillRect(mx - 12, my - 9, 24, 18);
      ctx.strokeStyle = e.cut ? '#ffd2ce' : '#5ee6c5';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(mx - 12, my - 9, 24, 18);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 9.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(e.cut ? 'CUT' : 'ON', mx, my + 3);
      ctx.textAlign = 'left';
    });

    // Draw nodes
    Object.entries(NODE_POS).forEach(([id, pt]) => {
      const isBad = id === 'INTRUDER';
      const isSafe = id === 'PAYROLL_CORE' || id === 'CLEAN_DESKS';
      const isGw = id === 'GATEWAY';
      ctx.fillStyle = isBad ? '#59201d' : isGw ? '#1e4259' : isSafe ? '#1d4029' : '#2e3842';
      ctx.fillRect(pt.x - 42, pt.y - 20, 84, 40);
      ctx.strokeStyle = isBad ? '#ff695e' : isGw ? '#79e8ff' : isSafe ? '#5ce079' : '#94a6b8';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(pt.x - 42, pt.y - 20, 84, 40);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(NODE_LABELS[id] ?? id, pt.x, pt.y + 4);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = '#3b8c5c';
    ctx.fillRect(COMMIT_QUAR_BTN.x, COMMIT_QUAR_BTN.y, COMMIT_QUAR_BTN.w, COMMIT_QUAR_BTN.h);
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(COMMIT_QUAR_BTN.x, COMMIT_QUAR_BTN.y, COMMIT_QUAR_BTN.w, COMMIT_QUAR_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('COMMIT QUARANTINE', COMMIT_QUAR_BTN.x + COMMIT_QUAR_BTN.w / 2, COMMIT_QUAR_BTN.y + 22);
    ctx.textAlign = 'left';
  };

  const drawPhase2 = (): void => {
    ctx.fillStyle = '#182028';
    ctx.fillRect(28, 46, 256, 268);
    ctx.strokeStyle = '#536a80';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(28, 46, 256, 268);
    drawTag(ctx, 42, 56, 'CIPHER CLUES (B1–B4)', '#202d3a', '#ffe399');

    const clueStates = [
      { text: clue1, ok: enteredKey[0] * 2 === secretKey[0] * 2 },
      { text: clue2, ok: enteredKey[0] + enteredKey[1] === secretKey[0] + secretKey[1] },
      { text: clue3, ok: enteredKey[1] + enteredKey[2] === secretKey[1] + secretKey[2] },
      { text: clue4, ok: enteredKey[2] + enteredKey[3] === secretKey[2] + secretKey[3] },
    ];
    ctx.font = 'bold 13.5px Consolas, monospace';
    clueStates.forEach((c, i) => {
      ctx.fillStyle = c.ok ? '#85f29f' : '#e8f4fa';
      ctx.fillText(c.ok ? `${c.text} ✓` : c.text, 48, 120 + i * 42);
    });

    drawTag(ctx, 314, 54, 'DECRYPTION KEYPAD (KEYS 0–9)', '#241818', '#ffd29e');
    for (let i = 0; i < 4; i += 1) {
      const up = DIGIT_UP_BOX(i);
      const val = DIGIT_VAL_BOX(i);
      const dn = DIGIT_DN_BOX(i);

      ctx.fillStyle = '#ffe399';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`B${i + 1}`, up.x + up.w / 2, 88);

      ctx.fillStyle = '#2d3b48';
      ctx.fillRect(up.x, up.y, up.w, up.h);
      ctx.strokeStyle = '#6c859c';
      ctx.strokeRect(up.x, up.y, up.w, up.h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText('▲', up.x + up.w / 2, up.y + 17);

      ctx.fillStyle = activeDigit === i ? '#2a4538' : '#13191f';
      ctx.fillRect(val.x, val.y, val.w, val.h);
      ctx.strokeStyle = activeDigit === i ? '#ffe07d' : '#586e82';
      ctx.lineWidth = activeDigit === i ? 3 : 2;
      ctx.strokeRect(val.x, val.y, val.w, val.h);
      ctx.fillStyle = '#79f2d8';
      ctx.font = 'bold 26px Consolas, monospace';
      ctx.fillText(String(enteredKey[i] ?? 0), val.x + val.w / 2, val.y + 34);

      ctx.fillStyle = '#2d3b48';
      ctx.fillRect(dn.x, dn.y, dn.w, dn.h);
      ctx.strokeStyle = '#6c859c';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(dn.x, dn.y, dn.w, dn.h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText('▼', dn.x + dn.w / 2, dn.y + 17);
      ctx.textAlign = 'left';
    }

    ctx.fillStyle = '#c95046';
    ctx.fillRect(INJECT_KEY_BTN.x, INJECT_KEY_BTN.y, INJECT_KEY_BTN.w, INJECT_KEY_BTN.h);
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(INJECT_KEY_BTN.x, INJECT_KEY_BTN.y, INJECT_KEY_BTN.w, INJECT_KEY_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('INJECT KEY', INJECT_KEY_BTN.x + INJECT_KEY_BTN.w / 2, INJECT_KEY_BTN.y + 25);
    ctx.textAlign = 'left';
  };

  const drawPhase3 = (): void => {
    ctx.fillStyle = '#181f29';
    ctx.fillRect(36, 56, 568, 250);
    ctx.strokeStyle = '#c95046';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 56, 568, 250);
    drawTag(ctx, 180, 70, 'PERIMETER FIREWALL KILL-SWITCHES', '#3d1917', '#ffe07d');

    for (let i = 0; i < 3; i += 1) {
      const lx = 84 + i * 168;
      const done = i < locksDone;
      const active = i === locksDone;
      ctx.fillStyle = done ? '#1c3b26' : active ? '#4a241e' : '#1f262e';
      ctx.fillRect(lx, 122, 136, 48);
      ctx.strokeStyle = done ? '#5ce079' : active ? '#ffe07d' : '#4a5663';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(lx, 122, 136, 48);
      drawLed(ctx, lx + 20, 146, done ? 'green' : active ? 'red' : 'off', 5.5);
      ctx.fillStyle = done ? '#9df2b8' : '#fff4e0';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(done ? `LOCK ${i + 1} OK` : `LOCK ${i + 1}`, lx + 36, 150);
    }

    const cfg = lockConfigs[locksDone] ?? lockConfigs[0]!;
    ctx.fillStyle = '#11161c';
    ctx.fillRect(FW_BAR.x, FW_BAR.y, FW_BAR.w, FW_BAR.h);
    const zx = FW_BAR.x + Math.round(cfg.zoneStart * FW_BAR.w);
    const zw = Math.round(cfg.zoneWidth * FW_BAR.w);
    ctx.fillStyle = '#2e7a43';
    ctx.fillRect(zx, FW_BAR.y + 3, zw, FW_BAR.h - 6);
    ctx.fillStyle = '#5ce079';
    ctx.fillRect(zx + 4, FW_BAR.y + 6, Math.max(4, zw - 8), FW_BAR.h - 12);
    ctx.strokeStyle = '#ff9c94';
    ctx.lineWidth = 3;
    ctx.strokeRect(FW_BAR.x, FW_BAR.y, FW_BAR.w, FW_BAR.h);

    const cx = FW_BAR.x + cursor * FW_BAR.w;
    ctx.fillStyle = '#ffe88a';
    ctx.fillRect(cx - 5, FW_BAR.y - 6, 10, FW_BAR.h + 12);
    ctx.strokeStyle = '#291d05';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 5, FW_BAR.y - 6, 10, FW_BAR.h + 12);

    ctx.fillStyle = '#ffd29e';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN ZONE', 320, 276);
    ctx.textAlign = 'left';
  };

  const attemptFirewallLock = (): void => {
    const cfg = lockConfigs[locksDone];
    if (!cfg) return;
    const hit = isTimingHit(cursor, cfg.zoneStart, cfg.zoneWidth, FW_BAR.w);
    const cx = FW_BAR.x + cursor * FW_BAR.w;
    if (hit) {
      locksDone += 1;
      hint = '';
      sfx.hit(locksDone);
      spawnParticles(particles, cx, FW_BAR.y + 19, 16, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, 320, 190, `LOCK ${locksDone}/3 ENGAGED!`, '#85f29f', 0.85);
      if (locksDone >= 3) {
        advancePhase('INTRUDER PURGED!');
        return;
      }
      cursor = 0;
      cursorDir = 1;
      syncUi();
    } else {
      mistakes += 1;
      encryption = Math.min(100, encryption + 14);
      hint = 'Missed kill-switch! Wait for the marker inside the green zone.';
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 320, 190, 'BREACH +14%!', '#ff9c94', 0.85);
      persist();
      syncUi();
    }
  };

  const checkDecryptionKey = (): void => {
    const ok = secretKey.every((digit, i) => enteredKey[i] === digit);
    if (ok) {
      advancePhase('KEY ACCEPTED!');
    } else {
      mistakes += 1;
      encryption = Math.min(100, encryption + 7);
      hint = 'Incorrect 4-byte key! Recheck the 4 cipher equations carefully.';
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 446, 224, 'BAD KEY (+7%)', '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const update = (dt: number): void => {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }
    updateParticles(particles, dt);
    updatePopups(popups, dt);

    encryption = Math.min(100, encryption + (phase === 2 ? 1.15 : 1.55) * dt);
    if (encryption >= 100) {
      resetCurrentPhase('Encryption hit 100%! Phase reset — checkpoint saved.');
      return;
    }

    if (phase === 3) {
      const cfg = lockConfigs[locksDone] ?? lockConfigs[0]!;
      cursor += cursorDir * cfg.speed * dt;
      if (cursor >= 1) {
        cursor = 1;
        cursorDir = -1;
      } else if (cursor <= 0) {
        cursor = 0;
        cursorDir = 1;
      }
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
    ctx.fillStyle = '#1b1114';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawEncryptionBar();
    if (phase === 0) drawPhase0();
    else if (phase === 1) drawPhase1();
    else if (phase === 2) drawPhase2();
    else drawPhase3();
    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    hint = '';

    if (phase === 0) {
      ipChoices.forEach((ip, i) => {
        if (pointInBox(pt, IP_BTN_BOX(i))) {
          selectedIp = ip;
          sfx.hit(0);
          syncUi();
        }
      });
      portChoices.forEach((port, i) => {
        if (pointInBox(pt, PORT_BTN_BOX(i))) {
          selectedPort = port;
          sfx.hit(0);
          syncUi();
        }
      });
      if (pointInBox(pt, LOCK_TRACE_BTN) && selectedIp && selectedPort) {
        if (selectedIp === attackerIp && selectedPort === attackerPort) {
          advancePhase('ATTACKER TRACED!');
        } else {
          mistakes += 1;
          encryption = Math.min(100, encryption + 12);
          hint = 'Wrong IP or port! Look for the repeating BURST lines in access.log.';
          sfx.miss();
          triggerShake(7, 0.25);
          spawnPopup(popups, 320, 276, 'TRACE MISMATCH (+12%)', '#ff9c94', 0.9);
          persist();
          syncUi();
        }
      }
      return;
    }

    if (phase === 1) {
      if (pointInBox(pt, COMMIT_QUAR_BTN)) {
        const safeFromIntruder =
          !canReach(edges, 'INTRUDER', 'PAYROLL_CORE') &&
          !canReach(edges, 'INTRUDER', 'CLEAN_DESKS');
        const gwConnected =
          canReach(edges, 'GATEWAY', 'CLEAN_DESKS') &&
          canReach(edges, 'GATEWAY', 'PAYROLL_CORE');
        if (safeFromIntruder && gwConnected) {
          advancePhase('LAN QUARANTINED!');
        } else {
          mistakes += 1;
          encryption = Math.min(100, encryption + 12);
          hint = !safeFromIntruder
            ? 'INTRUDER can still reach PAYROLL or DESKS! Cut more bridges.'
            : 'GATEWAY lost connection to DESKS or PAYROLL! Restore a safe bridge.';
          sfx.miss();
          triggerShake(7, 0.25);
          spawnPopup(popups, 320, 272, 'BAD TOPOLOGY (+12%)', '#ff9c94', 0.95);
          persist();
          syncUi();
        }
        return;
      }
      for (const e of edges) {
        if (pointToSegmentDist(pt, NODE_POS[e.a]!, NODE_POS[e.b]!) <= 14) {
          e.cut = !e.cut;
          sfx.hit(e.cut ? 1 : 0);
          return;
        }
      }
      return;
    }

    if (phase === 2) {
      for (let i = 0; i < 4; i += 1) {
        if (pointInBox(pt, DIGIT_UP_BOX(i))) {
          enteredKey[i] = (enteredKey[i]! + 1) % 10;
          activeDigit = i;
          sfx.hit(0);
          return;
        }
        if (pointInBox(pt, DIGIT_DN_BOX(i))) {
          enteredKey[i] = (enteredKey[i]! + 9) % 10;
          activeDigit = i;
          sfx.hit(0);
          return;
        }
        if (pointInBox(pt, DIGIT_VAL_BOX(i))) {
          activeDigit = i;
          return;
        }
      }
      if (pointInBox(pt, INJECT_KEY_BTN)) {
        checkDecryptionKey();
      }
      return;
    }

    attemptFirewallLock();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (phase === 2) {
      if (event.key >= '0' && event.key <= '9') {
        enteredKey[activeDigit] = Number(event.key);
        activeDigit = Math.min(3, activeDigit + 1);
        sfx.hit(0);
        return;
      }
      if (event.code === 'Backspace') {
        event.preventDefault();
        activeDigit = Math.max(0, activeDigit - 1);
        return;
      }
      if (event.code === 'Enter') {
        event.preventDefault();
        checkDecryptionKey();
        return;
      }
    }
    if (phase === 3 && event.code === 'Space') {
      if (event.repeat) return;
      event.preventDefault();
      attemptFirewallLock();
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
  };
};

// =====================================================================
// BOSS #2: CORE SERVER OUTAGE (4 Phases vs Core Temp °C)
// =====================================================================

export const renderServerOutageBoss: CrisisPuzzleRenderer = ({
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
  const rng = seededRng(`${crisisId}_${day}_outage`);

  let phase = clamp(typeof savedState.phase === 'number' ? Math.floor(savedState.phase) : 0, 0, 3);
  let mistakes = Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0);
  let coreTemp = 68;

  // Phase 0: Rack Load & Breaker Isolation
  const faultyIdx = Math.floor(rng() * 3); // 0=BLADE-A, 1=BLADE-B, 2=BLADE-C (3=UPS-MAIN trap!)
  const bladeAmps = [
    faultyIdx === 0 ? 24.6 : 10.4,
    faultyIdx === 1 ? 25.1 : 11.2,
    faultyIdx === 2 ? 24.2 : 10.8,
  ];
  const upsSum = Number((bladeAmps[0]! + bladeAmps[1]! + bladeAmps[2]!).toFixed(1));
  const breakers = [
    { id: 'A', label: 'BLADE-A', volts: '120V', amps: bladeAmps[0]!, temp: faultyIdx === 0 ? '94°C' : '46°C', faulty: faultyIdx === 0, isUps: false },
    { id: 'B', label: 'BLADE-B', volts: '120V', amps: bladeAmps[1]!, temp: faultyIdx === 1 ? '96°C' : '48°C', faulty: faultyIdx === 1, isUps: false },
    { id: 'C', label: 'BLADE-C', volts: '120V', amps: bladeAmps[2]!, temp: faultyIdx === 2 ? '92°C' : '45°C', faulty: faultyIdx === 2, isUps: false },
    { id: 'UPS', label: 'UPS-MAIN', volts: '120V', amps: upsSum, temp: '51°C', faulty: false, isUps: true },
  ];

  // Phase 1: 4-Step Cold-Boot Dependency Graph (3 seeded variations)
  const bootOrders: readonly string[][] = [
    ['POWER_BUS', 'RAID_STORAGE', 'AUTH_DB', 'APP_CLUSTER'],
    ['POWER_BUS', 'AUTH_DB', 'RAID_STORAGE', 'APP_CLUSTER'],
    ['POWER_BUS', 'RAID_STORAGE', 'APP_CLUSTER', 'AUTH_DB'],
  ];
  const requiredBoot = bootOrders[Math.floor(rng() * bootOrders.length)] ?? bootOrders[0]!;
  const bootRules = seededShuffle(
    [
      `${requiredBoot[1]} requires ${requiredBoot[0]}`,
      `${requiredBoot[2]} requires ${requiredBoot[1]}`,
      `${requiredBoot[3]} requires ${requiredBoot[2]}`,
    ],
    rng,
  );
  const bootChoices = seededShuffle(requiredBoot, rng);
  let bootedSteps: string[] = [];

  // Phase 2: Dual Cooling & 120V Stabilization
  let stability = 0;
  let voltY = 0.7;
  let voltVel = 0;
  let targetVoltY = 0.5;
  let targetVoltGoal = 0.25;
  let targetVoltTimer = 1.6;
  let holdVolt = false;
  let spaceHeld = false;
  let ventCooldown = 0;

  // Phase 3: Live Failover Checksum Sync (3 fast timing locks)
  const syncConfigs = [
    { label: 'SYNC 1', speed: 1.2 * diff.speedMult, zoneWidth: clamp(0.2 * diff.zoneMult, 0.15, 0.25) },
    { label: 'SYNC 2', speed: 1.32 * diff.speedMult, zoneWidth: clamp(0.18 * diff.zoneMult, 0.14, 0.22) },
    { label: 'SYNC 3', speed: 1.42 * diff.speedMult, zoneWidth: clamp(0.16 * diff.zoneMult, 0.13, 0.19) },
  ].map((c) => ({
    ...c,
    zoneStart: clamp(0.1 + rng() * (0.8 - c.zoneWidth), 0.1, 0.9 - c.zoneWidth),
  }));
  let syncsDone = 0;
  let cursor = 0;
  let cursorDir = 1;

  let hint = '';
  let shakeTime = 0;
  let shakeIntensity = 0;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let lastSync = 0;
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
    coreTemp = 68;
    holdVolt = false;
    spaceHeld = false;
    ventCooldown = 0;
    if (phase === 1) {
      bootedSteps = [];
    } else if (phase === 2) {
      stability = 0;
      voltY = 0.7;
      voltVel = 0;
    } else if (phase === 3) {
      syncsDone = 0;
      cursor = 0;
      cursorDir = 1;
    }
    hint = reason;
    sfx.tear();
    triggerShake(9, 0.34);
    spawnPopup(popups, 320, 150, 'THERMAL TRIP! PHASE RESET', '#ff9c94', 1.2);
    persist();
    syncUi();
  };

  const advancePhase = (msg: string): void => {
    hint = '';
    coreTemp = 68;
    holdVolt = false;
    spaceHeld = false;
    ventCooldown = 0;
    sfx.lock();
    spawnParticles(particles, 320, 150, 22, ['#5ce079', '#ffe07d', '#79e8ff']);
    spawnPopup(popups, 320, 128, msg, '#85f29f', 1.15);
    if (phase >= 3) {
      persist();
      const { grade } = getRepairGrade(mistakes);
      onSolved({ grade, mistakes });
      return;
    }
    phase += 1;
    persist();
    syncUi();
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-so-step="0">1. Isolate Breaker</li>
      <li class="puzzle-step" data-so-step="1">2. Cold-Boot Order</li>
      <li class="puzzle-step" data-so-step="2">3. Cool &amp; 120V Rail</li>
      <li class="puzzle-step" data-so-step="3">4. Failover Sync</li>
    </ul>
    <div class="puzzle-banner" data-so-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-so-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-so-telemetry></div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-so-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-so-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-so-telemetry]');
  const stepEls = [0, 1, 2, 3].map((i) => container.querySelector<HTMLElement>(`[data-so-step="${i}"]`));

  if (!canvas || !ctx || !bannerEl || !telemetryEl) {
    throw new Error('Failed to mount Server Outage boss puzzle.');
  }

  const syncUi = (): void => {
    stepEls.forEach((el, idx) => {
      el?.classList.toggle('is-done', idx < phase);
      el?.classList.toggle('is-current', idx === phase);
    });
    const phasePrompt =
      phase === 0
        ? 'Find the shorted server blade (>18.0A) and trip ONLY its breaker — never trip UPS-MAIN!'
        : phase === 1
          ? 'Read the rack dependency spec and click all 4 modules in exact cold-boot order!'
          : phase === 2
            ? 'Hold Left-Click/Space to balance 120V in the green bar & press V / VENT COOLANT!'
            : `Tap Click or Space inside the green zone for ${syncConfigs[syncsDone]?.label ?? 'SYNC'}!`;
    bannerEl.textContent = hint || phasePrompt;
    bannerEl.className = 'puzzle-banner puzzle-banner--danger';
    const { grade } = getRepairGrade(mistakes);
    telemetryEl.innerHTML = `
      <span>Core Temp: <strong>${Math.round(coreTemp)}°C / 120°C</strong></span>
      <span>Phase Checkpoint: <strong>${phase + 1} / 4</strong></span>
      <span>Mistakes: <strong>${mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  // Hitboxes
  const BREAKER_BOX = (i: number): Box => ({ x: 42 + i * 142, y: 112, w: 128, h: 162 });
  const BOOT_BTN_BOX = (i: number): Box => ({ x: 344, y: 68 + i * 58, w: 256, h: 46 });
  const VENT_BTN: Box = { x: 86, y: 214, w: 244, h: 48 };
  const VOLT_BAR_X = 468;
  const VOLT_BAR_Y = 66;
  const VOLT_BAR_W = 54;
  const VOLT_BAR_H = 228;
  const VOLT_GRIP_H = 66;
  const SYNC_BAR: Box = { x: 96, y: 210, w: 448, h: 38 };

  const drawTempBar = (): void => {
    const pct = clamp((coreTemp - 60) / 60, 0, 1);
    ctx.fillStyle = '#241410';
    ctx.fillRect(24, 14, 592, 20);
    ctx.fillStyle = coreTemp > 105 ? '#ff3f34' : coreTemp > 90 ? '#f59f3d' : '#e8a23f';
    ctx.fillRect(26, 16, Math.round(588 * pct), 16);
    ctx.strokeStyle = '#ffbc8a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 14, 592, 20);
    ctx.fillStyle = '#fff9ed';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`MAINFRAME CORE TEMP: ${Math.round(coreTemp)}°C  (MAX 120°C)`, 320, 28);
    ctx.textAlign = 'left';
  };

  const drawPhase0 = (): void => {
    drawTag(ctx, 42, 54, 'MAX SAFE BLADE RAIL: 18.0A  ·  DO NOT TRIP UPS-MAIN', '#362016', '#ffe399');
    breakers.forEach((b, i) => {
      const box = BREAKER_BOX(i);
      ctx.fillStyle = '#252c36';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = '#6c7c8f';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(box.x, box.y, box.w, box.h);

      drawLed(ctx, box.x + box.w - 16, box.y + 18, 'amber', 4.5);
      ctx.fillStyle = '#eef4f7';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(b.label, box.x + 12, box.y + 30);
      ctx.fillStyle = '#b9c9d6';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(`RAIL: ${b.volts}`, box.x + 12, box.y + 62);
      ctx.fillStyle = '#ffe899';
      ctx.fillText(`LOAD: ${b.amps}A`, box.x + 12, box.y + 84);
      ctx.fillStyle = '#d4e2ed';
      ctx.fillText(`TEMP: ${b.temp}`, box.x + 12, box.y + 106);

      ctx.fillStyle = '#c95046';
      ctx.fillRect(box.x + 12, box.y + 122, box.w - 24, 28);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('TRIP BREAKER', box.x + box.w / 2, box.y + 140);
      ctx.textAlign = 'left';
    });
  };

  const drawPhase1 = (): void => {
    ctx.fillStyle = '#1b242c';
    ctx.fillRect(34, 52, 288, 256);
    ctx.strokeStyle = '#536c82';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(34, 52, 288, 256);
    drawTag(ctx, 48, 64, 'DEPENDENCY SPEC CARD', '#141d26', '#ffe399');

    ctx.fillStyle = '#dcebf5';
    ctx.font = 'bold 11px Consolas, monospace';
    bootRules.forEach((rule, i) => {
      ctx.fillText(`• ${rule}`, 48, 124 + i * 36);
    });
    ctx.fillStyle = '#8faec4';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(`BOOTED: ${bootedSteps.length} / 4`, 48, 254);
    ctx.fillStyle = '#9df2b8';
    ctx.fillText(bootedSteps.join(' → ') || '(none)', 48, 276);

    bootChoices.forEach((mod, i) => {
      const box = BOOT_BTN_BOX(i);
      const done = bootedSteps.includes(mod);
      ctx.fillStyle = done ? '#1c3b26' : '#26313d';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = done ? '#5ce079' : '#6c8296';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(box.x, box.y, box.w, box.h);
      ctx.fillStyle = done ? '#9df2b8' : '#f2f5f7';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(done ? `${mod} ✓` : mod, box.x + box.w / 2, box.y + 27);
      ctx.textAlign = 'left';
    });
  };

  const drawPhase2 = (): void => {
    ctx.fillStyle = '#1b242c';
    ctx.fillRect(36, 48, 354, 256);
    ctx.strokeStyle = '#536c82';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(36, 48, 354, 256);
    drawTag(ctx, 56, 62, 'DUAL COOLING & RAIL STABILIZER', '#14262e', '#9df2ff');

    // Stability progress bar
    ctx.fillStyle = '#d4e2ed';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(`STABILITY: ${Math.round(stability)}%`, 86, 134);
    ctx.fillStyle = '#10161c';
    ctx.fillRect(86, 146, 244, 28);
    ctx.fillStyle = '#5ce079';
    ctx.fillRect(88, 148, Math.round(240 * clamp(stability / 100, 0, 1)), 24);
    ctx.strokeStyle = '#5c7c91';
    ctx.lineWidth = 2;
    ctx.strokeRect(86, 148, 244, 24);

    // Vent coolant button
    const ready = ventCooldown <= 0;
    ctx.fillStyle = ready ? '#3a86b8' : '#33404a';
    ctx.fillRect(VENT_BTN.x, VENT_BTN.y, VENT_BTN.w, VENT_BTN.h);
    ctx.strokeStyle = ready ? '#9df2ff' : '#1f262d';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(VENT_BTN.x, VENT_BTN.y, VENT_BTN.w, VENT_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      ready ? 'VENT COOLANT [V] (-16°C)' : `RECHARGING (${ventCooldown.toFixed(1)}s)`,
      VENT_BTN.x + VENT_BTN.w / 2,
      VENT_BTN.y + 29,
    );
    ctx.textAlign = 'left';

    // 120V vertical balance bar
    ctx.fillStyle = '#202b33';
    ctx.fillRect(420, 48, 150, 256);
    ctx.strokeStyle = '#58788a';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(420, 48, 150, 256);
    ctx.fillStyle = '#ffe899';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HOLD SPACE / CLICK', 495, 318);
    ctx.fillText('120V RAIL', 495, 62);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#12181d';
    ctx.fillRect(VOLT_BAR_X, VOLT_BAR_Y, VOLT_BAR_W, VOLT_BAR_H);
    ctx.strokeStyle = '#5c7e8f';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(VOLT_BAR_X, VOLT_BAR_Y, VOLT_BAR_W, VOLT_BAR_H);

    const minY = VOLT_GRIP_H / 2 / VOLT_BAR_H;
    const onTarget = targetVoltY >= voltY - minY && targetVoltY <= voltY + minY;
    const gripPxY = VOLT_BAR_Y + voltY * VOLT_BAR_H - VOLT_GRIP_H / 2;
    ctx.fillStyle = onTarget ? '#48b865' : '#d99036';
    ctx.fillRect(VOLT_BAR_X + 4, gripPxY, VOLT_BAR_W - 8, VOLT_GRIP_H);

    const ty = VOLT_BAR_Y + targetVoltY * VOLT_BAR_H;
    ctx.fillStyle = '#52d6f5';
    ctx.beginPath();
    ctx.arc(VOLT_BAR_X + VOLT_BAR_W / 2, ty, 11, 0, Math.PI * 2);
    ctx.fill();
  };

  const drawPhase3 = (): void => {
    ctx.fillStyle = '#181f29';
    ctx.fillRect(36, 56, 568, 250);
    ctx.strokeStyle = '#f59f3d';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 56, 568, 250);
    drawTag(ctx, 184, 70, 'LIVE FAILOVER & CHECKSUM SYNC', '#3d2814', '#ffe07d');

    for (let i = 0; i < 3; i += 1) {
      const lx = 84 + i * 168;
      const done = i < syncsDone;
      const active = i === syncsDone;
      ctx.fillStyle = done ? '#1c3b26' : active ? '#4a2f18' : '#1f262e';
      ctx.fillRect(lx, 122, 136, 48);
      ctx.strokeStyle = done ? '#5ce079' : active ? '#ffe07d' : '#4a5663';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(lx, 122, 136, 48);
      drawLed(ctx, lx + 20, 146, done ? 'green' : active ? 'amber' : 'off', 5.5);
      ctx.fillStyle = done ? '#9df2b8' : '#fff4e0';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(done ? `SYNC ${i + 1} OK` : `SYNC ${i + 1}`, lx + 36, 150);
    }

    const cfg = syncConfigs[syncsDone] ?? syncConfigs[0]!;
    ctx.fillStyle = '#11161c';
    ctx.fillRect(SYNC_BAR.x, SYNC_BAR.y, SYNC_BAR.w, SYNC_BAR.h);
    const zx = SYNC_BAR.x + Math.round(cfg.zoneStart * SYNC_BAR.w);
    const zw = Math.round(cfg.zoneWidth * SYNC_BAR.w);
    ctx.fillStyle = '#2e7a43';
    ctx.fillRect(zx, SYNC_BAR.y + 3, zw, SYNC_BAR.h - 6);
    ctx.fillStyle = '#5ce079';
    ctx.fillRect(zx + 4, SYNC_BAR.y + 6, Math.max(4, zw - 8), SYNC_BAR.h - 12);
    ctx.strokeStyle = '#ffbc8a';
    ctx.lineWidth = 3;
    ctx.strokeRect(SYNC_BAR.x, SYNC_BAR.y, SYNC_BAR.w, SYNC_BAR.h);

    const cx = SYNC_BAR.x + cursor * SYNC_BAR.w;
    ctx.fillStyle = '#ffe88a';
    ctx.fillRect(cx - 5, SYNC_BAR.y - 6, 10, SYNC_BAR.h + 12);
    ctx.strokeStyle = '#291d05';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 5, SYNC_BAR.y - 6, 10, SYNC_BAR.h + 12);

    ctx.fillStyle = '#ffd29e';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN ZONE', 320, 276);
    ctx.textAlign = 'left';
  };

  const triggerVentCoolant = (): void => {
    if (phase !== 2 || ventCooldown > 0) return;
    ventCooldown = 2.1;
    coreTemp = Math.max(66, coreTemp - 16);
    sfx.hit(2);
    spawnParticles(particles, 208, 210, 14, ['#9df2ff', '#ffffff', '#6ec2e6'], { speed: 120, gravity: -40 });
    spawnPopup(popups, 208, 198, '-16°C COOLANT!', '#9df2ff', 0.85);
    syncUi();
  };

  const attemptSyncLock = (): void => {
    const cfg = syncConfigs[syncsDone];
    if (!cfg) return;
    const hit = isTimingHit(cursor, cfg.zoneStart, cfg.zoneWidth, SYNC_BAR.w);
    const cx = SYNC_BAR.x + cursor * SYNC_BAR.w;
    if (hit) {
      syncsDone += 1;
      hint = '';
      sfx.hit(syncsDone);
      spawnParticles(particles, cx, SYNC_BAR.y + 19, 16, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, 320, 190, `SYNC ${syncsDone}/3 LOCKED!`, '#85f29f', 0.85);
      if (syncsDone >= 3) {
        advancePhase('CLUSTER ONLINE!');
        return;
      }
      cursor = 0;
      cursorDir = 1;
      syncUi();
    } else {
      mistakes += 1;
      coreTemp = Math.min(120, coreTemp + 8);
      hint = 'Checksum drift! Tap Click or Space inside the green zone.';
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 320, 190, 'TEMP +8°C!', '#ff9c94', 0.85);
      persist();
      syncUi();
    }
  };

  const update = (dt: number): void => {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }
    updateParticles(particles, dt);
    updatePopups(popups, dt);

    coreTemp = Math.min(120, coreTemp + (phase === 2 ? 2.8 : 1.45) * dt);
    if (coreTemp >= 120) {
      resetCurrentPhase('Core hit 120°C! Phase reset — checkpoint saved.');
      return;
    }

    if (phase === 2) {
      if (ventCooldown > 0) ventCooldown = Math.max(0, ventCooldown - dt);
      const lift = holdVolt || spaceHeld;
      voltVel += (lift ? -2.4 : 1.9) * dt;
      voltVel = clamp(voltVel, -1.6, 1.6);
      voltY += voltVel * dt;
      const minY = VOLT_GRIP_H / 2 / VOLT_BAR_H;
      const maxY = 1 - minY;
      if (voltY < minY) { voltY = minY; voltVel = Math.abs(voltVel) * 0.25; }
      else if (voltY > maxY) { voltY = maxY; voltVel = -Math.abs(voltVel) * 0.35; }

      targetVoltTimer -= dt;
      if (targetVoltTimer <= 0) {
        targetVoltGoal = 0.16 + Math.random() * 0.68;
        targetVoltTimer = 1.6 + Math.random() * 1.1;
      }
      const diffY = targetVoltGoal - targetVoltY;
      targetVoltY += Math.sign(diffY) * Math.min(Math.abs(diffY), 1.35 * dt);

      const onTarget = targetVoltY >= voltY - minY && targetVoltY <= voltY + minY;
      if (onTarget) {
        stability = Math.min(100, stability + 22 * dt);
        coreTemp = Math.max(66, coreTemp - 0.6 * dt);
      } else {
        stability = Math.max(0, stability - 4 * dt);
      }
      if (stability >= 100) {
        advancePhase('RAILS STABILIZED!');
        return;
      }
    }

    if (phase === 3) {
      const cfg = syncConfigs[syncsDone] ?? syncConfigs[0]!;
      cursor += cursorDir * cfg.speed * dt;
      if (cursor >= 1) { cursor = 1; cursorDir = -1; }
      else if (cursor <= 0) { cursor = 0; cursorDir = 1; }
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
    ctx.fillStyle = '#1b1612';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawTempBar();
    if (phase === 0) drawPhase0();
    else if (phase === 1) drawPhase1();
    else if (phase === 2) drawPhase2();
    else drawPhase3();
    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    hint = '';

    if (phase === 0) {
      for (let i = 0; i < breakers.length; i += 1) {
        if (pointInBox(pt, BREAKER_BOX(i))) {
          const b = breakers[i]!;
          if (b.faulty) {
            advancePhase(`${b.label} ISOLATED!`);
          } else {
            mistakes += 1;
            coreTemp = Math.min(120, coreTemp + 8);
            hint = b.isUps
              ? 'Never trip UPS-MAIN! It sums all blades — isolate the single blade over 18.0A.'
              : `${b.label} load (${b.amps}A) is within safe limits (<18.0A)!`;
            sfx.miss();
            triggerShake(7, 0.25);
            spawnPopup(popups, BREAKER_BOX(i).x + 64, 104, 'WRONG BREAKER (+8°C)', '#ff9c94', 0.9);
            persist();
            syncUi();
          }
          return;
        }
      }
      return;
    }

    if (phase === 1) {
      for (let i = 0; i < bootChoices.length; i += 1) {
        if (pointInBox(pt, BOOT_BTN_BOX(i))) {
          const mod = bootChoices[i]!;
          if (bootedSteps.includes(mod)) return;
          const expected = requiredBoot[bootedSteps.length];
          if (mod === expected) {
            bootedSteps.push(mod);
            sfx.hit(bootedSteps.length);
            if (bootedSteps.length >= 4) {
              advancePhase('COLD-BOOT OK!');
              return;
            }
            syncUi();
          } else {
            mistakes += 1;
            coreTemp = Math.min(120, coreTemp + 8);
            bootedSteps = [];
            hint = `KERNEL PANIC! ${mod} booted before its dependency — sequence reset.`;
            sfx.tear();
            triggerShake(8, 0.28);
            spawnPopup(popups, 320, 148, 'KERNEL PANIC! (+8°C)', '#ff9c94', 1.0);
            persist();
            syncUi();
          }
          return;
        }
      }
      return;
    }

    if (phase === 2) {
      if (pointInBox(pt, VENT_BTN)) {
        triggerVentCoolant();
        return;
      }
      holdVolt = true;
      canvas.setPointerCapture(event.pointerId);
      return;
    }

    attemptSyncLock();
  };

  const onPointerUp = (event: PointerEvent): void => {
    holdVolt = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (phase === 2) {
      if (event.code === 'Space') {
        event.preventDefault();
        spaceHeld = true;
        return;
      }
      if ((event.code === 'KeyV' || event.code === 'KeyE') && !event.repeat) {
        event.preventDefault();
        triggerVentCoolant();
        return;
      }
    }
    if (phase === 3 && event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      attemptSyncLock();
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') spaceHeld = false;
  };

  const onWindowBlur = (): void => {
    spaceHeld = false;
    holdVolt = false;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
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
  };
};
