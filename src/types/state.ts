import type { DailyEventId } from '../data/dailyEvents';
import type { UpgradeId } from '../data/upgrades';
import type { KnowledgeBaseEntry, RepairGrade, ScheduledTicketSpawn, Ticket } from './ticket';

export type OfficeMood = 'happy' | 'okay' | 'stressed';

export const COMPANY_NAME = 'Maplebyte Co.';
export const DEFAULT_PLAYER_NAME = 'Alex';

export type CrisisKind = 'cyber_breach' | 'server_outage' | 'bsod_storm' | 'ssl_cert_meltdown';

export const ALL_CRISIS_KINDS: readonly CrisisKind[] = [
  'cyber_breach',
  'server_outage',
  'bsod_storm',
  'ssl_cert_meltdown',
];

export function isCrisisKind(value: unknown): value is CrisisKind {
  return (
    value === 'cyber_breach' ||
    value === 'server_outage' ||
    value === 'bsod_storm' ||
    value === 'ssl_cert_meltdown'
  );
}

export interface ActiveCrisis {
  id: string;
  kind: CrisisKind;
  title: string;
  subtitle: string;
  remainingSeconds: number;
  maxSeconds: number;
}

export interface ScheduledCrisis {
  triggerAtMinutes: number;
  kind: CrisisKind;
  triggered: boolean;
}

export type ShiftPace = 'quiet' | 'steady' | 'busy';

export interface DeckState {
  variantDeck?: string[];
  templateDecks?: Record<string, string[]>;
  recentVariants?: string[];
  crisisDeck?: CrisisKind[];
  // Legacy fields kept for save compatibility & yesterday tracking:
  specialDeck: string[];
  coreDeck: string[];
  lastDayVariants: string[];
}

export interface DailyReport {
  dayCompleted: number;
  ticketsClosed: number;
  totalDailyTickets: number;
  triageAccuracyPct: number;
  docQualityPct: number;
  avgRepairGrade: RepairGrade | null;
  officeMood: OfficeMood;
  repEarnedToday: number;
  budgetEarnedToday: number;
  eodMoodBonusRep: number;
  eodMoodBonusBudget: number;
  kbUnlockedToday: number;
  totalReputation: number;
  totalBudget: number;
  totalKbEntries: number;
}

export interface GameState {
  day: number;
  clockMinutes: number;
  paused: boolean;
  shiftEnded: boolean;
  titleOpen: boolean;
  dialogueOpen: boolean;
  puzzleOpen: boolean;
  deskOpen: boolean;
  docModalOpen: boolean;
  eodOpen: boolean;
  utilityModalOpen: boolean;
  cutsceneActive: boolean;
  onboardingGraceActive: boolean;
  playerName: string;
  tickets: Ticket[];
  activeTicketId: string | null;
  incomingAlertTicketId: string | null;
  scheduledSpawns: ScheduledTicketSpawn[];
  deckState: DeckState;
  saveDeckState: DeckState;
  shiftPace: ShiftPace;
  dailyEvent: DailyEventId;
  knowledgeBase: KnowledgeBaseEntry[];
  kbUnlockedToday: number;
  reputation: number;
  budget: number;
  ownedUpgrades: UpgradeId[];
  totalTicketsClosed: number;
  officeMood: OfficeMood;
  eodMoodBonusRep: number;
  eodMoodBonusBudget: number;
  arcadeHighScore: number;
  activeCrisis: ActiveCrisis | null;
  scheduledCrisis: ScheduledCrisis | null;
  crisisOpen: boolean;
  crisisClearedToday: boolean;
  lastCrisisExpiredSeq: number;
}
