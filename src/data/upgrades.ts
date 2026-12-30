export type UpgradeId =
  | 'espresso_machine'
  | 'comfy_sneakers'
  | 'cozy_office_cat'
  | 'precision_toolkit'
  | 'smart_monitor';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  cost: number;
  icon: string;
  summary: string;
}

export const UPGRADE_CATALOG: readonly UpgradeDef[] = [
  {
    id: 'espresso_machine',
    name: 'Espresso Bar',
    cost: 100,
    icon: '☕',
    summary: '45s coffee boost, 7s brew cooldown & chrome espresso counter.',
  },
  {
    id: 'comfy_sneakers',
    name: 'Comfy IT Sneakers',
    cost: 90,
    icon: '👟',
    summary: 'Permanent +15% base walk speed around the office.',
  },
  {
    id: 'cozy_office_cat',
    name: 'Office Cat & Plants',
    cost: 140,
    icon: '🐱',
    summary: 'Napping tabby by your IT Desk — pet for morale boosts & 12% slower patience drain.',
  },
  {
    id: 'precision_toolkit',
    name: 'Precision Toolkit',
    cost: 160,
    icon: '🔧',
    summary: '+12% wider green sweet-spot zones on timing bars.',
  },
  {
    id: 'smart_monitor',
    name: 'Smart Triage Monitor',
    cost: 130,
    icon: '🖥',
    summary: 'Category scanner hint on new tickets + $5 bonus pay per ticket.',
  },
];

export const VALID_UPGRADE_IDS: ReadonlySet<string> = new Set(UPGRADE_CATALOG.map((u) => u.id));

export function getUpgradeById(id: UpgradeId): UpgradeDef {
  return UPGRADE_CATALOG.find((u) => u.id === id) ?? UPGRADE_CATALOG[0]!;
}

export interface CareerRank {
  title: string;
  minRep: number;
  nextRep: number | null;
  budgetBonus: number;
}

const CAREER_RANKS: readonly CareerRank[] = [
  { title: 'IT Intern', minRep: 0, nextRep: 120, budgetBonus: 0 },
  { title: 'Junior Support', minRep: 120, nextRep: 300, budgetBonus: 5 },
  { title: 'SysAdmin', minRep: 300, nextRep: 550, budgetBonus: 10 },
  { title: 'Senior IT Lead', minRep: 550, nextRep: 900, budgetBonus: 18 },
  { title: 'IT Director', minRep: 900, nextRep: null, budgetBonus: 25 },
];

export function getCareerRank(reputation: number): CareerRank {
  let current = CAREER_RANKS[0]!;
  for (const rank of CAREER_RANKS) {
    if (reputation >= rank.minRep) {
      current = rank;
    }
  }
  return current;
}
