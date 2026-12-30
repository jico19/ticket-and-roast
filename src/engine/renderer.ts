import {
  BREAK_ROOM_BOUNDS,
  CARPET_BOUNDS,
  OFFICE_CAT_POS,
  WINDOW_GROUPS,
} from '../data/officeMap';
import type { SpriteAtlas } from './sprites';
import type { UpgradeId } from '../data/upgrades';
import type { ActiveCrisis, OfficeMood } from '../types/state';
import type { TicketStatus } from '../types/ticket';
import type {
  CoworkerProfile,
  CoworkerRuntime,
  Interactable,
  OfficeChore,
  OfficeMap,
  PlayerState,
  Rect,
  StationId,
  TileKind,
  Vec2,
} from '../types/world';

interface RenderItem {
  sortY: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

export interface StationMarker {
  stationId: StationId;
  status: TicketStatus;
  isUrgent: boolean;
  isFocused: boolean;
}

export class OfficeRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly baseWidth: number;
  private readonly baseHeight: number;
  private readonly interactableById: Map<StationId, Interactable>;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly atlas: SpriteAtlas,
    private readonly map: OfficeMap,
  ) {
    this.baseWidth = map.cols * map.tileSize;
    this.baseHeight = map.rows * map.tileSize;
    this.canvas.width = this.baseWidth;
    this.canvas.height = this.baseHeight;
    this.interactableById = new Map(map.interactables.map((item) => [item.id, item]));

    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to initialize 2D canvas context.');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
  }

  resize(stage: HTMLElement): number {
    const paddingX = 20;
    const paddingY = 20;
    const availableWidth = Math.max(256, stage.clientWidth - paddingX);
    const availableHeight = Math.max(176, stage.clientHeight - paddingY);

    const rawScale = Math.max(
      0.75,
      Math.min(availableWidth / this.baseWidth, availableHeight / this.baseHeight),
    );
    const nearestFloor = Math.floor(rawScale);
    const scale =
      rawScale >= 1 && rawScale - nearestFloor <= 0.15 ? nearestFloor : rawScale;

    this.canvas.style.width = `${Math.floor(this.baseWidth * scale)}px`;
    this.canvas.style.height = `${Math.floor(this.baseHeight * scale)}px`;
    return scale;
  }

  render(
    player: PlayerState,
    coworkers: readonly CoworkerProfile[],
    activeInteractable: Interactable | null,
    stationMarkers: readonly StationMarker[] = [],
    focusedStationId: StationId | null = null,
    elapsedSec = 0,
    officeMood: OfficeMood = 'happy',
    ownedUpgrades: readonly UpgradeId[] = [],
    clockMinutes = 540,
    walkTarget: Vec2 | null = null,
    catPetAnimSeconds = 0,
    activeChores: readonly OfficeChore[] = [],
    activeChore: OfficeChore | null = null,
    coworkerRuntimes?: readonly CoworkerRuntime[],
    activeCrisis: ActiveCrisis | null = null,
  ): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, this.baseWidth, this.baseHeight);
    const hasEspresso = ownedUpgrades.includes('espresso_machine');
    const hasCat = ownedUpgrades.includes('cozy_office_cat');

    // Layer 1: Tiles, carpet/breakroom borders, and time-of-day window sunlight
    this.drawTiles(ctx);
    this.drawCarpetBorder(ctx);
    this.drawWindowSunlight(ctx, officeMood, clockMinutes);

    // Layer 2: Focused ticket station highlight & active proximity corner brackets
    if (focusedStationId) {
      const focusedStation = this.interactableById.get(focusedStationId);
      if (focusedStation) {
        this.drawFocusedStationHighlight(ctx, focusedStation.bounds);
      }
    }

    if (activeInteractable) {
      this.drawCornerBrackets(ctx, activeInteractable.bounds);
    } else if (activeChore) {
      this.drawCornerBrackets(ctx, {
        x: Math.round(activeChore.x - 8),
        y: Math.round(activeChore.y - 6),
        width: 16,
        height: 14,
      });
    }

    if (walkTarget) {
      const rx = Math.round(walkTarget.x);
      const ry = Math.round(walkTarget.y);
      const spread = 2 + (Math.floor(elapsedSec * 5) % 2);
      ctx.fillStyle = 'rgba(255, 224, 125, 0.9)';
      ctx.fillRect(rx - spread, ry - 1, 2, 2);
      ctx.fillRect(rx + spread - 1, ry - 1, 2, 2);
      ctx.fillRect(rx - 1, ry - spread, 2, 2);
      ctx.fillRect(rx - 1, ry + spread - 1, 2, 2);
    }

    // Layer 3: Y-sorted props, coworkers, and player
    const items: RenderItem[] = [];

    for (const prop of this.map.props) {
      items.push({
        sortY: prop.sortY,
        draw: (targetCtx) => {
          const key =
            prop.id === 'coffee_maker' && hasEspresso
              ? 'station_espresso_maker'
              : prop.spriteKey;
          const sprite = this.atlas.get(key);
          if (sprite) {
            targetCtx.drawImage(sprite, Math.round(prop.x), Math.round(prop.y));
          }
        },
      });
    }

    if (hasCat) {
      items.push({
        sortY: OFFICE_CAT_POS.y + 14,
        draw: (targetCtx) => {
          const catSprite = this.atlas.get('prop_office_cat');
          if (!catSprite) return;
          if (catPetAnimSeconds > 0) {
            const bob = Math.floor(elapsedSec * 7) % 2 === 0 ? -1 : 0;
            targetCtx.drawImage(catSprite, OFFICE_CAT_POS.x, OFFICE_CAT_POS.y + bob);
            const hx = OFFICE_CAT_POS.x + 6;
            const hy =
              OFFICE_CAT_POS.y - 7 - Math.round((1 - Math.min(1, catPetAnimSeconds / 2.2)) * 5);
            targetCtx.fillStyle = '#ff6b8b';
            targetCtx.fillRect(hx + 1, hy, 1, 1);
            targetCtx.fillRect(hx + 3, hy, 1, 1);
            targetCtx.fillRect(hx, hy + 1, 5, 2);
            targetCtx.fillRect(hx + 1, hy + 3, 3, 1);
            targetCtx.fillRect(hx + 2, hy + 4, 1, 1);
            targetCtx.fillStyle = '#ffe6ee';
            targetCtx.fillRect(hx + 1, hy + 1, 1, 1);
          } else {
            const bob = Math.floor(elapsedSec * 1.4) % 2 === 0 ? 0 : 1;
            targetCtx.drawImage(catSprite, OFFICE_CAT_POS.x, OFFICE_CAT_POS.y + bob);
            if (Math.floor(elapsedSec * 1.2) % 3 === 0) {
              targetCtx.fillStyle = 'rgba(255, 244, 214, 0.85)';
              targetCtx.font = 'bold 5px Consolas, monospace';
              targetCtx.fillText(
                'z',
                OFFICE_CAT_POS.x + 10,
                OFFICE_CAT_POS.y - 3 - (Math.floor(elapsedSec * 3) % 3),
              );
            }
          }
        },
      });
    }

    for (const chore of activeChores) {
      if (!chore.floorSprite) continue;
      const spriteKey = chore.floorSprite;
      items.push({
        sortY: chore.y + 4,
        draw: (targetCtx) => {
          const sprite = this.atlas.get(spriteKey);
          if (sprite) {
            targetCtx.drawImage(sprite, Math.round(chore.x - 8), Math.round(chore.y - 6));
          }
        },
      });
    }

    coworkers.forEach((coworker, index) => {
      const rt = coworkerRuntimes?.find((r) => r.id === coworker.id);
      const drawX = Math.round(rt ? rt.x : coworker.x);
      const drawY = Math.round(rt ? rt.y : coworker.y);
      const isPanicking = Boolean(rt?.panicking);
      const isReturning = Boolean(rt?.returning);
      const isWalking = Boolean(rt?.isWalking);
      const isPlayingArcade =
        rt?.activityPhase === 'doing' && rt.activityKind === 'arcade';
      const isPettingCat =
        rt?.activityPhase === 'doing' && rt.activityKind === 'cat';
      const isMoved =
        Math.abs(drawX - coworker.x) > 1 || Math.abs(drawY - coworker.y) > 1;
      const sortY = isPanicking || isReturning || isMoved ? drawY + 23 : coworker.sortY;

      items.push({
        sortY,
        draw: (targetCtx) => {
          const sprite = this.atlas.get(coworker.spriteKey);
          if (!sprite) return;
          const bob = isPanicking
            ? Math.floor(elapsedSec * 11 + index) % 2 === 0
              ? -2
              : 0
            : isWalking || isReturning
              ? Math.floor(elapsedSec * 6.5 + index) % 2 === 0
                ? -1
                : 0
              : isPlayingArcade
                ? Math.floor(elapsedSec * 5 + index) % 2 === 0
                  ? -1
                  : 0
                : Math.floor(elapsedSec * 1.15 + index * 0.85) % 2 === 0
                  ? 0
                  : 1;

          if (isPanicking || isReturning || isMoved) {
            targetCtx.fillStyle = 'rgba(28, 18, 10, 0.28)';
            targetCtx.fillRect(drawX + 4, drawY + 20, 8, 3);
          }

          if (rt?.facingLeft) {
            targetCtx.save();
            targetCtx.translate(drawX + 16, drawY + bob);
            targetCtx.scale(-1, 1);
            targetCtx.drawImage(sprite, 0, 0);
            targetCtx.restore();
          } else {
            targetCtx.drawImage(sprite, drawX, drawY + bob);
          }

          if (rt?.holdingItem === 'coffee') {
            const mx = drawX + (rt.facingLeft ? -1 : 12);
            const my = drawY + 11 + bob;
            targetCtx.fillStyle = '#4a2e1b';
            targetCtx.fillRect(mx - 1, my - 1, 6, 6);
            targetCtx.fillStyle = '#f7f0e1';
            targetCtx.fillRect(mx, my, 4, 4);
            targetCtx.fillStyle = '#4a2915';
            targetCtx.fillRect(mx, my, 4, 1);
            const wy = my - 2 - (Math.floor(elapsedSec * 5 + index) % 3);
            targetCtx.fillStyle = 'rgba(255, 248, 232, 0.85)';
            targetCtx.fillRect(mx + 1, wy, 1, 2);
          } else if (rt?.holdingItem === 'donut') {
            const dx = drawX + (rt.facingLeft ? -1 : 12);
            const dy = drawY + 12 + bob;
            targetCtx.fillStyle = '#4a2e1b';
            targetCtx.fillRect(dx - 1, dy - 1, 6, 5);
            targetCtx.fillStyle = '#c9884f';
            targetCtx.fillRect(dx, dy + 1, 4, 2);
            targetCtx.fillStyle = '#f48fb1';
            targetCtx.fillRect(dx, dy, 4, 2);
            targetCtx.fillStyle = '#fff5d6';
            targetCtx.fillRect(dx + 1, dy, 1, 1);
            targetCtx.fillStyle = '#f5cb5c';
            targetCtx.fillRect(dx + 3, dy + 1, 1, 1);
          }

          if (isPettingCat && hasCat) {
            const hx = OFFICE_CAT_POS.x + 6;
            const hy = OFFICE_CAT_POS.y - 8 - (Math.floor(elapsedSec * 4) % 5);
            targetCtx.fillStyle = '#ff6b8b';
            targetCtx.fillRect(hx + 1, hy, 1, 1);
            targetCtx.fillRect(hx + 3, hy, 1, 1);
            targetCtx.fillRect(hx, hy + 1, 5, 2);
            targetCtx.fillRect(hx + 1, hy + 3, 3, 1);
            targetCtx.fillRect(hx + 2, hy + 4, 1, 1);
            targetCtx.fillStyle = '#ffe6ee';
            targetCtx.fillRect(hx + 1, hy + 1, 1, 1);
          }

          if (rt && rt.annoyedTimer > 0 && !isPanicking) {
            const ax = drawX + 12;
            const ay = drawY - 5 + (Math.floor(elapsedSec * 9 + index) % 2);
            targetCtx.fillStyle = '#2a1210';
            targetCtx.fillRect(ax - 1, ay - 1, 7, 7);
            targetCtx.fillStyle = '#ff4f45';
            targetCtx.fillRect(ax + 1, ay, 1, 2);
            targetCtx.fillRect(ax + 3, ay, 1, 2);
            targetCtx.fillRect(ax, ay + 1, 2, 1);
            targetCtx.fillRect(ax + 3, ay + 1, 2, 1);
            targetCtx.fillRect(ax + 1, ay + 3, 1, 2);
            targetCtx.fillRect(ax + 3, ay + 3, 1, 2);
            targetCtx.fillRect(ax, ay + 3, 2, 1);
            targetCtx.fillRect(ax + 3, ay + 3, 2, 1);
          }

          if (isPanicking) {
            // Cyan sweat drop + tiny red panic !
            const sx = drawX + 13;
            const sy = drawY + 2 + (Math.floor(elapsedSec * 6 + index) % 3);
            targetCtx.fillStyle = '#2d5c78';
            targetCtx.fillRect(sx, sy - 1, 2, 4);
            targetCtx.fillStyle = '#9be3ff';
            targetCtx.fillRect(sx, sy, 2, 2);

            const ex = drawX + 7;
            const ey = drawY - 6 + (Math.floor(elapsedSec * 8 + index) % 2);
            targetCtx.fillStyle = '#2a1210';
            targetCtx.fillRect(ex - 1, ey - 1, 4, 7);
            targetCtx.fillStyle = '#ff5447';
            targetCtx.fillRect(ex, ey, 2, 3);
            targetCtx.fillRect(ex, ey + 4, 2, 1);
          }
        },
      });
    });

    items.push({
      sortY: player.y + player.height,
      draw: (targetCtx) => {
        const px = Math.round(player.x);
        const py = Math.round(player.y);

        // Soft pixel shadow under player's feet
        targetCtx.fillStyle = 'rgba(28, 18, 10, 0.34)';
        targetCtx.fillRect(px + 1, py + 5, 8, 3);
        targetCtx.fillRect(px, py + 6, 10, 1);

        const walkFrame = Math.floor(elapsedSec * 6) % 2;
        const walkKey = `player_${player.facing}_walk${walkFrame}`;
        const sprite = player.isMoving
          ? this.atlas.get(walkKey) ?? this.atlas.get(`player_${player.facing}`)
          : this.atlas.get(`player_${player.facing}`);
        if (sprite) {
          targetCtx.drawImage(sprite, px - 3, py - 16);
        }

        // Tiny ceramic mug & steam while holding or sipping coffee
        if (player.holdingCoffee || player.coffeeDrinkAnimSeconds > 0) {
          const isSipping = player.coffeeDrinkAnimSeconds > 0;
          const walkBob = !isSipping && player.isMoving ? (walkFrame === 0 ? 0 : -1) : 0;
          const mugX = player.facing === 'left' ? px - 4 : player.facing === 'right' ? px + 10 : px + 8;
          const mugY = py - 5 + walkBob + (isSipping ? -2 : 0);
          targetCtx.fillStyle = '#4a2e1b';
          targetCtx.fillRect(mugX - 1, mugY - 1, 6, 6);
          targetCtx.fillStyle = '#f7f0e1';
          targetCtx.fillRect(mugX, mugY, 4, 4);
          targetCtx.fillStyle = '#4a2915';
          targetCtx.fillRect(mugX, mugY, 4, 1);
          const wispY = mugY - 2 - (Math.floor(elapsedSec * 5) % 3);
          targetCtx.fillStyle = 'rgba(255, 248, 232, 0.85)';
          targetCtx.fillRect(mugX + 1, wispY, 1, 2);
        }

        // Tiny pink-glazed donut while holding a break-room snack
        if (player.holdingSnack && !player.holdingCoffee && player.coffeeDrinkAnimSeconds <= 0) {
          const walkBob = player.isMoving ? (walkFrame === 0 ? 0 : -1) : 0;
          const dx = player.facing === 'left' ? px - 4 : player.facing === 'right' ? px + 10 : px + 8;
          const dy = py - 5 + walkBob;
          targetCtx.fillStyle = '#4a2e1b';
          targetCtx.fillRect(dx - 1, dy - 1, 6, 5);
          targetCtx.fillStyle = '#c9884f';
          targetCtx.fillRect(dx, dy + 1, 4, 2);
          targetCtx.fillStyle = '#f48fb1';
          targetCtx.fillRect(dx, dy, 4, 2);
          targetCtx.fillStyle = '#fff5d6';
          targetCtx.fillRect(dx + 1, dy, 1, 1);
          targetCtx.fillStyle = '#f5cb5c';
          targetCtx.fillRect(dx + 3, dy + 1, 1, 1);
        }

        // Warm golden sparkle trail while caffeinated & moving
        if (player.coffeeBuffSeconds > 0 && player.isMoving) {
          const ox = player.facing === 'left' ? 11 : player.facing === 'right' ? -3 : 4;
          const phase = Math.floor(elapsedSec * 12) % 3;
          targetCtx.fillStyle = phase === 0 ? '#ffe89e' : '#fff5d6';
          targetCtx.fillRect(px + ox, py + 4 - phase, 1, 1);
          targetCtx.fillRect(px + ox + (phase === 1 ? 2 : -2), py + 6, 1, 1);
          targetCtx.fillStyle = 'rgba(255, 214, 102, 0.8)';
          targetCtx.fillRect(px + 4, py + 7, 1, 1);
        }
      },
    });

    items.sort((a, b) => a.sortY - b.sortY);
    for (const item of items) {
      item.draw(ctx);
    }

    // Layer 3.5: Cozy ambient animations (router LEDs, coffee steam, printer indicator, arcade glow, mood cues)
    this.drawAmbientOfficeEffects(ctx, stationMarkers, elapsedSec, officeMood, coworkers, activeCrisis);

    // Layer 4: Chore sparkles, floating ticket alert icons, crisis beacon & proximity chevron
    this.drawChoreSparkles(ctx, activeChores, elapsedSec);
    this.drawStationMarkers(ctx, stationMarkers, elapsedSec);

    if (activeCrisis) {
      const mf = this.interactableById.get('server_mainframe');
      if (mf) {
        const pulse = Math.sin(elapsedSec * 10) > 0;
        const bx = Math.round(mf.bounds.x) - 2;
        const by = Math.round(mf.bounds.y) - 2;
        const bw = Math.round(mf.bounds.width) + 4;
        const bh = Math.round(mf.bounds.height) + 4;
        ctx.fillStyle = pulse ? 'rgba(255, 72, 64, 0.32)' : 'rgba(255, 168, 56, 0.22)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = pulse ? '#ff4a40' : '#ffbc42';
        ctx.fillRect(bx, by, bw, 2);
        ctx.fillRect(bx, by + bh - 2, bw, 2);
        ctx.fillRect(bx, by, 2, bh);
        ctx.fillRect(bx + bw - 2, by, 2, bh);

        const urgentIcon = this.atlas.get('alert_urgent');
        if (urgentIcon) {
          const iy = Math.max(2, Math.round(mf.bounds.y - 12 + Math.sin(elapsedSec * 9) * 2));
          ctx.drawImage(urgentIcon, Math.round(mf.bounds.x + mf.bounds.width / 2 - 6), iy);
        }
      }
    }

    if (activeInteractable) {
      const hasMarker =
        stationMarkers.some((m) => m.stationId === activeInteractable.id) ||
        (activeCrisis !== null && activeInteractable.id === 'server_mainframe');
      if (!hasMarker) {
        this.drawTargetChevron(ctx, activeInteractable.bounds);
      }
    }

    // Gentle Golden Hour sunset wash late in the shift (02:45 PM - 05:00 PM)
    if (clockMinutes >= 885 && !activeCrisis) {
      const t = Math.min(1, (clockMinutes - 885) / 135);
      const alpha = 0.04 + t * 0.09;
      ctx.fillStyle = `rgba(255, 138, 62, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, this.baseWidth, this.baseHeight);
    }

    // Full red-alert lockdown lighting during active Crisis!
    if (activeCrisis) {
      const flicker = 0.09 + Math.abs(Math.sin(elapsedSec * 5.2)) * 0.1;
      ctx.fillStyle = `rgba(215, 36, 36, ${flicker.toFixed(3)})`;
      ctx.fillRect(0, 0, this.baseWidth, this.baseHeight);
      const barAlpha = 0.35 + Math.abs(Math.sin(elapsedSec * 7.5)) * 0.3;
      ctx.fillStyle = `rgba(255, 58, 48, ${barAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, this.baseWidth, 5);
      ctx.fillRect(0, this.baseHeight - 5, this.baseWidth, 5);
      ctx.fillRect(0, 0, 5, this.baseHeight);
      ctx.fillRect(this.baseWidth - 5, 0, 5, this.baseHeight);
    }
  }

  private drawTiles(ctx: CanvasRenderingContext2D): void {
    const size = this.map.tileSize;

    for (let row = 0; row < this.map.rows; row += 1) {
      const tileRow = this.map.tiles[row];
      if (!tileRow) continue;

      for (let col = 0; col < this.map.cols; col += 1) {
        const kind = tileRow[col];
        if (!kind) continue;

        const key = this.resolveTileSpriteKey(kind, row, col);
        const sprite = this.atlas.get(key);
        if (sprite) {
          ctx.drawImage(sprite, col * size, row * size);
        }
      }
    }
  }

  private resolveTileSpriteKey(kind: TileKind, row: number, col: number): string {
    switch (kind) {
      case 'floor_wood':
        return (row + col) % 2 === 0 ? 'tile_wood_a' : 'tile_wood_b';
      case 'floor_carpet':
        return 'tile_carpet';
      case 'floor_break_tile':
        return (row + col) % 2 === 0 ? 'tile_break_a' : 'tile_break_b';
      case 'floor_tech_tile':
        return 'tile_tech';
      case 'wall':
        return 'tile_wall';
      case 'wall_base':
        return 'tile_wall_base';
      case 'window':
        return 'tile_window';
      case 'window_base':
        return 'tile_window_base';
      case 'door':
        return 'tile_door';
    }
  }

  private drawCarpetBorder(ctx: CanvasRenderingContext2D): void {
    const s = this.map.tileSize;
    const x = CARPET_BOUNDS.minCol * s;
    const y = CARPET_BOUNDS.minRow * s;
    const w = (CARPET_BOUNDS.maxCol - CARPET_BOUNDS.minCol + 1) * s;
    const h = (CARPET_BOUNDS.maxRow - CARPET_BOUNDS.minRow + 1) * s;

    ctx.fillStyle = '#476a4f';
    ctx.fillRect(x, y, w, 1);
    ctx.fillRect(x, y + h - 1, w, 1);
    ctx.fillRect(x, y, 1, h);
    ctx.fillRect(x + w - 1, y, 1, h);

    ctx.fillStyle = '#89ab88';
    ctx.fillRect(x + 2, y + 2, w - 4, 1);
    ctx.fillRect(x + 2, y + h - 3, w - 4, 1);
    ctx.fillRect(x + 2, y + 2, 1, h - 4);
    ctx.fillRect(x + w - 3, y + 2, 1, h - 4);

    // Subtle warm oak trim edging the break room tile zone
    const bx = BREAK_ROOM_BOUNDS.minCol * s;
    const by = BREAK_ROOM_BOUNDS.minRow * s;
    const bw = (BREAK_ROOM_BOUNDS.maxCol - BREAK_ROOM_BOUNDS.minCol + 1) * s;
    const bh = (BREAK_ROOM_BOUNDS.maxRow - BREAK_ROOM_BOUNDS.minRow + 1) * s;
    ctx.fillStyle = '#8f6746';
    ctx.fillRect(bx, by + bh - 1, bw, 1);
    ctx.fillRect(bx, by, 1, bh);
  }

  private drawWindowSunlight(
    ctx: CanvasRenderingContext2D,
    officeMood: OfficeMood,
    clockMinutes: number,
  ): void {
    const s = this.map.tileSize;
    if (clockMinutes >= 885) {
      // Golden Hour sunset beams
      const t = Math.min(1, (clockMinutes - 885) / 135);
      const alpha = officeMood === 'stressed' ? 0.14 : 0.2 + t * 0.08;
      ctx.fillStyle = `rgba(255, 168, 88, ${alpha.toFixed(2)})`;
    } else if (clockMinutes < 690) {
      // Warm morning sunlight
      ctx.fillStyle =
        officeMood === 'stressed'
          ? 'rgba(235, 210, 195, 0.09)'
          : 'rgba(255, 238, 178, 0.18)';
    } else {
      // Crisp midday light
      ctx.fillStyle =
        officeMood === 'happy'
          ? 'rgba(255, 244, 200, 0.16)'
          : officeMood === 'stressed'
            ? 'rgba(235, 210, 195, 0.08)'
            : 'rgba(255, 240, 190, 0.12)';
    }

    for (const group of WINDOW_GROUPS) {
      const startX = group.startCol * s + 2;
      const width = (group.endCol - group.startCol + 1) * s - 4;
      ctx.fillRect(startX, 2 * s, width, 20);
      ctx.fillRect(startX - 2, 2 * s + 12, width + 4, 18);
    }
  }

  private drawFocusedStationHighlight(ctx: CanvasRenderingContext2D, bounds: Rect): void {
    const x = Math.round(bounds.x) - 2;
    const y = Math.round(bounds.y) - 2;
    const w = Math.round(bounds.width) + 4;
    const h = Math.round(bounds.height) + 4;

    ctx.fillStyle = 'rgba(78, 176, 165, 0.24)';
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = '#4eb0a5';
    ctx.fillRect(x, y, w, 2);
    ctx.fillRect(x, y + h - 2, w, 2);
    ctx.fillRect(x, y, 2, h);
    ctx.fillRect(x + w - 2, y, 2, h);
  }

  private drawCornerBrackets(ctx: CanvasRenderingContext2D, bounds: Rect): void {
    const x = Math.round(bounds.x) - 1;
    const y = Math.round(bounds.y) - 1;
    const w = Math.round(bounds.width) + 2;
    const h = Math.round(bounds.height) + 2;
    const len = 4;

    ctx.fillStyle = '#f5cb5c';
    ctx.fillRect(x, y, len, 1);
    ctx.fillRect(x, y, 1, len);
    ctx.fillRect(x + w - len, y, len, 1);
    ctx.fillRect(x + w - 1, y, 1, len);
    ctx.fillRect(x, y + h - 1, len, 1);
    ctx.fillRect(x, y + h - len, 1, len);
    ctx.fillRect(x + w - len, y + h - 1, len, 1);
    ctx.fillRect(x + w - 1, y + h - len, 1, len);
  }

  private drawStationMarkers(
    ctx: CanvasRenderingContext2D,
    markers: readonly StationMarker[],
    elapsedSec: number,
  ): void {
    const bob = Math.round(Math.sin(elapsedSec * 4));

    for (const marker of markers) {
      const station = this.interactableById.get(marker.stationId);
      if (!station) continue;

      let spriteKey = 'alert_exclaim';
      if (marker.status === 'new') {
        spriteKey = 'alert_question';
      } else if (marker.isUrgent) {
        spriteKey = 'alert_urgent';
      } else if (marker.isFocused) {
        spriteKey = 'alert_pinned';
      }

      const sprite = this.atlas.get(spriteKey);
      if (!sprite) continue;

      const x = Math.round(station.bounds.x + station.bounds.width / 2 - 6);
      const isCoworkerDesk = marker.stationId.startsWith('desk_');
      const baseTop = isCoworkerDesk ? station.bounds.y - 21 : station.bounds.y - 12;
      const y = Math.max(2, Math.round(baseTop + bob));

      if (marker.isFocused) {
        ctx.fillStyle = '#4eb0a5';
        ctx.fillRect(x - 1, y - 1, 14, 1);
        ctx.fillRect(x - 1, y + 11, 14, 1);
        ctx.fillRect(x - 1, y - 1, 1, 13);
        ctx.fillRect(x + 12, y - 1, 1, 13);
      }

      ctx.drawImage(sprite, x, y);
    }
  }

  private drawChoreSparkles(
    ctx: CanvasRenderingContext2D,
    chores: readonly OfficeChore[],
    elapsedSec: number,
  ): void {
    for (let i = 0; i < chores.length; i += 1) {
      const chore = chores[i];
      if (!chore) continue;
      const pulse = Math.floor(elapsedSec * 4 + i * 1.3) % 2 === 0;
      const bob = Math.round(Math.sin(elapsedSec * 3.8 + i) * 1.5);
      const sx = Math.round(chore.x);
      const sy = Math.max(4, Math.round(chore.y - 10 + bob));

      ctx.fillStyle = '#2a1c14';
      ctx.fillRect(sx - 1, sy - 3, 3, 7);
      ctx.fillRect(sx - 3, sy - 1, 7, 3);
      ctx.fillStyle = pulse ? '#ffe285' : '#80ed99';
      ctx.fillRect(sx, sy - 2, 1, 5);
      ctx.fillRect(sx - 2, sy, 5, 1);
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(sx, sy, 1, 1);
    }
  }

  private drawAmbientOfficeEffects(
    ctx: CanvasRenderingContext2D,
    stationMarkers: readonly StationMarker[],
    elapsedSec: number,
    officeMood: OfficeMood,
    coworkers: readonly CoworkerProfile[],
    activeCrisis: ActiveCrisis | null,
  ): void {
    // 1. Blinking Network Rack & Core Server Mainframe LEDs (racks at x=36,y=22 and x=72,y=22)
    if (activeCrisis) {
      const flash = Math.floor(elapsedSec * 9) % 2 === 0;
      ctx.fillStyle = flash ? '#ff4a40' : '#ffbd4a';
      ctx.fillRect(42, 26, 2, 1);
      ctx.fillRect(78, 26, 2, 1);
      ctx.fillStyle = flash ? '#ffbd4a' : '#ff4a40';
      ctx.fillRect(48, 26, 2, 1);
      ctx.fillRect(84, 26, 2, 1);
      ctx.fillStyle = flash ? '#ff4a40' : '#631d19';
      ctx.fillRect(60, 34, 2, 1);
      ctx.fillRect(96, 34, 2, 1);
    } else {
      const ledA = Math.floor(elapsedSec * 2.1) % 2 === 0;
      const ledB = Math.floor(elapsedSec * 1.6 + 0.5) % 2 === 0;
      const ledC = Math.floor(elapsedSec * 3.0) % 2 === 0;
      ctx.fillStyle = ledA ? '#80ed99' : '#265c34';
      ctx.fillRect(42, 26, 2, 1);
      ctx.fillRect(78, 26, 2, 1);
      ctx.fillStyle = ledB ? '#6ec2e6' : '#21475c';
      ctx.fillRect(48, 26, 2, 1);
      ctx.fillRect(84, 26, 2, 1);
      ctx.fillStyle = ledC ? '#f7c95c' : '#5e4a1c';
      ctx.fillRect(60, 34, 1, 1);
      ctx.fillRect(96, 34, 1, 1);
    }

    // 2. Subtle coffee mug steam rising at IT Desk (desk at x=38, y=294, mug at +36,+9)
    const steamPhase1 = (elapsedSec * 1.1) % 1;
    const steamPhase2 = (elapsedSec * 1.1 + 0.5) % 1;
    const drawWisp = (baseX: number, baseY: number, phase: number): void => {
      const y = Math.round(baseY - phase * 6);
      const x = Math.round(baseX + Math.sin(phase * Math.PI * 2) * 1);
      const alpha = Math.sin(phase * Math.PI) * 0.6;
      if (alpha <= 0.05) return;
      ctx.fillStyle = `rgba(255, 248, 232, ${alpha.toFixed(2)})`;
      ctx.fillRect(x, y, 1, 2);
    };
    drawWisp(75, 301, steamPhase1);
    drawWisp(77, 301, steamPhase2);

    // 2.5. Coffee Maker carafe steam & subtle warm LED pulse (x=350, y=22)
    drawWisp(356, 29, steamPhase1);
    drawWisp(358, 29, steamPhase2);
    const coffeeLedOn = Math.floor(elapsedSec * 1.4) % 2 === 0;
    ctx.fillStyle = coffeeLedOn ? '#ff6454' : '#a83e36';
    ctx.fillRect(360, 26, 1, 1);

    // 2.6. Retro Break Room Arcade CRT shimmer (cabinet at x=426, y=20)
    const arcadeTick = Math.floor(elapsedSec * 3.5) % 3;
    ctx.fillStyle = arcadeTick === 0 ? '#5ee6c5' : arcadeTick === 1 ? '#ffd166' : '#80ed99';
    ctx.fillRect(431 + arcadeTick * 3, 27 + (arcadeTick % 2), 2, 2);
    ctx.fillStyle = arcadeTick === 1 ? '#ff6b8b' : '#4ecdc4';
    ctx.fillRect(441, 31 - arcadeTick, 2, 1);

    // 3. Printer status indicator LED (printer at x=196, y=23, LED at +24,+6)
    const printerHasTicket = stationMarkers.some((m) => m.stationId === 'printer_corner');
    if (printerHasTicket) {
      const blink = Math.floor(elapsedSec * 5) % 2 === 0;
      ctx.fillStyle = blink ? '#ff6454' : '#732822';
      ctx.fillRect(220, 29, 2, 2);
    } else {
      ctx.fillStyle = '#5bd175';
      ctx.fillRect(220, 29, 2, 1);
    }

    // 4. Stressed office mood cue: subtle pulsing tint + sweat drops on waiting coworkers
    if (officeMood === 'stressed') {
      const pulse = 0.08 + Math.abs(Math.sin(elapsedSec * 3.2)) * 0.06;
      ctx.fillStyle = `rgba(220, 82, 70, ${pulse.toFixed(2)})`;
      ctx.fillRect(0, 0, this.baseWidth, 6);
      ctx.fillRect(0, this.baseHeight - 6, this.baseWidth, 6);

      const dropOffset = Math.floor(elapsedSec * 4) % 3;
      for (const coworker of coworkers) {
        const hasMarker = stationMarkers.some((m) => m.stationId === coworker.stationId);
        if (!hasMarker) continue;
        const sx = Math.round(coworker.x) + 13;
        const sy = Math.round(coworker.y) + 2 + dropOffset;
        ctx.fillStyle = '#2d5c78';
        ctx.fillRect(sx, sy - 1, 2, 4);
        ctx.fillStyle = '#9be3ff';
        ctx.fillRect(sx, sy, 2, 2);
      }
    }
  }

  private drawTargetChevron(ctx: CanvasRenderingContext2D, bounds: Rect): void {
    const centerX = Math.round(bounds.x + bounds.width / 2);
    const topY = Math.max(2, Math.round(bounds.y) - 7);

    ctx.fillStyle = '#2a1c14';
    ctx.fillRect(centerX - 3, topY - 1, 7, 2);
    ctx.fillRect(centerX - 2, topY + 1, 5, 2);
    ctx.fillRect(centerX - 1, topY + 3, 3, 2);

    ctx.fillStyle = '#ffd966';
    ctx.fillRect(centerX - 2, topY, 5, 1);
    ctx.fillRect(centerX - 1, topY + 1, 3, 1);
    ctx.fillRect(centerX, topY + 2, 1, 1);
  }
}
