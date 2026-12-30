import type { UpgradeId } from '../data/upgrades';

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapCollider extends Rect {
  requiresUpgrade?: UpgradeId;
}

export type TileKind =
  | 'floor_wood'
  | 'floor_carpet'
  | 'floor_break_tile'
  | 'floor_tech_tile'
  | 'wall'
  | 'wall_base'
  | 'window'
  | 'window_base'
  | 'door';

export type StationId =
  | 'it_desk'
  | 'desk_mara'
  | 'desk_ken'
  | 'desk_toby'
  | 'desk_reyes'
  | 'desk_priya'
  | 'desk_devon'
  | 'desk_lin'
  | 'desk_sam'
  | 'printer_corner'
  | 'network_rack'
  | 'server_mainframe'
  | 'coffee_maker'
  | 'snack_bar'
  | 'arcade_cabinet'
  | 'office_cat';

export type OfficeChoreKind = 'water_plant' | 'tidy_cable' | 'refill_paper' | 'clean_spill';

export interface OfficeChore {
  id: string;
  spotId: string;
  kind: OfficeChoreKind;
  label: string;
  x: number;
  y: number;
  interactBounds: Rect;
  rewardBudget: number;
  rewardRep: number;
  floorSprite?: string;
}

export interface Interactable {
  id: StationId;
  label: string;
  description: string;
  bounds: Rect;
  interactBounds: Rect;
  requiresUpgrade?: UpgradeId;
}

export interface WorldProp {
  id: string;
  spriteKey: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sortY: number;
  stationId?: StationId;
}

export interface CoworkerReplyOption {
  label: string;
  response: string;
}

export interface CoworkerBanter {
  greeting: string;
  replies: readonly CoworkerReplyOption[];
}

export interface CoworkerProfile {
  id: string;
  name: string;
  role: string;
  stationId: StationId;
  tile: Vec2;
  x: number;
  y: number;
  sortY: number;
  spriteKey: string;
  portraitKey: string;
  banter: CoworkerBanter;
}

export type CoworkerActivityKind = 'coffee' | 'donut' | 'cat' | 'arcade';
export type CoworkerActivityPhase = 'seated' | 'walk_to' | 'doing' | 'walk_back';
export type CoworkerHeldItem = 'coffee' | 'donut' | null;

export interface CoworkerRuntime {
  id: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  targetX: number;
  targetY: number;
  pauseTimer: number;
  stuckTimer: number;
  panicking: boolean;
  returning: boolean;
  facingLeft: boolean;
  activityPhase: CoworkerActivityPhase;
  activityKind: CoworkerActivityKind | null;
  activityTimer: number;
  waypoints: Vec2[];
  holdingItem: CoworkerHeldItem;
  holdTimer: number;
  nextBreakTimer: number;
  isWalking: boolean;
  annoyedTimer: number;
}

export interface PlayerState {
  x: number;
  y: number;
  width: number;
  height: number;
  speed: number;
  facing: Direction;
  isMoving: boolean;
  coffeeBuffSeconds: number;
  coffeeDrinkAnimSeconds: number;
  coffeeCooldownSeconds: number;
  coffeeCupsToday: number;
  holdingCoffee: boolean;
  holdingSnack: boolean;
  snackCooldownSeconds: number;
}

export interface OfficeMap {
  cols: number;
  rows: number;
  tileSize: number;
  tiles: TileKind[][];
  colliders: MapCollider[];
  interactables: Interactable[];
  props: WorldProp[];
  spawnPoint: Vec2;
}
