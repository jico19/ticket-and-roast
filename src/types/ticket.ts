import type { StationId } from './world';

export type TicketCategory = 'hardware' | 'software' | 'network' | 'printer';

export type TicketPriority = 'low' | 'medium' | 'urgent';

export type TicketStatus =
  | 'new'
  | 'triaged'
  | 'in_progress'
  | 'fixed_needs_docs'
  | 'closed';

export interface TicketTriage {
  category?: TicketCategory;
  priority?: TicketPriority;
}

export type RepairGrade = 'S' | 'A' | 'B';

export interface TicketFixSummary {
  rootCause: string;
  actionTaken: string;
  verification: string;
  repairGrade?: RepairGrade;
  mistakes?: number;
}

export interface TicketDocumentation {
  rootCauseId: string;
  actionTakenId: string;
  verificationId: string;
}

export interface DocOption {
  id: string;
  label: string;
  category: TicketCategory;
}

export interface DocFormOptions {
  rootCauses: readonly DocOption[];
  actions: readonly DocOption[];
  verifications: readonly DocOption[];
}

export interface KnowledgeBaseEntry {
  id: string;
  variantKey: string;
  category: TicketCategory;
  symptom: string;
  rootCause: string;
  recommendedFix: string;
  unlockedDay: number;
}

export interface DocEvaluation {
  rootCauseCorrect: boolean;
  actionCorrect: boolean;
  verificationCorrect: boolean;
  correctCount: number;
  accuracyPct: number;
  perfect: boolean;
  expectedRootCauseLabel: string;
  expectedActionLabel: string;
  expectedVerificationLabel: string;
  repEarned: number;
  budgetEarned: number;
  repairGrade?: RepairGrade;
  repairBonusRep: number;
  repairBonusBudget: number;
  moodBonusRep: number;
  moodBonusBudget: number;
  triageBonusRep: number;
  triageBonusBudget: number;
  kbUnlocked: boolean;
  kbEntry?: KnowledgeBaseEntry;
}

export interface TicketTemplate {
  id: string;
  title: string;
  trueCategory: TicketCategory;
  truePriority: TicketPriority;
  stationId: StationId;
  requesterId: string | null;
  requesterName: string;
  complaint: string;
  dialogueLines: readonly string[];
  repairStubNote: string;
  puzzleVariant: string;
  isSpecial?: boolean;
}

export interface Ticket {
  id: string;
  templateId: string;
  title: string;
  trueCategory: TicketCategory;
  truePriority: TicketPriority;
  requesterId: string | null;
  requesterName: string;
  stationId: StationId;
  complaint: string;
  dialogueLines: readonly string[];
  repairStubNote: string;
  puzzleVariant: string;
  status: TicketStatus;
  triage: TicketTriage;
  patience: number;
  maxPatience: number;
  createdAtMinutes: number;
  unread: boolean;
  fixSummary?: TicketFixSummary;
  repairGrade?: RepairGrade;
  documentation?: TicketDocumentation;
  docAccuracy?: number;
  triageAccuracy?: number;
  repEarned?: number;
  budgetEarned?: number;
}

export interface ScheduledTicketSpawn {
  spawnAtMinutes: number;
  template: TicketTemplate;
  spawned: boolean;
}
