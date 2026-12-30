/**
 * Sprite-swap contract for Pixelated IT.
 *
 * Every sprite is addressed by a stable string key, e.g.:
 * - 'player_down', 'player_up', 'player_left', 'player_right'
 * - 'npc_mara', 'npc_ken', 'npc_toby', 'npc_reyes'
 * - 'station_it_desk', 'station_coworker_desk', 'station_manager_desk'
 * - 'station_printer', 'station_network_rack'
 * - 'tile_wood_a', 'tile_wood_b', 'tile_carpet', 'tile_wall', 'tile_window'
 *
 * V1 registers procedural 16x16 / 16x24 / 32x24 / 48x24 offscreen canvases
 * under these keys. Later, external PNG sprite sheets (PixelLab, Retro
 * Diffusion, LimeZu) can override the exact same keys without changing
 * gameplay or renderer code.
 */
export type SpriteKey = string;

export type SpriteSource = HTMLCanvasElement | HTMLImageElement | ImageBitmap;

export interface SpriteAtlas {
  get(key: SpriteKey): SpriteSource | undefined;
  has(key: SpriteKey): boolean;
  register(key: SpriteKey, source: SpriteSource): void;
  keys(): SpriteKey[];
}

export class InMemorySpriteAtlas implements SpriteAtlas {
  private readonly sprites = new Map<SpriteKey, SpriteSource>();

  get(key: SpriteKey): SpriteSource | undefined {
    return this.sprites.get(key);
  }

  has(key: SpriteKey): boolean {
    return this.sprites.has(key);
  }

  register(key: SpriteKey, source: SpriteSource): void {
    this.sprites.set(key, source);
  }

  keys(): SpriteKey[] {
    return Array.from(this.sprites.keys());
  }
}

type Palette = Record<string, string>;

function createSpriteCanvas(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create offscreen 2D canvas context for sprite.');
  }
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  return canvas;
}

function drawPixelMatrix(
  ctx: CanvasRenderingContext2D,
  matrix: readonly string[],
  palette: Palette,
  offsetX = 0,
  offsetY = 0,
): void {
  for (let row = 0; row < matrix.length; row += 1) {
    const line = matrix[row];
    if (!line) continue;
    for (let col = 0; col < line.length; col += 1) {
      const ch = line[col];
      if (!ch || ch === '.' || ch === ' ') continue;
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(offsetX + col, offsetY + row, 1, 1);
    }
  }
}

interface CharacterOptions {
  hair: string;
  hairShade: string;
  skin: string;
  skinShade: string;
  shirt: string;
  shirtShade: string;
  accent?: string;
  pants: string;
  pantsShade: string;
  shoes: string;
  glasses?: boolean;
  bun?: boolean;
  tie?: string;
  lanyard?: string;
  facing: 'down' | 'up' | 'left' | 'right';
}

function createCharacterSprite(opts: CharacterOptions): HTMLCanvasElement {
  return createSpriteCanvas(16, 24, (ctx) => {
    const p: Palette = {
      o: '#2a1c14', // warm outline
      h: opts.hair,
      H: opts.hairShade,
      s: opts.skin,
      S: opts.skinShade,
      c: opts.shirt,
      C: opts.shirtShade,
      a: opts.accent ?? opts.shirtShade,
      p: opts.pants,
      P: opts.pantsShade,
      b: opts.shoes,
      e: '#251a13', // eyes
      g: '#cfe8f5', // glasses lens
      t: opts.tie ?? '#c45147',
      l: opts.lanyard ?? '#f4d36a',
    };

    if (opts.facing === 'up') {
      const matrix = [
        '................',
        '................',
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohhhhhhhho...',
        '...ohhhHHhhho...',
        '...oHHHHHHHHo...',
        '...oHHHHHHHHo...',
        '....oHHHHHHo....',
        '.....oHHHHo.....',
        '....occcccco....',
        '...occcccccco...',
        '...oCccccccCo...',
        '...oCccccccCo...',
        '...oCccccccCo...',
        '....oCCCCCCo....',
        '....oppppppo....',
        '....oppPPppo....',
        '....opp..ppo....',
        '....oPP..PPo....',
        '....oPP..PPo....',
        '....obboobbo....',
        '.....oo..oo.....',
        '................',
      ];
      drawPixelMatrix(ctx, matrix, p);
      if (opts.bun) {
        ctx.fillStyle = opts.hairShade;
        ctx.fillRect(6, 1, 4, 2);
        ctx.fillStyle = '#2a1c14';
        ctx.fillRect(6, 0, 4, 1);
      }
      return;
    }

    if (opts.facing === 'left' || opts.facing === 'right') {
      const matrix = [
        '................',
        '................',
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohhhhhhhho...',
        '...ohhhhHssso...',
        '...ohhHHsesso...',
        '...ohHHhssSso...',
        '....ohHhsSSo....',
        '.....ooosoo.....',
        '.....occcco.....',
        '....occcCcco....',
        '....occsccco....',
        '....oCccccCo....',
        '....oCcsccCo....',
        '.....oCCCCo.....',
        '.....oppppo.....',
        '.....opPPpo.....',
        '.....oppppo.....',
        '.....oPPPPo.....',
        '.....oPPPPo.....',
        '.....obbbbo.....',
        '......oooo......',
        '................',
      ];
      const sprite = createSpriteCanvas(16, 24, (inner) => {
        drawPixelMatrix(inner, matrix, p);
        if (opts.glasses) {
          inner.fillStyle = '#3b2b22';
          inner.fillRect(9, 6, 3, 1);
          inner.fillStyle = '#cfe8f5';
          inner.fillRect(10, 6, 2, 1);
        }
        if (opts.lanyard) {
          inner.fillStyle = opts.lanyard;
          inner.fillRect(9, 11, 1, 3);
        }
      });

      if (opts.facing === 'left') {
        ctx.save();
        ctx.translate(16, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(sprite, 0, 0);
        ctx.restore();
      } else {
        ctx.drawImage(sprite, 0, 0);
      }
      return;
    }

    // Front facing ('down')
    const matrix = [
      '................',
      '................',
      '.....oooooo.....',
      '....ohhhhhho....',
      '...ohhhhhhhho...',
      '...ohHHssHHho...',
      '...oHsesesSHo...',
      '...oHssssssHo...',
      '....osSSSSso....',
      '.....oossoo.....',
      '....occcccco....',
      '...osccccccso...',
      '...oCccccccCo...',
      '...oCccccccCo...',
      '...oCccccccCo...',
      '....oCCCCCCo....',
      '....oppppppo....',
      '....oppPPppo....',
      '....opp..ppo....',
      '....oPP..PPo....',
      '....oPP..PPo....',
      '....obboobbo....',
      '.....oo..oo.....',
      '................',
    ];
    drawPixelMatrix(ctx, matrix, p);

    if (opts.bun) {
      ctx.fillStyle = '#2a1c14';
      ctx.fillRect(6, 0, 4, 1);
      ctx.fillStyle = opts.hairShade;
      ctx.fillRect(6, 1, 4, 2);
      ctx.fillStyle = opts.hair;
      ctx.fillRect(7, 1, 2, 1);
    }
    if (opts.glasses) {
      ctx.fillStyle = '#3b2b22';
      ctx.fillRect(5, 6, 6, 1);
      ctx.fillStyle = '#cfe8f5';
      ctx.fillRect(6, 6, 1, 1);
      ctx.fillRect(9, 6, 1, 1);
      ctx.fillStyle = '#251a13';
      ctx.fillRect(6, 6, 1, 1);
      ctx.fillRect(9, 6, 1, 1);
      ctx.fillStyle = '#6c7c85';
      ctx.fillRect(5, 5, 2, 1);
      ctx.fillRect(9, 5, 2, 1);
    }
    if (opts.tie) {
      ctx.fillStyle = opts.tie;
      ctx.fillRect(7, 10, 2, 1);
      ctx.fillRect(7, 11, 1, 3);
      ctx.fillStyle = '#99372f';
      ctx.fillRect(8, 11, 1, 3);
    }
    if (opts.lanyard) {
      ctx.fillStyle = opts.lanyard;
      ctx.fillRect(6, 10, 1, 2);
      ctx.fillRect(9, 10, 1, 2);
      ctx.fillRect(7, 12, 2, 2);
      ctx.fillStyle = '#fff5d6';
      ctx.fillRect(7, 13, 2, 2);
    }
    if (opts.accent) {
      ctx.fillStyle = opts.accent;
      ctx.fillRect(9, 12, 1, 1); // subtle lapel pin / badge detail
    }
  });
}

function registerTiles(atlas: SpriteAtlas): void {
  // Warm wooden floor planks (variant A)
  atlas.register(
    'tile_wood_a',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#c89c6a';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#cfA473';
      ctx.fillRect(0, 1, 16, 3);
      ctx.fillRect(0, 9, 16, 3);
      ctx.fillStyle = '#b48758';
      ctx.fillRect(0, 7, 16, 1);
      ctx.fillRect(0, 15, 16, 1);
      // Plank seams
      ctx.fillStyle = '#a87c4e';
      ctx.fillRect(6, 0, 1, 8);
      ctx.fillRect(13, 8, 1, 8);
      // Subtle grain dot
      ctx.fillStyle = '#bd9060';
      ctx.fillRect(2, 4, 2, 1);
      ctx.fillRect(9, 12, 2, 1);
    }),
  );

  // Warm wooden floor planks (variant B)
  atlas.register(
    'tile_wood_b',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#c09362';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#c99c6b';
      ctx.fillRect(0, 2, 16, 2);
      ctx.fillRect(0, 10, 16, 2);
      ctx.fillStyle = '#ad8052';
      ctx.fillRect(0, 7, 16, 1);
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillStyle = '#a17448';
      ctx.fillRect(11, 0, 1, 8);
      ctx.fillRect(4, 8, 1, 8);
      ctx.fillStyle = '#b58758';
      ctx.fillRect(3, 3, 2, 1);
      ctx.fillRect(11, 11, 2, 1);
    }),
  );

  // Cozy sage carpet tile
  atlas.register(
    'tile_carpet',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#608b69';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#699572';
      ctx.fillRect(2, 2, 2, 2);
      ctx.fillRect(10, 6, 2, 2);
      ctx.fillRect(6, 12, 2, 2);
      ctx.fillStyle = '#557d5e';
      ctx.fillRect(8, 2, 1, 1);
      ctx.fillRect(3, 10, 1, 1);
      ctx.fillRect(13, 12, 1, 1);
    }),
  );

  // Break room ceramic tile (cream)
  atlas.register(
    'tile_break_a',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#e6d8be';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#efe4cf';
      ctx.fillRect(1, 1, 14, 2);
      ctx.fillStyle = '#d1bfa2';
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillRect(15, 0, 1, 16);
      ctx.fillStyle = '#dccab0';
      ctx.fillRect(4, 9, 2, 1);
      ctx.fillRect(11, 5, 1, 1);
    }),
  );

  // Break room ceramic tile (soft terracotta)
  atlas.register(
    'tile_break_b',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#cfa889';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#dab598';
      ctx.fillRect(1, 1, 14, 2);
      ctx.fillStyle = '#b58d70';
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillRect(15, 0, 1, 16);
      ctx.fillStyle = '#c49b7c';
      ctx.fillRect(3, 10, 2, 1);
      ctx.fillRect(10, 4, 2, 1);
    }),
  );

  // Anti-static IT / server alcove slate-blue tile
  atlas.register(
    'tile_tech',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#596c7d';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#64788a';
      ctx.fillRect(1, 1, 14, 14);
      ctx.fillStyle = '#4c5d6c';
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillRect(15, 0, 1, 16);
      // Subtle corner rivets
      ctx.fillStyle = '#7c92a6';
      ctx.fillRect(2, 2, 1, 1);
      ctx.fillRect(13, 2, 1, 1);
      ctx.fillRect(2, 13, 1, 1);
      ctx.fillRect(13, 13, 1, 1);
    }),
  );

  // Cozy cream/plaster upper wall with wood wainscot trim
  atlas.register(
    'tile_wall',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#6b4c38';
      ctx.fillRect(0, 0, 16, 4);
      ctx.fillStyle = '#4e3526';
      ctx.fillRect(0, 0, 16, 1);
      ctx.fillStyle = '#dfd0b8';
      ctx.fillRect(0, 4, 16, 12);
      ctx.fillStyle = '#d3c2a8';
      ctx.fillRect(0, 14, 16, 2);
    }),
  );

  // Lower wall wainscoting + baseboard
  atlas.register(
    'tile_wall_base',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#d8c8ae';
      ctx.fillRect(0, 0, 16, 5);
      ctx.fillStyle = '#8b6246';
      ctx.fillRect(0, 5, 16, 2);
      ctx.fillStyle = '#734f36';
      ctx.fillRect(0, 7, 16, 6);
      ctx.fillStyle = '#63432d';
      ctx.fillRect(3, 8, 1, 4);
      ctx.fillRect(12, 8, 1, 4);
      ctx.fillStyle = '#4b3120';
      ctx.fillRect(0, 13, 16, 3);
    }),
  );

  // Sunny office window (top half)
  atlas.register(
    'tile_window',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#6b4c38';
      ctx.fillRect(0, 0, 16, 4);
      ctx.fillStyle = '#4e3526';
      ctx.fillRect(0, 0, 16, 1);
      // Outer window frame
      ctx.fillStyle = '#8c6244';
      ctx.fillRect(0, 4, 16, 12);
      // Bright daylight sky glass
      ctx.fillStyle = '#a8dbf0';
      ctx.fillRect(2, 6, 12, 10);
      ctx.fillStyle = '#cdeefa';
      ctx.fillRect(2, 6, 12, 4);
      // Soft cloud streak
      ctx.fillStyle = '#f3fbff';
      ctx.fillRect(4, 9, 5, 2);
      ctx.fillRect(9, 12, 3, 2);
      // Mullion divider
      ctx.fillStyle = '#8c6244';
      ctx.fillRect(7, 6, 2, 10);
    }),
  );

  // Sunny office window (bottom half + sill)
  atlas.register(
    'tile_window_base',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#8c6244';
      ctx.fillRect(0, 0, 16, 6);
      ctx.fillStyle = '#9fd3e8';
      ctx.fillRect(2, 0, 12, 4);
      ctx.fillStyle = '#8c6244';
      ctx.fillRect(7, 0, 2, 4);
      // Window sill
      ctx.fillStyle = '#a87d5b';
      ctx.fillRect(0, 4, 16, 2);
      // Lower wainscot
      ctx.fillStyle = '#734f36';
      ctx.fillRect(0, 6, 16, 7);
      ctx.fillStyle = '#4b3120';
      ctx.fillRect(0, 13, 16, 3);
    }),
  );

  // South exit doorway mat
  atlas.register(
    'tile_door',
    createSpriteCanvas(16, 16, (ctx) => {
      ctx.fillStyle = '#4e3526';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#946c4f';
      ctx.fillRect(1, 0, 14, 11);
      ctx.fillStyle = '#b48a69';
      ctx.fillRect(2, 1, 12, 3);
      ctx.fillStyle = '#6c4932';
      ctx.fillRect(1, 11, 14, 5);
    }),
  );
}

function registerCharacters(atlas: SpriteAtlas): void {
  const playerBase = {
    hair: '#3b2920',
    hairShade: '#261812',
    skin: '#f0c49d',
    skinShade: '#d5a179',
    shirt: '#3c8c89',
    shirtShade: '#2b6664',
    pants: '#876d4f',
    pantsShade: '#695239',
    shoes: '#35261e',
    lanyard: '#f4d36a',
  };

  atlas.register('player_down', createCharacterSprite({ ...playerBase, facing: 'down' }));
  atlas.register('player_up', createCharacterSprite({ ...playerBase, facing: 'up' }));
  atlas.register('player_left', createCharacterSprite({ ...playerBase, facing: 'left' }));
  atlas.register('player_right', createCharacterSprite({ ...playerBase, facing: 'right' }));

  const createWalkVariant = (
    facing: 'down' | 'up' | 'left' | 'right',
    frame: 0 | 1,
  ): HTMLCanvasElement => {
    const base = createCharacterSprite({ ...playerBase, facing });
    return createSpriteCanvas(16, 24, (ctx) => {
      // Head & torso subtle 1px stride bob on frame 1
      const bobY = frame === 1 ? -1 : 0;
      ctx.drawImage(base, 0, 0, 16, 17, 0, bobY, 16, 17);

      if (facing === 'down' || facing === 'up') {
        // Alternate left/right leg lift by 1px
        const leftLift = frame === 0 ? -1 : 0;
        const rightLift = frame === 1 ? -1 : 0;
        ctx.drawImage(base, 0, 17, 8, 7, 0, 17 + leftLift, 8, 7);
        ctx.drawImage(base, 8, 17, 8, 7, 8, 17 + rightLift, 8, 7);
      } else {
        // Side stride: subtle scissor offset
        const topShift = frame === 0 ? -1 : 1;
        ctx.drawImage(base, 0, 17, 16, 3, topShift, 17, 16, 3);
        ctx.drawImage(base, 0, 20, 16, 4, -topShift, 20, 16, 4);
      }
    });
  };

  for (const facing of ['down', 'up', 'left', 'right'] as const) {
    atlas.register(`player_${facing}_walk0`, createWalkVariant(facing, 0));
    atlas.register(`player_${facing}_walk1`, createWalkVariant(facing, 1));
  }

  // Mara (HR) — auburn hair, coral cardigan
  atlas.register(
    'npc_mara',
    createCharacterSprite({
      hair: '#8a3d2b',
      hairShade: '#5d2619',
      skin: '#f2c8a3',
      skinShade: '#d5a47d',
      shirt: '#df7861',
      shirtShade: '#b85742',
      pants: '#4d4a5c',
      pantsShade: '#393645',
      shoes: '#3b271e',
      facing: 'down',
    }),
  );

  // Ken (Accounting) — neat dark hair, glasses, blue dress shirt & tie
  atlas.register(
    'npc_ken',
    createCharacterSprite({
      hair: '#2b2a2f',
      hairShade: '#19181d',
      skin: '#edc29c',
      skinShade: '#cf9d75',
      shirt: '#8db7d8',
      shirtShade: '#668faf',
      pants: '#4c525c',
      pantsShade: '#383d45',
      shoes: '#2d231d',
      glasses: true,
      tie: '#b84742',
      facing: 'down',
    }),
  );

  // Toby (Intern) — messy light-brown hair, warm amber hoodie
  atlas.register(
    'npc_toby',
    createCharacterSprite({
      hair: '#8c6239',
      hairShade: '#634224',
      skin: '#f5cfb0',
      skinShade: '#d8ab86',
      shirt: '#e0a53f',
      shirtShade: '#b77f26',
      pants: '#4a647c',
      pantsShade: '#35495c',
      shoes: '#3d3028',
      facing: 'down',
    }),
  );

  // Ms. Reyes (Manager) — dark hair bun, plum/navy blazer with gold pin
  atlas.register(
    'npc_reyes',
    createCharacterSprite({
      hair: '#241c1d',
      hairShade: '#140f10',
      skin: '#e0ae86',
      skinShade: '#be8c66',
      shirt: '#543c5e',
      shirtShade: '#3a2842',
      accent: '#f2cb5b',
      pants: '#342c3d',
      pantsShade: '#231d29',
      shoes: '#261a16',
      bun: true,
      facing: 'down',
    }),
  );

  // Priya (UX Design) — espresso hair, sage-teal turtleneck, gold pin
  atlas.register(
    'npc_priya',
    createCharacterSprite({
      hair: '#2b1e19',
      hairShade: '#18100d',
      skin: '#d9a47c',
      skinShade: '#bc855d',
      shirt: '#4d9a8e',
      shirtShade: '#36756b',
      accent: '#f2cb5b',
      pants: '#3b3c4a',
      pantsShade: '#282936',
      shoes: '#2c1f1a',
      facing: 'down',
    }),
  );

  // Devon (Sales Lead) — short dark hair, crisp sky shirt, navy tie
  atlas.register(
    'npc_devon',
    createCharacterSprite({
      hair: '#221b18',
      hairShade: '#140f0d',
      skin: '#9c6644',
      skinShade: '#7d4e31',
      shirt: '#c9dff0',
      shirtShade: '#9ab9d1',
      tie: '#34507a',
      pants: '#39404d',
      pantsShade: '#282d38',
      shoes: '#211915',
      facing: 'down',
    }),
  );

  // Lin (Data Analyst) — midnight black hair, lavender cardigan, glasses
  atlas.register(
    'npc_lin',
    createCharacterSprite({
      hair: '#1c1e26',
      hairShade: '#101117',
      skin: '#f3cfb4',
      skinShade: '#d7ae90',
      shirt: '#8c72a8',
      shirtShade: '#6b5385',
      pants: '#474b59',
      pantsShade: '#333642',
      shoes: '#2e2420',
      glasses: true,
      facing: 'down',
    }),
  );

  // Sam (Marketing) — ginger hair, olive-mustard jacket, denim pants
  atlas.register(
    'npc_sam',
    createCharacterSprite({
      hair: '#c75d2c',
      hairShade: '#99411b',
      skin: '#f5ceb2',
      skinShade: '#d9ab8b',
      shirt: '#8d9e48',
      shirtShade: '#6b7a32',
      pants: '#48637d',
      pantsShade: '#33485c',
      shoes: '#382a20',
      facing: 'down',
    }),
  );
}

function registerFurniture(atlas: SpriteAtlas): void {
  // Player IT Desk (48x24)
  atlas.register(
    'station_it_desk',
    createSpriteCanvas(48, 24, (ctx) => {
      // Soft contact shadow
      ctx.fillStyle = 'rgba(30, 18, 10, 0.28)';
      ctx.fillRect(1, 21, 46, 3);
      // Desk body
      ctx.fillStyle = '#3a2519';
      ctx.fillRect(0, 7, 48, 16);
      ctx.fillStyle = '#9c6e46';
      ctx.fillRect(1, 8, 46, 8);
      ctx.fillStyle = '#b4845a';
      ctx.fillRect(2, 8, 44, 2);
      // Front skirt & legs
      ctx.fillStyle = '#6f4b2f';
      ctx.fillRect(1, 16, 46, 6);
      ctx.fillStyle = '#4e331f';
      ctx.fillRect(1, 16, 46, 1);
      ctx.fillRect(3, 18, 4, 4);
      ctx.fillRect(41, 18, 4, 4);
      // Drawer handles
      ctx.fillStyle = '#e6c27a';
      ctx.fillRect(33, 19, 3, 1);
      // Main glowing teal helpdesk monitor
      ctx.fillStyle = '#2d2d34';
      ctx.fillRect(11, 2, 16, 10);
      ctx.fillStyle = '#4eb0a5';
      ctx.fillRect(12, 3, 14, 7);
      ctx.fillStyle = '#92dfd4';
      ctx.fillRect(13, 4, 6, 1);
      ctx.fillRect(13, 6, 10, 1);
      ctx.fillRect(13, 8, 4, 1);
      // Monitor stand
      ctx.fillStyle = '#2d2d34';
      ctx.fillRect(17, 12, 4, 2);
      ctx.fillRect(15, 13, 8, 1);
      // Secondary cable coil
      ctx.fillStyle = '#d4893a';
      ctx.fillRect(4, 10, 5, 4);
      ctx.fillStyle = '#9c6e46';
      ctx.fillRect(5, 11, 3, 2);
      // Keyboard
      ctx.fillStyle = '#e9e4d8';
      ctx.fillRect(14, 14, 10, 2);
      ctx.fillStyle = '#a8a095';
      ctx.fillRect(15, 14, 8, 1);
      // Red coffee mug
      ctx.fillStyle = '#c94f44';
      ctx.fillRect(36, 9, 5, 5);
      ctx.fillStyle = '#5c3420';
      ctx.fillRect(37, 10, 3, 1);
      ctx.fillStyle = '#e06c60';
      ctx.fillRect(41, 10, 1, 2);
      // Notepad
      ctx.fillStyle = '#fff5cf';
      ctx.fillRect(29, 10, 5, 4);
      ctx.fillStyle = '#c2a673';
      ctx.fillRect(30, 12, 3, 1);
    }),
  );

  // Coworker Desk (48x24)
  atlas.register(
    'station_coworker_desk',
    createSpriteCanvas(48, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.28)';
      ctx.fillRect(1, 21, 46, 3);
      // Desk shell
      ctx.fillStyle = '#3a2519';
      ctx.fillRect(0, 7, 48, 16);
      ctx.fillStyle = '#a87a52';
      ctx.fillRect(1, 8, 46, 8);
      ctx.fillStyle = '#bc8f66';
      ctx.fillRect(2, 8, 44, 2);
      // Front skirt & legs
      ctx.fillStyle = '#755033';
      ctx.fillRect(1, 16, 46, 6);
      ctx.fillStyle = '#523621';
      ctx.fillRect(1, 16, 46, 1);
      ctx.fillRect(3, 18, 3, 4);
      ctx.fillRect(42, 18, 3, 4);
      // Monitor facing coworker (back visible to player with subtle stand)
      ctx.fillStyle = '#303138';
      ctx.fillRect(16, 1, 16, 11);
      ctx.fillStyle = '#474954';
      ctx.fillRect(17, 2, 14, 8);
      ctx.fillStyle = '#74a8c4';
      ctx.fillRect(18, 3, 12, 1); // tiny top edge glow
      ctx.fillStyle = '#26272e';
      ctx.fillRect(22, 12, 4, 2);
      ctx.fillRect(20, 13, 8, 1);
      // Paper stack & sticky note
      ctx.fillStyle = '#f5efe1';
      ctx.fillRect(5, 9, 7, 5);
      ctx.fillStyle = '#c9bfac';
      ctx.fillRect(6, 11, 5, 1);
      ctx.fillStyle = '#f6d56b';
      ctx.fillRect(36, 10, 4, 4);
      // Small mouse & mug
      ctx.fillStyle = '#dad4c8';
      ctx.fillRect(31, 12, 2, 2);
      ctx.fillStyle = '#6ea0b5';
      ctx.fillRect(41, 9, 4, 4);
    }),
  );

  // Manager Desk (48x24) — richer mahogany + brass lamp + gold nameplate
  atlas.register(
    'station_manager_desk',
    createSpriteCanvas(48, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.32)';
      ctx.fillRect(1, 21, 46, 3);
      ctx.fillStyle = '#2c1714';
      ctx.fillRect(0, 7, 48, 16);
      ctx.fillStyle = '#6e3a2e';
      ctx.fillRect(1, 8, 46, 8);
      ctx.fillStyle = '#874b3d';
      ctx.fillRect(2, 8, 44, 2);
      // Front modesty panel
      ctx.fillStyle = '#4e271f';
      ctx.fillRect(1, 16, 46, 6);
      ctx.fillStyle = '#361a14';
      ctx.fillRect(1, 16, 46, 1);
      // Gold nameplate on front edge
      ctx.fillStyle = '#e7be55';
      ctx.fillRect(19, 18, 10, 2);
      ctx.fillStyle = '#b98f32';
      ctx.fillRect(20, 19, 8, 1);
      // Monitor
      ctx.fillStyle = '#2d2d34';
      ctx.fillRect(16, 1, 16, 11);
      ctx.fillStyle = '#484954';
      ctx.fillRect(17, 2, 14, 8);
      ctx.fillStyle = '#25262e';
      ctx.fillRect(22, 12, 4, 2);
      // Brass desk lamp (left)
      ctx.fillStyle = '#cfa144';
      ctx.fillRect(5, 11, 5, 2);
      ctx.fillRect(7, 6, 1, 5);
      ctx.fillStyle = '#f5d273';
      ctx.fillRect(4, 4, 7, 3);
      // Folder stack (right)
      ctx.fillStyle = '#d9c8a5';
      ctx.fillRect(36, 9, 7, 5);
      ctx.fillStyle = '#8c3b35';
      ctx.fillRect(37, 10, 5, 2);
    }),
  );

  // Shared Multifunction Printer (32x24)
  atlas.register(
    'station_printer',
    createSpriteCanvas(32, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.28)';
      ctx.fillRect(1, 21, 30, 3);
      // Stand & base
      ctx.fillStyle = '#4a4542';
      ctx.fillRect(2, 14, 28, 9);
      ctx.fillStyle = '#6f6a65';
      ctx.fillRect(3, 15, 26, 7);
      // White paper tray sticking out
      ctx.fillStyle = '#f5f0e6';
      ctx.fillRect(10, 17, 12, 4);
      ctx.fillStyle = '#cfc7b8';
      ctx.fillRect(10, 20, 12, 1);
      // Upper printer body
      ctx.fillStyle = '#4c4641';
      ctx.fillRect(1, 3, 30, 12);
      ctx.fillStyle = '#dfd8ca';
      ctx.fillRect(2, 4, 28, 10);
      ctx.fillStyle = '#ece6d9';
      ctx.fillRect(2, 4, 28, 3);
      // Scanner lid crease
      ctx.fillStyle = '#a89f90';
      ctx.fillRect(2, 7, 28, 1);
      // Output slot
      ctx.fillStyle = '#332f2c';
      ctx.fillRect(9, 10, 14, 2);
      // Tiny printed paper edge
      ctx.fillStyle = '#faf6ee';
      ctx.fillRect(12, 9, 8, 2);
      // Control panel & LEDs
      ctx.fillStyle = '#2d3438';
      ctx.fillRect(23, 5, 6, 4);
      ctx.fillStyle = '#5bd175'; // healthy green LED
      ctx.fillRect(24, 6, 2, 1);
      ctx.fillStyle = '#f0bc4d'; // amber button
      ctx.fillRect(27, 6, 1, 1);
    }),
  );

  // Wall-mounted Network Rack (32x24)
  atlas.register(
    'station_network_rack',
    createSpriteCanvas(32, 24, (ctx) => {
      ctx.fillStyle = 'rgba(20, 14, 12, 0.3)';
      ctx.fillRect(2, 21, 28, 3);
      // Dark cabinet frame
      ctx.fillStyle = '#1f232b';
      ctx.fillRect(2, 1, 28, 21);
      ctx.fillStyle = '#333945';
      ctx.fillRect(3, 2, 26, 19);
      // Top router shelf
      ctx.fillStyle = '#474f5e';
      ctx.fillRect(4, 3, 24, 4);
      ctx.fillStyle = '#5bd175';
      ctx.fillRect(6, 4, 2, 1);
      ctx.fillRect(9, 4, 2, 1);
      ctx.fillStyle = '#6ec2e6';
      ctx.fillRect(12, 4, 2, 1);
      // Middle switch with colorful patch ports
      ctx.fillStyle = '#262b34';
      ctx.fillRect(4, 9, 24, 5);
      ctx.fillStyle = '#e0604e';
      ctx.fillRect(6, 10, 2, 3);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(10, 10, 2, 3);
      ctx.fillStyle = '#52a3dc';
      ctx.fillRect(14, 10, 2, 3);
      ctx.fillStyle = '#58b873';
      ctx.fillRect(18, 10, 2, 3);
      // Patch LEDs
      ctx.fillStyle = '#80ed99';
      ctx.fillRect(23, 10, 1, 1);
      ctx.fillRect(25, 10, 1, 1);
      ctx.fillStyle = '#f7c95c';
      ctx.fillRect(24, 12, 1, 1);
      // Bottom UPS / cable tray
      ctx.fillStyle = '#414957';
      ctx.fillRect(4, 16, 24, 4);
      ctx.fillStyle = '#2a303a';
      ctx.fillRect(6, 17, 12, 2);
      ctx.fillStyle = '#5bd175';
      ctx.fillRect(24, 17, 2, 2);
    }),
  );

  // IT Parts Shelf (16x32)
  atlas.register(
    'prop_parts_shelf',
    createSpriteCanvas(16, 32, (ctx) => {
      ctx.fillStyle = '#3d281a';
      ctx.fillRect(0, 0, 16, 31);
      ctx.fillStyle = '#7e5536';
      ctx.fillRect(1, 1, 14, 29);
      // Shelf bays
      for (const y of [3, 11, 19]) {
        ctx.fillStyle = '#4e3320';
        ctx.fillRect(2, y, 12, 6);
      }
      // Color-coded parts bins
      ctx.fillStyle = '#4e89ae';
      ctx.fillRect(3, 5, 4, 4);
      ctx.fillStyle = '#e09f3e';
      ctx.fillRect(9, 5, 4, 4);
      ctx.fillStyle = '#c85a4b';
      ctx.fillRect(3, 13, 4, 4);
      ctx.fillStyle = '#6da373';
      ctx.fillRect(9, 13, 4, 4);
      // RAM / cable box
      ctx.fillStyle = '#d9cfbd';
      ctx.fillRect(3, 21, 10, 4);
      ctx.fillStyle = '#8d8170';
      ctx.fillRect(5, 22, 6, 1);
    }),
  );

  // Paper Supply Shelf (16x24)
  atlas.register(
    'prop_paper_shelf',
    createSpriteCanvas(16, 24, (ctx) => {
      ctx.fillStyle = '#3d281a';
      ctx.fillRect(0, 2, 16, 21);
      ctx.fillStyle = '#876042';
      ctx.fillRect(1, 3, 14, 19);
      ctx.fillStyle = '#5c3f2a';
      ctx.fillRect(2, 5, 12, 7);
      ctx.fillRect(2, 14, 12, 6);
      // White paper reams
      ctx.fillStyle = '#f5f0e6';
      ctx.fillRect(3, 7, 10, 5);
      ctx.fillStyle = '#4e86a8';
      ctx.fillRect(3, 9, 10, 1);
      ctx.fillStyle = '#ede6d8';
      ctx.fillRect(3, 16, 10, 4);
    }),
  );

  // Office Bookshelf (32x24)
  atlas.register(
    'prop_bookshelf',
    createSpriteCanvas(32, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.25)';
      ctx.fillRect(1, 21, 30, 3);
      ctx.fillStyle = '#3d281a';
      ctx.fillRect(0, 1, 32, 21);
      ctx.fillStyle = '#8c603e';
      ctx.fillRect(1, 2, 30, 19);
      ctx.fillStyle = '#4d321f';
      ctx.fillRect(2, 4, 28, 7);
      ctx.fillRect(2, 13, 28, 7);
      // Row 1 books
      const books1 = ['#c85a4b', '#5282a6', '#e0a943', '#6da373', '#9e5d7a', '#d9c8a5', '#4e89ae'];
      books1.forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.fillRect(3 + i * 4, 5 + (i % 2), 3, 6 - (i % 2));
      });
      // Row 2 binders & manuals
      const books2 = ['#5a7a99', '#d4893a', '#7c6591', '#b5564b', '#608b69', '#c9a66b', '#4d6f82'];
      books2.forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.fillRect(3 + i * 4, 14, 3, 6);
      });
    }),
  );

  // Water Cooler (16x24)
  atlas.register(
    'prop_water_cooler',
    createSpriteCanvas(16, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.22)';
      ctx.fillRect(3, 21, 10, 3);
      // Jug
      ctx.fillStyle = '#3d6982';
      ctx.fillRect(4, 1, 8, 9);
      ctx.fillStyle = '#89cbe8';
      ctx.fillRect(5, 2, 6, 7);
      ctx.fillStyle = '#c5ebfa';
      ctx.fillRect(6, 3, 2, 5);
      // White dispenser body
      ctx.fillStyle = '#6c6863';
      ctx.fillRect(3, 9, 10, 13);
      ctx.fillStyle = '#ede8df';
      ctx.fillRect(4, 10, 8, 11);
      // Spigots
      ctx.fillStyle = '#c94f44';
      ctx.fillRect(5, 13, 2, 2);
      ctx.fillStyle = '#4e89ae';
      ctx.fillRect(9, 13, 2, 2);
      // Drip tray
      ctx.fillStyle = '#a8a29a';
      ctx.fillRect(5, 16, 6, 1);
    }),
  );

  // Potted Plant (16x24)
  atlas.register(
    'prop_plant',
    createSpriteCanvas(16, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.25)';
      ctx.fillRect(3, 21, 10, 3);
      // Leaves
      ctx.fillStyle = '#2d4f32';
      ctx.fillRect(4, 2, 8, 10);
      ctx.fillRect(2, 5, 12, 6);
      ctx.fillStyle = '#4e8c54';
      ctx.fillRect(5, 3, 6, 8);
      ctx.fillRect(3, 6, 10, 4);
      ctx.fillStyle = '#73b86e';
      ctx.fillRect(5, 3, 3, 3);
      ctx.fillRect(9, 5, 3, 3);
      ctx.fillRect(3, 6, 2, 2);
      // Stem
      ctx.fillStyle = '#5c4128';
      ctx.fillRect(7, 11, 2, 3);
      // Terracotta pot
      ctx.fillStyle = '#5c2d1f';
      ctx.fillRect(3, 13, 10, 9);
      ctx.fillStyle = '#bd6a48';
      ctx.fillRect(4, 14, 8, 2);
      ctx.fillStyle = '#a35637';
      ctx.fillRect(5, 16, 6, 5);
      ctx.fillStyle = '#d4825e';
      ctx.fillRect(4, 14, 3, 1);
    }),
  );

  // Filing Cabinet (16x24)
  atlas.register(
    'prop_filing_cabinet',
    createSpriteCanvas(16, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.25)';
      ctx.fillRect(2, 21, 12, 3);
      ctx.fillStyle = '#3d444d';
      ctx.fillRect(2, 2, 12, 20);
      ctx.fillStyle = '#8b959e';
      ctx.fillRect(3, 3, 10, 18);
      ctx.fillStyle = '#a6b0b8';
      ctx.fillRect(3, 3, 10, 2);
      // Two drawers
      ctx.fillStyle = '#626b73';
      ctx.fillRect(3, 11, 10, 1);
      ctx.fillRect(3, 19, 10, 1);
      // Drawer handles & label slots
      ctx.fillStyle = '#dfd8ca';
      ctx.fillRect(6, 7, 4, 2);
      ctx.fillRect(6, 15, 4, 2);
      ctx.fillStyle = '#3d444d';
      ctx.fillRect(7, 6, 2, 1);
      ctx.fillRect(7, 14, 2, 1);
    }),
  );

  // Coffee Maker Station (24x24)
  atlas.register(
    'station_coffee_maker',
    createSpriteCanvas(24, 24, (ctx) => {
      // Soft floor shadow
      ctx.fillStyle = 'rgba(30, 18, 10, 0.25)';
      ctx.fillRect(1, 21, 22, 3);

      // Warm walnut breakroom counter (y: 12..22)
      ctx.fillStyle = '#4a2e1b';
      ctx.fillRect(1, 12, 22, 10);
      ctx.fillStyle = '#a6744c';
      ctx.fillRect(2, 13, 20, 8);
      ctx.fillStyle = '#c79263';
      ctx.fillRect(2, 13, 20, 2);
      // Cabinet door seams & knobs
      ctx.fillStyle = '#6e472b';
      ctx.fillRect(11, 15, 1, 6);
      ctx.fillStyle = '#f2d08a';
      ctx.fillRect(9, 17, 1, 1);
      ctx.fillRect(13, 17, 1, 1);

      // Retro drip coffee maker (left: x=2..13, y=2..13)
      ctx.fillStyle = '#1e2126';
      ctx.fillRect(2, 2, 11, 11);
      ctx.fillStyle = '#333840';
      ctx.fillRect(3, 3, 9, 9);
      ctx.fillStyle = '#4c5460';
      ctx.fillRect(3, 3, 9, 2);
      // Power LED
      ctx.fillStyle = '#e05248';
      ctx.fillRect(10, 4, 1, 1);
      // Glass carafe cavity & coffee
      ctx.fillStyle = '#cfe8f2';
      ctx.fillRect(4, 6, 6, 6);
      ctx.fillStyle = '#3b2214';
      ctx.fillRect(5, 8, 4, 4);
      ctx.fillStyle = '#6e4429';
      ctx.fillRect(5, 8, 2, 2);
      // Carafe handle
      ctx.fillStyle = '#1e2126';
      ctx.fillRect(10, 7, 1, 4);

      // Cozy ceramic mug stack & cream sugar jar (right: x=15..21, y=7..12)
      ctx.fillStyle = '#5c422c';
      ctx.fillRect(15, 9, 4, 4);
      ctx.fillStyle = '#f7f0e1';
      ctx.fillRect(16, 10, 2, 2);
      ctx.fillStyle = '#e6c699';
      ctx.fillRect(18, 7, 4, 6);
      ctx.fillStyle = '#fff9ee';
      ctx.fillRect(19, 8, 2, 4);
      ctx.fillStyle = '#b86442';
      ctx.fillRect(18, 7, 4, 1);
    }),
  );

  // Upgraded Espresso Bar (24x24)
  atlas.register(
    'station_espresso_maker',
    createSpriteCanvas(24, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.28)';
      ctx.fillRect(1, 21, 22, 3);
      // Dark espresso walnut counter
      ctx.fillStyle = '#382012';
      ctx.fillRect(1, 12, 22, 10);
      ctx.fillStyle = '#7d4d2c';
      ctx.fillRect(2, 13, 20, 8);
      ctx.fillStyle = '#b57b4e';
      ctx.fillRect(2, 13, 20, 2);
      ctx.fillStyle = '#f2d08a';
      ctx.fillRect(8, 17, 2, 1);
      ctx.fillRect(14, 17, 2, 1);

      // Brushed chrome espresso machine
      ctx.fillStyle = '#1b1f24';
      ctx.fillRect(2, 2, 15, 11);
      ctx.fillStyle = '#aeb9c4';
      ctx.fillRect(3, 3, 13, 9);
      ctx.fillStyle = '#e6eef5';
      ctx.fillRect(3, 3, 13, 2);
      // Ready LED green
      ctx.fillStyle = '#5ce079';
      ctx.fillRect(14, 4, 1, 1);
      // Dual group heads & portafilters
      ctx.fillStyle = '#2d333b';
      ctx.fillRect(4, 6, 4, 2);
      ctx.fillRect(10, 6, 4, 2);
      ctx.fillStyle = '#52341e';
      ctx.fillRect(5, 8, 2, 3);
      ctx.fillRect(11, 8, 2, 3);
      // Gold porcelain cups stacked right
      ctx.fillStyle = '#f5d27a';
      ctx.fillRect(18, 8, 3, 4);
      ctx.fillStyle = '#fff9ee';
      ctx.fillRect(19, 9, 2, 2);
    }),
  );

  // Cozy Office Cat on Cream Cushion (16x12)
  atlas.register(
    'prop_office_cat',
    createSpriteCanvas(16, 12, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.24)';
      ctx.fillRect(1, 9, 14, 3);
      // Cream cushion
      ctx.fillStyle = '#8c6d4f';
      ctx.fillRect(2, 5, 12, 6);
      ctx.fillStyle = '#f0e1c6';
      ctx.fillRect(3, 6, 10, 4);
      // Curled ginger tabby
      ctx.fillStyle = '#8c421e';
      ctx.fillRect(4, 3, 8, 6);
      ctx.fillStyle = '#de8847';
      ctx.fillRect(5, 4, 6, 4);
      // Cute ears & stripe
      ctx.fillStyle = '#de8847';
      ctx.fillRect(4, 2, 2, 2);
      ctx.fillRect(7, 2, 2, 2);
      ctx.fillStyle = '#a8572a';
      ctx.fillRect(9, 4, 1, 2);
      // Sleeping eye line
      ctx.fillStyle = '#2e1a0f';
      ctx.fillRect(5, 5, 1, 1);
      ctx.fillRect(7, 5, 1, 1);
    }),
  );

  // Break Room Snack & Donut Counter (24x24)
  atlas.register(
    'station_snack_bar',
    createSpriteCanvas(24, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.25)';
      ctx.fillRect(1, 21, 22, 3);
      // Warm walnut counter
      ctx.fillStyle = '#4a2e1b';
      ctx.fillRect(1, 12, 22, 10);
      ctx.fillStyle = '#a6744c';
      ctx.fillRect(2, 13, 20, 8);
      ctx.fillStyle = '#c79263';
      ctx.fillRect(2, 13, 20, 2);
      ctx.fillStyle = '#6e472b';
      ctx.fillRect(11, 15, 1, 6);
      ctx.fillStyle = '#f2d08a';
      ctx.fillRect(9, 17, 1, 1);
      ctx.fillRect(13, 17, 1, 1);
      // Porcelain tray
      ctx.fillStyle = '#f7f1e3';
      ctx.fillRect(3, 10, 12, 3);
      // Pink & chocolate glazed donuts
      ctx.fillStyle = '#c9884f';
      ctx.fillRect(4, 8, 4, 3);
      ctx.fillStyle = '#f48fb1';
      ctx.fillRect(4, 7, 4, 2);
      ctx.fillStyle = '#fff5d6';
      ctx.fillRect(5, 7, 1, 1);
      ctx.fillStyle = '#c9884f';
      ctx.fillRect(9, 8, 4, 3);
      ctx.fillStyle = '#633822';
      ctx.fillRect(9, 7, 4, 2);
      ctx.fillStyle = '#f5cb5c';
      ctx.fillRect(11, 7, 1, 1);
      // Glass cloche dome rim & shine
      ctx.fillStyle = 'rgba(207, 238, 250, 0.35)';
      ctx.fillRect(3, 4, 12, 7);
      ctx.fillStyle = '#d9f2fc';
      ctx.fillRect(4, 4, 10, 1);
      ctx.fillRect(4, 5, 1, 4);
      ctx.fillStyle = '#8c6d4f';
      ctx.fillRect(8, 2, 2, 2);
      // Napkin stack on right
      ctx.fillStyle = '#e05a4f';
      ctx.fillRect(17, 9, 4, 4);
      ctx.fillStyle = '#fff8eb';
      ctx.fillRect(17, 8, 4, 2);
    }),
  );

  // Retro Break Room Arcade Cabinet (24x28)
  atlas.register(
    'station_arcade',
    createSpriteCanvas(24, 28, (ctx) => {
      ctx.fillStyle = 'rgba(20, 14, 12, 0.34)';
      ctx.fillRect(1, 25, 22, 3);
      // Wooden & indigo cabinet body
      ctx.fillStyle = '#1b1829';
      ctx.fillRect(2, 0, 20, 27);
      ctx.fillStyle = '#332d4f';
      ctx.fillRect(3, 1, 18, 25);
      // Glowing marquee header
      ctx.fillStyle = '#f2b84b';
      ctx.fillRect(4, 2, 16, 4);
      ctx.fillStyle = '#fff3c4';
      ctx.fillRect(5, 3, 10, 1);
      ctx.fillStyle = '#df5a4f';
      ctx.fillRect(16, 3, 3, 2);
      // CRT screen bezel
      ctx.fillStyle = '#14171f';
      ctx.fillRect(4, 6, 16, 10);
      ctx.fillStyle = '#1f3b40';
      ctx.fillRect(5, 7, 14, 8);
      // Tiny static snake & food pixels
      ctx.fillStyle = '#5ee6c5';
      ctx.fillRect(7, 11, 5, 1);
      ctx.fillRect(11, 9, 1, 3);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(15, 9, 2, 2);
      // Control deck
      ctx.fillStyle = '#4f4673';
      ctx.fillRect(3, 16, 18, 4);
      // Joystick & buttons
      ctx.fillStyle = '#201d2b';
      ctx.fillRect(6, 17, 2, 2);
      ctx.fillStyle = '#e84a5f';
      ctx.fillRect(6, 16, 2, 1);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(13, 17, 2, 1);
      ctx.fillStyle = '#e84a5f';
      ctx.fillRect(16, 17, 2, 1);
      // Lower coin door
      ctx.fillStyle = '#221f33';
      ctx.fillRect(6, 21, 12, 5);
      ctx.fillStyle = '#c95046';
      ctx.fillRect(8, 22, 2, 2);
      ctx.fillRect(14, 22, 2, 2);
    }),
  );

  // Break Room Lounge Table (32x20)
  atlas.register(
    'prop_lounge_table',
    createSpriteCanvas(32, 20, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.25)';
      ctx.fillRect(2, 16, 28, 4);
      // Legs
      ctx.fillStyle = '#4f3320';
      ctx.fillRect(4, 12, 3, 6);
      ctx.fillRect(25, 12, 3, 6);
      // Oak tabletop
      ctx.fillStyle = '#3d2518';
      ctx.fillRect(1, 3, 30, 11);
      ctx.fillStyle = '#b07e50';
      ctx.fillRect(2, 4, 28, 9);
      ctx.fillStyle = '#c99768';
      ctx.fillRect(3, 4, 26, 2);
      // Cozy magazine
      ctx.fillStyle = '#4eb0a5';
      ctx.fillRect(6, 6, 8, 5);
      ctx.fillStyle = '#fff6e5';
      ctx.fillRect(7, 7, 6, 2);
      // Donut plate
      ctx.fillStyle = '#f7f1e3';
      ctx.fillRect(19, 6, 7, 5);
      ctx.fillStyle = '#f48fb1';
      ctx.fillRect(21, 7, 3, 2);
    }),
  );

  // Cozy Tufted Break Room Sofa / Loveseat (24x24)
  atlas.register(
    'prop_lounge_sofa',
    createSpriteCanvas(24, 24, (ctx) => {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.26)';
      ctx.fillRect(2, 20, 20, 4);
      // Frame & backrest on right (facing left toward table)
      ctx.fillStyle = '#5c2d1f';
      ctx.fillRect(3, 2, 18, 20);
      ctx.fillStyle = '#b86246';
      ctx.fillRect(14, 3, 6, 18);
      ctx.fillStyle = '#d47c5d';
      ctx.fillRect(15, 4, 4, 16);
      // Seat cushions
      ctx.fillStyle = '#c96f50';
      ctx.fillRect(5, 4, 10, 8);
      ctx.fillRect(5, 13, 10, 7);
      ctx.fillStyle = '#de8a6c';
      ctx.fillRect(6, 5, 8, 2);
      ctx.fillRect(6, 14, 8, 2);
      // Wooden armrests
      ctx.fillStyle = '#6e4228';
      ctx.fillRect(3, 2, 12, 3);
      ctx.fillRect(3, 19, 12, 3);
      // Cozy mustard throw pillow
      ctx.fillStyle = '#e8b84a';
      ctx.fillRect(11, 5, 4, 5);
      ctx.fillStyle = '#f5d47a';
      ctx.fillRect(12, 6, 2, 2);
    }),
  );

  // Floor Chore: Tangled Cable Coil (16x12)
  atlas.register(
    'prop_chore_cable',
    createSpriteCanvas(16, 12, (ctx) => {
      ctx.fillStyle = 'rgba(20, 14, 10, 0.22)';
      ctx.fillRect(2, 8, 12, 3);
      ctx.fillStyle = '#2d6e8f';
      ctx.fillRect(3, 4, 9, 5);
      ctx.fillStyle = '#52a3dc';
      ctx.fillRect(4, 3, 7, 2);
      ctx.fillRect(2, 6, 3, 2);
      ctx.fillRect(10, 5, 4, 2);
      // Orange loose connector end
      ctx.fillStyle = '#e07b39';
      ctx.fillRect(12, 7, 3, 2);
      ctx.fillStyle = '#f7c95c';
      ctx.fillRect(14, 7, 1, 1);
    }),
  );

  // Floor Chore: Small Coffee Spill & Cup (16x12)
  atlas.register(
    'prop_chore_spill',
    createSpriteCanvas(16, 12, (ctx) => {
      ctx.fillStyle = '#5e3922';
      ctx.fillRect(2, 5, 10, 5);
      ctx.fillRect(4, 4, 6, 7);
      ctx.fillStyle = '#855436';
      ctx.fillRect(4, 6, 5, 2);
      // Tipped paper cup
      ctx.fillStyle = '#ede6d8';
      ctx.fillRect(9, 2, 5, 4);
      ctx.fillStyle = '#a89f90';
      ctx.fillRect(9, 5, 5, 1);
      ctx.fillStyle = '#c94f44';
      ctx.fillRect(11, 3, 2, 2);
    }),
  );
}

interface PortraitOptions {
  bg: string;
  bgAccent: string;
  hair: string;
  hairHighlight: string;
  hairShade: string;
  skin: string;
  skinShade: string;
  shirt: string;
  shirtShade: string;
  cheek?: string;
  glasses?: boolean;
  bun?: boolean;
  tie?: string;
  accent?: string;
  smile?: boolean;
}

function createPortraitSprite(opts: PortraitOptions): HTMLCanvasElement {
  return createSpriteCanvas(32, 32, (ctx) => {
    // Cozy warm framed background
    ctx.fillStyle = opts.bg;
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = opts.bgAccent;
    ctx.fillRect(0, 22, 32, 10);
    ctx.fillRect(2, 2, 28, 2);

    // Subtle inner pixel vignette frame
    ctx.fillStyle = '#4a3223';
    ctx.fillRect(0, 0, 32, 1);
    ctx.fillRect(0, 31, 32, 1);
    ctx.fillRect(0, 0, 1, 32);
    ctx.fillRect(31, 0, 1, 32);

    // Shoulders & outfit
    ctx.fillStyle = '#2a1c14';
    ctx.fillRect(6, 23, 20, 9);
    ctx.fillStyle = opts.shirt;
    ctx.fillRect(7, 24, 18, 8);
    ctx.fillStyle = opts.shirtShade;
    ctx.fillRect(7, 24, 3, 8);
    ctx.fillRect(22, 24, 3, 8);
    ctx.fillRect(10, 30, 12, 2);

    // Neck & collar
    ctx.fillStyle = opts.skinShade;
    ctx.fillRect(13, 20, 6, 5);
    ctx.fillStyle = opts.skin;
    ctx.fillRect(14, 21, 4, 3);

    // Tie / collar / pin accents
    if (opts.tie) {
      ctx.fillStyle = '#f5efe1';
      ctx.fillRect(12, 24, 8, 3);
      ctx.fillStyle = opts.tie;
      ctx.fillRect(15, 24, 2, 8);
      ctx.fillStyle = '#8e322d';
      ctx.fillRect(16, 25, 1, 6);
    } else {
      ctx.fillStyle = '#fff5e6';
      ctx.fillRect(12, 24, 2, 2);
      ctx.fillRect(18, 24, 2, 2);
    }
    if (opts.accent) {
      ctx.fillStyle = opts.accent;
      ctx.fillRect(20, 27, 2, 2);
    }

    // Back hair volume
    ctx.fillStyle = '#2a1c14';
    ctx.fillRect(7, 6, 18, 16);
    ctx.fillStyle = opts.hairShade;
    ctx.fillRect(8, 7, 16, 14);
    ctx.fillStyle = opts.hair;
    ctx.fillRect(9, 6, 14, 12);

    if (opts.bun) {
      ctx.fillStyle = '#2a1c14';
      ctx.fillRect(11, 1, 10, 6);
      ctx.fillStyle = opts.hairShade;
      ctx.fillRect(12, 2, 8, 4);
      ctx.fillStyle = opts.hair;
      ctx.fillRect(13, 2, 5, 2);
      ctx.fillStyle = opts.hairHighlight;
      ctx.fillRect(14, 2, 2, 1);
    }

    // Face oval
    ctx.fillStyle = '#2a1c14';
    ctx.fillRect(9, 9, 14, 13);
    ctx.fillStyle = opts.skin;
    ctx.fillRect(10, 9, 12, 12);
    // Warm chin & side shading
    ctx.fillStyle = opts.skinShade;
    ctx.fillRect(10, 19, 12, 2);
    ctx.fillRect(10, 11, 1, 8);
    ctx.fillRect(21, 11, 1, 8);
    // Ears
    ctx.fillStyle = opts.skin;
    ctx.fillRect(8, 13, 2, 4);
    ctx.fillRect(22, 13, 2, 4);

    // Top bangs & hair highlight
    ctx.fillStyle = opts.hair;
    ctx.fillRect(9, 6, 14, 5);
    ctx.fillRect(9, 9, 3, 4);
    ctx.fillRect(20, 9, 3, 4);
    ctx.fillStyle = opts.hairHighlight;
    ctx.fillRect(11, 7, 5, 2);
    ctx.fillRect(18, 7, 2, 1);
    ctx.fillStyle = opts.hairShade;
    ctx.fillRect(10, 10, 2, 2);
    ctx.fillRect(20, 10, 2, 2);

    // Eyebrows
    ctx.fillStyle = opts.hairShade;
    ctx.fillRect(11, 12, 3, 1);
    ctx.fillRect(18, 12, 3, 1);

    // Eyes with bright pixel catchlight
    ctx.fillStyle = '#251a13';
    ctx.fillRect(12, 14, 2, 2);
    ctx.fillRect(18, 14, 2, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(12, 14, 1, 1);
    ctx.fillRect(18, 14, 1, 1);

    // Glasses for Ken
    if (opts.glasses) {
      ctx.fillStyle = '#3c2e26';
      ctx.fillRect(10, 13, 5, 1);
      ctx.fillRect(17, 13, 5, 1);
      ctx.fillRect(15, 14, 2, 1);
      ctx.fillRect(10, 16, 5, 1);
      ctx.fillRect(17, 16, 5, 1);
      ctx.fillRect(10, 14, 1, 2);
      ctx.fillRect(14, 14, 1, 2);
      ctx.fillRect(17, 14, 1, 2);
      ctx.fillRect(21, 14, 1, 2);
      ctx.fillStyle = 'rgba(207, 232, 245, 0.35)';
      ctx.fillRect(11, 14, 3, 2);
      ctx.fillRect(18, 14, 3, 2);
    }

    // Subtle rosy cheeks
    if (opts.cheek) {
      ctx.fillStyle = opts.cheek;
      ctx.fillRect(11, 17, 2, 1);
      ctx.fillRect(19, 17, 2, 1);
    }

    // Nose hint
    ctx.fillStyle = opts.skinShade;
    ctx.fillRect(15, 16, 2, 1);

    // Mouth
    ctx.fillStyle = '#7d4436';
    if (opts.smile !== false) {
      ctx.fillRect(14, 18, 4, 1);
      ctx.fillRect(13, 17, 1, 1);
      ctx.fillRect(18, 17, 1, 1);
    } else {
      ctx.fillRect(14, 18, 4, 1);
    }
  });
}

function registerPortraits(atlas: SpriteAtlas): void {
  atlas.register(
    'portrait_mara',
    createPortraitSprite({
      bg: '#f2e0c4',
      bgAccent: '#e2c9a3',
      hair: '#8a3d2b',
      hairHighlight: '#b85a40',
      hairShade: '#5d2619',
      skin: '#f2c8a3',
      skinShade: '#d5a47d',
      cheek: '#e69d8c',
      shirt: '#df7861',
      shirtShade: '#b85742',
      smile: true,
    }),
  );

  atlas.register(
    'portrait_ken',
    createPortraitSprite({
      bg: '#dce6ec',
      bgAccent: '#c4d3dc',
      hair: '#2b2a2f',
      hairHighlight: '#4e4c56',
      hairShade: '#19181d',
      skin: '#edc29c',
      skinShade: '#cf9d75',
      shirt: '#8db7d8',
      shirtShade: '#668faf',
      glasses: true,
      tie: '#b84742',
      smile: true,
    }),
  );

  atlas.register(
    'portrait_toby',
    createPortraitSprite({
      bg: '#f5e7bf',
      bgAccent: '#e6d39c',
      hair: '#8c6239',
      hairHighlight: '#b38352',
      hairShade: '#634224',
      skin: '#f5cfb0',
      skinShade: '#d8ab86',
      cheek: '#e7a994',
      shirt: '#e0a53f',
      shirtShade: '#b77f26',
      smile: true,
    }),
  );

  atlas.register(
    'portrait_reyes',
    createPortraitSprite({
      bg: '#e8dff0',
      bgAccent: '#d3c5df',
      hair: '#241c1d',
      hairHighlight: '#4a3d40',
      hairShade: '#140f10',
      skin: '#e0ae86',
      skinShade: '#be8c66',
      shirt: '#543c5e',
      shirtShade: '#3a2842',
      accent: '#f2cb5b',
      bun: true,
      smile: false,
    }),
  );

  atlas.register(
    'portrait_priya',
    createPortraitSprite({
      bg: '#d9ede8',
      bgAccent: '#bedcd4',
      hair: '#2b1e19',
      hairHighlight: '#4f3a31',
      hairShade: '#18100d',
      skin: '#d9a47c',
      skinShade: '#bc855d',
      cheek: '#d48d7a',
      shirt: '#4d9a8e',
      shirtShade: '#36756b',
      accent: '#f2cb5b',
      smile: true,
    }),
  );

  atlas.register(
    'portrait_devon',
    createPortraitSprite({
      bg: '#dbe6f2',
      bgAccent: '#c2d3e6',
      hair: '#221b18',
      hairHighlight: '#423630',
      hairShade: '#140f0d',
      skin: '#9c6644',
      skinShade: '#7d4e31',
      shirt: '#c9dff0',
      shirtShade: '#9ab9d1',
      tie: '#34507a',
      smile: true,
    }),
  );

  atlas.register(
    'portrait_lin',
    createPortraitSprite({
      bg: '#ebe2f2',
      bgAccent: '#d6c7e3',
      hair: '#1c1e26',
      hairHighlight: '#3b3e4d',
      hairShade: '#101117',
      skin: '#f3cfb4',
      skinShade: '#d7ae90',
      shirt: '#8c72a8',
      shirtShade: '#6b5385',
      glasses: true,
      smile: true,
    }),
  );

  atlas.register(
    'portrait_sam',
    createPortraitSprite({
      bg: '#f2ecd4',
      bgAccent: '#e3d9b5',
      hair: '#c75d2c',
      hairHighlight: '#e87d4b',
      hairShade: '#99411b',
      skin: '#f5ceb2',
      skinShade: '#d9ab8b',
      cheek: '#e8a28e',
      shirt: '#8d9e48',
      shirtShade: '#6b7a32',
      smile: true,
    }),
  );
}

function createAlertBubble(fill: string, border: string, glyph: '?' | '!', glyphColor: string): HTMLCanvasElement {
  return createSpriteCanvas(12, 12, (ctx) => {
    // Bubble body with pointer tail
    ctx.fillStyle = border;
    ctx.fillRect(2, 0, 8, 9);
    ctx.fillRect(1, 1, 10, 7);
    ctx.fillRect(4, 9, 4, 1);
    ctx.fillRect(5, 10, 2, 1);

    ctx.fillStyle = fill;
    ctx.fillRect(2, 1, 8, 7);
    ctx.fillRect(5, 8, 2, 1);

    // Subtle top gloss
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(3, 1, 6, 1);

    ctx.fillStyle = glyphColor;
    if (glyph === '!') {
      ctx.fillRect(5, 2, 2, 4);
      ctx.fillRect(5, 7, 2, 1);
    } else {
      ctx.fillRect(4, 2, 4, 1);
      ctx.fillRect(7, 3, 1, 1);
      ctx.fillRect(5, 4, 2, 1);
      ctx.fillRect(5, 5, 1, 1);
      ctx.fillRect(5, 7, 2, 1);
    }
  });
}

function registerAlertIcons(atlas: SpriteAtlas): void {
  atlas.register('alert_question', createAlertBubble('#f7c95c', '#2c1e14', '?', '#2c1e14'));
  atlas.register('alert_exclaim', createAlertBubble('#f4a24d', '#2c1e14', '!', '#2c1e14'));
  atlas.register('alert_urgent', createAlertBubble('#df5a4f', '#2c1e14', '!', '#fff7ea'));
  atlas.register('alert_pinned', createAlertBubble('#4eb0a5', '#2c1e14', '!', '#fff7ea'));
}

export function createProceduralAtlas(): SpriteAtlas {
  const atlas = new InMemorySpriteAtlas();
  registerTiles(atlas);
  registerCharacters(atlas);
  registerFurniture(atlas);
  registerPortraits(atlas);
  registerAlertIcons(atlas);
  return atlas;
}
