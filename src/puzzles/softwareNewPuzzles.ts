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

function drawDarkBg(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#151924';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = 'rgba(120, 160, 255, 0.04)';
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
  ctx.fillStyle = disabled ? '#222733' : opts?.bg ?? '#274366';
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeStyle = disabled ? '#384052' : opts?.border ?? (opts?.active ? '#6be893' : '#5e88c2');
  ctx.lineWidth = opts?.active ? 2 : 1.5;
  ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  ctx.fillStyle = disabled ? '#687387' : opts?.fg ?? '#eef4ff';
  ctx.font = 'bold 12px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 0.5);
  ctx.restore();
}

// =============================================================================
// 1. BIOS FIRMWARE UPDATE & POWER GUARD (bios_update)
// =============================================================================

interface RomFile {
  id: string;
  label: string;
  meta: string;
  valid: boolean;
  reason: string;
}

interface BiosUpdateState {
  acPlugged: boolean;
  romPicked: boolean;
  flashPct: number; // 0..100
  defaultsLoaded: boolean;
  rebooted: boolean;
  mistakes: number;
}

const BIOS_AC_BTN: Box = { x: 46, y: 120, w: 204, h: 52 };
const BIOS_ROM_BOXES: readonly Box[] = [
  { x: 282, y: 66, w: 318, h: 48 },
  { x: 282, y: 124, w: 318, h: 48 },
  { x: 282, y: 182, w: 318, h: 48 },
  { x: 282, y: 240, w: 318, h: 48 },
];
const BIOS_DEFAULTS_BTN: Box = { x: 146, y: 158, w: 348, h: 46 };
const BIOS_REBOOT_BTN: Box = { x: 146, y: 222, w: 348, h: 46 };

export const renderBiosUpdatePuzzle: PuzzleRenderer = ({
  ticket,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_biosupd`);
  const diff = getDayDifficulty(day, hasToolkit);
  const isB650 = rng() < 0.5;
  const board = isB650 ? 'PX-B650E' : 'PX-B550M';
  const rev = isB650 ? 'REV 1.4' : 'REV 2.1';
  const otherBoard = isB650 ? 'PX-B550M' : 'PX-B650E';
  const otherRev = isB650 ? 'REV 2.1' : 'REV 1.4';
  const files = seededShuffle<RomFile>(
    [
      {
        id: 'rom_ok',
        label: `${board}_v2.10.ROM`,
        meta: `${rev} · Signed Release · CRC OK`,
        valid: true,
        reason: '',
      },
      {
        id: 'rom_board',
        label: `${otherBoard}_v2.10.ROM`,
        meta: `${rev} · Signed Release · CRC OK`,
        valid: false,
        reason: `Wrong motherboard model! Target is ${board}.`,
      },
      {
        id: 'rom_rev',
        label: `${board}_v2.10.ROM`,
        meta: `${otherRev} · Signed Release`,
        valid: false,
        reason: `PCB Revision mismatch! Board requires ${rev}.`,
      },
      {
        id: 'rom_beta',
        label: `${board}_v2.10_beta.ROM`,
        meta: `${rev} · Unsigned Beta · CRC WARN`,
        valid: false,
        reason: 'Unsafe unsigned beta ROM rejected by BIOS FlashGuard!',
      },
    ],
    rng,
  );

  const summary: TicketFixSummary = {
    rootCause: `Outdated BIOS firmware (v1.40) on ${board} ${rev}`,
    actionTaken: 'Connected AC/UPS power, flashed verified v2.10 ROM & loaded defaults',
    verification: 'BIOS v2.10 active after safe reboot & defaults restored',
  };

  const state: BiosUpdateState = {
    acPlugged: Boolean(savedState.acPlugged),
    romPicked: Boolean(savedState.romPicked),
    flashPct: typeof savedState.flashPct === 'number' ? savedState.flashPct : 0,
    defaultsLoaded: Boolean(savedState.defaultsLoaded),
    rebooted: Boolean(savedState.rebooted),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  const persist = (): void => {
    saveState({ ...state });
  };
  let lastTelemetryHtml = '';

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-bu-step="1">1. AC Guard &amp; ROM</li>
      <li class="puzzle-step" data-bu-step="2">2. Flash &amp; 120V Guard</li>
      <li class="puzzle-step" data-bu-step="3">3. Defaults &amp; Reboot</li>
    </ul>
    <div class="puzzle-banner" data-bu-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-bu-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-bu-telemetry></div>
    <div data-bu-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-bu-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-bu-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-bu-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-bu-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-bu-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-bu-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-bu-step="1"]'),
    container.querySelector<HTMLElement>('[data-bu-step="2"]'),
    container.querySelector<HTMLElement>('[data-bu-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let holding = false;
  let voltPos = 0.5;
  let voltVel = 0;
  let bandPos = 0.5;
  let bandTarget = 0.45;
  let bandTimer = 0.8;
  const bandHalf = clamp(0.18 * diff.zoneMult, 0.12, 0.24);
  let outOfBandTimer = 0;
  let shakeTime = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const getStage = (): 1 | 2 | 3 => {
    if (!state.romPicked) return 1;
    if (state.flashPct < 100) return 2;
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
      spawnPopup(popups, pt.x, pt.y - 12, 'BLOCKED!', '#ff7675');
    }
    persist();
    syncUi();
  };

  const syncUi = (): void => {
    const stage = getStage();
    stepEls.forEach((el, idx) => {
      if (!el) return;
      el.classList.toggle('is-current', stage === idx + 1 && !state.rebooted);
      el.classList.toggle('is-done', stage > idx + 1 || state.rebooted);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = !state.acPlugged
        ? 'WARNING (12% BAT): Plug in AC / UPS power FIRST, then choose the matching .ROM file!'
        : `Stage 1: Select the exact signed .ROM for ${board} · ${rev} (target v2.10).`;
    } else if (stage === 2) {
      bannerEl.textContent = 'Stage 2: HOLD Left-Click or Space to keep the 120V marker inside the green band while flashing!';
    } else if (!state.defaultsLoaded) {
      bannerEl.textContent = 'Stage 3: Flash succeeded! Click LOAD OPTIMIZED DEFAULTS.';
    } else if (!state.rebooted) {
      bannerEl.textContent = 'Stage 3: Click SAVE & REBOOT to verify BIOS v2.10.';
    } else {
      bannerEl.textContent = `BIOS updated to v2.10 on ${board}! System booted cleanly.`;
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.rebooted);

    lastTelemetryHtml = `
      <span>Board: <strong>${board} ${rev}</strong></span>
      <span>Flash: <strong>${Math.round(state.flashPct)}%</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;
    telemetryEl.innerHTML = lastTelemetryHtml;

    if (state.rebooted) {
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

    if (getStage() === 2) {
      // Move green UPS voltage band
      bandTimer -= dt;
      if (bandTimer <= 0) {
        bandTimer = 0.7 + Math.random() * 1.1;
        bandTarget = clamp(bandHalf + 0.06 + Math.random() * (1 - bandHalf * 2 - 0.12), 0.2, 0.8);
      }
      bandPos += (bandTarget - bandPos) * dt * 1.9 * diff.speedMult;

      // Player marker physics
      voltVel += (holding ? 2.35 : -2.1) * dt;
      voltVel = clamp(voltVel, -1.25, 1.25);
      voltPos += voltVel * dt;
      if (voltPos <= 0.04) {
        voltPos = 0.04;
        voltVel = Math.max(0, voltVel);
      } else if (voltPos >= 0.96) {
        voltPos = 0.96;
        voltVel = Math.min(0, voltVel);
      }

      const inBand = Math.abs(voltPos - bandPos) <= bandHalf;
      if (inBand) {
        outOfBandTimer = 0;
        const prev = state.flashPct;
        state.flashPct = clamp(state.flashPct + dt * 21, 0, 100);
        if (state.flashPct >= 100 && prev < 100) {
          holding = false;
          statusMsg = '';
          statusTone = 'neutral';
          sfx.lock();
          spawnParticles(particles, 320, 170, 24, ['#5ce079', '#74b9ff', '#ffeaa7']);
          spawnPopup(popups, 320, 140, 'EEPROM 100%!', '#7ee098');
          persist();
          syncUi();
        }
      } else {
        outOfBandTimer += dt;
        state.flashPct = clamp(state.flashPct - dt * 5, 0, 100);
        if (outOfBandTimer >= 1.15) {
          outOfBandTimer = 0;
          addMistake('Voltage sagged outside the 120V green guard band! Hold/release to stay centered.');
        }
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    ctx.save();
    if (shakeTime > 0) {
      ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    }

    drawDarkBg(ctx);
    drawTag(ctx, 18, 12, `UEFI FLASH · ${board} (${rev})`, '#1e3252', '#a8d1ff');
    drawTag(ctx, 290, 12, 'CURRENT: v1.40 → TARGET: v2.10', '#382e4d', '#ecd9ff');

    if (getStage() === 1) {
      // Left power panel
      ctx.fillStyle = '#1d2433';
      ctx.fillRect(36, 62, 224, 228);
      ctx.strokeStyle = '#3f4f6b';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(36.5, 62.5, 223, 227);
      ctx.fillStyle = '#d7e3f5';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('POWER GUARD STATUS', 148, 86);
      drawLed(ctx, 64, 106, state.acPlugged ? 'green' : 'red', 5);
      ctx.fillStyle = state.acPlugged ? '#7ee098' : '#ff9b9b';
      ctx.font = '11px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(state.acPlugged ? 'AC / UPS 120V ONLINE' : 'BATTERY ONLY (12% LOW!)', 78, 110);

      drawBtn(
        ctx,
        BIOS_AC_BTN,
        state.acPlugged ? 'AC / UPS CONNECTED ✓' : 'PLUG IN AC / UPS',
        {
          bg: state.acPlugged ? '#234a36' : '#5e2c2c',
          border: state.acPlugged ? '#5ce079' : '#ff7675',
          disabled: state.acPlugged,
          active: state.acPlugged,
        },
      );

      ctx.fillStyle = '#9aa8bd';
      ctx.font = '10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Flashing on 12% battery', 148, 210);
      ctx.fillText('will brick the EEPROM!', 148, 226);

      // Right ROM cards
      files.forEach((f, idx) => {
        const b = BIOS_ROM_BOXES[idx]!;
        ctx.fillStyle = '#202838';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = '#4e6080';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
        ctx.fillStyle = '#eef4ff';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(f.label, b.x + 12, b.y + 17);
        ctx.fillStyle = '#9fb4d1';
        ctx.font = '10px Consolas, monospace';
        ctx.fillText(f.meta, b.x + 12, b.y + 34);
      });
    } else if (getStage() === 2) {
      // Flash progress panel
      ctx.fillStyle = '#1b2230';
      ctx.fillRect(58, 70, 358, 200);
      ctx.strokeStyle = '#4a5f82';
      ctx.lineWidth = 2;
      ctx.strokeRect(58.5, 70.5, 357, 199);

      ctx.fillStyle = '#d7e3f5';
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`FLASHING ${board}_v2.10.ROM`, 237, 114);

      const bar: Box = { x: 88, y: 146, w: 298, h: 32 };
      ctx.fillStyle = '#101520';
      ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
      ctx.fillStyle = '#3d88cc';
      ctx.fillRect(bar.x + 2, bar.y + 2, (bar.w - 4) * (state.flashPct / 100), bar.h - 4);
      ctx.strokeStyle = '#6c8ab5';
      ctx.strokeRect(bar.x + 0.5, bar.y + 0.5, bar.w - 1, bar.h - 1);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(`${Math.round(state.flashPct)}%`, 237, 163);

      ctx.fillStyle = Math.abs(voltPos - bandPos) <= bandHalf ? '#7ee098' : '#ff9b9b';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(
        Math.abs(voltPos - bandPos) <= bandHalf ? '120V UPS STABLE · WRITING...' : 'VOLTAGE DRIFT! HOLD/RELEASE',
        237,
        214,
      );
      ctx.fillStyle = '#9aa8bd';
      ctx.font = '10px Consolas, monospace';
      ctx.fillText('HOLD LEFT-CLICK OR SPACE TO LIFT', 237, 240);

      // Vertical UPS 120V bar on right
      const barX = 482;
      const barY = 58;
      const barW = 54;
      const barH = 228;
      ctx.fillStyle = '#111622';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.strokeStyle = '#5a7194';
      ctx.lineWidth = 2;
      ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, barH - 1);

      const bandTop = barY + (1 - (bandPos + bandHalf)) * barH;
      const bandHeight = bandHalf * 2 * barH;
      ctx.fillStyle = 'rgba(92, 224, 121, 0.36)';
      ctx.fillRect(barX + 2, clamp(bandTop, barY + 2, barY + barH - 4), barW - 4, clamp(bandHeight, 8, barH - 4));
      ctx.strokeStyle = '#5ce079';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(barX + 2, clamp(bandTop, barY + 2, barY + barH - 4), barW - 4, clamp(bandHeight, 8, barH - 4));

      const markerY = barY + (1 - voltPos) * barH;
      ctx.fillStyle = '#ffeaa7';
      ctx.fillRect(barX - 5, markerY - 5, barW + 10, 10);

      ctx.fillStyle = '#d7e3f5';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText('120V', barX + barW / 2, barY - 12);
    } else {
      ctx.fillStyle = '#1d2636';
      ctx.fillRect(92, 72, 456, 220);
      ctx.strokeStyle = '#4e78a8';
      ctx.lineWidth = 2;
      ctx.strokeRect(92.5, 72.5, 455, 219);
      ctx.fillStyle = '#7ee098';
      ctx.font = 'bold 15px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`FLASH COMPLETE · ${board} v2.10`, 320, 118);

      drawBtn(
        ctx,
        BIOS_DEFAULTS_BTN,
        state.defaultsLoaded ? 'OPTIMIZED DEFAULTS LOADED ✓' : 'LOAD OPTIMIZED DEFAULTS',
        {
          disabled: state.defaultsLoaded,
          active: state.defaultsLoaded,
          bg: '#2b4f70',
        },
      );
      drawBtn(
        ctx,
        BIOS_REBOOT_BTN,
        state.rebooted ? 'BIOS v2.10 VERIFIED ✓' : 'SAVE & REBOOT',
        {
          disabled: !state.defaultsLoaded || state.rebooted,
          active: state.rebooted,
          bg: '#2b5e3f',
          border: '#6be893',
        },
      );
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    if (getStage() === 2) {
      const nextHtml = `
        <span>Board: <strong>${board} ${rev}</strong></span>
        <span>Flash: <strong>${Math.round(state.flashPct)}%</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong></span>
      `;
      if (nextHtml !== lastTelemetryHtml) {
        lastTelemetryHtml = nextHtml;
        telemetryEl.innerHTML = nextHtml;
      }
    }

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (ev: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, ev);
    if (statusMsg) {
      statusMsg = '';
      statusTone = 'neutral';
      syncUi();
    }
    if (state.rebooted) return;
    if (getStage() === 2) {
      holding = true;
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore synthetic events
      }
      return;
    }

    if (getStage() === 1) {
      if (pointInBox(pt, BIOS_AC_BTN) && !state.acPlugged) {
        state.acPlugged = true;
        sfx.lock();
        spawnParticles(particles, pt.x, pt.y, 12, ['#5ce079', '#ffeaa7']);
        spawnPopup(popups, pt.x, pt.y - 14, 'AC 120V OK', '#7ee098');
        persist();
        syncUi();
        return;
      }
      for (let i = 0; i < files.length; i += 1) {
        if (pointInBox(pt, BIOS_ROM_BOXES[i]!)) {
          if (!state.acPlugged) {
            addMistake('BROWNOUT GUARD: Plug in AC / UPS power before flashing the BIOS!', pt);
            return;
          }
          const f = files[i]!;
          if (!f.valid) {
            addMistake(f.reason, pt);
            return;
          }
          state.romPicked = true;
          sfx.hit(1);
          spawnPopup(popups, 320, 120, 'ROM VERIFIED!', '#7ee098');
          persist();
          syncUi();
          return;
        }
      }
      return;
    }

    if (getStage() === 3) {
      if (pointInBox(pt, BIOS_DEFAULTS_BTN) && !state.defaultsLoaded) {
        state.defaultsLoaded = true;
        sfx.hit(1);
        spawnPopup(popups, 320, 146, 'DEFAULTS SET', '#74b9ff');
        persist();
        syncUi();
        return;
      }
      if (pointInBox(pt, BIOS_REBOOT_BTN) && state.defaultsLoaded && !state.rebooted) {
        state.rebooted = true;
        statusTone = 'ok';
        sfx.lock();
        spawnParticles(particles, 320, 220, 24, ['#5ce079', '#74b9ff', '#ffeaa7']);
        spawnPopup(popups, 320, 195, 'BIOS v2.10 OK!', '#7ee098');
        persist();
        syncUi();
      }
    }
  };

  const onPointerUp = (ev?: PointerEvent): void => {
    holding = false;
    if (ev && canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
  };

  const onWindowBlur = (): void => {
    holding = false;
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.code === 'Space' && getStage() === 2) {
      ev.preventDefault();
      holding = true;
    }
  };

  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.code === 'Space') holding = false;
  };

  const onCompleteClick = (): void => {
    if (state.rebooted) {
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
// 2. OS INSTALLATION & PARTITIONING (os_install)
// =============================================================================

interface PartitionDef {
  id: string;
  label: string;
  meta: string;
  safeToFormat: boolean;
  reason: string;
}

interface OsInstallState {
  selectedPartId: string | null;
  formatted: boolean;
  installing: boolean;
  installPct: number;
  netPolicyDone: boolean;
  secPolicyDone: boolean;
  verified: boolean;
  mistakes: number;
}

const OS_PART_BOXES: readonly Box[] = [
  { x: 46, y: 66, w: 360, h: 48 },
  { x: 46, y: 122, w: 360, h: 48 },
  { x: 46, y: 178, w: 360, h: 48 },
  { x: 46, y: 234, w: 360, h: 48 },
];
const OS_FORMAT_BTN: Box = { x: 428, y: 108, w: 176, h: 48 };
const OS_START_BTN: Box = { x: 428, y: 178, w: 176, h: 48 };
const OS_CHOICE_BOXES: readonly Box[] = [
  { x: 94, y: 184, w: 452, h: 36 },
  { x: 94, y: 228, w: 452, h: 36 },
  { x: 94, y: 272, w: 452, h: 36 },
];
const OS_VERIFY_BTN: Box = { x: 162, y: 204, w: 316, h: 48 };

export const renderOsInstallPuzzle: PuzzleRenderer = ({
  ticket,
  day,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const rng = seededRng(`${ticket.id}_${day}_osinst`);
  const partitions = seededShuffle<PartitionDef>(
    [
      {
        id: 'efi',
        label: 'Disk 0 · EFI_SYS',
        meta: '512 MB · FAT32 · Bootloader',
        safeToFormat: false,
        reason: 'Blocked! Formatting EFI_SYS destroys the bootloader.',
      },
      {
        id: 'os_corrupt',
        label: 'Disk 0 · PixelOS_Corrupt',
        meta: '256 GB · RAW/ERR · OS Volume',
        safeToFormat: true,
        reason: '',
      },
      {
        id: 'backup',
        label: 'Disk 1 · DATA_BACKUP',
        meta: '1.0 TB · NTFS · User Files',
        safeToFormat: false,
        reason: 'WAIT! Never wipe the 1TB DATA_BACKUP drive!',
      },
      {
        id: 'usb',
        label: 'Disk 2 · IT_USB_INSTALL',
        meta: '32 GB · exFAT · Setup Media',
        safeToFormat: false,
        reason: 'That is your IT bootable installer USB!',
      },
    ],
    rng,
  );

  const netChoices = seededShuffle(
    [
      { label: 'Corp-Domain (Encrypted 802.1X)', ok: true },
      { label: 'Public Guest Wi-Fi (Open)', ok: false },
      { label: 'Skip Network & Local Admin', ok: false },
    ],
    rng,
  );
  const secChoices = seededShuffle(
    [
      { label: 'BitLocker Encryption + Auto-Updates', ok: true },
      { label: 'Disable Firewall & Updates', ok: false },
      { label: 'No Encryption (Fast Boot)', ok: false },
    ],
    rng,
  );

  const summary: TicketFixSummary = {
    rootCause: 'Corrupted PixelOS boot partition requiring clean reinstall',
    actionTaken: 'Formatted PixelOS_Corrupt NTFS safely, applied Corp-Domain & BitLocker',
    verification: 'Fresh desktop loaded & 1TB DATA_BACKUP intact',
  };

  const state: OsInstallState = {
    selectedPartId: typeof savedState.selectedPartId === 'string' ? savedState.selectedPartId : null,
    formatted: Boolean(savedState.formatted),
    installing: Boolean(savedState.installing),
    installPct: typeof savedState.installPct === 'number' ? savedState.installPct : 0,
    netPolicyDone: Boolean(savedState.netPolicyDone),
    secPolicyDone: Boolean(savedState.secPolicyDone),
    verified: Boolean(savedState.verified),
    mistakes: typeof savedState.mistakes === 'number' ? savedState.mistakes : 0,
  };

  const persist = (): void => {
    saveState({ ...state });
  };
  let lastOsTelemetryHtml = '';

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-os-step="1">1. Safe Partitioning</li>
      <li class="puzzle-step" data-os-step="2">2. Install &amp; OOBE Policy</li>
      <li class="puzzle-step" data-os-step="3">3. Verify Desktop &amp; Data</li>
    </ul>
    <div class="puzzle-banner" data-os-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-os-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-os-telemetry></div>
    <div data-os-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--success" data-os-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-os-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-os-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-os-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-os-summary]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-os-complete]');
  const stepEls = [
    container.querySelector<HTMLElement>('[data-os-step="1"]'),
    container.querySelector<HTMLElement>('[data-os-step="2"]'),
    container.querySelector<HTMLElement>('[data-os-step="3"]'),
  ];

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !completeBtn) {
    return () => {};
  }

  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];
  let shakeTime = 0;
  let statusMsg = '';
  let statusTone: 'neutral' | 'warn' | 'ok' = 'neutral';
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();

  const getStage = (): 1 | 2 | 3 => {
    if (!state.installing) return 1;
    if (state.installPct < 100) return 2;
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
      spawnPopup(popups, pt.x, pt.y - 12, 'BLOCKED!', '#ff7675');
    }
    persist();
    syncUi();
  };

  const syncUi = (): void => {
    const stage = getStage();
    stepEls.forEach((el, idx) => {
      if (!el) return;
      el.classList.toggle('is-current', stage === idx + 1 && !state.verified);
      el.classList.toggle('is-done', stage > idx + 1 || state.verified);
    });

    if (statusMsg) {
      bannerEl.textContent = statusMsg;
    } else if (stage === 1) {
      bannerEl.textContent = !state.formatted
        ? 'Stage 1: Select PixelOS_Corrupt (256 GB), click FORMAT NTFS, then START INSTALL.'
        : 'Stage 1: Partition formatted cleanly! Click START INSTALL.';
    } else if (stage === 2) {
      if (state.installPct >= 40 && !state.netPolicyDone) {
        bannerEl.textContent = 'OOBE Prompt (40%): Select the encrypted corporate network policy!';
      } else if (state.installPct >= 80 && !state.secPolicyDone) {
        bannerEl.textContent = 'OOBE Prompt (80%): Select the required security policy!';
      } else {
        bannerEl.textContent = 'Installing PixelOS files... stand by for policy prompts.';
      }
    } else if (!state.verified) {
      bannerEl.textContent = 'Stage 3: Click VERIFY DESKTOP & BACKUP to confirm DATA_BACKUP is intact.';
    } else {
      bannerEl.textContent = 'PixelOS installed cleanly & 1TB DATA_BACKUP preserved!';
    }

    bannerEl.classList.toggle('puzzle-banner--danger', statusTone === 'warn');
    bannerEl.classList.toggle('puzzle-banner--ok', statusTone === 'ok' || state.verified);

    lastOsTelemetryHtml = `
      <span>Install: <strong>${Math.round(state.installPct)}%</strong></span>
      <span>DATA_BACKUP: <strong>INTACT ✓</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong></span>
    `;
    telemetryEl.innerHTML = lastOsTelemetryHtml;

    if (state.verified) {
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

    if (getStage() === 2) {
      const pausedAtNet = state.installPct >= 40 && !state.netPolicyDone;
      const pausedAtSec = state.installPct >= 80 && !state.secPolicyDone;
      if (!pausedAtNet && !pausedAtSec) {
        const prev = state.installPct;
        const cap = !state.netPolicyDone ? 40 : !state.secPolicyDone ? 80 : 100;
        state.installPct = Math.min(cap, state.installPct + dt * 26);
        if (
          (prev < 40 && state.installPct >= 40) ||
          (prev < 80 && state.installPct >= 80) ||
          (prev < 100 && state.installPct >= 100)
        ) {
          sfx.hit(1);
          persist();
          syncUi();
        }
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    ctx.save();
    if (shakeTime > 0) {
      ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    }

    drawDarkBg(ctx);
    drawTag(ctx, 18, 12, 'PIXELOS SETUP · v4.2', '#1d3752', '#a8d8ff');
    drawTag(ctx, 428, 12, 'PROTECT DATA_BACKUP!', '#523426', '#ffd199');

    if (getStage() === 1) {
      partitions.forEach((p, i) => {
        const b = OS_PART_BOXES[i]!;
        const sel = state.selectedPartId === p.id;
        const formattedHere = p.safeToFormat && state.formatted;
        ctx.fillStyle = formattedHere ? '#1f4534' : sel ? '#2b476b' : '#202838';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = formattedHere ? '#5ce079' : sel ? '#74b9ff' : '#4a5a75';
        ctx.lineWidth = sel || formattedHere ? 2 : 1.5;
        ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
        ctx.fillStyle = '#eef4ff';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(formattedHere ? 'Disk 0 · PixelOS_Clean (NTFS ✓)' : p.label, b.x + 12, b.y + 17);
        ctx.fillStyle = '#a4b6cf';
        ctx.font = '10px Consolas, monospace';
        ctx.fillText(formattedHere ? '256 GB · NTFS · Ready for OS' : p.meta, b.x + 12, b.y + 34);
      });

      drawBtn(ctx, OS_FORMAT_BTN, state.formatted ? 'FORMATTED ✓' : 'FORMAT NTFS', {
        disabled: state.formatted || !state.selectedPartId,
        bg: '#664026',
        border: '#ffa94d',
        active: state.formatted,
      });
      drawBtn(ctx, OS_START_BTN, 'START INSTALL', {
        disabled: !state.formatted,
        bg: '#2b5e3f',
        border: '#6be893',
      });
    } else if (getStage() === 2) {
      ctx.fillStyle = '#1d2536';
      ctx.fillRect(58, 62, 524, 96);
      ctx.strokeStyle = '#4e6f9c';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(58.5, 62.5, 523, 95);
      ctx.fillStyle = '#eef4ff';
      ctx.font = 'bold 13px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('INSTALLING PIXELOS ON DISK 0 (256 GB NTFS)', 320, 92);

      const bar: Box = { x: 94, y: 112, w: 452, h: 28 };
      ctx.fillStyle = '#101520';
      ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
      ctx.fillStyle = '#48a868';
      ctx.fillRect(bar.x + 2, bar.y + 2, (bar.w - 4) * (state.installPct / 100), bar.h - 4);
      ctx.strokeStyle = '#6c8ab5';
      ctx.strokeRect(bar.x + 0.5, bar.y + 0.5, bar.w - 1, bar.h - 1);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(`${Math.round(state.installPct)}%`, 320, 127);

      const netPrompt = state.installPct >= 40 && !state.netPolicyDone;
      const secPrompt = state.installPct >= 80 && !state.secPolicyDone;
      if (netPrompt || secPrompt) {
        const list = netPrompt ? netChoices : secChoices;
        ctx.fillStyle = '#ffeaa7';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.fillText(
          netPrompt ? 'OOBE: Choose Network Policy' : 'OOBE: Choose Security Policy',
          320,
          172,
        );
        list.forEach((c, idx) => {
          drawBtn(ctx, OS_CHOICE_BOXES[idx]!, c.label, { bg: '#273a57' });
        });
      }
    } else {
      ctx.fillStyle = '#1b2c3d';
      ctx.fillRect(92, 74, 456, 206);
      ctx.strokeStyle = '#5ce079';
      ctx.lineWidth = 2;
      ctx.strokeRect(92.5, 74.5, 455, 205);
      ctx.fillStyle = '#7ee098';
      ctx.font = 'bold 15px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PIXELOS 4.2 INSTALL COMPLETE (100%)', 320, 118);
      ctx.fillStyle = '#c8dbf5';
      ctx.font = '12px Consolas, monospace';
      ctx.fillText('Domain: Corp-Domain (Encrypted) · BitLocker ON', 320, 150);
      ctx.fillText('Disk 1 · DATA_BACKUP (1.0 TB) · Untouched', 320, 174);
      drawBtn(
        ctx,
        OS_VERIFY_BTN,
        state.verified ? 'VERIFIED — READY ✓' : 'VERIFY DESKTOP & BACKUP',
        { disabled: state.verified, active: state.verified, bg: '#2b5e3f', border: '#6be893' },
      );
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    if (getStage() === 2) {
      const nextHtml = `
        <span>Install: <strong>${Math.round(state.installPct)}%</strong></span>
        <span>DATA_BACKUP: <strong>INTACT ✓</strong></span>
        <span>Mistakes: <strong>${state.mistakes}</strong></span>
      `;
      if (nextHtml !== lastOsTelemetryHtml) {
        lastOsTelemetryHtml = nextHtml;
        telemetryEl.innerHTML = nextHtml;
      }
    }

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (ev: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, ev);
    if (statusMsg) {
      statusMsg = '';
      statusTone = 'neutral';
      syncUi();
    }
    if (state.verified) return;

    if (getStage() === 1) {
      if (!state.formatted) {
        for (let i = 0; i < partitions.length; i += 1) {
          if (pointInBox(pt, OS_PART_BOXES[i]!)) {
            state.selectedPartId = partitions[i]!.id;
            sfx.hit(1);
            persist();
            syncUi();
            return;
          }
        }
      }
      if (pointInBox(pt, OS_FORMAT_BTN) && state.selectedPartId && !state.formatted) {
        const chosen = partitions.find((p) => p.id === state.selectedPartId);
        if (!chosen || !chosen.safeToFormat) {
          addMistake(chosen?.reason ?? 'Select the corrupt OS partition first!', pt);
          return;
        }
        state.formatted = true;
        sfx.lock();
        spawnParticles(particles, pt.x, pt.y, 14, ['#5ce079', '#ffeaa7']);
        spawnPopup(popups, 220, 160, 'NTFS CLEAN!', '#7ee098');
        persist();
        syncUi();
        return;
      }
      if (pointInBox(pt, OS_START_BTN) && state.formatted) {
        state.installing = true;
        sfx.hit(1);
        persist();
        syncUi();
      }
      return;
    }

    if (getStage() === 2) {
      const netPrompt = state.installPct >= 40 && !state.netPolicyDone;
      const secPrompt = state.installPct >= 80 && !state.secPolicyDone;
      if (netPrompt || secPrompt) {
        const list = netPrompt ? netChoices : secChoices;
        for (let i = 0; i < list.length; i += 1) {
          if (pointInBox(pt, OS_CHOICE_BOXES[i]!)) {
            if (!list[i]!.ok) {
              addMistake(
                netPrompt
                  ? 'Insecure network policy! Office PCs must join Corp-Domain (Encrypted).'
                  : 'Security violation! Enable BitLocker Encryption + Auto-Updates.',
                pt,
              );
              return;
            }
            if (netPrompt) state.netPolicyDone = true;
            else state.secPolicyDone = true;
            sfx.lock();
            spawnPopup(popups, 320, 175, 'POLICY OK ✓', '#7ee098');
            persist();
            syncUi();
            return;
          }
        }
      }
      return;
    }

    if (getStage() === 3 && pointInBox(pt, OS_VERIFY_BTN)) {
      state.verified = true;
      statusTone = 'ok';
      sfx.lock();
      spawnParticles(particles, 320, 200, 26, ['#5ce079', '#74b9ff', '#ffeaa7']);
      spawnPopup(popups, 320, 180, 'DESKTOP OK!', '#7ee098');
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
  completeBtn.addEventListener('click', onCompleteClick);

  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    completeBtn.removeEventListener('click', onCompleteClick);
  };
};
