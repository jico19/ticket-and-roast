import { rollDailyEvent } from '../data/dailyEvents';
import { evaluateTicketDocumentation, getAnswerKeyForVariant } from '../data/docOptions';
import { getUpgradeById, type UpgradeId } from '../data/upgrades';
import {
  ALL_CRISIS_KINDS,
  DEFAULT_PLAYER_NAME,
  isCrisisKind,
  type CrisisKind,
  type DeckState,
  type GameState,
  type ScheduledCrisis,
} from '../types/state';
import type {
  DocEvaluation,
  RepairGrade,
  TicketCategory,
  TicketDocumentation,
  TicketFixSummary,
  TicketTriage,
} from '../types/ticket';
import { createActiveCrisis, tickDayCycle } from './dayCycle';
import { sanitizePlayerName, type SaveSnapshot } from './saveLoad';
import {
  SHIFT_START_MINUTES,
  applyTriage,
  cloneDeckState,
  closeTicketWithDoc,
  createCuratedDay1Spawns,
  createInitialDeckState,
  drawNextCrisisKind,
  markTicketFixed,
  markTicketInProgress,
  recordCompletedVariantInDeck,
  rollDailySpawnsWithDecks,
} from './ticketManager';

export type StateChangeKind = 'structural' | 'meter';
export type StateListener = (state: GameState, kind: StateChangeKind) => void;

function rollScheduledCrisis(
  day: number,
  deck: DeckState,
): { scheduledCrisis: ScheduledCrisis | null; nextDeck: DeckState } {
  if (day < 2 || Math.random() >= 0.35) {
    return { scheduledCrisis: null, nextDeck: deck };
  }
  const drawn = drawNextCrisisKind(deck);
  const triggerAtMinutes = 630 + Math.floor(Math.random() * 240); // 10:30 AM - 02:30 PM
  return {
    scheduledCrisis: { triggerAtMinutes, kind: drawn.kind, triggered: false },
    nextDeck: drawn.nextDeck,
  };
}

function createInitialState(day = 1): GameState {
  const baseDeck = createInitialDeckState();
  const rolled = day === 1 ? createCuratedDay1Spawns(baseDeck) : rollDailySpawnsWithDecks(baseDeck);
  const crisisRolled = rollScheduledCrisis(day, rolled.nextDeck);
  return {
    day,
    clockMinutes: SHIFT_START_MINUTES,
    paused: false,
    shiftEnded: false,
    titleOpen: true,
    dialogueOpen: false,
    puzzleOpen: false,
    deskOpen: false,
    docModalOpen: false,
    eodOpen: false,
    utilityModalOpen: false,
    cutsceneActive: false,
    onboardingGraceActive: false,
    playerName: DEFAULT_PLAYER_NAME,
    tickets: [],
    activeTicketId: null,
    incomingAlertTicketId: null,
    scheduledSpawns: rolled.spawns,
    deckState: crisisRolled.nextDeck,
    saveDeckState: cloneDeckState(baseDeck),
    shiftPace: rolled.pace,
    dailyEvent: day === 1 ? 'none' : rollDailyEvent(),
    knowledgeBase: [],
    kbUnlockedToday: 0,
    reputation: 0,
    budget: 0,
    ownedUpgrades: [],
    totalTicketsClosed: 0,
    officeMood: 'happy',
    eodMoodBonusRep: 0,
    eodMoodBonusBudget: 0,
    arcadeHighScore: 0,
    activeCrisis: null,
    scheduledCrisis: crisisRolled.scheduledCrisis,
    crisisOpen: false,
    crisisClearedToday: false,
    lastCrisisExpiredSeq: 0,
  };
}

export class GameStore {
  private state: GameState;
  private ticketCounter = 0;
  private readonly listeners = new Set<StateListener>();

  constructor(initialState: GameState = createInitialState(1)) {
    this.state = initialState;
  }

  getState(): GameState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state, 'structural');
    return () => {
      this.listeners.delete(listener);
    };
  }

  tick(dtSeconds: number): void {
    const prevShiftEnded = this.state.shiftEnded;
    const result = tickDayCycle(this.state, dtSeconds, () => {
      this.ticketCounter += 1;
      return this.ticketCounter;
    });

    this.state = result.state;
    if (!prevShiftEnded && this.state.shiftEnded) {
      this.applyEndShiftMoodBonus();
      this.state = {
        ...this.state,
        saveDeckState: cloneDeckState(this.state.deckState),
      };
    }
    if (result.structuralChange) {
      this.emit('structural');
    } else if (result.meterChange) {
      this.emit('meter');
    }
  }

  togglePause(): void {
    this.state = {
      ...this.state,
      paused: !this.state.paused,
    };
    this.emit('structural');
  }

  setTitleOpen(open: boolean): void {
    if (this.state.titleOpen === open) return;
    this.state = { ...this.state, titleOpen: open };
    this.emit('structural');
  }

  setDialogueOpen(open: boolean): void {
    if (this.state.dialogueOpen === open) return;
    this.state = { ...this.state, dialogueOpen: open };
    this.emit('structural');
  }

  setPuzzleOpen(open: boolean): void {
    if (this.state.puzzleOpen === open) return;
    this.state = { ...this.state, puzzleOpen: open };
    this.emit('structural');
  }

  setDeskOpen(open: boolean): void {
    if (this.state.deskOpen === open) return;
    this.state = { ...this.state, deskOpen: open };
    this.emit('structural');
  }

  setDocModalOpen(open: boolean): void {
    if (this.state.docModalOpen === open) return;
    this.state = { ...this.state, docModalOpen: open };
    this.emit('structural');
  }

  setEodOpen(open: boolean): void {
    if (this.state.eodOpen === open) return;
    this.state = { ...this.state, eodOpen: open };
    this.emit('structural');
  }

  setUtilityModalOpen(open: boolean): void {
    if (this.state.utilityModalOpen === open) return;
    this.state = { ...this.state, utilityModalOpen: open };
    this.emit('structural');
  }

  setCrisisOpen(open: boolean): void {
    if (this.state.crisisOpen === open) return;
    this.state = { ...this.state, crisisOpen: open };
    this.emit('structural');
  }

  setCutsceneActive(active: boolean): void {
    if (this.state.cutsceneActive === active) return;
    this.state = { ...this.state, cutsceneActive: active };
    this.emit('structural');
  }

  setOnboardingGraceActive(active: boolean): void {
    if (this.state.onboardingGraceActive === active) return;
    this.state = { ...this.state, onboardingGraceActive: active };
    this.emit('structural');
  }

  setPlayerName(name: string): void {
    const clean = sanitizePlayerName(name);
    if (this.state.playerName === clean) return;
    this.state = { ...this.state, playerName: clean };
    this.emit('structural');
  }

  triggerCrisisDrill(kind: CrisisKind): boolean {
    if (this.state.shiftEnded || this.state.activeCrisis) return false;
    this.state = {
      ...this.state,
      activeCrisis: createActiveCrisis(kind, this.state.day),
    };
    this.emit('structural');
    return true;
  }

  completeCrisis(
    kind: CrisisKind,
    grade: RepairGrade,
  ): { budgetEarned: number; repEarned: number; kbUnlocked: boolean } {
    const CRISIS_CATEGORIES: Readonly<Record<CrisisKind, TicketCategory>> = {
      cyber_breach: 'network',
      server_outage: 'hardware',
      bsod_storm: 'software',
      ssl_cert_meltdown: 'network',
    };
    const isLongBoss = kind === 'bsod_storm' || kind === 'ssl_cert_meltdown';
    const budgetEarned = isLongBoss
      ? grade === 'S' ? 150 : grade === 'A' ? 130 : 110
      : grade === 'S' ? 120 : grade === 'A' ? 105 : 90;
    const repEarned = isLongBoss
      ? grade === 'S' ? 105 : grade === 'A' ? 90 : 75
      : grade === 'S' ? 85 : grade === 'A' ? 75 : 65;

    const alreadyUnlocked = this.state.knowledgeBase.some((e) => e.variantKey === kind);
    let kbUnlocked = false;
    let knowledgeBase = this.state.knowledgeBase;
    if (!alreadyUnlocked) {
      const key = getAnswerKeyForVariant(kind);
      kbUnlocked = true;
      knowledgeBase = [
        ...knowledgeBase,
        {
          id: `kb_${kind}`,
          variantKey: kind,
          category: CRISIS_CATEGORIES[kind],
          symptom: key.kbSymptom,
          rootCause: key.kbRootCause,
          recommendedFix: key.kbRecommendedFix,
          unlockedDay: this.state.day,
        },
      ];
    }

    const tickets = this.state.tickets.map((t) => {
      if (t.status === 'new' || t.status === 'triaged' || t.status === 'in_progress') {
        return { ...t, patience: Math.min(t.maxPatience, t.patience + 20) };
      }
      return t;
    });

    const fallbackKinds = ALL_CRISIS_KINDS.filter((k) => k !== kind);
    const nextSaveDeck = cloneDeckState(this.state.saveDeckState);
    const saveCrisisDeck = (nextSaveDeck.crisisDeck ?? []).filter(isCrisisKind);
    const filteredSaveCrisis = saveCrisisDeck.filter((k) => k !== kind);
    nextSaveDeck.crisisDeck = filteredSaveCrisis.length > 0 ? filteredSaveCrisis : fallbackKinds.slice();

    const nextDeck = cloneDeckState(this.state.deckState);
    const dayCrisisDeck = (nextDeck.crisisDeck ?? []).filter(isCrisisKind);
    const filteredDayCrisis = dayCrisisDeck.filter((k) => k !== kind);
    nextDeck.crisisDeck = filteredDayCrisis.length > 0 ? filteredDayCrisis : fallbackKinds.slice();

    this.state = {
      ...this.state,
      tickets,
      deckState: nextDeck,
      saveDeckState: nextSaveDeck,
      activeCrisis: null,
      crisisOpen: false,
      crisisClearedToday: true,
      officeMood: 'happy',
      budget: this.state.budget + budgetEarned,
      reputation: this.state.reputation + repEarned,
      knowledgeBase,
      kbUnlockedToday: kbUnlocked ? this.state.kbUnlockedToday + 1 : this.state.kbUnlockedToday,
    };
    this.emit('structural');
    return { budgetEarned, repEarned, kbUnlocked };
  }

  triageTicket(ticketId: string, patch: Partial<TicketTriage>): void {
    let changed = false;
    const tickets = this.state.tickets.map((ticket) => {
      if (ticket.id !== ticketId) return ticket;
      changed = true;
      return applyTriage(ticket, patch);
    });

    if (!changed) return;

    this.state = {
      ...this.state,
      tickets,
      incomingAlertTicketId:
        this.state.incomingAlertTicketId === ticketId ? null : this.state.incomingAlertTicketId,
    };
    this.emit('structural');
  }

  focusTicket(ticketId: string): void {
    const exists = this.state.tickets.some((ticket) => ticket.id === ticketId);
    if (!exists) return;

    const tickets = this.state.tickets.map((ticket) =>
      ticket.id === ticketId && ticket.unread ? { ...ticket, unread: false } : ticket,
    );

    this.state = {
      ...this.state,
      tickets,
      activeTicketId: ticketId,
      incomingAlertTicketId:
        this.state.incomingAlertTicketId === ticketId ? null : this.state.incomingAlertTicketId,
    };
    this.emit('structural');
  }

  dismissIncomingAlert(): void {
    if (this.state.incomingAlertTicketId === null) return;
    this.state = {
      ...this.state,
      incomingAlertTicketId: null,
    };
    this.emit('structural');
  }

  acknowledgeTicket(ticketId: string): void {
    let found = false;
    const tickets = this.state.tickets.map((ticket) => {
      if (ticket.id !== ticketId) return ticket;
      found = true;
      return markTicketInProgress(ticket);
    });

    if (!found) return;

    this.state = {
      ...this.state,
      tickets,
      activeTicketId: ticketId,
      incomingAlertTicketId:
        this.state.incomingAlertTicketId === ticketId ? null : this.state.incomingAlertTicketId,
    };
    this.emit('structural');
  }

  completeTicketFix(ticketId: string, fixSummary: TicketFixSummary): void {
    let found = false;
    const tickets = this.state.tickets.map((ticket) => {
      if (ticket.id !== ticketId) return ticket;
      found = true;
      return markTicketFixed(ticket, fixSummary);
    });

    if (!found) return;

    this.state = {
      ...this.state,
      tickets,
      activeTicketId: this.state.activeTicketId === ticketId ? null : this.state.activeTicketId,
      incomingAlertTicketId:
        this.state.incomingAlertTicketId === ticketId ? null : this.state.incomingAlertTicketId,
    };
    this.emit('structural');
  }

  submitTicketDocumentation(
    ticketId: string,
    doc: TicketDocumentation,
  ): DocEvaluation | null {
    const target = this.state.tickets.find((ticket) => ticket.id === ticketId);
    if (!target || target.status !== 'fixed_needs_docs') {
      return null;
    }

    const evaluation = evaluateTicketDocumentation(
      target,
      doc,
      this.state.knowledgeBase,
      this.state.day,
      this.state.officeMood,
      {
        ownedUpgrades: this.state.ownedUpgrades,
        reputation: this.state.reputation,
        dailyEvent: this.state.dailyEvent,
      },
    );

    const tickets = this.state.tickets.map((ticket) =>
      ticket.id === ticketId ? closeTicketWithDoc(ticket, doc, evaluation) : ticket,
    );

    const knowledgeBase = evaluation.kbEntry
      ? [...this.state.knowledgeBase, evaluation.kbEntry]
      : this.state.knowledgeBase;

    this.state = {
      ...this.state,
      tickets,
      onboardingGraceActive: false,
      saveDeckState: recordCompletedVariantInDeck(
        this.state.saveDeckState,
        target.puzzleVariant,
        target.templateId,
      ),
      knowledgeBase,
      kbUnlockedToday: evaluation.kbUnlocked
        ? this.state.kbUnlockedToday + 1
        : this.state.kbUnlockedToday,
      reputation: this.state.reputation + evaluation.repEarned,
      budget: this.state.budget + evaluation.budgetEarned,
      totalTicketsClosed: this.state.totalTicketsClosed + 1,
      activeTicketId: this.state.activeTicketId === ticketId ? null : this.state.activeTicketId,
      incomingAlertTicketId:
        this.state.incomingAlertTicketId === ticketId ? null : this.state.incomingAlertTicketId,
    };

    this.emit('structural');
    return evaluation;
  }

  penalizeFailedRepair(
    ticketId: string,
    patienceLoss = 20,
    repLoss = 5,
  ): { repLost: number; patienceNow: number } {
    let patienceNow = 0;
    let found = false;
    const tickets = this.state.tickets.map((t) => {
      if (
        t.id === ticketId &&
        (t.status === 'new' || t.status === 'triaged' || t.status === 'in_progress')
      ) {
        found = true;
        patienceNow = Math.max(0, t.patience - patienceLoss);
        return { ...t, patience: patienceNow };
      }
      return t;
    });
    const nextRep = Math.max(0, this.state.reputation - repLoss);
    const repLost = this.state.reputation - nextRep;

    const activeTickets = tickets.filter(
      (t) => t.status === 'new' || t.status === 'triaged' || t.status === 'in_progress',
    );
    const avgPatience =
      activeTickets.length > 0
        ? activeTickets.reduce((sum, t) => sum + t.patience, 0) / activeTickets.length
        : 100;
    const officeMood = avgPatience >= 65 ? 'happy' : avgPatience >= 35 ? 'okay' : 'stressed';

    this.state = {
      ...this.state,
      tickets: found ? tickets : this.state.tickets,
      reputation: nextRep,
      officeMood,
    };
    this.emit('structural');
    return { repLost, patienceNow };
  }

  boostCoworkerPatience(coworkerId: string, amount: number, repBonus = 5): boolean {
    let boosted = false;
    const tickets = this.state.tickets.map((t) => {
      if (
        t.requesterId === coworkerId &&
        (t.status === 'new' || t.status === 'triaged' || t.status === 'in_progress')
      ) {
        boosted = true;
        return { ...t, patience: Math.min(t.maxPatience, t.patience + amount) };
      }
      return t;
    });
    if (!boosted) return false;
    this.state = {
      ...this.state,
      tickets,
      reputation: this.state.reputation + repBonus,
    };
    this.emit('structural');
    return true;
  }

  boostAllActivePatience(amount: number): number {
    let boosted = 0;
    const tickets = this.state.tickets.map((t) => {
      if (
        (t.status === 'new' || t.status === 'triaged' || t.status === 'in_progress') &&
        t.patience < t.maxPatience
      ) {
        boosted += 1;
        return { ...t, patience: Math.min(t.maxPatience, t.patience + amount) };
      }
      return t;
    });
    if (boosted > 0) {
      this.state = { ...this.state, tickets };
      this.emit('structural');
    }
    return boosted;
  }

  grantSideActivityBonus(budget: number, rep: number): void {
    if (budget <= 0 && rep <= 0) return;
    this.state = {
      ...this.state,
      budget: this.state.budget + Math.max(0, Math.floor(budget)),
      reputation: this.state.reputation + Math.max(0, Math.floor(rep)),
    };
    this.emit('structural');
  }

  recordArcadeScore(score: number): boolean {
    const clean = Math.max(0, Math.floor(score));
    if (clean <= this.state.arcadeHighScore) return false;
    this.state = {
      ...this.state,
      arcadeHighScore: clean,
    };
    this.emit('structural');
    return true;
  }

  fastForwardToNextTicket(): { skippedToMinutes: number } | null {
    if (this.state.shiftEnded) return null;
    if (this.state.tickets.some((t) => t.status !== 'closed')) return null;

    const nextSpawn = this.state.scheduledSpawns
      .filter((s) => !s.spawned)
      .sort((a, b) => a.spawnAtMinutes - b.spawnAtMinutes)[0];
    if (!nextSpawn) return null;

    const target = Math.max(this.state.clockMinutes, nextSpawn.spawnAtMinutes - 1);
    this.state = {
      ...this.state,
      clockMinutes: target,
    };
    this.emit('structural');
    return { skippedToMinutes: target };
  }

  purchaseUpgrade(id: UpgradeId): boolean {
    if (this.state.ownedUpgrades.includes(id)) return false;
    const def = getUpgradeById(id);
    if (this.state.budget < def.cost) return false;

    this.state = {
      ...this.state,
      budget: this.state.budget - def.cost,
      ownedUpgrades: [...this.state.ownedUpgrades, id],
    };
    this.emit('structural');
    return true;
  }

  triggerEndShift(): void {
    if (this.state.eodOpen) return;
    this.state = {
      ...this.state,
      shiftEnded: true,
      eodOpen: true,
    };
    this.applyEndShiftMoodBonus();
    this.state = {
      ...this.state,
      saveDeckState: cloneDeckState(this.state.deckState),
    };
    this.emit('structural');
  }

  private applyEndShiftMoodBonus(): void {
    if (this.state.eodMoodBonusRep > 0) return;
    const closedToday = this.state.tickets.filter((t) => t.status === 'closed').length;
    if (this.state.officeMood === 'happy' && closedToday > 0) {
      const mult = this.state.dailyEvent === 'board_demo' ? 2 : 1;
      const bonusRep = 15 * mult;
      const bonusBudget = 20 * mult;
      this.state = {
        ...this.state,
        reputation: this.state.reputation + bonusRep,
        budget: this.state.budget + bonusBudget,
        eodMoodBonusRep: bonusRep,
        eodMoodBonusBudget: bonusBudget,
      };
    }
  }

  startNextDay(): void {
    this.ticketCounter = 0;
    const baseDeck = cloneDeckState(this.state.deckState);
    const rolled = rollDailySpawnsWithDecks(baseDeck);
    const nextDay = this.state.day + 1;
    const crisisRolled = rollScheduledCrisis(nextDay, rolled.nextDeck);
    this.state = {
      ...this.state,
      day: nextDay,
      clockMinutes: SHIFT_START_MINUTES,
      paused: false,
      shiftEnded: false,
      dialogueOpen: false,
      puzzleOpen: false,
      deskOpen: false,
      docModalOpen: false,
      eodOpen: false,
      utilityModalOpen: false,
      cutsceneActive: false,
      onboardingGraceActive: false,
      tickets: [],
      activeTicketId: null,
      incomingAlertTicketId: null,
      scheduledSpawns: rolled.spawns,
      deckState: crisisRolled.nextDeck,
      saveDeckState: cloneDeckState(baseDeck),
      shiftPace: rolled.pace,
      dailyEvent: rollDailyEvent(),
      kbUnlockedToday: 0,
      officeMood: 'happy',
      eodMoodBonusRep: 0,
      eodMoodBonusBudget: 0,
      activeCrisis: null,
      scheduledCrisis: crisisRolled.scheduledCrisis,
      crisisOpen: false,
      crisisClearedToday: false,
      // Explicitly preserve knowledgeBase, reputation, budget, and rotation decks across days
    };
    this.emit('structural');
  }

  loadFromSnapshot(snapshot: SaveSnapshot): void {
    this.ticketCounter = 0;
    const baseDeck = snapshot.deckState ? cloneDeckState(snapshot.deckState) : createInitialDeckState();
    const rolled = rollDailySpawnsWithDecks(baseDeck);
    const crisisRolled = rollScheduledCrisis(snapshot.day, rolled.nextDeck);
    this.state = {
      day: snapshot.day,
      clockMinutes: SHIFT_START_MINUTES,
      paused: false,
      shiftEnded: false,
      titleOpen: false,
      dialogueOpen: false,
      puzzleOpen: false,
      deskOpen: false,
      docModalOpen: false,
      eodOpen: false,
      utilityModalOpen: false,
      cutsceneActive: false,
      onboardingGraceActive: false,
      tickets: [],
      activeTicketId: null,
      incomingAlertTicketId: null,
      scheduledSpawns: rolled.spawns,
      deckState: crisisRolled.nextDeck,
      saveDeckState: cloneDeckState(baseDeck),
      shiftPace: rolled.pace,
      dailyEvent: rollDailyEvent(),
      knowledgeBase: snapshot.knowledgeBase.slice(),
      playerName: sanitizePlayerName(snapshot.playerName),
      kbUnlockedToday: 0,
      reputation: snapshot.reputation,
      budget: snapshot.budget,
      ownedUpgrades: snapshot.ownedUpgrades ? snapshot.ownedUpgrades.slice() : [],
      totalTicketsClosed: snapshot.totalTicketsClosed,
      officeMood: 'happy',
      eodMoodBonusRep: 0,
      eodMoodBonusBudget: 0,
      arcadeHighScore: snapshot.arcadeHighScore ?? 0,
      activeCrisis: null,
      scheduledCrisis: crisisRolled.scheduledCrisis,
      crisisOpen: false,
      crisisClearedToday: false,
      lastCrisisExpiredSeq: 0,
    };
    this.emit('structural');
  }

  startNewGame(): void {
    this.ticketCounter = 0;
    this.state = {
      ...createInitialState(1),
      titleOpen: false,
    };
    this.emit('structural');
  }

  restartDay(): void {
    this.ticketCounter = 0;
    this.state = {
      ...createInitialState(1),
      titleOpen: false,
    };
    this.emit('structural');
  }

  private emit(kind: StateChangeKind): void {
    for (const listener of this.listeners) {
      listener(this.state, kind);
    }
  }
}
