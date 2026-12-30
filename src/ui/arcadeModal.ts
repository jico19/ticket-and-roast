import type { Ticket } from '../types/ticket';

export interface ArcadeModalOptions {
  rootEl: HTMLElement;
  getHighScore: () => number;
  getDailyBonusClaimed: () => boolean;
  getIncomingTicketAlert: () => Ticket | null;
  onScoreMilestone: (score: number) => void;
  onNewHighScore: (score: number) => void;
  onOpenChange: (isOpen: boolean) => void;
  onBackToWork: () => void;
  sfx: {
    eat: () => void;
    bonus: () => void;
    crash: () => void;
  };
}

interface GridPoint {
  x: number;
  y: number;
}

type SnakeDir = 'up' | 'down' | 'left' | 'right';
type ArcadePhase = 'ready' | 'playing' | 'gameover';

const GRID_COLS = 18;
const GRID_ROWS = 14;
const CELL_SIZE = 20;
const CANVAS_W = GRID_COLS * CELL_SIZE; // 360
const CANVAS_H = GRID_ROWS * CELL_SIZE; // 280
const BASE_STEP_SEC = 0.145;
const MIN_STEP_SEC = 0.085;
const BONUS_MILESTONE = 50;

const OPPOSITE_DIR: Readonly<Record<SnakeDir, SnakeDir>> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class ArcadeModal {
  private readonly opts: ArcadeModalOptions;
  private openState = false;
  private phase: ArcadePhase = 'ready';
  private rafId: number | null = null;
  private lastTime = 0;
  private stepAccum = 0;
  private elapsedSec = 0;

  private snake: GridPoint[] = [];
  private dir: SnakeDir = 'right';
  private dirQueue: SnakeDir[] = [];
  private food: GridPoint = { x: 12, y: 7 };
  private coffeeBonus: GridPoint | null = null;
  private coffeeBonusTimer = 0;
  private bitsEaten = 0;
  private score = 0;
  private localBest = 0;
  private newRecordHit = false;
  private milestoneTriggered = false;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private scoreEl: HTMLElement | null = null;
  private bestEl: HTMLElement | null = null;
  private bonusEl: HTMLElement | null = null;
  private alertEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private actionBtn: HTMLButtonElement | null = null;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) return;

    if (event.code === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }

    let nextDir: SnakeDir | null = null;
    if (event.code === 'ArrowUp' || event.code === 'KeyW') nextDir = 'up';
    else if (event.code === 'ArrowDown' || event.code === 'KeyS') nextDir = 'down';
    else if (event.code === 'ArrowLeft' || event.code === 'KeyA') nextDir = 'left';
    else if (event.code === 'ArrowRight' || event.code === 'KeyD') nextDir = 'right';

    if (nextDir) {
      event.preventDefault();
      if (this.phase === 'ready') {
        this.startGame();
      }
      this.enqueueDirection(nextDir);
      return;
    }

    if (event.code === 'Space' || event.code === 'Enter') {
      if (event.repeat) return;
      event.preventDefault();
      if (this.phase !== 'playing') {
        this.startGame();
      }
    }
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.openState) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest<HTMLButtonElement>('button[data-arcade-action]');
    if (!btn) return;

    const action = btn.dataset.arcadeAction;
    if (action === 'close') {
      this.close();
      this.opts.onBackToWork();
      return;
    }
    if (action === 'start') {
      this.startGame();
      return;
    }
    if (action === 'dir') {
      const dir = btn.dataset.dir as SnakeDir | undefined;
      if (dir === 'up' || dir === 'down' || dir === 'left' || dir === 'right') {
        if (this.phase === 'ready') {
          this.startGame();
        }
        this.enqueueDirection(dir);
      }
    }
  };

  constructor(opts: ArcadeModalOptions) {
    this.opts = opts;
    window.addEventListener('keydown', this.handleKeyDown);
    this.opts.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.openState;
  }

  open(): void {
    this.openState = true;
    this.localBest = this.opts.getHighScore();
    this.phase = 'ready';
    this.newRecordHit = false;
    this.milestoneTriggered = false;
    this.resetBoard();

    this.opts.rootEl.classList.remove('hidden');
    this.opts.rootEl.setAttribute('aria-hidden', 'false');
    this.opts.rootEl.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="Packet Snake Arcade">
        <div class="arcade-cabinet-frame">
          <div class="arcade-marquee">
            <div class="arcade-title-group">
              <span class="arcade-led"></span>
              <span class="arcade-title">PACKET SNAKE</span>
              <span class="arcade-sub">Break Room Arcade</span>
            </div>
            <button type="button" class="puzzle-close-btn" data-arcade-action="close">Exit (Esc)</button>
          </div>

          <div class="arcade-alert-banner hidden" data-arcade-alert role="alert"></div>

          <div class="arcade-scoreboard">
            <span class="arcade-stat">SCORE <strong data-arcade-score>0</strong></span>
            <span class="arcade-stat">BEST <strong data-arcade-best>${this.localBest}</strong></span>
            <span class="arcade-bonus-pill" data-arcade-bonus></span>
          </div>

          <div class="arcade-screen-wrap">
            <canvas class="arcade-canvas" width="${CANVAS_W}" height="${CANVAS_H}" aria-label="Packet Snake Game"></canvas>
          </div>

          <div class="arcade-footer">
            <div class="arcade-controls-col">
              <p class="arcade-status" data-arcade-status>Press Space, WASD, or Start to play!</p>
              <div class="arcade-btn-row">
                <button type="button" class="puzzle-btn puzzle-btn--success" data-arcade-action="start">Start Game</button>
                <button type="button" class="puzzle-btn" data-arcade-action="close">Back to Office</button>
              </div>
            </div>
            <div class="arcade-dpad" aria-label="Direction controls">
              <button type="button" class="arcade-dpad-btn arcade-dpad-up" data-arcade-action="dir" data-dir="up" aria-label="Up">▲</button>
              <button type="button" class="arcade-dpad-btn arcade-dpad-left" data-arcade-action="dir" data-dir="left" aria-label="Left">◄</button>
              <button type="button" class="arcade-dpad-btn arcade-dpad-down" data-arcade-action="dir" data-dir="down" aria-label="Down">▼</button>
              <button type="button" class="arcade-dpad-btn arcade-dpad-right" data-arcade-action="dir" data-dir="right" aria-label="Right">►</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.canvas = this.opts.rootEl.querySelector<HTMLCanvasElement>('.arcade-canvas');
    this.ctx = this.canvas?.getContext('2d') ?? null;
    this.scoreEl = this.opts.rootEl.querySelector('[data-arcade-score]');
    this.bestEl = this.opts.rootEl.querySelector('[data-arcade-best]');
    this.bonusEl = this.opts.rootEl.querySelector('[data-arcade-bonus]');
    this.alertEl = this.opts.rootEl.querySelector('[data-arcade-alert]');
    this.statusEl = this.opts.rootEl.querySelector('[data-arcade-status]');
    this.actionBtn = this.opts.rootEl.querySelector<HTMLButtonElement>('button[data-arcade-action="start"]');

    this.syncBonusPill();
    this.syncIncomingAlert(this.opts.getIncomingTicketAlert());
    this.draw();

    this.lastTime = performance.now();
    this.opts.onOpenChange(true);
    this.rafId = window.requestAnimationFrame(this.loop);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.scoreEl = null;
    this.bestEl = null;
    this.bonusEl = null;
    this.alertEl = null;
    this.statusEl = null;
    this.actionBtn = null;
    this.opts.rootEl.classList.add('hidden');
    this.opts.rootEl.setAttribute('aria-hidden', 'true');
    this.opts.rootEl.innerHTML = '';
    this.opts.onOpenChange(false);
  }

  syncIncomingAlert(ticket: Ticket | null): void {
    if (!this.openState || !this.alertEl) return;
    if (!ticket) {
      this.alertEl.classList.add('hidden');
      this.alertEl.innerHTML = '';
      return;
    }
    this.alertEl.classList.remove('hidden');
    this.alertEl.innerHTML = `
      <span class="arcade-alert-text">
        <strong>New Ticket ${escapeHtml(ticket.id)}!</strong>
        ${escapeHtml(ticket.requesterName)} — ${escapeHtml(ticket.title)}
      </span>
      <button type="button" class="mini-btn mini-btn--accent" data-arcade-action="close">
        Jump Back to Desk (Esc)
      </button>
    `;
  }

  dispose(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    this.opts.rootEl.removeEventListener('click', this.handleClick);
  }

  private resetBoard(): void {
    this.snake = [
      { x: 6, y: 7 },
      { x: 5, y: 7 },
      { x: 4, y: 7 },
    ];
    this.dir = 'right';
    this.dirQueue = [];
    this.score = 0;
    this.bitsEaten = 0;
    this.coffeeBonus = null;
    this.coffeeBonusTimer = 0;
    this.stepAccum = 0;
    this.newRecordHit = false;
    this.milestoneTriggered = false;
    this.food = this.spawnEmptyPoint();
  }

  private startGame(): void {
    this.resetBoard();
    this.phase = 'playing';
    this.syncHud();
    if (this.statusEl) {
      this.statusEl.textContent = 'Collect golden Data Bits (+10) & Coffee (+25)!';
    }
    if (this.actionBtn) {
      this.actionBtn.textContent = 'Restart';
    }
  }

  private enqueueDirection(next: SnakeDir): void {
    const reference = this.dirQueue[this.dirQueue.length - 1] ?? this.dir;
    if (next === reference || next === OPPOSITE_DIR[reference]) return;
    if (this.dirQueue.length < 2) {
      this.dirQueue.push(next);
    }
  }

  private spawnEmptyPoint(): GridPoint {
    const occupied = new Set(this.snake.map((p) => `${p.x},${p.y}`));
    if (this.coffeeBonus) {
      occupied.add(`${this.coffeeBonus.x},${this.coffeeBonus.y}`);
    }
    const free: GridPoint[] = [];
    for (let y = 0; y < GRID_ROWS; y += 1) {
      for (let x = 0; x < GRID_COLS; x += 1) {
        if (!occupied.has(`${x},${y}`)) {
          free.push({ x, y });
        }
      }
    }
    if (free.length === 0) return { x: 0, y: 0 };
    return free[Math.floor(Math.random() * free.length)] ?? { x: 0, y: 0 };
  }

  private syncHud(): void {
    if (this.scoreEl) this.scoreEl.textContent = String(this.score);
    if (this.bestEl) this.bestEl.textContent = String(Math.max(this.localBest, this.score));
    this.syncBonusPill();
  }

  private syncBonusPill(): void {
    if (!this.bonusEl) return;
    const claimed = this.opts.getDailyBonusClaimed();
    if (claimed) {
      this.bonusEl.textContent = 'Daily Bonus Claimed ✓';
      this.bonusEl.classList.add('is-claimed');
    } else {
      this.bonusEl.textContent = `${BONUS_MILESTONE}+ pts → +$10 · +5 Rep`;
      this.bonusEl.classList.remove('is-claimed');
    }
  }

  private readonly loop = (timestamp: number): void => {
    if (!this.openState) return;
    const dt = Math.min(Math.max((timestamp - this.lastTime) / 1000, 0), 0.05);
    this.lastTime = timestamp;
    this.elapsedSec += dt;

    if (this.phase === 'playing') {
      if (this.coffeeBonus) {
        this.coffeeBonusTimer -= dt;
        if (this.coffeeBonusTimer <= 0) {
          this.coffeeBonus = null;
        }
      }

      const stepInterval = Math.max(MIN_STEP_SEC, BASE_STEP_SEC - this.bitsEaten * 0.003);
      this.stepAccum += dt;
      while (this.stepAccum >= stepInterval) {
        this.stepAccum -= stepInterval;
        this.stepSnake();
        if (this.phase !== 'playing') break;
      }
    }

    this.draw();
    this.rafId = window.requestAnimationFrame(this.loop);
  };

  private stepSnake(): void {
    const queued = this.dirQueue.shift();
    if (queued && queued !== OPPOSITE_DIR[this.dir]) {
      this.dir = queued;
    }

    const head = this.snake[0];
    if (!head) return;

    const next: GridPoint = { x: head.x, y: head.y };
    if (this.dir === 'up') next.y -= 1;
    else if (this.dir === 'down') next.y += 1;
    else if (this.dir === 'left') next.x -= 1;
    else next.x += 1;

    // Wall collision
    if (next.x < 0 || next.x >= GRID_COLS || next.y < 0 || next.y >= GRID_ROWS) {
      this.endRun();
      return;
    }

    const ateFood = next.x === this.food.x && next.y === this.food.y;
    const ateCoffee =
      this.coffeeBonus !== null && next.x === this.coffeeBonus.x && next.y === this.coffeeBonus.y;

    // Self collision (ignore tail tip if it's about to move off)
    const bodyToCheck = ateFood || ateCoffee ? this.snake : this.snake.slice(0, -1);
    if (bodyToCheck.some((seg) => seg.x === next.x && seg.y === next.y)) {
      this.endRun();
      return;
    }

    this.snake.unshift(next);

    if (ateCoffee) {
      this.score += 25;
      this.coffeeBonus = null;
      this.opts.sfx.bonus();
    } else if (ateFood) {
      this.score += 10;
      this.bitsEaten += 1;
      this.food = this.spawnEmptyPoint();
      this.opts.sfx.eat();
      if (this.bitsEaten % 4 === 0 && !this.coffeeBonus) {
        this.coffeeBonus = this.spawnEmptyPoint();
        this.coffeeBonusTimer = 8.5;
      }
    } else {
      this.snake.pop();
    }

    if (this.score > this.localBest) {
      this.localBest = this.score;
      this.newRecordHit = true;
    }

    if (!this.milestoneTriggered && this.score >= BONUS_MILESTONE) {
      this.milestoneTriggered = true;
      this.opts.onScoreMilestone(this.score);
    }

    this.syncHud();
  }

  private endRun(): void {
    this.phase = 'gameover';
    this.opts.sfx.crash();
    if (this.score > 0) {
      this.opts.onNewHighScore(this.score);
    }
    if (this.statusEl) {
      this.statusEl.textContent = this.newRecordHit
        ? `New High Score! ${this.score} pts — Space to play again!`
        : `Packet Dropped! Score: ${this.score} — Space to retry.`;
    }
    if (this.actionBtn) {
      this.actionBtn.textContent = 'Play Again';
    }
    this.syncHud();
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    // Deep retro CRT background + subtle pixel grid
    ctx.fillStyle = '#152529';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#1b3036';
    for (let y = 0; y < GRID_ROWS; y += 1) {
      for (let x = 0; x < GRID_COLS; x += 1) {
        if ((x + y) % 2 === 0) {
          ctx.fillRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
        }
      }
    }

    // Golden Data Bit (food)
    const fx = this.food.x * CELL_SIZE;
    const fy = this.food.y * CELL_SIZE;
    const pulse = Math.floor(this.elapsedSec * 5) % 2 === 0 ? 0 : 1;
    ctx.fillStyle = '#9c6e19';
    ctx.fillRect(fx + 4 - pulse, fy + 4 - pulse, 12 + pulse * 2, 12 + pulse * 2);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(fx + 5, fy + 5, 10, 10);
    ctx.fillStyle = '#fff5d1';
    ctx.fillRect(fx + 7, fy + 7, 4, 4);

    // Optional Coffee Booster (+25 pts)
    if (this.coffeeBonus) {
      const cx = this.coffeeBonus.x * CELL_SIZE;
      const cy = this.coffeeBonus.y * CELL_SIZE;
      const blink = this.coffeeBonusTimer < 2.2 && Math.floor(this.elapsedSec * 10) % 2 === 0;
      if (!blink) {
        ctx.fillStyle = '#4a2e1b';
        ctx.fillRect(cx + 4, cy + 5, 11, 11);
        ctx.fillStyle = '#f7f0e1';
        ctx.fillRect(cx + 5, cy + 6, 9, 9);
        ctx.fillStyle = '#6e4023';
        ctx.fillRect(cx + 6, cy + 7, 7, 3);
        ctx.fillStyle = '#f7f0e1';
        ctx.fillRect(cx + 14, cy + 8, 2, 5);
        // Steam pixel
        ctx.fillStyle = '#fffaf0';
        ctx.fillRect(cx + 8, cy + 2 - (Math.floor(this.elapsedSec * 4) % 2), 2, 2);
      }
    }

    // Teal Data-Packet Snake
    this.snake.forEach((seg, idx) => {
      const sx = seg.x * CELL_SIZE;
      const sy = seg.y * CELL_SIZE;
      ctx.fillStyle = idx === 0 ? '#1b594f' : '#26635b';
      ctx.fillRect(sx + 1, sy + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.fillStyle = idx === 0 ? '#79f2d8' : idx % 2 === 0 ? '#46cbb4' : '#3eb5a0';
      ctx.fillRect(sx + 2, sy + 2, CELL_SIZE - 4, CELL_SIZE - 4);
      if (idx === 0) {
        ctx.fillStyle = '#152529';
        const ex1 = this.dir === 'left' ? 4 : this.dir === 'right' ? 12 : 5;
        const ey1 = this.dir === 'up' ? 4 : this.dir === 'down' ? 12 : 5;
        const ex2 = this.dir === 'left' ? 4 : this.dir === 'right' ? 12 : 12;
        const ey2 = this.dir === 'up' ? 4 : this.dir === 'down' ? 12 : 12;
        ctx.fillRect(sx + ex1, sy + ey1, 3, 3);
        ctx.fillRect(sx + ex2, sy + ey2, 3, 3);
      }
    });

    // Subtle overlay prompt on Ready / Game Over
    if (this.phase === 'ready' || this.phase === 'gameover') {
      ctx.fillStyle = 'rgba(13, 24, 28, 0.72)';
      ctx.fillRect(46, 102, CANVAS_W - 92, 76);
      ctx.strokeStyle = this.phase === 'gameover' ? '#df5a4f' : '#ffd166';
      ctx.lineWidth = 3;
      ctx.strokeRect(46, 102, CANVAS_W - 92, 76);

      ctx.fillStyle = this.phase === 'gameover' ? '#ff9f94' : '#ffe399';
      ctx.font = 'bold 18px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        this.phase === 'gameover' ? 'PACKET DROPPED!' : 'PACKET SNAKE',
        CANVAS_W / 2,
        134,
      );

      ctx.fillStyle = '#f5f0e6';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(
        this.phase === 'gameover'
          ? `Score: ${this.score} · Press SPACE`
          : 'WASD / Arrows · SPACE to start',
        CANVAS_W / 2,
        158,
      );
      ctx.textAlign = 'start';
    }
  }
}
