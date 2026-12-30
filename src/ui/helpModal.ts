export interface HelpModalOptions {
  rootEl: HTMLElement;
  onOpenChange: (isOpen: boolean) => void;
}

export class HelpModal {
  private readonly rootEl: HTMLElement;
  private readonly onOpenChange: (isOpen: boolean) => void;
  private openState = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.close();
    }
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.openState) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (
      target === this.rootEl ||
      target.closest('button[data-help-close]')
    ) {
      this.close();
    }
  };

  constructor(options: HelpModalOptions) {
    this.rootEl = options.rootEl;
    this.onOpenChange = options.onOpenChange;
    window.addEventListener('keydown', this.handleKeyDown, true);
    this.rootEl.addEventListener('click', this.handleClick);
  }

  isOpen(): boolean {
    return this.openState;
  }

  open(): void {
    this.openState = true;
    this.rootEl.innerHTML = `
      <div class="utility-modal help-modal" role="dialog" aria-modal="true" aria-label="Controls and Quick Guide">
        <div class="puzzle-header">
          <div class="puzzle-header-left">
            <span class="puzzle-id-pill">Guide</span>
            <div class="puzzle-title-wrap">
              <h2 class="puzzle-title">Controls &amp; Quick Help</h2>
              <p class="puzzle-subtitle">Press H or click ? anytime during your shift</p>
            </div>
          </div>
          <button type="button" class="puzzle-close-btn" data-help-close>Close (Esc)</button>
        </div>

        <div class="puzzle-body">
          <section class="doc-section">
            <p class="doc-section-title">Keyboard &amp; Mouse Controls</p>
            <div class="help-controls-grid">
              <div class="help-control-item"><kbd class="keycap">WASD</kbd> / <kbd class="keycap">Arrows</kbd><span>Walk around the office (or click floor)</span></div>
              <div class="help-control-item"><kbd class="keycap">Click Floor</kbd><span>Click-to-walk to any spot or desk</span></div>
              <div class="help-control-item"><kbd class="keycap">E</kbd><span>Talk, repair, use IT Desk PC, or sip coffee</span></div>
              <div class="help-control-item"><kbd class="keycap">Space</kbd> / <kbd class="keycap">Click</kbd><span>Advance dialogue or lock timing bars</span></div>
              <div class="help-control-item"><kbd class="keycap">1–3</kbd><span>Pick quick dialogue replies</span></div>
              <div class="help-control-item"><kbd class="keycap">H</kbd> / <kbd class="keycap">Esc</kbd><span>Toggle Help / Close active modal</span></div>
            </div>
          </section>

          <section class="doc-section">
            <p class="doc-section-title">Daily IT Support Loop (9:00 AM – 5:00 PM)</p>
            <div class="lifecycle-strip">
              <span class="lifecycle-step">1. Incoming Call</span>
              <span class="lifecycle-arrow">→</span>
              <span class="lifecycle-step">2. Triage Chips</span>
              <span class="lifecycle-arrow">→</span>
              <span class="lifecycle-step">3. Walk &amp; Repair</span>
              <span class="lifecycle-arrow">→</span>
              <span class="lifecycle-step">4. Document &amp; Close</span>
            </div>
          </section>

          <section class="doc-section">
            <p class="doc-section-title">Quick Tips</p>
            <div class="puzzle-banner">
              <strong>IT Desk Computer:</strong> Press <strong>E</strong> at your IT Desk for Tickets, Knowledge Base, <strong>IT Shop</strong> upgrades, and Shift Monitor!<br>
              <strong>Coffee Maker:</strong> Grab a cup beside the Water Cooler — walk around holding it, press <strong>E</strong> to drink (+35% speed), or give it to a coworker (+30% Patience &amp; +5 Rep).<br>
              <strong>Bonuses:</strong> Spot-on Triage (+5 Rep/+$5), Repair Grades (S/A), and a <strong>Happy Office</strong> (+20% rewards &amp; EOD bonus) stack up fast!
            </div>
          </section>

          <div class="puzzle-actions">
            <button type="button" class="puzzle-btn puzzle-btn--success" data-help-close>Got It!</button>
          </div>
        </div>
      </div>
    `;

    this.rootEl.classList.remove('hidden');
    this.rootEl.setAttribute('aria-hidden', 'false');
    this.onOpenChange(true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.rootEl.classList.add('hidden');
    this.rootEl.setAttribute('aria-hidden', 'true');
    this.rootEl.innerHTML = '';
    this.onOpenChange(false);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown, true);
    this.rootEl.removeEventListener('click', this.handleClick);
  }
}
