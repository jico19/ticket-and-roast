import { GAME_CHANGELOG, LATEST_GAME_VERSION } from '../data/changelog';
import { TOTAL_KB_ARTICLES } from '../data/docOptions';
import type { SpriteAtlas } from '../engine/sprites';
import type { SaveSnapshot } from '../simulation/saveLoad';
import { COMPANY_NAME, DEFAULT_PLAYER_NAME } from '../types/state';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface LandingShowOptions {
  snapshot: SaveSnapshot | null;
  inActiveShift: boolean;
  activeDay?: number;
}

export interface LandingPageOptions {
  rootEl: HTMLElement;
  atlas: SpriteAtlas;
  onResumeShift: () => void;
  onContinue: (snapshot: SaveSnapshot) => void;
  onNewGame: () => void;
  onOpenHelp: () => void;
  onOpenSettings: () => void;
}

const SHOWCASE_CAST = [
  { key: 'portrait_reyes', name: 'Ms. Reyes', role: 'Manager' },
  { key: 'portrait_mara', name: 'Mara', role: 'HR' },
  { key: 'portrait_toby', name: 'Toby', role: 'Intern' },
  { key: 'portrait_ken', name: 'Ken', role: 'Accounting' },
] as const;

const FEATURE_CARDS = [
  {
    icon: '🔧',
    title: '28+ Hands-On Workbenches',
    body: 'Swap RAM sticks, spread thermal paste, crimp T568B cables, flash BIOS ROMs, align CMYK printheads, and clear paper jams right inside tactile mini-games.',
  },
  {
    icon: '☕',
    title: 'Living Pixel Office',
    body: 'Meet 8 named coworkers who occasionally stand up to grab coffee, eat donuts, play the arcade, or pet the office cat — and react when things spark.',
  },
  {
    icon: '📚',
    title: 'Knowledge Base & Ranks',
    body: 'Complete 3-pick documentation on every fixed ticket to unlock reusable KB Match hints on repeat calls and climb from IT Intern to IT Director.',
  },
  {
    icon: '🚨',
    title: '4 Emergency Boss Crises',
    body: 'Sprint to the Core Server Mainframe when Ransomware, Thermal Outages, BSOD Storms, or SSL Cert Meltdowns trigger mid-shift.',
  },
  {
    icon: '🛒',
    title: 'IT Shop & Cozy Extras',
    body: 'Spend your IT Budget on permanent upgrades (Espresso Bar, Comfy Sneakers, Office Cat, Precision Toolkit, Smart Monitor) plus chores & Packet Snake.',
  },
  {
    icon: '👋',
    title: 'First-Hire Orientation',
    body: 'Start with a charming animated intro at Maplebyte Co., print your custom HR Name Badge, and learn on a paused-clock Day 1 guided shift.',
  },
] as const;

export class LandingPage {
  private readonly rootEl: HTMLElement;
  private readonly opts: LandingPageOptions;
  private openState = false;
  private snapshot: SaveSnapshot | null = null;
  private inActiveShift = false;

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.openState) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const scrollBtn = target.closest<HTMLElement>('[data-lp-scroll]');
    if (scrollBtn) {
      const id = scrollBtn.dataset.lpScroll;
      if (id) {
        const section = this.rootEl.querySelector<HTMLElement>(`#${id}`);
        section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    const actionBtn = target.closest<HTMLButtonElement>('button[data-lp-action]');
    if (!actionBtn) return;

    const action = actionBtn.dataset.lpAction;
    if (action === 'resume' && this.inActiveShift) {
      this.hide();
      this.opts.onResumeShift();
      return;
    }
    if (action === 'continue' && this.snapshot) {
      const snap = this.snapshot;
      this.hide();
      this.opts.onContinue(snap);
      return;
    }
    if (action === 'new-game') {
      this.hide();
      this.opts.onNewGame();
      return;
    }
    if (action === 'help') {
      this.opts.onOpenHelp();
      return;
    }
    if (action === 'settings') {
      this.opts.onOpenSettings();
    }
  };

  constructor(options: LandingPageOptions) {
    this.rootEl = options.rootEl;
    this.opts = options;
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.openState;
  }

  show(opts: LandingShowOptions): void {
    this.snapshot = opts.snapshot;
    this.inActiveShift = opts.inActiveShift;
    this.openState = true;

    const activeDay = opts.activeDay ?? opts.snapshot?.day ?? 1;
    const navCta = opts.inActiveShift
      ? `<button type="button" class="puzzle-btn puzzle-btn--success lp-nav-cta" data-lp-action="resume">Resume Day ${activeDay}</button>`
      : opts.snapshot
        ? `<button type="button" class="puzzle-btn puzzle-btn--success lp-nav-cta" data-lp-action="continue">Continue Day ${opts.snapshot.day}</button>`
        : `<button type="button" class="puzzle-btn puzzle-btn--success lp-nav-cta" data-lp-action="new-game">Start Day 1</button>`;

    const saveBanner = opts.snapshot
      ? `
        <div class="lp-save-banner">
          <span class="lp-save-label">${opts.inActiveShift ? 'Current Shift' : 'Saved Progress'} · ${escapeHtml(opts.snapshot.playerName ?? DEFAULT_PLAYER_NAME)}</span>
          <span class="lp-save-stats">
            Day ${opts.snapshot.day} · ★ ${opts.snapshot.reputation} Rep · $${opts.snapshot.budget} · ${opts.snapshot.knowledgeBase.length}/${TOTAL_KB_ARTICLES} KB
          </span>
        </div>
      `
      : '';

    const heroActions = opts.inActiveShift
      ? `
        <button type="button" class="puzzle-btn puzzle-btn--success lp-btn-lg" data-lp-action="resume">
          Resume Shift (Day ${activeDay})
        </button>
        <button type="button" class="puzzle-btn lp-btn-lg" data-lp-action="new-game">
          New Game
        </button>
      `
      : opts.snapshot
        ? `
          <button type="button" class="puzzle-btn puzzle-btn--success lp-btn-lg" data-lp-action="continue">
            Continue (Day ${opts.snapshot.day})
          </button>
          <button type="button" class="puzzle-btn lp-btn-lg" data-lp-action="new-game">
            New Game
          </button>
        `
        : `
          <button type="button" class="puzzle-btn puzzle-btn--success lp-btn-lg" data-lp-action="new-game">
            Start Day 1
          </button>
        `;

    const castCards = SHOWCASE_CAST.map(
      (c) => `
        <div class="lp-cast-item">
          <canvas class="lp-portrait-canvas" width="32" height="32" data-lp-portrait="${c.key}"></canvas>
          <span class="lp-cast-name">${escapeHtml(c.name)}</span>
          <span class="lp-cast-role">${escapeHtml(c.role)}</span>
        </div>
      `,
    ).join('');

    const featureCards = FEATURE_CARDS.map(
      (f) => `
        <article class="lp-feature-card">
          <div class="lp-feature-icon" aria-hidden="true">${f.icon}</div>
          <h3 class="lp-card-title">${escapeHtml(f.title)}</h3>
          <p class="lp-card-body">${escapeHtml(f.body)}</p>
        </article>
      `,
    ).join('');

    const changelogCards = GAME_CHANGELOG.map((entry) => {
      const items = entry.highlights
        .map(
          (h) => `
            <li class="lp-log-item">
              <span class="lp-tag lp-tag--${h.tag.toLowerCase()}">${h.tag}</span>
              <span>${escapeHtml(h.text)}</span>
            </li>
          `,
        )
        .join('');

      return `
        <article class="lp-log-card">
          <div class="lp-log-head">
            <div class="lp-log-title-group">
              <span class="lp-version-pill">${escapeHtml(entry.version)}</span>
              <h3 class="lp-card-title">${escapeHtml(entry.title)}</h3>
              ${entry.badge ? `<span class="lp-latest-badge">${escapeHtml(entry.badge)}</span>` : ''}
            </div>
            <span class="lp-log-date">${escapeHtml(entry.date)}</span>
          </div>
          <ul class="lp-log-list">${items}</ul>
        </article>
      `;
    }).join('');

    this.rootEl.innerHTML = `
      <nav class="lp-nav" aria-label="Landing page navigation">
        <div class="lp-nav-inner">
          <div class="lp-brand">
            <span class="lp-brand-title">TICKET &amp; ROAST</span>
            <span class="lp-brand-ver">${escapeHtml(LATEST_GAME_VERSION)}</span>
          </div>
          <div class="lp-nav-links">
            <button type="button" class="lp-nav-link" data-lp-scroll="lp-overview">Overview</button>
            <button type="button" class="lp-nav-link" data-lp-scroll="lp-features">Features</button>
            <button type="button" class="lp-nav-link" data-lp-scroll="lp-mechanics">Mechanics</button>
            <button type="button" class="lp-nav-link" data-lp-scroll="lp-updates">Updates</button>
          </div>
          ${navCta}
        </div>
      </nav>

      <div class="lp-container">
        <header id="lp-overview" class="lp-hero">
          <div class="lp-hero-copy">
            <p class="lp-eyebrow">${escapeHtml(COMPANY_NAME)} · Cozy 1-Room Pixel IT Sim</p>
            <h1 class="lp-title">TICKET &amp; ROAST</h1>
            <p class="lp-lead">
              Clock in as the brand-new IT Specialist at <strong>${escapeHtml(COMPANY_NAME)}</strong>.
              Walk the cozy pixel floor, triage calls, fix hardware &amp; software hands-on,
              keep coworkers caffeinated, and close every ticket before 5:00 PM.
            </p>
            ${saveBanner}
            <div class="lp-hero-actions">
              ${heroActions}
            </div>
            <div class="lp-secondary-actions">
              <button type="button" class="mini-btn" data-lp-action="help">How to Play</button>
              <button type="button" class="mini-btn" data-lp-action="settings">Settings</button>
            </div>
          </div>

          <aside class="lp-showcase-card" aria-label="Meet the office highlights">
            <p class="lp-showcase-tag">Meet the Floor</p>
            <div class="lp-portrait-grid">${castCards}</div>
            <div class="lp-stat-strip">
              <div class="lp-stat-box"><strong>28+</strong><span>Workbenches</span></div>
              <div class="lp-stat-box"><strong>4</strong><span>Boss Crises</span></div>
              <div class="lp-stat-box"><strong>8</strong><span>Living NPCs</span></div>
              <div class="lp-stat-box"><strong>Local</strong><span>Auto-Save</span></div>
            </div>
          </aside>
        </header>

        <section id="lp-features" class="lp-section">
          <div class="lp-section-head">
            <p class="lp-eyebrow">What&rsquo;s Inside</p>
            <h2 class="lp-section-title">Cozy Office, Real IT Energy</h2>
          </div>
          <div class="lp-feature-grid">${featureCards}</div>
        </section>

        <section id="lp-mechanics" class="lp-section">
          <div class="lp-section-head">
            <p class="lp-eyebrow">How It Plays</p>
            <h2 class="lp-section-title">Core Loop &amp; Mechanics</h2>
          </div>

          <div class="lp-loop-strip">
            <div class="lp-loop-step"><strong>1. Incoming Call</strong><span>Read vague complaints &amp; alerts</span></div>
            <span class="lp-loop-arrow" aria-hidden="true">→</span>
            <div class="lp-loop-step"><strong>2. Triage Chips</strong><span>Pick Category &amp; Priority</span></div>
            <span class="lp-loop-arrow" aria-hidden="true">→</span>
            <div class="lp-loop-step"><strong>3. Walk &amp; Repair</strong><span>Hands-on 3-strike workbench</span></div>
            <span class="lp-loop-arrow" aria-hidden="true">→</span>
            <div class="lp-loop-step"><strong>4. Document &amp; Close</strong><span>3-pick log unlocks KB hints</span></div>
          </div>

          <div class="lp-mechanics-grid">
            <article class="lp-mech-card">
              <h3 class="lp-card-title">⚠ 3-Strike Repair Integrity</h3>
              <p class="lp-card-body">
                Every regular workbench gives you <strong>3 strikes</strong>. Hitting 3/3 interrupts the repair,
                annoys the coworker (<strong>-20% Patience · -5 Rep</strong>), and resets puzzle progress.
                Your first guided Day 1 ticket stays safe while you learn!
              </p>
            </article>
            <article class="lp-mech-card">
              <h3 class="lp-card-title">☺ Office Mood &amp; Treats</h3>
              <p class="lp-card-body">
                Keep average patience high for a <strong>Happy Office</strong> (+20% Rep/Budget &amp; end-of-day bonus).
                Grab Coffee or Glazed Donuts for <strong>+35% walk speed</strong>, or hand them to coworkers to calm them down.
              </p>
            </article>
            <article class="lp-mech-card">
              <h3 class="lp-card-title">★ Triage, Grades &amp; KB</h3>
              <p class="lp-card-body">
                Accurate Category &amp; Priority tags award <strong>+5 Rep / +$5</strong>.
                Clean repairs earn <strong>S / A / B Grades</strong>, and 3/3 documentation unlocks green
                <strong>KB Match</strong> badges on repeat tickets.
              </p>
            </article>
            <article class="lp-mech-card">
              <h3 class="lp-card-title">⌨ Quick Controls</h3>
              <div class="lp-controls-list">
                <div><kbd class="keycap">WASD</kbd> / <kbd class="keycap">Arrows</kbd> or <strong>Click Floor</strong> — Walk</div>
                <div><kbd class="keycap">E</kbd> — Talk, repair, IT Desk PC, or sip/eat</div>
                <div><kbd class="keycap">Space</kbd> — Advance dialogue &amp; lock timing bars</div>
                <div><kbd class="keycap">H</kbd> — Controls Guide · <kbd class="keycap">Esc</kbd> — Step out</div>
              </div>
            </article>
          </div>
        </section>

        <section id="lp-updates" class="lp-section">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Patch Notes</p>
            <h2 class="lp-section-title">Latest Updates</h2>
          </div>
          <div class="lp-changelog-list">${changelogCards}</div>
        </section>

        <footer class="lp-footer">
          <div>
            <p class="lp-footer-title">Ready for your shift at ${escapeHtml(COMPANY_NAME)}?</p>
            <p class="lp-footer-sub">Progress and settings auto-save locally in your browser.</p>
          </div>
          <div class="lp-footer-actions">
            ${navCta}
            <button type="button" class="mini-btn" data-lp-scroll="lp-overview">Back to Top</button>
          </div>
        </footer>
      </div>
    `;

    // Render crisp pixel portraits from the procedural sprite atlas
    const canvases = this.rootEl.querySelectorAll<HTMLCanvasElement>('canvas[data-lp-portrait]');
    canvases.forEach((cvs) => {
      const key = cvs.dataset.lpPortrait;
      const ctx = cvs.getContext('2d');
      const sprite = key ? this.opts.atlas.get(key) : undefined;
      if (!ctx || !sprite) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      ctx.drawImage(sprite, 0, 0, 32, 32);
    });

    this.rootEl.scrollTop = 0;
    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
  }

  hide(): void {
    if (!this.openState) return;
    this.openState = false;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
  }

  dispose(): void {
    this.rootEl.removeEventListener('click', this.handleClick);
  }
}
