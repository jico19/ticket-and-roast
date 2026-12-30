import { TICKET_TEMPLATES } from '../data/ticketTemplates';
import {
  ALL_CRISIS_KINDS,
  isCrisisKind,
  type CrisisKind,
  type DailyReport,
  type DeckState,
  type GameState,
  type ShiftPace,
} from '../types/state';
import type {
  DocEvaluation,
  KnowledgeBaseEntry,
  RepairGrade,
  ScheduledTicketSpawn,
  Ticket,
  TicketDocumentation,
  TicketFixSummary,
  TicketPriority,
  TicketTemplate,
  TicketTriage,
} from '../types/ticket';
import type { StationId } from '../types/world';

export const SHIFT_START_MINUTES = 9 * 60; // 09:00 AM
export const SHIFT_END_MINUTES = 17 * 60; // 05:00 PM
export const MAX_PATIENCE = 100;

export const PATIENCE_DRAIN_PER_SEC: Readonly<Record<TicketPriority, number>> = {
  urgent: 0.85,
  medium: 0.42,
  low: 0.18,
};

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const current = result[i];
    const swap = result[j];
    if (current !== undefined && swap !== undefined) {
      result[i] = swap;
      result[j] = current;
    }
  }
  return result;
}

const RECENT_HISTORY_LIMIT = 18;

export function cloneDeckState(deck: DeckState): DeckState {
  const clonedTemplateDecks: Record<string, string[]> = {};
  if (deck.templateDecks) {
    for (const [variant, ids] of Object.entries(deck.templateDecks)) {
      clonedTemplateDecks[variant] = ids.slice();
    }
  }
  return {
    ...(deck.variantDeck !== undefined ? { variantDeck: deck.variantDeck.slice() } : {}),
    ...(deck.templateDecks !== undefined ? { templateDecks: clonedTemplateDecks } : {}),
    ...(deck.recentVariants !== undefined ? { recentVariants: deck.recentVariants.slice() } : {}),
    ...(deck.crisisDeck !== undefined ? { crisisDeck: deck.crisisDeck.slice() } : {}),
    specialDeck: deck.specialDeck.slice(),
    coreDeck: deck.coreDeck.slice(),
    lastDayVariants: deck.lastDayVariants.slice(),
  };
}

export function createInitialDeckState(): DeckState {
  return {
    variantDeck: [],
    templateDecks: {},
    recentVariants: [],
    crisisDeck: [],
    specialDeck: [],
    coreDeck: [],
    lastDayVariants: [],
  };
}

function uniqueStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function uniqueVariants(templates: readonly TicketTemplate[]): string[] {
  return uniqueStrings(templates.map((tpl) => tpl.puzzleVariant));
}

function refillUnifiedDeck(
  allVariants: readonly string[],
  todayUsed: ReadonlySet<string>,
  lastDay: ReadonlySet<string>,
  recentHistory: ReadonlySet<string>,
  rng: () => number,
): string[] {
  const tier1: string[] = [];
  const tier2: string[] = [];
  const tier3LastDay: string[] = [];
  const tier3Today: string[] = [];

  for (const variant of allVariants) {
    if (todayUsed.has(variant)) {
      tier3Today.push(variant);
    } else if (lastDay.has(variant)) {
      tier3LastDay.push(variant);
    } else if (recentHistory.has(variant)) {
      tier2.push(variant);
    } else {
      tier1.push(variant);
    }
  }

  return [
    ...shuffle(tier1, rng),
    ...shuffle(tier2, rng),
    ...shuffle(tier3LastDay, rng),
    ...shuffle(tier3Today, rng),
  ];
}

export function drawNextCrisisKind(
  prevDeck: DeckState,
  rng: () => number = Math.random,
): { kind: CrisisKind; nextDeck: DeckState } {
  let crisisDeck = (prevDeck.crisisDeck ?? []).filter(isCrisisKind);
  if (crisisDeck.length === 0) {
    crisisDeck = shuffle(ALL_CRISIS_KINDS, rng);
  }
  const kind = crisisDeck.shift() ?? 'cyber_breach';
  const nextDeck = cloneDeckState(prevDeck);
  nextDeck.crisisDeck = crisisDeck;
  return { kind, nextDeck };
}

export function recordCompletedVariantInDeck(
  deck: DeckState,
  variant: string,
  templateId: string,
): DeckState {
  const next = cloneDeckState(deck);
  if (next.variantDeck) {
    const idx = next.variantDeck.indexOf(variant);
    if (idx !== -1) {
      next.variantDeck.splice(idx, 1);
    }
  }
  if (!next.templateDecks) {
    next.templateDecks = {};
  }
  const tplDeck = next.templateDecks[variant];
  if (tplDeck) {
    const tplIdx = tplDeck.indexOf(templateId);
    if (tplIdx !== -1) {
      tplDeck.splice(tplIdx, 1);
    }
  }
  const recent = next.recentVariants ? next.recentVariants.slice() : [];
  recent.push(variant);
  next.recentVariants = recent.slice(-RECENT_HISTORY_LIMIT);
  return next;
}

function buildSpawnSchedule(
  count: number,
  pace: ShiftPace,
  rng: () => number,
): number[] {
  const times: number[] = [];
  if (count <= 0) return times;

  const startMin =
    pace === 'quiet'
      ? 544 + Math.floor(rng() * 14) // 09:04 - 09:18 AM
      : pace === 'steady'
        ? 542 + Math.floor(rng() * 10) // 09:02 - 09:12 AM
        : 542 + Math.floor(rng() * 5); // 09:02 - 09:07 AM
  const endMin = pace === 'quiet' ? 925 : pace === 'steady' ? 940 : 950;

  if (count === 1) {
    return [startMin];
  }

  const slotSpan = (endMin - startMin) / (count - 1);
  for (let i = 0; i < count; i += 1) {
    const base = startMin + slotSpan * i;
    const maxJitter = Math.min(18, Math.floor(slotSpan * 0.35));
    const jitter = i === 0 ? 0 : Math.floor((rng() * 2 - 1) * maxJitter);
    times.push(Math.max(542, Math.min(955, Math.round(base + jitter))));
  }

  return times.sort((a, b) => a - b);
}

export function rollDailySpawnsWithDecks(
  prevDeck: DeckState,
  rng: () => number = Math.random,
): { spawns: ScheduledTicketSpawn[]; nextDeck: DeckState; pace: ShiftPace } {
  const paceRoll = rng();
  const pace: ShiftPace = paceRoll < 0.2 ? 'quiet' : paceRoll < 0.65 ? 'steady' : 'busy';
  const count =
    pace === 'quiet'
      ? rng() < 0.5
        ? 4
        : 5
      : pace === 'steady'
        ? rng() < 0.5
          ? 6
          : 7
        : rng() < 0.5
          ? 8
          : 9;

  const allVariants = uniqueVariants(TICKET_TEMPLATES);
  const validVariantSet = new Set(allVariants);

  // Migrate legacy dual-deck saves gracefully into the unified 28-variant bag
  let variantDeck: string[];
  if (Array.isArray(prevDeck.variantDeck)) {
    variantDeck = uniqueStrings(prevDeck.variantDeck.filter((v) => validVariantSet.has(v)));
  } else {
    const legacyRemaining = uniqueStrings(
      [...prevDeck.specialDeck, ...prevDeck.coreDeck].filter((v) => validVariantSet.has(v)),
    );
    variantDeck = shuffle(legacyRemaining, rng);
  }

  const recentHistory = (prevDeck.recentVariants ?? prevDeck.lastDayVariants ?? []).filter((v) =>
    validVariantSet.has(v),
  );
  const lastDaySet = new Set(
    (prevDeck.lastDayVariants ?? []).filter((v) => validVariantSet.has(v)),
  );

  // Deep-clone and validate per-variant template decks so multi-scenario puzzles cycle cleanly
  const templateDecks: Record<string, string[]> = {};
  const templatesByVariant = new Map<string, TicketTemplate[]>();
  const templateById = new Map<string, TicketTemplate>();
  for (const tpl of TICKET_TEMPLATES) {
    templateById.set(tpl.id, tpl);
    const list = templatesByVariant.get(tpl.puzzleVariant);
    if (list) list.push(tpl);
    else templatesByVariant.set(tpl.puzzleVariant, [tpl]);
  }
  if (prevDeck.templateDecks) {
    for (const [variant, ids] of Object.entries(prevDeck.templateDecks)) {
      const validIds = new Set((templatesByVariant.get(variant) ?? []).map((t) => t.id));
      const kept = uniqueStrings(ids.filter((id) => validIds.has(id)));
      if (kept.length > 0) {
        templateDecks[variant] = kept;
      }
    }
  }

  const selected: TicketTemplate[] = [];
  const usedStations = new Set<StationId>();
  const usedVariants = new Set<string>();

  const pickTemplateForVariant = (
    variant: string,
    stationsInUse: ReadonlySet<StationId>,
  ): TicketTemplate | undefined => {
    const pool = templatesByVariant.get(variant) ?? [];
    if (pool.length === 0) return undefined;

    const validIds = new Set(pool.map((tpl) => tpl.id));
    let deck = uniqueStrings((templateDecks[variant] ?? []).filter((id) => validIds.has(id)));
    if (deck.length === 0) {
      deck = shuffle(
        pool.map((tpl) => tpl.id),
        rng,
      );
    }

    let pickIdx = deck.findIndex((id) => {
      const tpl = templateById.get(id);
      return tpl !== undefined && !stationsInUse.has(tpl.stationId);
    });
    if (pickIdx === -1) pickIdx = 0;

    const chosenId = deck.splice(pickIdx, 1)[0];
    templateDecks[variant] = deck;
    return chosenId ? templateById.get(chosenId) : pool[0];
  };

  // Pure front-of-bag draw from the unified 28-puzzle shuffle-bag
  while (selected.length < count && allVariants.length > 0) {
    let pickIdx = variantDeck.findIndex((v) => !usedVariants.has(v));
    if (pickIdx === -1) {
      variantDeck = refillUnifiedDeck(
        allVariants,
        usedVariants,
        lastDaySet,
        new Set(recentHistory),
        rng,
      );
      pickIdx = variantDeck.findIndex((v) => !usedVariants.has(v));
      if (pickIdx === -1) pickIdx = 0;
    }

    const chosenVariant = variantDeck.splice(pickIdx, 1)[0];
    if (!chosenVariant) break;

    const tpl = pickTemplateForVariant(chosenVariant, usedStations);
    if (tpl) {
      selected.push(tpl);
      usedStations.add(tpl.stationId);
      usedVariants.add(tpl.puzzleVariant);
    }
  }

  const ordered = shuffle(selected, rng);
  const scheduleTimes = buildSpawnSchedule(ordered.length, pace, rng);
  const spawns = ordered.map((template, idx) => ({
    spawnAtMinutes: scheduleTimes[idx] ?? SHIFT_START_MINUTES + 45 * idx,
    template,
    spawned: false,
  }));

  const nextRecent = [...recentHistory, ...selected.map((tpl) => tpl.puzzleVariant)].slice(
    -RECENT_HISTORY_LIMIT,
  );

  return {
    spawns,
    nextDeck: {
      variantDeck,
      templateDecks,
      recentVariants: nextRecent,
      crisisDeck: (prevDeck.crisisDeck ?? []).slice(),
      specialDeck: [],
      coreDeck: [],
      lastDayVariants: selected.map((tpl) => tpl.puzzleVariant),
    },
    pace,
  };
}

export function rollDailySpawns(rng: () => number = Math.random): ScheduledTicketSpawn[] {
  return rollDailySpawnsWithDecks(createInitialDeckState(), rng).spawns;
}

const DAY1_ORIENTATION_SCHEDULE: readonly { templateId: string; spawnAtMinutes: number }[] = [
  { templateId: 'hw_toby_ram', spawnAtMinutes: SHIFT_START_MINUTES }, // 09:00 AM
  { templateId: 'sw_mara_audio', spawnAtMinutes: 615 }, // 10:15 AM
  { templateId: 'prn_mara_jam', spawnAtMinutes: 710 }, // 11:50 AM
  { templateId: 'net_reyes_wifi', spawnAtMinutes: 815 }, // 01:35 PM
];

export function createCuratedDay1Spawns(
  prevDeck: DeckState,
): { spawns: ScheduledTicketSpawn[]; nextDeck: DeckState; pace: ShiftPace } {
  const byId = new Map<string, TicketTemplate>(TICKET_TEMPLATES.map((tpl) => [tpl.id, tpl]));
  const spawns: ScheduledTicketSpawn[] = [];
  const usedVariants: string[] = [];

  for (const entry of DAY1_ORIENTATION_SCHEDULE) {
    const template = byId.get(entry.templateId);
    if (!template) {
      return rollDailySpawnsWithDecks(prevDeck);
    }
    spawns.push({
      spawnAtMinutes: entry.spawnAtMinutes,
      template,
      spawned: false,
    });
    usedVariants.push(template.puzzleVariant);
  }

  const nextRecent = [
    ...(prevDeck.recentVariants ?? prevDeck.lastDayVariants ?? []),
    ...usedVariants,
  ].slice(-RECENT_HISTORY_LIMIT);

  return {
    spawns,
    nextDeck: {
      variantDeck: (prevDeck.variantDeck ?? []).filter((v) => !usedVariants.includes(v)),
      templateDecks: cloneDeckState(prevDeck).templateDecks ?? {},
      recentVariants: nextRecent,
      crisisDeck: (prevDeck.crisisDeck ?? []).slice(),
      specialDeck: [],
      coreDeck: [],
      lastDayVariants: usedVariants,
    },
    pace: 'quiet',
  };
}

export function createTicketFromTemplate(
  template: TicketTemplate,
  ticketNumber: number,
  createdAtMinutes: number,
): Ticket {
  const padded = String(ticketNumber).padStart(2, '0');
  return {
    id: `T-${padded}`,
    templateId: template.id,
    title: template.title,
    trueCategory: template.trueCategory,
    truePriority: template.truePriority,
    requesterId: template.requesterId,
    requesterName: template.requesterName,
    stationId: template.stationId,
    complaint: template.complaint,
    dialogueLines: template.dialogueLines,
    repairStubNote: template.repairStubNote,
    puzzleVariant: template.puzzleVariant,
    status: 'new',
    triage: {},
    patience: MAX_PATIENCE,
    maxPatience: MAX_PATIENCE,
    createdAtMinutes,
    unread: true,
  };
}

export function applyTriage(ticket: Ticket, patch: Partial<TicketTriage>): Ticket {
  const triage: TicketTriage = {
    ...ticket.triage,
    ...patch,
  };
  const fullyTriaged = triage.category !== undefined && triage.priority !== undefined;
  const nextStatus = ticket.status === 'new' && fullyTriaged ? 'triaged' : ticket.status;

  return {
    ...ticket,
    triage,
    status: nextStatus,
    unread: false,
  };
}

export function markTicketInProgress(ticket: Ticket): Ticket {
  if (ticket.status === 'closed' || ticket.status === 'fixed_needs_docs') {
    return ticket;
  }
  return {
    ...ticket,
    status: 'in_progress',
    unread: false,
  };
}

export function markTicketFixed(ticket: Ticket, fixSummary: TicketFixSummary): Ticket {
  return {
    ...ticket,
    status: 'fixed_needs_docs',
    unread: false,
    fixSummary,
    ...(fixSummary.repairGrade ? { repairGrade: fixSummary.repairGrade } : {}),
  };
}

export function computeTriageAccuracy(ticket: Ticket): number {
  let score = 0;
  if (ticket.triage.category === ticket.trueCategory) score += 50;
  if (ticket.triage.priority === ticket.truePriority) score += 50;
  return score;
}

export function closeTicketWithDoc(
  ticket: Ticket,
  doc: TicketDocumentation,
  evaluation: DocEvaluation,
): Ticket {
  return {
    ...ticket,
    status: 'closed',
    unread: false,
    documentation: doc,
    docAccuracy: evaluation.accuracyPct,
    triageAccuracy: computeTriageAccuracy(ticket),
    repEarned: evaluation.repEarned,
    budgetEarned: evaluation.budgetEarned,
  };
}

export function isTicketNeedsRepair(ticket: Ticket): boolean {
  return ticket.status === 'new' || ticket.status === 'triaged' || ticket.status === 'in_progress';
}

export function isTicketOpen(ticket: Ticket): boolean {
  return ticket.status !== 'closed';
}

export function areAllDailyTicketsClosed(
  tickets: readonly Ticket[],
  scheduledSpawns: readonly ScheduledTicketSpawn[],
): boolean {
  return (
    scheduledSpawns.length > 0 &&
    scheduledSpawns.every((spawn) => spawn.spawned) &&
    tickets.length > 0 &&
    tickets.every((ticket) => ticket.status === 'closed')
  );
}

export function findNextUndocumentedTicket(tickets: readonly Ticket[]): Ticket | null {
  return tickets.find((ticket) => ticket.status === 'fixed_needs_docs') ?? null;
}

export function findKbMatchForTicket(
  ticket: Ticket,
  kb: readonly KnowledgeBaseEntry[],
): KnowledgeBaseEntry | null {
  return kb.find((entry) => entry.variantKey === ticket.puzzleVariant) ?? null;
}

export function findRepairableTicketForStation(
  tickets: readonly Ticket[],
  stationId: StationId,
  activeTicketId: string | null,
): Ticket | null {
  const matching = tickets.filter(
    (ticket) => isTicketNeedsRepair(ticket) && ticket.stationId === stationId,
  );
  if (matching.length === 0) return null;

  if (activeTicketId) {
    const active = matching.find((ticket) => ticket.id === activeTicketId);
    if (active) return active;
  }
  return matching[0] ?? null;
}

export function findRepairableTicketForRequester(
  tickets: readonly Ticket[],
  coworkerId: string,
  activeTicketId: string | null,
): Ticket | null {
  const matching = tickets.filter(
    (ticket) => isTicketNeedsRepair(ticket) && ticket.requesterId === coworkerId,
  );
  if (matching.length === 0) return null;

  if (activeTicketId) {
    const active = matching.find((ticket) => ticket.id === activeTicketId);
    if (active) return active;
  }
  return matching[0] ?? null;
}

export function findFixedTicketForRequester(
  tickets: readonly Ticket[],
  coworkerId: string,
): Ticket | null {
  return (
    tickets.find(
      (ticket) => ticket.status === 'fixed_needs_docs' && ticket.requesterId === coworkerId,
    ) ?? null
  );
}

export function computeDailyReport(state: GameState): DailyReport {
  const closedTickets = state.tickets.filter((t) => t.status === 'closed');
  const triagedOrClosed = state.tickets.filter(
    (t) =>
      t.status === 'closed' ||
      t.triage.category !== undefined ||
      t.triage.priority !== undefined,
  );

  const triageAccuracyPct =
    triagedOrClosed.length > 0
      ? Math.round(
          triagedOrClosed.reduce(
            (sum, t) => sum + (t.triageAccuracy ?? computeTriageAccuracy(t)),
            0,
          ) / triagedOrClosed.length,
        )
      : 0;

  const docQualityPct =
    closedTickets.length > 0
      ? Math.round(
          closedTickets.reduce((sum, t) => sum + (t.docAccuracy ?? 0), 0) / closedTickets.length,
        )
      : 0;

  const repEarnedToday =
    closedTickets.reduce((sum, t) => sum + (t.repEarned ?? 0), 0) + state.eodMoodBonusRep;
  const budgetEarnedToday =
    closedTickets.reduce((sum, t) => sum + (t.budgetEarned ?? 0), 0) + state.eodMoodBonusBudget;

  const graded = closedTickets.filter((t): t is Ticket & { repairGrade: RepairGrade } =>
    t.repairGrade === 'S' || t.repairGrade === 'A' || t.repairGrade === 'B',
  );
  let avgRepairGrade: RepairGrade | null = null;
  if (graded.length > 0) {
    const total = graded.reduce(
      (sum, t) => sum + (t.repairGrade === 'S' ? 3 : t.repairGrade === 'A' ? 2 : 1),
      0,
    );
    const avg = total / graded.length;
    avgRepairGrade = avg >= 2.5 ? 'S' : avg >= 1.5 ? 'A' : 'B';
  }

  return {
    dayCompleted: state.day,
    ticketsClosed: closedTickets.length,
    totalDailyTickets: state.scheduledSpawns.length,
    triageAccuracyPct,
    docQualityPct,
    avgRepairGrade,
    officeMood: state.officeMood,
    repEarnedToday,
    budgetEarnedToday,
    eodMoodBonusRep: state.eodMoodBonusRep,
    eodMoodBonusBudget: state.eodMoodBonusBudget,
    kbUnlockedToday: state.kbUnlockedToday,
    totalReputation: state.reputation,
    totalBudget: state.budget,
    totalKbEntries: state.knowledgeBase.length,
  };
}
