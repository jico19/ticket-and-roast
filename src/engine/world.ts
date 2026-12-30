import type { UpgradeId } from '../data/upgrades';
import type {
  CoworkerActivityKind,
  CoworkerProfile,
  CoworkerRuntime,
  Interactable,
  OfficeChore,
  OfficeMap,
  PlayerState,
  Rect,
  Vec2,
} from '../types/world';

export interface CoworkerActivityEvent {
  coworkerId: string;
  kind: CoworkerActivityKind;
}

const ACTIVITY_SPOTS: Readonly<Record<CoworkerActivityKind, Vec2>> = {
  coffee: { x: 354, y: 40 },
  donut: { x: 386, y: 40 },
  arcade: { x: 430, y: 42 },
  cat: { x: 108, y: 288 },
};

const ROW1_AISLE_Y = 100;
const ROW2_AISLE_Y = 174;
const CENTRAL_AISLE_X = 232;
const BREAK_LANE_Y = 54;
const LOWER_LANE_Y = 256;

function buildWaypointsToActivity(
  homeX: number,
  homeY: number,
  kind: CoworkerActivityKind,
): Vec2[] {
  const spot = ACTIVITY_SPOTS[kind];
  if (homeY < 160) {
    if (kind === 'coffee') {
      return [{ x: homeX, y: ROW1_AISLE_Y }, { x: 354, y: ROW1_AISLE_Y }, { x: 354, y: BREAK_LANE_Y }, { ...spot }];
    }
    if (kind === 'donut') {
      return [{ x: homeX, y: ROW1_AISLE_Y }, { x: 386, y: ROW1_AISLE_Y }, { x: 386, y: BREAK_LANE_Y }, { ...spot }];
    }
    if (kind === 'arcade') {
      return [
        { x: homeX, y: ROW1_AISLE_Y },
        { x: 386, y: ROW1_AISLE_Y },
        { x: 386, y: BREAK_LANE_Y },
        { x: 430, y: BREAK_LANE_Y },
        { ...spot },
      ];
    }
    return [
      { x: homeX, y: ROW1_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: ROW1_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: LOWER_LANE_Y },
      { x: spot.x, y: LOWER_LANE_Y },
      { ...spot },
    ];
  }

  if (kind === 'coffee') {
    return [
      { x: homeX, y: ROW2_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: ROW2_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: BREAK_LANE_Y },
      { x: 354, y: BREAK_LANE_Y },
      { ...spot },
    ];
  }
  if (kind === 'donut') {
    return [
      { x: homeX, y: ROW2_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: ROW2_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: BREAK_LANE_Y },
      { x: 386, y: BREAK_LANE_Y },
      { ...spot },
    ];
  }
  if (kind === 'arcade') {
    return [
      { x: homeX, y: ROW2_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: ROW2_AISLE_Y },
      { x: CENTRAL_AISLE_X, y: BREAK_LANE_Y },
      { x: 430, y: BREAK_LANE_Y },
      { ...spot },
    ];
  }
  return [
    { x: homeX, y: ROW2_AISLE_Y },
    { x: CENTRAL_AISLE_X, y: ROW2_AISLE_Y },
    { x: CENTRAL_AISLE_X, y: LOWER_LANE_Y },
    { x: spot.x, y: LOWER_LANE_Y },
    { ...spot },
  ];
}

function buildWaypointsBackHome(
  curX: number,
  curY: number,
  homeX: number,
  homeY: number,
  kind: CoworkerActivityKind | null,
): Vec2[] {
  if (kind) {
    const forward = buildWaypointsToActivity(homeX, homeY, kind);
    const reversed = forward.slice(0, -1).reverse();
    // Pick the closest segment entry so interrupting mid-walk never backtracks awkwardly
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < reversed.length; i += 1) {
      const wp = reversed[i];
      if (!wp) continue;
      const d = Math.hypot(wp.x - curX, wp.y - curY);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return [...reversed.slice(bestIdx), { x: homeX, y: homeY }];
  }

  const exitLaneY = curY < 75 ? BREAK_LANE_Y : curY > 240 ? LOWER_LANE_Y : homeY < 160 ? ROW1_AISLE_Y : ROW2_AISLE_Y;
  const homeAisleY = homeY < 160 ? ROW1_AISLE_Y : ROW2_AISLE_Y;
  return [
    { x: curX, y: exitLaneY },
    { x: CENTRAL_AISLE_X, y: exitLaneY },
    { x: CENTRAL_AISLE_X, y: homeAisleY },
    { x: homeX, y: homeAisleY },
    { x: homeX, y: homeY },
  ];
}

function advanceAlongWaypoints(rt: CoworkerRuntime, speed: number, dt: number): boolean {
  while (rt.waypoints.length > 0) {
    const next = rt.waypoints[0];
    if (!next) {
      rt.waypoints.shift();
      continue;
    }
    const dx = next.x - rt.x;
    const dy = next.y - rt.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 2) {
      rt.x = next.x;
      rt.y = next.y;
      rt.waypoints.shift();
      continue;
    }
    if (Math.abs(dx) > 0.2) {
      rt.facingLeft = dx < 0;
    }
    const step = Math.min(dist, speed * dt);
    rt.x += (dx / dist) * step;
    rt.y += (dy / dist) * step;
    rt.isWalking = true;
    return false;
  }
  rt.isWalking = false;
  return true;
}

export function createPlayer(spawn: Vec2): PlayerState {
  return {
    x: spawn.x,
    y: spawn.y,
    width: 10,
    height: 8,
    speed: 78,
    facing: 'down',
    isMoving: false,
    coffeeBuffSeconds: 0,
    coffeeDrinkAnimSeconds: 0,
    coffeeCooldownSeconds: 0,
    coffeeCupsToday: 0,
    holdingCoffee: false,
    holdingSnack: false,
    snackCooldownSeconds: 0,
  };
}

export function tickPlayerCoffee(player: PlayerState, dt: number, paused: boolean): void {
  if (paused) return;
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  if (player.coffeeBuffSeconds > 0) {
    player.coffeeBuffSeconds = Math.max(0, player.coffeeBuffSeconds - clampedDt);
  }
  if (player.coffeeDrinkAnimSeconds > 0) {
    player.coffeeDrinkAnimSeconds = Math.max(0, player.coffeeDrinkAnimSeconds - clampedDt);
  }
  if (player.coffeeCooldownSeconds > 0) {
    player.coffeeCooldownSeconds = Math.max(0, player.coffeeCooldownSeconds - clampedDt);
  }
  if (player.snackCooldownSeconds > 0) {
    player.snackCooldownSeconds = Math.max(0, player.snackCooldownSeconds - clampedDt);
  }
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function updatePlayer(
  player: PlayerState,
  move: Vec2,
  dt: number,
  map: OfficeMap,
  baseSpeedMult = 1,
  ownedUpgrades: readonly UpgradeId[] = [],
): void {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  if (player.coffeeDrinkAnimSeconds > 0) {
    player.isMoving = false;
    return;
  }
  const isMoving = move.x !== 0 || move.y !== 0;
  player.isMoving = isMoving;

  if (!isMoving) {
    return;
  }

  if (Math.abs(move.x) >= Math.abs(move.y)) {
    player.facing = move.x < 0 ? 'left' : 'right';
  } else {
    player.facing = move.y < 0 ? 'up' : 'down';
  }

  const effectiveSpeed =
    player.speed * baseSpeedMult * (player.coffeeBuffSeconds > 0 ? 1.35 : 1);

  // Axis-separated horizontal resolution with exact edge snapping
  const dx = move.x * effectiveSpeed * clampedDt;
  if (dx !== 0) {
    const nextX = player.x + dx;
    const candidateX: Rect = {
      x: nextX,
      y: player.y,
      width: player.width,
      height: player.height,
    };

    let resolvedX = nextX;
    for (const collider of map.colliders) {
      if (collider.requiresUpgrade && !ownedUpgrades.includes(collider.requiresUpgrade)) {
        continue;
      }
      if (rectsOverlap(candidateX, collider)) {
        resolvedX =
          dx > 0 ? Math.min(resolvedX, collider.x - player.width) : Math.max(resolvedX, collider.x + collider.width);
        candidateX.x = resolvedX;
      }
    }
    player.x = resolvedX;
  }

  // Axis-separated vertical resolution with exact edge snapping
  const dy = move.y * effectiveSpeed * clampedDt;
  if (dy !== 0) {
    const nextY = player.y + dy;
    const candidateY: Rect = {
      x: player.x,
      y: nextY,
      width: player.width,
      height: player.height,
    };

    let resolvedY = nextY;
    for (const collider of map.colliders) {
      if (collider.requiresUpgrade && !ownedUpgrades.includes(collider.requiresUpgrade)) {
        continue;
      }
      if (rectsOverlap(candidateY, collider)) {
        resolvedY =
          dy > 0 ? Math.min(resolvedY, collider.y - player.height) : Math.max(resolvedY, collider.y + collider.height);
        candidateY.y = resolvedY;
      }
    }
    player.y = resolvedY;
  }

  // World bounds clamp
  const worldWidth = map.cols * map.tileSize;
  const worldHeight = map.rows * map.tileSize;
  player.x = Math.max(0, Math.min(player.x, worldWidth - player.width));
  player.y = Math.max(0, Math.min(player.y, worldHeight - player.height));
}

export function findNearestInteractable(
  player: PlayerState,
  map: OfficeMap,
  ownedUpgrades: readonly UpgradeId[] = [],
): Interactable | null {
  const hitbox: Rect = {
    x: player.x,
    y: player.y,
    width: player.width,
    height: player.height,
  };
  const playerCenterX = hitbox.x + hitbox.width / 2;
  const playerCenterY = hitbox.y + hitbox.height / 2;

  let nearest: Interactable | null = null;
  let nearestDistSq = Number.POSITIVE_INFINITY;

  for (const interactable of map.interactables) {
    if (interactable.requiresUpgrade && !ownedUpgrades.includes(interactable.requiresUpgrade)) {
      continue;
    }
    if (!rectsOverlap(hitbox, interactable.interactBounds)) {
      continue;
    }

    const targetCenterX = interactable.bounds.x + interactable.bounds.width / 2;
    const targetCenterY = interactable.bounds.y + interactable.bounds.height / 2;
    const distX = targetCenterX - playerCenterX;
    const distY = targetCenterY - playerCenterY;
    const distSq = distX * distX + distY * distY;

    if (distSq < nearestDistSq) {
      nearestDistSq = distSq;
      nearest = interactable;
    }
  }

  return nearest;
}

export function findNearestChore(
  player: PlayerState,
  chores: readonly OfficeChore[],
): OfficeChore | null {
  const hitbox: Rect = {
    x: player.x,
    y: player.y,
    width: player.width,
    height: player.height,
  };
  const playerCenterX = hitbox.x + hitbox.width / 2;
  const playerCenterY = hitbox.y + hitbox.height / 2;

  let nearest: OfficeChore | null = null;
  let nearestDistSq = Number.POSITIVE_INFINITY;

  for (const chore of chores) {
    if (!rectsOverlap(hitbox, chore.interactBounds)) {
      continue;
    }

    const dx = chore.x - playerCenterX;
    const dy = chore.y - playerCenterY;
    const distSq = dx * dx + dy * dy;
    if (distSq < nearestDistSq) {
      nearestDistSq = distSq;
      nearest = chore;
    }
  }

  return nearest;
}

export function createCoworkerRuntimes(
  coworkers: readonly CoworkerProfile[],
): CoworkerRuntime[] {
  return coworkers.map((cw, idx) => ({
    id: cw.id,
    x: cw.x,
    y: cw.y,
    homeX: cw.x,
    homeY: cw.y,
    targetX: cw.x,
    targetY: cw.y,
    pauseTimer: 0,
    stuckTimer: 0,
    panicking: false,
    returning: false,
    facingLeft: false,
    activityPhase: 'seated',
    activityKind: null,
    activityTimer: 0,
    waypoints: [],
    holdingItem: null,
    holdTimer: 0,
    nextBreakTimer: 7 + idx * 3.5 + Math.random() * 6,
    isWalking: false,
    annoyedTimer: 0,
  }));
}

function pickRandomWaypoint(
  waypoints: readonly Vec2[],
  curX: number,
  curY: number,
): Vec2 {
  if (waypoints.length === 0) return { x: curX, y: curY };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const wp = waypoints[Math.floor(Math.random() * waypoints.length)];
    if (wp && Math.hypot(wp.x - curX, wp.y - curY) > 28) {
      return wp;
    }
  }
  return waypoints[Math.floor(Math.random() * waypoints.length)] ?? { x: curX, y: curY };
}

export function updateCoworkerRuntimes(
  runtimes: CoworkerRuntime[],
  dt: number,
  isCrisisActive: boolean,
  map: OfficeMap,
  ownedUpgrades: readonly UpgradeId[],
  waypoints: readonly Vec2[],
  busyCoworkerIds: ReadonlySet<string> = new Set(),
  allowActivities = true,
): CoworkerActivityEvent[] {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  const worldWidth = map.cols * map.tileSize;
  const worldHeight = map.rows * map.tileSize;
  const events: CoworkerActivityEvent[] = [];

  const activeKinds = new Set<CoworkerActivityKind>();
  let activeWanderers = 0;
  for (const rt of runtimes) {
    if (rt.activityPhase !== 'seated') {
      activeWanderers += 1;
      if (rt.activityKind) {
        activeKinds.add(rt.activityKind);
      }
    }
  }

  for (const rt of runtimes) {
    if (rt.annoyedTimer > 0) {
      rt.annoyedTimer = Math.max(0, rt.annoyedTimer - clampedDt);
    }
    if (rt.holdTimer > 0) {
      rt.holdTimer = Math.max(0, rt.holdTimer - clampedDt);
      if (rt.holdTimer <= 0) {
        rt.holdingItem = null;
      }
    }

    if (isCrisisActive) {
      rt.activityPhase = 'seated';
      rt.activityKind = null;
      rt.activityTimer = 0;
      rt.waypoints = [];
      rt.holdingItem = null;
      rt.holdTimer = 0;
      rt.isWalking = false;

      if (!rt.panicking) {
        rt.panicking = true;
        rt.returning = false;
        if (Math.hypot(rt.x - rt.homeX, rt.y - rt.homeY) < 8) {
          rt.y = rt.homeY - 12; // Step cleanly behind desk to enter aisle
        }
        const wp = pickRandomWaypoint(waypoints, rt.x, rt.y);
        rt.targetX = wp.x;
        rt.targetY = wp.y;
        rt.pauseTimer = Math.random() * 0.25;
        rt.stuckTimer = 0;
      }

      if (rt.pauseTimer > 0) {
        rt.pauseTimer = Math.max(0, rt.pauseTimer - clampedDt);
        continue;
      }

      const dxAll = rt.targetX - rt.x;
      const dyAll = rt.targetY - rt.y;
      const dist = Math.hypot(dxAll, dyAll);
      if (dist <= 6) {
        const wp = pickRandomWaypoint(waypoints, rt.x, rt.y);
        rt.targetX = wp.x;
        rt.targetY = wp.y;
        rt.pauseTimer = 0.15 + Math.random() * 0.35;
        rt.stuckTimer = 0;
        continue;
      }

      const speed = 66;
      const prevX = rt.x;
      const prevY = rt.y;
      const dx = (dxAll / dist) * speed * clampedDt;
      const dy = (dyAll / dist) * speed * clampedDt;
      if (Math.abs(dx) > 0.05) {
        rt.facingLeft = dx < 0;
      }

      // Axis-separated horizontal move with NPC feet hitbox (x+3, y+15, 10x8)
      if (dx !== 0) {
        const nextX = rt.x + dx;
        const boxX: Rect = { x: nextX + 3, y: rt.y + 15, width: 10, height: 8 };
        let resolvedX = boxX.x;
        for (const collider of map.colliders) {
          if (collider.requiresUpgrade && !ownedUpgrades.includes(collider.requiresUpgrade)) {
            continue;
          }
          if (rectsOverlap(boxX, collider)) {
            resolvedX =
              dx > 0
                ? Math.min(resolvedX, collider.x - boxX.width)
                : Math.max(resolvedX, collider.x + collider.width);
            boxX.x = resolvedX;
          }
        }
        rt.x = Math.max(16, Math.min(worldWidth - 32, resolvedX - 3));
      }

      if (dy !== 0) {
        const nextY = rt.y + dy;
        const boxY: Rect = { x: rt.x + 3, y: nextY + 15, width: 10, height: 8 };
        let resolvedY = boxY.y;
        for (const collider of map.colliders) {
          if (collider.requiresUpgrade && !ownedUpgrades.includes(collider.requiresUpgrade)) {
            continue;
          }
          if (rectsOverlap(boxY, collider)) {
            resolvedY =
              dy > 0
                ? Math.min(resolvedY, collider.y - boxY.height)
                : Math.max(resolvedY, collider.y + collider.height);
            boxY.y = resolvedY;
          }
        }
        rt.y = Math.max(20, Math.min(worldHeight - 40, resolvedY - 15));
      }

      const moved = Math.hypot(rt.x - prevX, rt.y - prevY);
      if (moved < 0.15) {
        rt.stuckTimer += clampedDt;
        if (rt.stuckTimer >= 0.28) {
          const wp = pickRandomWaypoint(waypoints, rt.x, rt.y);
          rt.targetX = wp.x;
          rt.targetY = wp.y;
          rt.stuckTimer = 0;
        }
      } else {
        rt.stuckTimer = 0;
      }
      continue;
    }

    // Crisis over: return straight back to seated home position (ignoring desk collider)
    if (rt.panicking || rt.returning) {
      rt.panicking = false;
      rt.returning = true;
      rt.isWalking = true;
      const dxAll = rt.homeX - rt.x;
      const dyAll = rt.homeY - rt.y;
      const dist = Math.hypot(dxAll, dyAll);
      if (dist <= 2) {
        rt.x = rt.homeX;
        rt.y = rt.homeY;
        rt.returning = false;
        rt.facingLeft = false;
        rt.isWalking = false;
        rt.stuckTimer = 0;
      } else {
        const step = Math.min(dist, 78 * clampedDt);
        rt.facingLeft = dxAll < -0.5;
        rt.x += (dxAll / dist) * step;
        rt.y += (dyAll / dist) * step;
      }
      continue;
    }

    // Autonomous cozy break-room & office-life routines
    const isBusy = busyCoworkerIds.has(rt.id);
    if (rt.activityPhase === 'seated') {
      rt.isWalking = false;
      if (allowActivities && !isBusy) {
        rt.nextBreakTimer -= clampedDt;
        if (rt.nextBreakTimer <= 0) {
          if (activeWanderers < 2) {
            const eligible: CoworkerActivityKind[] = ['coffee', 'donut', 'arcade'];
            if (ownedUpgrades.includes('cozy_office_cat')) {
              eligible.push('cat');
            }
            const available = eligible.filter((kind) => !activeKinds.has(kind));
            if (available.length > 0) {
              const chosen = available[Math.floor(Math.random() * available.length)]!;
              rt.activityPhase = 'walk_to';
              rt.activityKind = chosen;
              rt.waypoints = buildWaypointsToActivity(rt.homeX, rt.homeY, chosen);
              rt.holdingItem = null;
              rt.holdTimer = 0;
              activeWanderers += 1;
              activeKinds.add(chosen);
              continue;
            }
          }
          rt.nextBreakTimer = 4 + Math.random() * 4;
        }
      }
      continue;
    }

    if (rt.activityPhase === 'walk_to') {
      if (isBusy || !allowActivities) {
        rt.activityPhase = 'walk_back';
        rt.waypoints = buildWaypointsBackHome(rt.x, rt.y, rt.homeX, rt.homeY, rt.activityKind);
        continue;
      }
      const arrived = advanceAlongWaypoints(rt, 46, clampedDt);
      if (arrived && rt.activityKind) {
        const kind = rt.activityKind;
        rt.activityPhase = 'doing';
        rt.isWalking = false;
        rt.facingLeft = kind === 'cat';
        rt.activityTimer =
          kind === 'arcade' ? 5.5 + Math.random() * 3.0 : 4.2 + Math.random() * 2.5;
        if (kind === 'coffee') {
          rt.holdingItem = 'coffee';
          rt.holdTimer = 18;
        } else if (kind === 'donut') {
          rt.holdingItem = 'donut';
          rt.holdTimer = 16;
        }
        events.push({ coworkerId: rt.id, kind });
      }
      continue;
    }

    if (rt.activityPhase === 'doing') {
      rt.isWalking = false;
      rt.activityTimer -= clampedDt;
      if (isBusy || !allowActivities || rt.activityTimer <= 0) {
        rt.activityPhase = 'walk_back';
        rt.waypoints = buildWaypointsBackHome(rt.x, rt.y, rt.homeX, rt.homeY, rt.activityKind);
      }
      continue;
    }

    if (rt.activityPhase === 'walk_back') {
      const arrived = advanceAlongWaypoints(rt, isBusy ? 68 : 48, clampedDt);
      if (arrived) {
        rt.x = rt.homeX;
        rt.y = rt.homeY;
        rt.facingLeft = false;
        rt.isWalking = false;
        rt.activityPhase = 'seated';
        rt.activityKind = null;
        rt.nextBreakTimer = 18 + Math.random() * 20;
      }
    }
  }

  return events;
}
