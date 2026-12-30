import type { TicketFixSummary } from '../types/ticket';

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LedColor = 'green' | 'amber' | 'red' | 'off';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  rotate?: number;
  vRot?: number;
  rect?: boolean;
}

export interface FloatingPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface ParticleOptions {
  speed?: number;
  gravity?: number;
  size?: number;
  rect?: boolean;
  life?: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isTimingHit(
  cursor: number,
  zoneStart: number,
  zoneWidth: number,
  barWidthPx = 416,
): boolean {
  // Cursor is 8-10px wide visually (±5px) + small frame-latency cushion so any visible overlap hits
  const edgePad = 10 / Math.max(200, barWidthPx);
  return cursor >= zoneStart - edgePad && cursor <= zoneStart + zoneWidth + edgePad;
}

export function getRepairGrade(mistakes: number): { grade: 'S' | 'A' | 'B'; label: string } {
  if (mistakes <= 0) return { grade: 'S', label: 'Flawless' };
  if (mistakes <= 2) return { grade: 'A', label: 'Clean Fix' };
  return { grade: 'B', label: 'Got It Done' };
}

export function getDayDifficulty(
  day: number,
  hasToolkit = false,
): {
  speedMult: number;
  zoneMult: number;
  spawnMult: number;
} {
  const step = clamp(Math.floor(day) - 1, 0, 5);
  return {
    speedMult: 1.0 + step * 0.06,
    zoneMult: (0.96 - step * 0.03) * (hasToolkit ? 1.12 : 1.0),
    spawnMult: 1.0 + step * 0.05,
  };
}

export function seededRng(seedText: string): () => number {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function spawnParticles(
  list: Particle[],
  x: number,
  y: number,
  count: number,
  colors: readonly string[],
  opts?: ParticleOptions,
): void {
  const baseSpeed = opts?.speed ?? 120;
  const gravity = opts?.gravity ?? 210;
  const baseSize = opts?.size ?? 4;
  const life = opts?.life ?? 0.55;
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const spd = baseSpeed * (0.4 + Math.random() * 0.85);
    const maxLife = life * (0.65 + Math.random() * 0.65);
    list.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd - 35,
      life: maxLife,
      maxLife,
      size: baseSize * (0.7 + Math.random() * 0.7),
      color: colors[i % colors.length] ?? '#ffffff',
      gravity,
      rotate: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 9,
      rect: opts?.rect ?? false,
    });
  }
}

export function updateParticles(list: Particle[], dt: number): void {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const p = list[i];
    if (!p) continue;
    p.life -= dt;
    if (p.life <= 0) {
      list.splice(i, 1);
      continue;
    }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.rotate !== undefined && p.vRot !== undefined) {
      p.rotate += p.vRot * dt;
    }
  }
}

export function drawParticles(ctx: CanvasRenderingContext2D, list: readonly Particle[]): void {
  for (const p of list) {
    ctx.save();
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.translate(p.x, p.y);
    if (p.rect) {
      ctx.rotate(p.rotate ?? 0);
      ctx.fillRect(-p.size, -p.size * 0.65, p.size * 2, p.size * 1.3);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function spawnPopup(
  list: FloatingPopup[],
  x: number,
  y: number,
  text: string,
  color: string,
  life = 1.05,
): void {
  list.push({ x, y, vy: -36, text, color, life, maxLife: life });
}

export function updatePopups(list: FloatingPopup[], dt: number): void {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const pop = list[i];
    if (!pop) continue;
    pop.life -= dt;
    pop.y += pop.vy * dt;
    if (pop.life <= 0) {
      list.splice(i, 1);
    }
  }
}

export function drawPopups(ctx: CanvasRenderingContext2D, list: readonly FloatingPopup[]): void {
  for (const pop of list) {
    ctx.save();
    ctx.globalAlpha = clamp(pop.life / (pop.maxLife * 0.6), 0, 1);
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#14171c';
    ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }
}

export function buildFixSummaryHtml(summary: TicketFixSummary, mistakes: number): string {
  const { grade, label } = getRepairGrade(mistakes);
  const gradeClass = `repair-grade-pill--${grade.toLowerCase()}`;
  return `
    <div class="fix-summary-card">
      <div class="repair-grade-row">
        <p class="fix-summary-title">Repair Complete — Remember for Documentation!</p>
        <span class="repair-grade-pill ${gradeClass}">Grade ${grade} · ${label}</span>
      </div>
      <p><strong>Root Cause:</strong> ${summary.rootCause}</p>
      <p><strong>Action Taken:</strong> ${summary.actionTaken}</p>
      <p><strong>Verification:</strong> ${summary.verification}</p>
    </div>
  `;
}

export function getCanvasPoint(canvas: HTMLCanvasElement, event: PointerEvent): Point {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

export function pointInBox(pt: Point, box: Box): boolean {
  return pt.x >= box.x && pt.x <= box.x + box.w && pt.y >= box.y && pt.y <= box.y + box.h;
}

export function distance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function drawLed(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: LedColor,
  radius = 5,
): void {
  const fillMap: Readonly<Record<LedColor, string>> = {
    green: '#5ce079',
    amber: '#f5be49',
    red: '#e8584d',
    off: '#45484e',
  };
  const glowMap: Readonly<Record<LedColor, string | null>> = {
    green: 'rgba(92, 224, 121, 0.35)',
    amber: 'rgba(245, 190, 73, 0.35)',
    red: 'rgba(232, 88, 77, 0.38)',
    off: null,
  };

  const glow = glowMap[color];
  if (glow) {
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, radius + 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#181a1f';
  ctx.beginPath();
  ctx.arc(x, y, radius + 1.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = fillMap[color];
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  if (color !== 'off') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.arc(x - radius * 0.3, y - radius * 0.3, Math.max(1.2, radius * 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawSaggingCable(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  outlineColor = '#14171c',
  sag = 38,
): void {
  const midX = (from.x + to.x) / 2;
  const midY = Math.max(from.y, to.y) + sag;

  ctx.save();
  ctx.lineCap = 'round';

  // Dark outline pass
  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.quadraticCurveTo(midX, midY, to.x, to.y);
  ctx.stroke();

  // Main jacket pass
  ctx.strokeStyle = color;
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.quadraticCurveTo(midX, midY, to.x, to.y);
  ctx.stroke();

  // Subtle top highlight stripe
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y - 1.5);
  ctx.quadraticCurveTo(midX, midY - 1.5, to.x, to.y - 1.5);
  ctx.stroke();

  ctx.restore();
}

export function drawTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg = '#1b2026',
  fg = '#f4f0e6',
): void {
  ctx.save();
  ctx.font = 'bold 11px Consolas, "Courier New", monospace';
  const metrics = ctx.measureText(text);
  const w = Math.ceil(metrics.width) + 12;
  const h = 20;

  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 6, y + h / 2 + 0.5);
  ctx.restore();
}
