import type { Vec2 } from '../types/world';

const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const MOVEMENT_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

export class InputController {
  private readonly heldKeys = new Set<string>();
  private interactQueued = false;
  private paused = false;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.paused) {
      return;
    }

    if (ARROW_KEYS.has(event.code)) {
      event.preventDefault();
    }

    if (MOVEMENT_KEYS.has(event.code)) {
      this.heldKeys.add(event.code);
      return;
    }

    if (event.code === 'KeyE' && !event.repeat) {
      this.interactQueued = true;
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (MOVEMENT_KEYS.has(event.code)) {
      this.heldKeys.delete(event.code);
    }
  };

  private readonly onBlur = (): void => {
    this.clearState();
  };

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.clearState();
    }
  }

  getMoveVector(): Vec2 {
    if (this.paused) {
      return { x: 0, y: 0 };
    }

    let x = 0;
    let y = 0;

    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) x -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) x += 1;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) y -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) y += 1;

    if (x !== 0 && y !== 0) {
      const inv = 1 / Math.SQRT2;
      x *= inv;
      y *= inv;
    }

    return { x, y };
  }

  consumeInteract(): boolean {
    if (this.paused || !this.interactQueued) {
      return false;
    }
    this.interactQueued = false;
    return true;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  private clearState(): void {
    this.heldKeys.clear();
    this.interactQueued = false;
  }
}
