import type { ActiveCrisis, CrisisKind, GameState, OfficeMood } from '../types/state';
import type { Ticket } from '../types/ticket';
import {
  PATIENCE_DRAIN_PER_SEC,
  SHIFT_END_MINUTES,
  createTicketFromTemplate,
  isTicketNeedsRepair,
} from './ticketManager';

export const GAME_MINUTES_PER_REAL_SECOND = 2.0;

export const CRISIS_DURATION_SECONDS = 90;

const CRISIS_DEFS: Readonly<Record<CrisisKind, { slug: string; title: string; subtitle: string }>> = {
  cyber_breach: {
    slug: 'breach',
    title: 'RANSOMWARE BREACH DETECTED',
    subtitle: 'Intruder encrypting office files — sprint to the Core Server Mainframe!',
  },
  server_outage: {
    slug: 'outage',
    title: 'CORE SERVER OUTAGE',
    subtitle: 'Mainframe thermal cascade — isolate & cold-boot in the Server Alcove!',
  },
  bsod_storm: {
    slug: 'bsod',
    title: 'BSOD FLEET STORM',
    subtitle: 'Faulty kernel patch crashing all office PCs — sprint to the Core Server Mainframe!',
  },
  ssl_cert_meltdown: {
    slug: 'ssl',
    title: 'SSL/TLS CERT MELTDOWN',
    subtitle: 'Wildcard TLS certificate expired — HTTPS, Mail & SSO failing! Sprint to Core Server!',
  },
};

export function createActiveCrisis(kind: CrisisKind, day: number): ActiveCrisis {
  const def = CRISIS_DEFS[kind];
  return {
    id: `crisis_day${day}_${def.slug}_${Date.now()}`,
    kind,
    title: def.title,
    subtitle: def.subtitle,
    remainingSeconds: CRISIS_DURATION_SECONDS,
    maxSeconds: CRISIS_DURATION_SECONDS,
  };
}

export const MOOD_DRAIN_MULTIPLIER: Readonly<Record<OfficeMood, number>> = {
  happy: 0.85,
  okay: 1.0,
  stressed: 1.25,
};

export function formatClockMinutes(totalMinutes: number): string {
  const clamped = Math.max(0, Math.floor(totalMinutes));
  const hours24 = Math.floor(clamped / 60) % 24;
  const minutes = clamped % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${String(hours12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}`;
}

function computeOfficeMood(tickets: readonly Ticket[]): OfficeMood {
  const active = tickets.filter(isTicketNeedsRepair);
  if (active.length === 0) return 'happy';

  const avgPatience = active.reduce((sum, ticket) => sum + ticket.patience, 0) / active.length;
  if (avgPatience >= 65) return 'happy';
  if (avgPatience >= 35) return 'okay';
  return 'stressed';
}

export interface DayTickResult {
  state: GameState;
  structuralChange: boolean;
  meterChange: boolean;
}

export function tickDayCycle(
  state: GameState,
  dtSeconds: number,
  nextTicketNumber: () => number,
): DayTickResult {
  if (
    state.paused ||
    state.shiftEnded ||
    state.titleOpen ||
    state.cutsceneActive ||
    state.dialogueOpen ||
    state.puzzleOpen ||
    state.crisisOpen ||
    state.deskOpen ||
    state.docModalOpen ||
    state.eodOpen ||
    state.utilityModalOpen
  ) {
    return { state, structuralChange: false, meterChange: false };
  }

  if (state.onboardingGraceActive) {
    const spawnedTickets: Ticket[] = [];
    let latestAlertId = state.incomingAlertTicketId;
    let spawnsChanged = false;

    const nextScheduledSpawns = state.scheduledSpawns.map((entry) => {
      if (!entry.spawned && entry.spawnAtMinutes <= state.clockMinutes) {
        spawnsChanged = true;
        const ticket = createTicketFromTemplate(
          entry.template,
          nextTicketNumber(),
          state.clockMinutes,
        );
        spawnedTickets.push(ticket);
        latestAlertId = ticket.id;
        return { ...entry, spawned: true };
      }
      return entry;
    });

    if (!spawnsChanged) {
      return { state, structuralChange: false, meterChange: false };
    }

    return {
      state: {
        ...state,
        tickets: [...state.tickets, ...spawnedTickets],
        scheduledSpawns: nextScheduledSpawns,
        incomingAlertTicketId: latestAlertId,
        activeTicketId: state.activeTicketId ?? spawnedTickets[0]?.id ?? null,
      },
      structuralChange: true,
      meterChange: false,
    };
  }

  const clampedDt = Math.min(Math.max(dtSeconds, 0), 0.05);
  if (clampedDt === 0) {
    return { state, structuralChange: false, meterChange: false };
  }

  const prevWholeMinute = Math.floor(state.clockMinutes);
  const nextClockMinutes = Math.min(
    SHIFT_END_MINUTES,
    state.clockMinutes + clampedDt * GAME_MINUTES_PER_REAL_SECOND,
  );
  const nextWholeMinute = Math.floor(nextClockMinutes);
  const shiftJustEnded = nextClockMinutes >= SHIFT_END_MINUTES && !state.shiftEnded;

  let structuralChange = shiftJustEnded;
  let meterChange = nextWholeMinute !== prevWholeMinute;

  // Check scheduled ticket spawns
  const spawnedTickets: Ticket[] = [];
  let latestAlertId = state.incomingAlertTicketId;
  let spawnsChanged = false;

  const nextScheduledSpawns = state.scheduledSpawns.map((entry) => {
    if (!entry.spawned && nextClockMinutes >= entry.spawnAtMinutes) {
      spawnsChanged = true;
      structuralChange = true;
      const ticket = createTicketFromTemplate(
        entry.template,
        nextTicketNumber(),
        nextClockMinutes,
      );
      spawnedTickets.push(ticket);
      latestAlertId = ticket.id;
      return { ...entry, spawned: true };
    }
    return entry;
  });

  // Check scheduled mid-shift crisis alarm
  let nextActiveCrisis = state.activeCrisis;
  let nextScheduledCrisis = state.scheduledCrisis;
  let nextReputation = state.reputation;
  let nextExpiredSeq = state.lastCrisisExpiredSeq;
  let crisisExpiredNow = false;

  if (nextActiveCrisis) {
    const prevSec = Math.ceil(nextActiveCrisis.remainingSeconds);
    const nextRem = Math.max(0, nextActiveCrisis.remainingSeconds - clampedDt);
    if (nextRem <= 0) {
      nextActiveCrisis = null;
      nextReputation = Math.max(0, nextReputation - 25);
      nextExpiredSeq += 1;
      crisisExpiredNow = true;
      structuralChange = true;
    } else {
      nextActiveCrisis = { ...nextActiveCrisis, remainingSeconds: nextRem };
      if (Math.ceil(nextRem) !== prevSec) {
        meterChange = true;
      }
    }
  } else if (
    nextScheduledCrisis &&
    !nextScheduledCrisis.triggered &&
    !shiftJustEnded &&
    nextClockMinutes >= nextScheduledCrisis.triggerAtMinutes
  ) {
    nextScheduledCrisis = { ...nextScheduledCrisis, triggered: true };
    nextActiveCrisis = createActiveCrisis(nextScheduledCrisis.kind, state.day);
    structuralChange = true;
  }

  // Drain patience on tickets awaiting repair — frozen while a Crisis is active!
  const catMult = state.ownedUpgrades.includes('cozy_office_cat') ? 0.88 : 1.0;
  const eventMult = state.dailyEvent === 'donut_friday' ? 0.75 : 1.0;
  const moodDrainMult = MOOD_DRAIN_MULTIPLIER[state.officeMood] * catMult * eventMult;
  let patienceRoundedChanged = false;
  const updatedTickets =
    nextActiveCrisis !== null
      ? state.tickets
      : state.tickets.map((ticket) => {
          if (!isTicketNeedsRepair(ticket) || ticket.patience <= 0) {
            return ticket;
          }

          const drain = PATIENCE_DRAIN_PER_SEC[ticket.truePriority] * moodDrainMult * clampedDt;
          const nextPatience = Math.max(0, ticket.patience - drain);
          if (Math.round(nextPatience) !== Math.round(ticket.patience)) {
            patienceRoundedChanged = true;
          }
          return { ...ticket, patience: nextPatience };
        });

  if (patienceRoundedChanged) {
    meterChange = true;
  }

  const combinedTickets =
    spawnedTickets.length > 0 ? [...updatedTickets, ...spawnedTickets] : updatedTickets;
  const nextMood: OfficeMood = crisisExpiredNow ? 'stressed' : computeOfficeMood(combinedTickets);
  if (nextMood !== state.officeMood) {
    meterChange = true;
  }

  const nextState: GameState = {
    ...state,
    clockMinutes: nextClockMinutes,
    shiftEnded: shiftJustEnded ? true : state.shiftEnded,
    eodOpen: shiftJustEnded ? true : state.eodOpen,
    tickets: combinedTickets,
    scheduledSpawns: spawnsChanged ? nextScheduledSpawns : state.scheduledSpawns,
    incomingAlertTicketId: latestAlertId,
    officeMood: nextMood,
    reputation: nextReputation,
    activeCrisis: shiftJustEnded ? null : nextActiveCrisis,
    scheduledCrisis: nextScheduledCrisis,
    lastCrisisExpiredSeq: nextExpiredSeq,
  };

  return {
    state: nextState,
    structuralChange,
    meterChange,
  };
}
