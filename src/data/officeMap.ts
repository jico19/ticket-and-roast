import type { Interactable, MapCollider, OfficeChore, OfficeMap, TileKind, Vec2, WorldProp } from '../types/world';

export const TILE_SIZE = 16;
export const MAP_COLS = 32;
export const MAP_ROWS = 22;

export const OFFICE_CAT_POS = { x: 90, y: 304 } as const;

export const CARPET_BOUNDS = {
  minCol: 2,
  maxCol: 27,
  minRow: 7,
  maxRow: 15,
} as const;

export const BREAK_ROOM_BOUNDS = {
  minCol: 20,
  maxCol: 30,
  minRow: 2,
  maxRow: 6,
} as const;

export const WINDOW_GROUPS = [
  { startCol: 3, endCol: 4 },
  { startCol: 10, endCol: 11 },
  { startCol: 17, endCol: 18 },
  { startCol: 25, endCol: 26 },
] as const;

export const PANIC_WAYPOINTS: readonly Vec2[] = [
  // Upper corridor
  { x: 118, y: 74 },
  { x: 190, y: 78 },
  { x: 268, y: 76 },
  { x: 344, y: 74 },
  { x: 156, y: 98 },
  { x: 242, y: 100 },
  // Mid aisle
  { x: 116, y: 176 },
  { x: 238, y: 178 },
  { x: 352, y: 176 },
  { x: 444, y: 176 },
  // Central aisle
  { x: 238, y: 132 },
  { x: 238, y: 222 },
  { x: 238, y: 264 },
  // Lower corridor
  { x: 132, y: 262 },
  { x: 202, y: 264 },
  { x: 318, y: 264 },
  { x: 386, y: 264 },
];

const WINDOW_COLS = new Set([3, 4, 10, 11, 17, 18, 25, 26]);
const DOOR_COLS = new Set([15, 16]);

export const CHORE_SPOTS: readonly Omit<OfficeChore, 'id'>[] = [
  {
    spotId: 'plant_top_left',
    kind: 'water_plant',
    label: 'Water Potted Plant',
    x: 24,
    y: 22,
    interactBounds: { x: 14, y: 36, width: 24, height: 26 },
    rewardBudget: 6,
    rewardRep: 2,
  },
  {
    spotId: 'plant_top_right',
    kind: 'water_plant',
    label: 'Water Potted Plant',
    x: 480,
    y: 22,
    interactBounds: { x: 466, y: 36, width: 28, height: 26 },
    rewardBudget: 6,
    rewardRep: 2,
  },
  {
    spotId: 'plant_mid_left',
    kind: 'water_plant',
    label: 'Water Potted Plant',
    x: 24,
    y: 168,
    interactBounds: { x: 14, y: 176, width: 30, height: 28 },
    rewardBudget: 6,
    rewardRep: 2,
  },
  {
    spotId: 'plant_bottom_right',
    kind: 'water_plant',
    label: 'Water Potted Plant',
    x: 484,
    y: 296,
    interactBounds: { x: 468, y: 292, width: 26, height: 34 },
    rewardBudget: 6,
    rewardRep: 2,
  },
  {
    spotId: 'cable_server',
    kind: 'tidy_cable',
    label: 'Tidy Loose Cable',
    x: 64,
    y: 74,
    interactBounds: { x: 56, y: 66, width: 32, height: 28 },
    rewardBudget: 8,
    rewardRep: 3,
    floorSprite: 'prop_chore_cable',
  },
  {
    spotId: 'cable_aisle',
    kind: 'tidy_cable',
    label: 'Tidy Loose Cable',
    x: 232,
    y: 178,
    interactBounds: { x: 224, y: 170, width: 32, height: 28 },
    rewardBudget: 8,
    rewardRep: 3,
    floorSprite: 'prop_chore_cable',
  },
  {
    spotId: 'paper_shelf',
    kind: 'refill_paper',
    label: 'Restock Printer Paper',
    x: 240,
    y: 21,
    interactBounds: { x: 228, y: 38, width: 24, height: 26 },
    rewardBudget: 7,
    rewardRep: 2,
  },
  {
    spotId: 'spill_break',
    kind: 'clean_spill',
    label: 'Clean Coffee Spill',
    x: 382,
    y: 82,
    interactBounds: { x: 374, y: 74, width: 30, height: 26 },
    rewardBudget: 8,
    rewardRep: 3,
    floorSprite: 'prop_chore_spill',
  },
];

function buildTiles(): TileKind[][] {
  const tiles: TileKind[][] = [];

  for (let row = 0; row < MAP_ROWS; row += 1) {
    const line: TileKind[] = [];
    for (let col = 0; col < MAP_COLS; col += 1) {
      if (row === 0) {
        line.push(WINDOW_COLS.has(col) ? 'window' : 'wall');
      } else if (row === 1) {
        line.push(WINDOW_COLS.has(col) ? 'window_base' : 'wall_base');
      } else if (row === MAP_ROWS - 1) {
        line.push(DOOR_COLS.has(col) ? 'door' : 'wall');
      } else if (col === 0 || col === MAP_COLS - 1) {
        line.push('wall');
      } else if (
        col >= BREAK_ROOM_BOUNDS.minCol &&
        col <= BREAK_ROOM_BOUNDS.maxCol &&
        row >= BREAK_ROOM_BOUNDS.minRow &&
        row <= BREAK_ROOM_BOUNDS.maxRow
      ) {
        line.push('floor_break_tile');
      } else if (
        (col >= 1 && col <= 6 && row >= 2 && row <= 5) ||
        (col >= 1 && col <= 8 && row >= 17 && row <= 20)
      ) {
        line.push('floor_tech_tile');
      } else if (
        col >= CARPET_BOUNDS.minCol &&
        col <= CARPET_BOUNDS.maxCol &&
        row >= CARPET_BOUNDS.minRow &&
        row <= CARPET_BOUNDS.maxRow
      ) {
        line.push('floor_carpet');
      } else {
        line.push('floor_wood');
      }
    }
    tiles.push(line);
  }

  return tiles;
}

export function createOfficeMap(): OfficeMap {
  const tiles = buildTiles();

  const props: WorldProp[] = [
    // Top wall zone: Server Alcove, Print/Supply Zone, Break Room
    { id: 'plant_top_left', spriteKey: 'prop_plant', x: 16, y: 24, width: 16, height: 24, sortY: 46 },
    {
      id: 'network_rack',
      spriteKey: 'station_network_rack',
      x: 36,
      y: 22,
      width: 32,
      height: 24,
      sortY: 46,
      stationId: 'network_rack',
    },
    {
      id: 'server_mainframe',
      spriteKey: 'station_network_rack',
      x: 72,
      y: 22,
      width: 32,
      height: 24,
      sortY: 46,
      stationId: 'server_mainframe',
    },
    { id: 'bookshelf', spriteKey: 'prop_bookshelf', x: 140, y: 22, width: 32, height: 24, sortY: 46 },
    {
      id: 'printer_corner',
      spriteKey: 'station_printer',
      x: 196,
      y: 23,
      width: 32,
      height: 24,
      sortY: 47,
      stationId: 'printer_corner',
    },
    { id: 'paper_shelf', spriteKey: 'prop_paper_shelf', x: 232, y: 23, width: 16, height: 24, sortY: 47 },
    { id: 'filing_cabinet_top', spriteKey: 'prop_filing_cabinet', x: 252, y: 23, width: 16, height: 24, sortY: 47 },
    { id: 'water_cooler', spriteKey: 'prop_water_cooler', x: 328, y: 22, width: 16, height: 24, sortY: 46 },
    {
      id: 'coffee_maker',
      spriteKey: 'station_coffee_maker',
      x: 350,
      y: 22,
      width: 24,
      height: 24,
      sortY: 46,
      stationId: 'coffee_maker',
    },
    {
      id: 'snack_bar',
      spriteKey: 'station_snack_bar',
      x: 382,
      y: 22,
      width: 24,
      height: 24,
      sortY: 46,
      stationId: 'snack_bar',
    },
    {
      id: 'arcade_cabinet',
      spriteKey: 'station_arcade',
      x: 426,
      y: 20,
      width: 24,
      height: 28,
      sortY: 48,
      stationId: 'arcade_cabinet',
    },
    { id: 'plant_top_right', spriteKey: 'prop_plant', x: 472, y: 24, width: 16, height: 24, sortY: 46 },

    // Break Room Lounge Seating
    { id: 'lounge_table', spriteKey: 'prop_lounge_table', x: 406, y: 74, width: 32, height: 20, sortY: 94 },
    { id: 'lounge_sofa', spriteKey: 'prop_lounge_sofa', x: 458, y: 68, width: 24, height: 24, sortY: 92 },

    // Row 1 Coworker Desks
    {
      id: 'desk_mara',
      spriteKey: 'station_coworker_desk',
      x: 48,
      y: 136,
      width: 48,
      height: 24,
      sortY: 160,
      stationId: 'desk_mara',
    },
    {
      id: 'desk_ken',
      spriteKey: 'station_coworker_desk',
      x: 152,
      y: 136,
      width: 48,
      height: 24,
      sortY: 160,
      stationId: 'desk_ken',
    },
    {
      id: 'desk_priya',
      spriteKey: 'station_coworker_desk',
      x: 280,
      y: 136,
      width: 48,
      height: 24,
      sortY: 160,
      stationId: 'desk_priya',
    },
    {
      id: 'desk_devon',
      spriteKey: 'station_coworker_desk',
      x: 384,
      y: 136,
      width: 48,
      height: 24,
      sortY: 160,
      stationId: 'desk_devon',
    },

    // Side Mid Plants
    { id: 'plant_mid_left', spriteKey: 'prop_plant', x: 16, y: 170, width: 16, height: 24, sortY: 194 },
    { id: 'plant_mid_right', spriteKey: 'prop_plant', x: 476, y: 170, width: 16, height: 24, sortY: 194 },

    // Row 2 Coworker Desks
    {
      id: 'desk_toby',
      spriteKey: 'station_coworker_desk',
      x: 48,
      y: 216,
      width: 48,
      height: 24,
      sortY: 240,
      stationId: 'desk_toby',
    },
    {
      id: 'desk_lin',
      spriteKey: 'station_coworker_desk',
      x: 152,
      y: 216,
      width: 48,
      height: 24,
      sortY: 240,
      stationId: 'desk_lin',
    },
    {
      id: 'desk_sam',
      spriteKey: 'station_coworker_desk',
      x: 280,
      y: 216,
      width: 48,
      height: 24,
      sortY: 240,
      stationId: 'desk_sam',
    },
    {
      id: 'desk_reyes',
      spriteKey: 'station_manager_desk',
      x: 384,
      y: 216,
      width: 48,
      height: 24,
      sortY: 240,
      stationId: 'desk_reyes',
    },

    // Bottom-left IT Command Corner
    { id: 'parts_shelf', spriteKey: 'prop_parts_shelf', x: 16, y: 288, width: 16, height: 32, sortY: 320 },
    {
      id: 'it_desk',
      spriteKey: 'station_it_desk',
      x: 38,
      y: 294,
      width: 48,
      height: 24,
      sortY: 318,
      stationId: 'it_desk',
    },

    // Bottom-right Corner
    { id: 'bookshelf_bottom', spriteKey: 'prop_bookshelf', x: 416, y: 298, width: 32, height: 24, sortY: 322 },
    { id: 'filing_cabinet', spriteKey: 'prop_filing_cabinet', x: 456, y: 298, width: 16, height: 24, sortY: 322 },
    { id: 'plant_bottom_right', spriteKey: 'prop_plant', x: 476, y: 298, width: 16, height: 24, sortY: 322 },
  ];

  const colliders: MapCollider[] = [
    // Outer walls (512x352)
    { x: 0, y: 0, width: 512, height: 32 },
    { x: 0, y: 336, width: 512, height: 16 },
    { x: 0, y: 0, width: 16, height: 352 },
    { x: 496, y: 0, width: 16, height: 352 },

    // Top wall furniture
    { x: 17, y: 34, width: 14, height: 12 }, // top-left plant
    { x: 37, y: 32, width: 30, height: 14 }, // network rack
    { x: 73, y: 32, width: 30, height: 14 }, // server rack 2
    { x: 140, y: 32, width: 32, height: 14 }, // bookshelf
    { x: 196, y: 32, width: 32, height: 15 }, // printer
    { x: 232, y: 32, width: 16, height: 15 }, // paper shelf
    { x: 252, y: 31, width: 16, height: 16 }, // filing cabinet top
    { x: 329, y: 34, width: 14, height: 12 }, // water cooler
    { x: 350, y: 32, width: 24, height: 14 }, // coffee maker
    { x: 382, y: 32, width: 24, height: 14 }, // snack bar
    { x: 427, y: 32, width: 22, height: 16 }, // arcade cabinet
    { x: 473, y: 34, width: 14, height: 12 }, // top-right plant

    // Break room lounge
    { x: 407, y: 80, width: 30, height: 14 }, // lounge table
    { x: 459, y: 74, width: 22, height: 18 }, // lounge sofa

    // Row 1 coworker desks
    { x: 48, y: 134, width: 48, height: 26 }, // Mara
    { x: 152, y: 134, width: 48, height: 26 }, // Ken
    { x: 280, y: 134, width: 48, height: 26 }, // Priya
    { x: 384, y: 134, width: 48, height: 26 }, // Devon

    // Side mid plants
    { x: 17, y: 180, width: 14, height: 12 },
    { x: 477, y: 180, width: 14, height: 12 },

    // Row 2 coworker desks
    { x: 48, y: 214, width: 48, height: 26 }, // Toby
    { x: 152, y: 214, width: 48, height: 26 }, // Lin
    { x: 280, y: 214, width: 48, height: 26 }, // Sam
    { x: 384, y: 214, width: 48, height: 26 }, // Ms. Reyes

    // IT corner & bottom-right props
    { x: 16, y: 292, width: 16, height: 28 }, // parts shelf
    { x: 38, y: 302, width: 48, height: 16 }, // IT desk
    { x: 91, y: 307, width: 14, height: 10, requiresUpgrade: 'cozy_office_cat' }, // office cat
    { x: 416, y: 308, width: 32, height: 14 }, // bottom bookshelf
    { x: 456, y: 306, width: 16, height: 16 }, // filing cabinet
    { x: 477, y: 308, width: 14, height: 14 }, // bottom-right plant
  ];

  const interactables: Interactable[] = [
    {
      id: 'it_desk',
      label: 'IT Desk',
      description: 'Your cozy command workstation with a helpdesk monitor, spare cables, and warm coffee.',
      bounds: { x: 38, y: 294, width: 48, height: 24 },
      interactBounds: { x: 30, y: 286, width: 64, height: 46 },
    },
    {
      id: 'desk_mara',
      label: "Mara's Desk (HR)",
      description: 'Neatly organized HR desk with onboarding checklists and a pastel sticky-note stack.',
      bounds: { x: 48, y: 134, width: 48, height: 26 },
      interactBounds: { x: 38, y: 126, width: 68, height: 46 },
    },
    {
      id: 'desk_ken',
      label: "Ken's Desk (Accounting)",
      description: 'Spreadsheets on screen, tidy ledger notes, and a well-worn calculator nearby.',
      bounds: { x: 152, y: 134, width: 48, height: 26 },
      interactBounds: { x: 142, y: 126, width: 68, height: 46 },
    },
    {
      id: 'desk_priya',
      label: "Priya's Desk (UX Design)",
      description: 'Color swatches, wireframes, and a sleek tablet stylus resting beside the monitor.',
      bounds: { x: 280, y: 134, width: 48, height: 26 },
      interactBounds: { x: 270, y: 126, width: 68, height: 46 },
    },
    {
      id: 'desk_devon',
      label: "Devon's Desk (Sales Lead)",
      description: 'Client pitch decks, a wireless headset, and a row of gold coffee mugs.',
      bounds: { x: 384, y: 134, width: 48, height: 26 },
      interactBounds: { x: 374, y: 126, width: 68, height: 46 },
    },
    {
      id: 'desk_toby',
      label: "Toby's Desk (Intern)",
      description: 'Dual snack wrappers, mystery USB drives, and a monitor tilted slightly crooked.',
      bounds: { x: 48, y: 214, width: 48, height: 26 },
      interactBounds: { x: 38, y: 206, width: 68, height: 46 },
    },
    {
      id: 'desk_lin',
      label: "Lin's Desk (Data Analyst)",
      description: 'Tidy dashboards, a mechanical keyboard, and a cozy lavender desk coaster.',
      bounds: { x: 152, y: 214, width: 48, height: 26 },
      interactBounds: { x: 142, y: 206, width: 68, height: 46 },
    },
    {
      id: 'desk_sam',
      label: "Sam's Desk (Marketing)",
      description: 'Launch calendars, bright sticky notes, and a small tripod near the corner.',
      bounds: { x: 280, y: 214, width: 48, height: 26 },
      interactBounds: { x: 270, y: 206, width: 68, height: 46 },
    },
    {
      id: 'desk_reyes',
      label: "Ms. Reyes's Desk (Manager)",
      description: 'Mahogany desk with a warm brass lamp and meeting decks ready for presentation.',
      bounds: { x: 384, y: 214, width: 48, height: 26 },
      interactBounds: { x: 374, y: 206, width: 68, height: 46 },
    },
    {
      id: 'printer_corner',
      label: 'Printer Corner',
      description: 'The shared office multifunction printer. Currently humming quietly beside spare paper.',
      bounds: { x: 196, y: 23, width: 32, height: 24 },
      interactBounds: { x: 186, y: 30, width: 52, height: 34 },
    },
    {
      id: 'network_rack',
      label: 'Network Rack',
      description: 'Wall-mounted router and switch rack with neatly bunched Ethernet patch cables.',
      bounds: { x: 36, y: 22, width: 32, height: 24 },
      interactBounds: { x: 26, y: 30, width: 52, height: 34 },
    },
    {
      id: 'server_mainframe',
      label: 'Core Server Mainframe',
      description: 'Primary office cluster & firewall mainframe. Quietly humming under green load.',
      bounds: { x: 72, y: 22, width: 32, height: 24 },
      interactBounds: { x: 64, y: 30, width: 48, height: 34 },
    },
    {
      id: 'coffee_maker',
      label: 'Coffee Maker',
      description: 'A warm drip coffee maker stocked with fresh dark roast.',
      bounds: { x: 350, y: 22, width: 24, height: 24 },
      interactBounds: { x: 342, y: 30, width: 40, height: 32 },
    },
    {
      id: 'snack_bar',
      label: 'Snack Bar',
      description: 'Freshly glazed donuts under a glass dome — grab one for yourself or a coworker!',
      bounds: { x: 382, y: 22, width: 24, height: 24 },
      interactBounds: { x: 374, y: 30, width: 40, height: 32 },
    },
    {
      id: 'arcade_cabinet',
      label: 'Packet Snake Arcade',
      description: 'A cozy retro break-room cabinet running Packet Snake while you wait for calls.',
      bounds: { x: 426, y: 20, width: 24, height: 28 },
      interactBounds: { x: 418, y: 30, width: 40, height: 34 },
    },
    {
      id: 'office_cat',
      label: 'Office Cat',
      description: 'A cozy ginger tabby curled up on a cream cushion beside your IT Desk.',
      bounds: { x: OFFICE_CAT_POS.x, y: OFFICE_CAT_POS.y, width: 16, height: 12 },
      interactBounds: { x: 82, y: 294, width: 34, height: 34 },
      requiresUpgrade: 'cozy_office_cat',
    },
  ];

  return {
    cols: MAP_COLS,
    rows: MAP_ROWS,
    tileSize: TILE_SIZE,
    tiles,
    colliders,
    interactables,
    props,
    spawnPoint: { x: 56, y: 284 },
  };
}
