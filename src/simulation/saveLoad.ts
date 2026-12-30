import { VALID_UPGRADE_IDS, type UpgradeId } from '../data/upgrades';
import {
  DEFAULT_PLAYER_NAME,
  isCrisisKind,
  type CrisisKind,
  type DeckState,
  type GameState,
} from '../types/state';
import type { KnowledgeBaseEntry } from '../types/ticket';
import { cloneDeckState } from './ticketManager';

export const SAVE_STORAGE_KEY = 'pixelated_it_save_v1';

export interface SaveSnapshot {
  version: 1;
  day: number;
  reputation: number;
  budget: number;
  knowledgeBase: KnowledgeBaseEntry[];
  totalTicketsClosed: number;
  playerName?: string;
  deckState?: DeckState;
  ownedUpgrades?: UpgradeId[];
  arcadeHighScore?: number;
  updatedAt: string;
}

export function sanitizePlayerName(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_PLAYER_NAME;
  const cleaned = value.trim().replace(/\s+/g, ' ').slice(0, 18);
  return cleaned.length > 0 ? cleaned : DEFAULT_PLAYER_NAME;
}

function parseOwnedUpgrades(value: unknown): UpgradeId[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: UpgradeId[] = [];
  for (const item of value) {
    if (typeof item === 'string' && VALID_UPGRADE_IDS.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as UpgradeId);
    }
  }
  return out;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function parseTemplateDecks(value: unknown): Record<string, string[]> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(val)) {
      out[key] = toStringArray(val);
    }
  }
  return out;
}

function parseCrisisDeck(value: unknown): CrisisKind[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(isCrisisKind);
}

function parseDeckState(value: unknown): DeckState | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const obj = value as Record<string, unknown>;
  if (
    !Array.isArray(obj.variantDeck) &&
    !Array.isArray(obj.specialDeck) &&
    !Array.isArray(obj.coreDeck) &&
    !Array.isArray(obj.lastDayVariants)
  ) {
    return undefined;
  }
  const templateDecks = parseTemplateDecks(obj.templateDecks);
  const crisisDeck = parseCrisisDeck(obj.crisisDeck);
  return {
    ...(Array.isArray(obj.variantDeck) ? { variantDeck: toStringArray(obj.variantDeck) } : {}),
    ...(templateDecks !== undefined ? { templateDecks } : {}),
    ...(Array.isArray(obj.recentVariants) ? { recentVariants: toStringArray(obj.recentVariants) } : {}),
    ...(crisisDeck !== undefined ? { crisisDeck } : {}),
    specialDeck: toStringArray(obj.specialDeck),
    coreDeck: toStringArray(obj.coreDeck),
    lastDayVariants: toStringArray(obj.lastDayVariants),
  };
}

function isValidKbEntry(item: unknown): item is KnowledgeBaseEntry {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.variantKey === 'string' &&
    (obj.category === 'hardware' ||
      obj.category === 'software' ||
      obj.category === 'network' ||
      obj.category === 'printer') &&
    typeof obj.symptom === 'string' &&
    typeof obj.rootCause === 'string' &&
    typeof obj.recommendedFix === 'string' &&
    typeof obj.unlockedDay === 'number'
  );
}

export function loadSaveSnapshot(): SaveSnapshot | null {
  try {
    const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const obj = parsed as Record<string, unknown>;
    if (obj.version !== 1) return null;
    if (typeof obj.day !== 'number' || !Number.isFinite(obj.day) || obj.day < 1) return null;
    if (typeof obj.reputation !== 'number' || !Number.isFinite(obj.reputation)) return null;
    if (typeof obj.budget !== 'number' || !Number.isFinite(obj.budget)) return null;
    if (!Array.isArray(obj.knowledgeBase)) return null;

    const kb = obj.knowledgeBase.filter(isValidKbEntry);
    const closed =
      typeof obj.totalTicketsClosed === 'number' && Number.isFinite(obj.totalTicketsClosed)
        ? obj.totalTicketsClosed
        : 0;
    const deckState = parseDeckState(obj.deckState);
    const ownedUpgrades = parseOwnedUpgrades(obj.ownedUpgrades);
    const arcadeHighScore =
      typeof obj.arcadeHighScore === 'number' && Number.isFinite(obj.arcadeHighScore)
        ? Math.max(0, Math.floor(obj.arcadeHighScore))
        : 0;
    const playerName =
      typeof obj.playerName === 'string' && obj.playerName.trim()
        ? sanitizePlayerName(obj.playerName)
        : undefined;

    return {
      version: 1,
      day: Math.floor(obj.day),
      reputation: Math.max(0, Math.floor(obj.reputation)),
      budget: Math.max(0, Math.floor(obj.budget)),
      knowledgeBase: kb,
      totalTicketsClosed: Math.max(0, Math.floor(closed)),
      ...(playerName ? { playerName } : {}),
      ...(deckState ? { deckState } : {}),
      ...(ownedUpgrades.length > 0 ? { ownedUpgrades } : {}),
      ...(arcadeHighScore > 0 ? { arcadeHighScore } : {}),
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeSaveSnapshot(snapshot: SaveSnapshot): void {
  try {
    window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or private-mode restrictions gracefully
  }
}

export function clearSaveSnapshot(): void {
  try {
    window.localStorage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions gracefully
  }
}

export function createSnapshotFromState(state: GameState): SaveSnapshot {
  return {
    version: 1,
    day: state.day,
    reputation: state.reputation,
    budget: state.budget,
    knowledgeBase: state.knowledgeBase.slice(),
    totalTicketsClosed: state.totalTicketsClosed,
    playerName: state.playerName,
    deckState: cloneDeckState(state.saveDeckState),
    ownedUpgrades: state.ownedUpgrades.slice(),
    arcadeHighScore: state.arcadeHighScore,
    updatedAt: new Date().toISOString(),
  };
}

export const SETTINGS_STORAGE_KEY = 'pixelated_it_settings_v1';

export type DialogueSpeed = 'cozy' | 'fast' | 'instant';

export type OnboardingTipId = 'first_kb' | 'first_downtime' | 'first_shop' | 'first_crisis';

export const VALID_TIP_IDS: ReadonlySet<string> = new Set<OnboardingTipId>([
  'first_kb',
  'first_downtime',
  'first_shop',
  'first_crisis',
]);

export interface PlayerSettings {
  version: 1;
  musicEnabled: boolean;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
  dialogueSpeed: DialogueSpeed;
  tutorialCompleted: boolean;
  seenTips: OnboardingTipId[];
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  version: 1,
  musicEnabled: true,
  musicVolume: 0.25,
  sfxVolume: 0.5,
  muted: false,
  dialogueSpeed: 'cozy',
  tutorialCompleted: false,
  seenTips: [],
};

function parseSeenTips(value: unknown): OnboardingTipId[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: OnboardingTipId[] = [];
  for (const item of value) {
    if (typeof item === 'string' && VALID_TIP_IDS.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as OnboardingTipId);
    }
  }
  return out;
}

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

export function loadPlayerSettings(): PlayerSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, seenTips: [] };

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS, seenTips: [] };

    const obj = parsed as Record<string, unknown>;
    const speedRaw = obj.dialogueSpeed;
    const dialogueSpeed: DialogueSpeed =
      speedRaw === 'fast' || speedRaw === 'instant' || speedRaw === 'cozy'
        ? speedRaw
        : DEFAULT_SETTINGS.dialogueSpeed;

    return {
      version: 1,
      musicEnabled:
        typeof obj.musicEnabled === 'boolean'
          ? obj.musicEnabled
          : DEFAULT_SETTINGS.musicEnabled,
      musicVolume: clampUnit(obj.musicVolume, DEFAULT_SETTINGS.musicVolume),
      sfxVolume: clampUnit(obj.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
      muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_SETTINGS.muted,
      dialogueSpeed,
      tutorialCompleted:
        typeof obj.tutorialCompleted === 'boolean'
          ? obj.tutorialCompleted
          : DEFAULT_SETTINGS.tutorialCompleted,
      seenTips: parseSeenTips(obj.seenTips),
    };
  } catch {
    return { ...DEFAULT_SETTINGS, seenTips: [] };
  }
}

export function writePlayerSettings(settings: PlayerSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode restrictions gracefully
  }
}
