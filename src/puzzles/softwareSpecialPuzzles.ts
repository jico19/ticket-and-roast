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

// --- Phishing Email Inspector ---
interface EmailSample {
  from: string;
  subject: string;
  link: string;
  body: string;
  phish: boolean;
}

const EMAIL_POOL: readonly EmailSample[] = [
  {
    from: 'hr-payroll@verify-urgent.ru',
    subject: 'URGENT: Update Bank Now or Miss Pay!',
    link: 'http://pixel-payroll.verify-urgent.ru/login',
    body: 'Click immediately to re-enter your password & bank PIN.',
    phish: true,
  },
  {
    from: 'it-sup0rt@freemail.xyz',
    subject: 'You Won a $500 Gift Card Bonus!!',
    link: 'http://claim-bonus-free.xyz/redeem',
    body: 'Reply with your office login to claim before midnight!',
    phish: true,
  },
  {
    from: 'ceo-reyes@p1xeloffice.co',
    subject: 'Wire Transfer Needed ASAP (Secret)',
    link: 'http://wire-portal.p1xeloffice.co/pay',
    body: 'In a meeting. Buy 6 gift cards and send codes now.',
    phish: true,
  },
  {
    from: 'reyes@pixeloffice.com',
    subject: 'Q3 Board Meeting Notes',
    link: 'https://intranet.pixeloffice.com/q3-notes',
    body: 'Hi team, agenda slides are ready for Thursday at 2 PM.',
    phish: false,
  },
  {
    from: 'ken@pixeloffice.com',
    subject: 'Re: Office Supply Order',
    link: 'https://intranet.pixeloffice.com/supplies',
    body: 'Added two extra boxes of sticky notes and blue pens.',
    phish: false,
  },
  {
    from: 'mara@pixeloffice.com',
    subject: 'Welcome Toby — Lunch Friday!',
    link: 'https://intranet.pixeloffice.com/events',
    body: 'We are ordering pizza in the breakroom at noon Friday.',
    phish: false,
  },
];

const QUARANTINE_BTN: Box = { x: 64, y: 266, w: 236, h: 40 };
const APPROVE_BTN: Box = { x: 340, y: 266, w: 236, h: 40 };

export const renderPhishingPuzzle: PuzzleRenderer = ({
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
  const rng = seededRng(`${ticket.id}_${day}_phish`);
  const summary: TicketFixSummary = {
    rootCause: 'Phishing & Spoofed Emails in Inbox',
    actionTaken: 'Inspected & Quarantined 3 Phishing Emails',
    verification: 'Inbox Cleared — Legit Mail Preserved',
  };

  const state = {
    clearedCount: clamp(typeof savedState.clearedCount === 'number' ? Math.floor(savedState.clearedCount) : 0, 0, EMAIL_POOL.length),
    fixed: Boolean(savedState.fixed),
    verified: Boolean(savedState.verified),
    mistakes: Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0),
  };

  // Seeded shuffle of remaining emails (restore exact queue order on reopen)
  const queue: EmailSample[] = (() => {
    if (Array.isArray(savedState.queueIds) && !state.fixed) {
      const byFrom = new Map<string, EmailSample>(EMAIL_POOL.map((e) => [e.from, e]));
      const restored = savedState.queueIds
        .filter((id): id is string => typeof id === 'string')
        .map((id) => byFrom.get(id))
        .filter((e): e is EmailSample => e !== undefined);
      if (restored.length > 0) return restored;
    }
    const shuffled = EMAIL_POOL.slice();
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = shuffled[i]!;
      shuffled[i] = shuffled[j]!;
      shuffled[j] = tmp;
    }
    shuffled.splice(0, state.clearedCount);
    return shuffled;
  })();

  const maxTimer = Math.max(7.5, 11.5 - (diff.speedMult - 1) * 8);
  let emailTimer = maxTimer;
  let combo = 0;
  let hint = '';
  let shakeTime = 0;
  let shakeIntensity = 0;
  let lastSummaryShown = false;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let lastTelemetrySync = 0;
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  const persist = (): void => {
    saveState({
      clearedCount: state.clearedCount,
      fixed: state.fixed,
      verified: state.verified,
      mistakes: state.mistakes,
      queueIds: queue.map((e) => e.from),
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-ph-step="1">1. Inspect &amp; Sort 6 Emails</li>
      <li class="puzzle-step" data-ph-step="2">2. Confirm Healthy Status</li>
    </ul>
    <div class="puzzle-banner" data-ph-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-ph-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-ph-telemetry></div>
    <div data-ph-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--primary" data-ph-verify disabled>
        Confirm Healthy Status
      </button>
      <button type="button" class="puzzle-btn puzzle-btn--success" data-ph-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-ph-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-ph-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-ph-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-ph-summary]');
  const verifyBtn = container.querySelector<HTMLButtonElement>('[data-ph-verify]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-ph-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-ph-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-ph-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !verifyBtn || !completeBtn) {
    throw new Error('Failed to mount Phishing Inspector puzzle.');
  }

  const syncTelemetry = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    telemetryEl.innerHTML = `
      <span>Sorted: <strong>${state.clearedCount} / ${EMAIL_POOL.length}</strong></span>
      <span>Combo: <strong>x${combo}</strong></span>
      <span>Timer: <strong>${state.fixed ? 'DONE' : `${emailTimer.toFixed(1)}s`}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  const syncUi = (): void => {
    step1El?.classList.toggle('is-done', state.fixed);
    step1El?.classList.toggle('is-current', !state.fixed);
    step2El?.classList.toggle('is-done', state.verified);
    step2El?.classList.toggle('is-current', state.fixed && !state.verified);

    bannerEl.textContent =
      hint ||
      (!state.fixed
        ? 'Check sender domain & links! Press [Q] / Quarantine Phish or [A] / Approve Safe.'
        : !state.verified
          ? 'All 6 emails classified! Click Confirm Healthy Status (or press Space).'
          : 'Inbox clean! Review your grade and complete repair.');
    bannerEl.className = `puzzle-banner${state.verified ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', !state.fixed);
    syncTelemetry();

    verifyBtn.disabled = !state.fixed || state.verified;
    verifyBtn.textContent = state.verified ? 'Status Verified' : 'Confirm Healthy Status';
    completeBtn.disabled = !state.verified;

    if (state.verified && !lastSummaryShown) {
      lastSummaryShown = true;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    }
  };

  const classifyCurrent = (markPhish: boolean): void => {
    if (state.fixed || queue.length === 0) return;
    const current = queue[0]!;
    if (markPhish === current.phish) {
      queue.shift();
      state.clearedCount += 1;
      combo += 1;
      emailTimer = maxTimer;
      hint = '';
      sfx.hit(combo - 1);
      spawnParticles(particles, markPhish ? 182 : 458, 286, 14, ['#5ce079', '#ffe07d']);
      spawnPopup(
        popups,
        320,
        118,
        markPhish ? 'QUARANTINED ✓' : 'APPROVED ✓',
        '#85f29f',
        0.9,
      );
      if (queue.length === 0) {
        state.fixed = true;
        sfx.lock();
        spawnPopup(popups, 320, 152, 'INBOX SECURED!', '#ffe07d', 1.25);
      }
    } else {
      state.mistakes += 1;
      combo = 0;
      emailTimer = maxTimer;
      queue.push(queue.shift()!);
      hint = current.phish
        ? `Missed red flag! Look at sender "${current.from}" — that's phishing!`
        : `False alarm! "${current.from}" is a legit @pixeloffice.com coworker.`;
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 320, 118, current.phish ? 'PHISH SLIPPED!' : 'FALSE ALARM!', '#ff9c94', 1.0);
    }
    persist();
    syncUi();
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05);
    lastTs = ts;
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    if (!state.fixed && queue.length > 0) {
      emailTimer -= dt;
      if (emailTimer <= 0) {
        state.mistakes += 1;
        combo = 0;
        emailTimer = maxTimer;
        queue.push(queue.shift()!);
        hint = 'Email review timed out — re-queued at the end of the stack!';
        sfx.miss();
        triggerShake(6, 0.24);
        spawnPopup(popups, 320, 118, 'TIMED OUT!', '#ff9c94', 0.9);
        persist();
        syncUi();
      }
    }

    updateParticles(particles, dt);
    updatePopups(popups, dt);

    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    ctx.fillStyle = '#1b262d';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = '#2d4552';
    ctx.fillRect(18, 18, CANVAS_W - 36, CANVAS_H - 36);
    ctx.strokeStyle = '#121a1f';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, CANVAS_W - 36, CANVAS_H - 36);

    ctx.fillStyle = '#1c2b33';
    ctx.fillRect(24, 24, CANVAS_W - 48, 30);
    drawLed(ctx, 42, 39, state.fixed ? 'green' : 'amber', 5);
    ctx.fillStyle = '#e8f5fa';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText('PixelOS Mail — Security Inspector', 58, 43);
    drawTag(ctx, 492, 29, `${state.clearedCount} / ${EMAIL_POOL.length} DONE`, '#14262e', '#ffe07d');

    if (!state.fixed && queue.length > 0) {
      const cur = queue[0]!;
      // Timer bar
      const pct = clamp(emailTimer / maxTimer, 0, 1);
      ctx.fillStyle = '#141a1e';
      ctx.fillRect(46, 68, 548, 10);
      ctx.fillStyle = pct < 0.3 ? '#e8584d' : pct < 0.6 ? '#f5be49' : '#5ce079';
      ctx.fillRect(48, 70, Math.round(544 * pct), 6);

      // Email card
      ctx.fillStyle = '#f8f4ea';
      ctx.fillRect(46, 88, 548, 162);
      ctx.strokeStyle = '#3b4e59';
      ctx.lineWidth = 3;
      ctx.strokeRect(46, 88, 548, 162);

      ctx.fillStyle = '#e8e0cf';
      ctx.fillRect(48, 90, 544, 52);
      ctx.fillStyle = '#24180f';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(`FROM: ${cur.from}`, 62, 112);
      ctx.fillText(`SUBJ: ${cur.subject}`, 62, 132);

      // Link preview box
      ctx.fillStyle = '#232c33';
      ctx.fillRect(62, 156, 516, 30);
      ctx.fillStyle = '#8ad4ff';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(`LINK: ${cur.link}`, 74, 175);

      // Body
      ctx.fillStyle = '#36291f';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(cur.body, 62, 218);

      // Action buttons
      ctx.fillStyle = '#b84239';
      ctx.fillRect(QUARANTINE_BTN.x, QUARANTINE_BTN.y, QUARANTINE_BTN.w, QUARANTINE_BTN.h);
      ctx.strokeStyle = '#5c1d18';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(QUARANTINE_BTN.x, QUARANTINE_BTN.y, QUARANTINE_BTN.w, QUARANTINE_BTN.h);
      ctx.fillStyle = '#fff5f2';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('[Q] QUARANTINE (PHISH)', QUARANTINE_BTN.x + QUARANTINE_BTN.w / 2, QUARANTINE_BTN.y + 24);

      ctx.fillStyle = '#3d8553';
      ctx.fillRect(APPROVE_BTN.x, APPROVE_BTN.y, APPROVE_BTN.w, APPROVE_BTN.h);
      ctx.strokeStyle = '#1e4a2b';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(APPROVE_BTN.x, APPROVE_BTN.y, APPROVE_BTN.w, APPROVE_BTN.h);
      ctx.fillStyle = '#f2fff5';
      ctx.fillText('[A] APPROVE (SAFE)', APPROVE_BTN.x + APPROVE_BTN.w / 2, APPROVE_BTN.y + 24);
      ctx.textAlign = 'left';
    } else {
      drawTag(ctx, 184, 152, 'ALL 6 EMAILS VERIFIED · INBOX CLEAN', '#143322', '#85f29f');
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    if (!state.fixed && performance.now() - lastTelemetrySync >= 140) {
      lastTelemetrySync = performance.now();
      syncTelemetry();
    }

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (state.fixed) return;
    const pt = getCanvasPoint(canvas, event);
    if (pointInBox(pt, QUARANTINE_BTN)) {
      classifyCurrent(true);
    } else if (pointInBox(pt, APPROVE_BTN)) {
      classifyCurrent(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!state.fixed) {
      if (event.code === 'KeyQ') {
        event.preventDefault();
        classifyCurrent(true);
      } else if (event.code === 'KeyA') {
        event.preventDefault();
        classifyCurrent(false);
      }
      return;
    }
    if (event.code === 'Space' && !state.verified) {
      event.preventDefault();
      state.verified = true;
      sfx.lock();
      persist();
      syncUi();
    }
  };

  const onVerifyClick = (): void => {
    if (state.fixed && !state.verified) {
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

// --- BIOS Boot-Order Fixer ---
interface BootEntry {
  id: 'pxe' | 'usb' | 'nvme' | 'dvd';
  label: string;
  disabled: boolean;
}

const BIOS_UP_BTN: Box = { x: 424, y: 84, w: 170, h: 36 };
const BIOS_DOWN_BTN: Box = { x: 424, y: 128, w: 170, h: 36 };
const BIOS_DIS_BTN: Box = { x: 424, y: 172, w: 170, h: 36 };
const BIOS_SAVE_BTN: Box = { x: 424, y: 224, w: 170, h: 42 };
const BIOS_POST_BAR: Box = { x: 112, y: 214, w: 416, h: 38 };

export const renderBiosBootPuzzle: PuzzleRenderer = ({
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
  const rng = seededRng(`${ticket.id}_${day}_bios`);
  const summary: TicketFixSummary = {
    rootCause: 'Corrupted BIOS Boot Order (PXE First)',
    actionTaken: 'Set NVMe0 SSD to #1, Disabled PXE & Verified POST',
    verification: 'BIOS Checksum OK — OS Booted Cleanly',
  };

  const zoneWidth = clamp(0.22 * diff.zoneMult, 0.15, 0.28);
  const zoneStart = clamp(0.12 + rng() * (0.76 - zoneWidth), 0.12, 0.88 - zoneWidth);
  const postSpeed = 1.18 * diff.speedMult;

  const state = {
    orderSaved: Boolean(savedState.orderSaved),
    fixed: Boolean(savedState.fixed),
    verified: Boolean(savedState.verified),
    mistakes: Math.max(0, typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0),
  };

  const defaultEntries: BootEntry[] = [
    { id: 'pxe', label: 'Network PXE [BAD]', disabled: state.orderSaved },
    { id: 'usb', label: 'USB Flash (Empty)', disabled: false },
    { id: 'nvme', label: 'NVMe0: PixelOS SSD', disabled: false },
    { id: 'dvd', label: 'DVD-ROM Drive', disabled: false },
  ];
  const entries: BootEntry[] = (() => {
    if (Array.isArray(savedState.entryOrder)) {
      const byId = new Map<string, BootEntry>(defaultEntries.map((e) => [e.id, e]));
      const restored: BootEntry[] = [];
      for (const item of savedState.entryOrder) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as { id?: unknown; disabled?: unknown };
        const base = typeof rec.id === 'string' ? byId.get(rec.id) : undefined;
        if (base) {
          restored.push({ ...base, disabled: Boolean(rec.disabled) });
          byId.delete(base.id);
        }
      }
      if (restored.length === defaultEntries.length) return restored;
    }
    if (state.orderSaved) {
      defaultEntries.sort((a, b) => (a.id === 'nvme' ? -1 : b.id === 'nvme' ? 1 : 0));
    }
    return defaultEntries;
  })();
  let selectedIdx = 0;
  let cursor = 0;
  let cursorDir = 1;
  let postGrace = 0;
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
      orderSaved: state.orderSaved,
      fixed: state.fixed,
      verified: state.verified,
      mistakes: state.mistakes,
      entryOrder: entries.map((e) => ({ id: e.id, disabled: e.disabled })),
    });
  };

  const triggerShake = (intensity: number, duration = 0.24): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  container.innerHTML = `
    <ul class="puzzle-step-list">
      <li class="puzzle-step" data-bi-step="1">1. Fix Boot Order &amp; POST</li>
      <li class="puzzle-step" data-bi-step="2">2. Confirm Healthy Status</li>
    </ul>
    <div class="puzzle-banner" data-bi-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-bi-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-bi-telemetry></div>
    <div data-bi-summary></div>
    <div class="puzzle-actions">
      <button type="button" class="puzzle-btn puzzle-btn--primary" data-bi-verify disabled>
        Confirm Healthy Status
      </button>
      <button type="button" class="puzzle-btn puzzle-btn--success" data-bi-complete disabled>
        Complete Repair
      </button>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-bi-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-bi-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-bi-telemetry]');
  const summaryEl = container.querySelector<HTMLElement>('[data-bi-summary]');
  const verifyBtn = container.querySelector<HTMLButtonElement>('[data-bi-verify]');
  const completeBtn = container.querySelector<HTMLButtonElement>('[data-bi-complete]');
  const step1El = container.querySelector<HTMLElement>('[data-bi-step="1"]');
  const step2El = container.querySelector<HTMLElement>('[data-bi-step="2"]');

  if (!canvas || !ctx || !bannerEl || !telemetryEl || !summaryEl || !verifyBtn || !completeBtn) {
    throw new Error('Failed to mount BIOS Boot puzzle.');
  }

  const syncUi = (): void => {
    const { grade } = getRepairGrade(state.mistakes);
    step1El?.classList.toggle('is-done', state.fixed);
    step1El?.classList.toggle('is-current', !state.fixed);
    step2El?.classList.toggle('is-done', state.verified);
    step2El?.classList.toggle('is-current', state.fixed && !state.verified);

    bannerEl.textContent =
      hint ||
      (!state.orderSaved
        ? 'Put NVMe0: PixelOS SSD at #1, DISABLE Network PXE, then click SAVE & BOOT!'
        : !state.fixed
          ? 'Tap Click or Space inside the green [POST] window to lock BIOS checksum!'
          : !state.verified
            ? 'OS booted cleanly! Click Confirm Healthy Status (or press Space).'
            : 'System healthy! Review your grade and complete repair.');
    bannerEl.className = `puzzle-banner${state.verified ? ' puzzle-banner--ok' : ''}`;
    canvas.classList.toggle('is-interactive', !state.fixed);

    telemetryEl.innerHTML = `
      <span>Boot #1: <strong>${entries[0]?.label ?? '—'}</strong></span>
      <span>BIOS: <strong>${state.fixed ? 'POST OK' : state.orderSaved ? 'CHECKSUM' : 'EDITING'}</strong></span>
      <span>Mistakes: <strong>${state.mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;

    verifyBtn.disabled = !state.fixed || state.verified;
    verifyBtn.textContent = state.verified ? 'Status Verified' : 'Confirm Healthy Status';
    completeBtn.disabled = !state.verified;

    if (state.verified && !lastSummaryShown) {
      lastSummaryShown = true;
      summaryEl.innerHTML = buildFixSummaryHtml(summary, state.mistakes);
    }
  };

  const moveSelected = (delta: -1 | 1): void => {
    if (state.orderSaved) return;
    const next = selectedIdx + delta;
    if (next < 0 || next >= entries.length) return;
    const tmp = entries[selectedIdx]!;
    entries[selectedIdx] = entries[next]!;
    entries[next] = tmp;
    selectedIdx = next;
    sfx.hit(0);
    persist();
    syncUi();
  };

  const toggleDisableSelected = (): void => {
    if (state.orderSaved) return;
    const cur = entries[selectedIdx];
    if (!cur) return;
    cur.disabled = !cur.disabled;
    sfx.hit(0);
    persist();
    syncUi();
  };

  const saveBiosOrder = (): void => {
    if (state.orderSaved) return;
    const first = entries[0];
    const pxe = entries.find((e) => e.id === 'pxe');
    if (first?.id === 'nvme' && !first.disabled && pxe?.disabled) {
      state.orderSaved = true;
      hint = '';
      cursor = 0;
      cursorDir = 1;
      postGrace = 0.35;
      sfx.lock();
      spawnPopup(popups, 320, 128, 'BOOT ORDER SAVED!', '#85f29f', 1.0);
      persist();
      syncUi();
    } else {
      state.mistakes += 1;
      hint =
        first?.id !== 'nvme' || first.disabled
          ? 'NVMe0: PixelOS SSD must be enabled and moved to slot #1!'
          : 'Disable rogue Network PXE before saving!';
      sfx.miss();
      triggerShake(6, 0.24);
      spawnPopup(popups, 320, 128, 'INVALID BOOT ORDER!', '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const attemptPostLock = (): void => {
    if (!state.orderSaved || state.fixed || postGrace > 0) return;
    const hit = isTimingHit(cursor, zoneStart, zoneWidth, BIOS_POST_BAR.w);
    const cx = BIOS_POST_BAR.x + cursor * BIOS_POST_BAR.w;
    if (hit) {
      state.fixed = true;
      hint = '';
      sfx.lock();
      spawnParticles(particles, cx, BIOS_POST_BAR.y + 18, 22, ['#5ce079', '#ffe07d', '#fffdf8']);
      spawnPopup(popups, 320, 152, 'POST OK · OS BOOTED!', '#85f29f', 1.25);
      persist();
      syncUi();
    } else {
      state.mistakes += 1;
      hint = 'POST checksum missed — tap Click or Space inside the green window!';
      sfx.tear();
      triggerShake(7, 0.24);
      spawnParticles(particles, cx, BIOS_POST_BAR.y + 18, 12, ['#ff695e', '#f5be49']);
      spawnPopup(popups, 320, 198, 'CHECKSUM RETRY!', '#ff9c94', 0.9);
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

    if (state.orderSaved && !state.fixed) {
      if (postGrace > 0) postGrace = Math.max(0, postGrace - dt);
      cursor += cursorDir * postSpeed * dt;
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

    // Classic Blue PixelBIOS
    ctx.fillStyle = '#0d2f7a';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.strokeStyle = '#c8d8ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, CANVAS_W - 36, CANVAS_H - 36);

    ctx.fillStyle = '#c8d8ff';
    ctx.fillRect(20, 20, CANVAS_W - 40, 32);
    ctx.fillStyle = '#0d2f7a';
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.fillText('PixelBIOS Setup Utility v4.2 — Boot Priority', 36, 40);

    if (!state.orderSaved) {
      entries.forEach((entry, idx) => {
        const y = 84 + idx * 46;
        const selected = idx === selectedIdx;
        ctx.fillStyle = selected ? '#d9e6ff' : '#133e9e';
        ctx.fillRect(46, y, 354, 38);
        ctx.strokeStyle = selected ? '#ffe07d' : '#7ba0f0';
        ctx.lineWidth = selected ? 3 : 1.5;
        ctx.strokeRect(46, y, 354, 38);

        ctx.fillStyle = selected ? '#0d2f7a' : entry.disabled ? '#9db0d9' : '#ffffff';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.fillText(`#${idx + 1}  ${entry.label}`, 60, y + 23);

        ctx.textAlign = 'right';
        ctx.fillStyle = entry.disabled ? (selected ? '#9e2620' : '#ffaaa3') : selected ? '#166134' : '#85f29f';
        ctx.fillText(entry.disabled ? '[DISABLED]' : '[ENABLED]', 388, y + 23);
        ctx.textAlign = 'left';
      });

      const drawBiosBtn = (box: Box, label: string, bg: string): void => {
        ctx.fillStyle = bg;
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.strokeRect(box.x, box.y, box.w, box.h);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 4);
        ctx.textAlign = 'left';
      };
      drawBiosBtn(BIOS_UP_BTN, '▲ MOVE UP', '#1d54c2');
      drawBiosBtn(BIOS_DOWN_BTN, '▼ MOVE DOWN', '#1d54c2');
      drawBiosBtn(BIOS_DIS_BTN, '[D] TOGGLE ENABLE', '#9e531d');
      drawBiosBtn(BIOS_SAVE_BTN, 'SAVE & BOOT →', '#2b854b');

      ctx.fillStyle = '#d9e6ff';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText('Goal: #1 NVMe0: PixelOS SSD (Enabled)  ·  Network PXE (Disabled)', 46, 296);
    } else if (!state.fixed) {
      drawTag(ctx, 186, 108, 'BIOS CHECKSUM & POST VERIFICATION', '#081d4f', '#ffe07d');
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Booting from NVMe0: PixelOS SSD (PXE Disabled)...', 320, 174);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#081a45';
      ctx.fillRect(BIOS_POST_BAR.x, BIOS_POST_BAR.y, BIOS_POST_BAR.w, BIOS_POST_BAR.h);
      const zx = BIOS_POST_BAR.x + Math.round(zoneStart * BIOS_POST_BAR.w);
      const zw = Math.round(zoneWidth * BIOS_POST_BAR.w);
      ctx.fillStyle = '#2e7a43';
      ctx.fillRect(zx, BIOS_POST_BAR.y + 3, zw, BIOS_POST_BAR.h - 6);
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(zx + 4, BIOS_POST_BAR.y + 6, Math.max(4, zw - 8), BIOS_POST_BAR.h - 12);
      ctx.strokeStyle = '#c8d8ff';
      ctx.lineWidth = 3;
      ctx.strokeRect(BIOS_POST_BAR.x, BIOS_POST_BAR.y, BIOS_POST_BAR.w, BIOS_POST_BAR.h);

      const cx = BIOS_POST_BAR.x + cursor * BIOS_POST_BAR.w;
      ctx.fillStyle = '#ffe88a';
      ctx.fillRect(cx - 5, BIOS_POST_BAR.y - 6, 10, BIOS_POST_BAR.h + 12);
      ctx.strokeStyle = '#291d05';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 5, BIOS_POST_BAR.y - 6, 10, BIOS_POST_BAR.h + 12);

      ctx.fillStyle = '#d9e6ff';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CLICK CANVAS  OR  PRESS SPACE  IN THE GREEN [POST] ZONE', 320, 286);
      ctx.textAlign = 'left';
    } else {
      drawTag(ctx, 184, 152, 'POST OK — PIXELOS SSD BOOTED!', '#143322', '#85f29f');
    }

    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const pt = getCanvasPoint(canvas, event);
    if (!state.orderSaved) {
      for (let i = 0; i < entries.length; i += 1) {
        const box: Box = { x: 46, y: 84 + i * 46, w: 354, h: 38 };
        if (pointInBox(pt, box)) {
          selectedIdx = i;
          sfx.hit(0);
          syncUi();
          return;
        }
      }
      if (pointInBox(pt, BIOS_UP_BTN)) moveSelected(-1);
      else if (pointInBox(pt, BIOS_DOWN_BTN)) moveSelected(1);
      else if (pointInBox(pt, BIOS_DIS_BTN)) toggleDisableSelected();
      else if (pointInBox(pt, BIOS_SAVE_BTN)) saveBiosOrder();
      return;
    }
    if (!state.fixed) attemptPostLock();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'ArrowUp' || event.code === 'ArrowDown' || event.code === 'Space') {
      if (!state.verified) event.preventDefault();
    }
    if (event.repeat) return;

    if (!state.orderSaved) {
      if (event.code === 'ArrowUp' || event.code === 'KeyW') moveSelected(-1);
      else if (event.code === 'ArrowDown' || event.code === 'KeyS') moveSelected(1);
      else if (event.code === 'KeyD' || event.code === 'Space') toggleDisableSelected();
      else if (event.code === 'Enter') saveBiosOrder();
      return;
    }
    if (event.code === 'Space') {
      if (!state.fixed) attemptPostLock();
      else if (!state.verified) {
        state.verified = true;
        sfx.lock();
        persist();
        syncUi();
      }
    }
  };

  const onVerifyClick = (): void => {
    if (state.fixed && !state.verified) {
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
