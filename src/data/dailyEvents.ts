export type DailyEventId =
  | 'none'
  | 'donut_friday'
  | 'wifi_heatwave'
  | 'board_demo'
  | 'free_espresso';

export interface DailyEventDef {
  id: DailyEventId;
  title: string;
  shortLabel: string;
  description: string;
}

export const DAILY_EVENTS: Readonly<Record<DailyEventId, DailyEventDef>> = {
  none: {
    id: 'none',
    title: 'Normal Office Day',
    shortLabel: '',
    description: 'Clear skies and regular office operations.',
  },
  donut_friday: {
    id: 'donut_friday',
    title: '🍩 Donut Day',
    shortLabel: '🍩 Donut Day',
    description: 'Breakroom donuts! Coworker patience drains 25% slower all shift.',
  },
  wifi_heatwave: {
    id: 'wifi_heatwave',
    title: '⚡ Server Heatwave',
    shortLabel: '⚡ Heatwave 1.4×',
    description: 'Warm server room — earn 1.4× Rep & IT Budget on every closed ticket!',
  },
  board_demo: {
    id: 'board_demo',
    title: '📊 Board Demo Day',
    shortLabel: '📊 Demo Day',
    description: 'Big presentation today! Double Happy Office EOD Bonus (+30 Rep / +$40).',
  },
  free_espresso: {
    id: 'free_espresso',
    title: '☕ Free Roast Day',
    shortLabel: '☕ Free Roast',
    description: 'Roaster promo! Coffee brews 50% faster and lasts +10s longer.',
  },
};

const SPECIAL_EVENT_IDS: readonly DailyEventId[] = [
  'donut_friday',
  'wifi_heatwave',
  'board_demo',
  'free_espresso',
];

export function rollDailyEvent(rng: () => number = Math.random): DailyEventId {
  if (rng() < 0.45) return 'none';
  const idx = Math.floor(rng() * SPECIAL_EVENT_IDS.length);
  return SPECIAL_EVENT_IDS[idx] ?? 'none';
}
