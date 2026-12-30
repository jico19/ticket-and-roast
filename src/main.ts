import './ui/styles.css';
import { SoundEngine } from './audio/sfx';
import { COWORKERS } from './data/coworkers';
import { DAILY_EVENTS } from './data/dailyEvents';
import { CHORE_SPOTS, createOfficeMap, OFFICE_CAT_POS, PANIC_WAYPOINTS } from './data/officeMap';
import { InputController } from './engine/input';
import { OfficeRenderer, type StationMarker } from './engine/renderer';
import { createProceduralAtlas } from './engine/sprites';
import {
  createCoworkerRuntimes,
  createPlayer,
  findNearestChore,
  findNearestInteractable,
  rectsOverlap,
  tickPlayerCoffee,
  updateCoworkerRuntimes,
  updatePlayer,
} from './engine/world';
import { PuzzleHost } from './puzzles/puzzleHost';
import { GameStore } from './simulation/gameStore';
import {
  clearSaveSnapshot,
  createSnapshotFromState,
  loadPlayerSettings,
  loadSaveSnapshot,
  writePlayerSettings,
  writeSaveSnapshot,
  type OnboardingTipId,
  type PlayerSettings,
} from './simulation/saveLoad';
import {
  computeDailyReport,
  findFixedTicketForRequester,
  findNextUndocumentedTicket,
  findRepairableTicketForRequester,
  findRepairableTicketForStation,
  isTicketNeedsRepair,
} from './simulation/ticketManager';
import type { CrisisKind } from './types/state';
import { ArcadeModal } from './ui/arcadeModal';

const CRISIS_SOLVED_LABELS: Readonly<Record<CrisisKind, string>> = {
  cyber_breach: 'Cyber Breach contained',
  server_outage: 'Core Server restored',
  bsod_storm: 'BSOD Fleet Storm resolved',
  ssl_cert_meltdown: 'SSL/TLS Certificates restored',
};
import { CrisisModal } from './ui/crisisModal';
import { DialogueBox, type DialogueChoice } from './ui/dialogueBox';
import { DocModal } from './ui/docModal';
import { EodModal } from './ui/eodModal';
import { HelpdeskPanel } from './ui/helpdeskPanel';
import { HelpModal } from './ui/helpModal';
import { HudController } from './ui/hud';
import { IntroCutscene } from './ui/introCutscene';
import { ItDeskModal } from './ui/itDeskModal';
import { LandingPage } from './ui/landingPage';
import { SettingsModal } from './ui/settingsModal';
import { TitleOverlay } from './ui/titleOverlay';
import { TutorialOverlay } from './ui/tutorialOverlay';
import type { Ticket } from './types/ticket';
import type { CoworkerProfile, OfficeChore, StationId, Vec2 } from './types/world';

const TOAST_DURATION_MS = 4200;
const BUBBLE_COOLDOWN_MS = 14000;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
const THANK_YOU_BARKS = ['Thanks, IT!', 'Lifesaver!', 'You rock!', 'All working now!'] as const;
const HAPPY_THANK_YOU_BARKS = [
  'Best IT ever!',
  'Smooth day, thanks!',
  'You saved the vibe!',
  'Cozy fix! Thank you!',
] as const;
const STRESSED_BARKS = [
  'Any update, IT?!',
  'My meeting is starting!!',
  'SOS! Still broken!',
  'Hurry please!',
] as const;
const COFFEE_BARKS = [
  '☕ Ahh! Fresh roast!',
  '☕ IT focus ON!',
  '☕ I can hear the Wi-Fi!',
  '☕ Maximum caffeine!',
] as const;
const CAT_PET_BARKS = [
  'Purrr~ ♥',
  'Mrrrow! ♪',
  '*happy kneading*',
  'Mew~ ♥',
  '*slow blink* ♥',
] as const;

const SNACK_BARKS = [
  '🍩 So flaky & warm!',
  '🍩 Sugar boost ON!',
  '🍩 Best break room ever!',
  '🍩 Just one more bite...',
] as const;
const CRISIS_PANIC_BARKS = [
  'MY FILES!!',
  'EVERYTHING IS RED!!',
  'SERVER DOWN?!',
  'HACKERS?!',
  'I DIDN’T SAVE!!',
  'IT HELP!!',
] as const;
const CRISIS_CHEER_BARKS = [
  'HERO OF IT!!',
  'YOU SAVED US!!',
  'Give IT a raise!!',
  'Everything is green!!',
] as const;

const NPC_COFFEE_BARKS = [
  '☕ Fresh roast!',
  '☕ Caffeine reload!',
  '☕ Smells so good!',
  '☕ Much needed!',
] as const;
const NPC_DONUT_BARKS = [
  '🍩 Ooh, glazed!',
  '🍩 Donut break!',
  '🍩 Just one bite...',
  '🍩 Sugar boost!',
] as const;
const NPC_CAT_BARKS = [
  'Who’s a good kitty? ♥',
  'Pspsps~ ♥',
  'So fluffy! ♥',
  'Best coworker ♥',
] as const;
const NPC_ARCADE_BARKS = [
  '🕹️ Quick round!',
  '🕹️ Going for high score!',
  '🕹️ Packet Snake!',
  '🕹️ Almost beat it!',
] as const;

const ANNOYED_REPAIR_BARKS = [
  'Whoa, easy on my PC!!',
  'Did it just spark?! 💢',
  'Hey! Be careful with that!',
  'Ugh, my files!!',
  'Please don’t break it!',
] as const;

const STATION_LABELS: Readonly<Record<StationId, string>> = {
  it_desk: 'IT Desk',
  desk_mara: "Mara's Desk",
  desk_ken: "Ken's Desk",
  desk_priya: "Priya's Desk",
  desk_devon: "Devon's Desk",
  desk_toby: "Toby's Desk",
  desk_lin: "Lin's Desk",
  desk_sam: "Sam's Desk",
  desk_reyes: "Ms. Reyes's Desk",
  printer_corner: 'Printer Corner',
  network_rack: 'Network Rack',
  server_mainframe: 'Core Server Mainframe',
  coffee_maker: 'Coffee Maker',
  snack_bar: 'Snack Bar',
  arcade_cabinet: 'Break Room Arcade',
  office_cat: 'Office Cat',
};

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Required app shell element (#${id}) is missing.`);
  }
  return element as T;
}

function buildStationMarkers(
  tickets: readonly Ticket[],
  activeTicketId: string | null,
): StationMarker[] {
  const byStation = new Map<StationId, Ticket[]>();

  for (const ticket of tickets) {
    if (!isTicketNeedsRepair(ticket)) continue;
    const list = byStation.get(ticket.stationId);
    if (list) {
      list.push(ticket);
    } else {
      byStation.set(ticket.stationId, [ticket]);
    }
  }

  const markers: StationMarker[] = [];
  for (const [stationId, list] of byStation.entries()) {
    const isFocused = activeTicketId !== null && list.some((t) => t.id === activeTicketId);
    const isUrgent = list.some((t) => t.triage.priority === 'urgent');
    const hasNew = list.some((t) => t.status === 'new');
    const status = hasNew ? 'new' : list[0]?.status ?? 'triaged';

    markers.push({
      stationId,
      status,
      isUrgent,
      isFocused,
    });
  }

  return markers;
}

function formatDayBanner(day: number): string {
  const weekday = WEEKDAYS[(Math.max(1, day) - 1) % WEEKDAYS.length] ?? 'Monday';
  return `Day ${day} — ${weekday}`;
}

function bootstrap(): void {
  const appEl = getRequiredElement<HTMLElement>('app');
  const canvas = getRequiredElement<HTMLCanvasElement>('office-canvas');
  const stage = getRequiredElement<HTMLElement>('office-stage');
  const promptEl = getRequiredElement<HTMLElement>('interaction-prompt');
  const toastEl = getRequiredElement<HTMLElement>('station-toast');
  const cutsceneRoot = getRequiredElement<HTMLElement>('cutscene-overlay');
  const dialogueRoot = getRequiredElement<HTMLElement>('dialogue-overlay');
  const modalRoot = getRequiredElement<HTMLElement>('modal-root');
  const titleRoot = getRequiredElement<HTMLElement>('title-overlay');
  const landingRoot = getRequiredElement<HTMLElement>('landing-page');
  const utilityRoot = getRequiredElement<HTMLElement>('utility-modal-root');
  const tutorialRoot = getRequiredElement<HTMLElement>('tutorial-overlay');
  const dayBannerEl = getRequiredElement<HTMLElement>('day-transition');
  const bubbleLayerEl = getRequiredElement<HTMLElement>('speech-bubble-layer');
  const helpdeskPanelEl = getRequiredElement<HTMLElement>('helpdesk-panel');

  const atlas = createProceduralAtlas();
  const officeMap = createOfficeMap();
  const baseWidth = officeMap.cols * officeMap.tileSize;
  const baseHeight = officeMap.rows * officeMap.tileSize;

  const coworkerByStation = new Map<StationId, CoworkerProfile>(
    COWORKERS.map((coworker) => [coworker.stationId, coworker]),
  );
  const coworkerById = new Map<string, CoworkerProfile>(
    COWORKERS.map((coworker) => [coworker.id, coworker]),
  );

  const player = createPlayer(officeMap.spawnPoint);
  let coworkerRuntimes = createCoworkerRuntimes(COWORKERS);
  const input = new InputController();
  const renderer = new OfficeRenderer(canvas, atlas, officeMap);
  const store = new GameStore();
  const audio = new SoundEngine();

  let settings: PlayerSettings = loadPlayerSettings();
  let talkedToCoworker = false;

  // Apply persisted settings immediately to audio engine
  audio.setMuted(settings.muted);
  audio.setMusicEnabled(settings.musicEnabled);
  audio.setMusicVolume(settings.musicVolume);
  audio.setSfxVolume(settings.sfxVolume);

  // Unlock Web Audio cleanly on first user gesture
  const unlockOnce = (): void => {
    audio.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true });
  window.addEventListener('keydown', unlockOnce, { once: true });

  // Soft click SFX for Helpdesk buttons and modal clicks
  helpdeskPanelEl.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('button')) {
      audio.unlock();
      audio.playChipClick();
    }
  });
  modalRoot.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('button')) {
      audio.unlock();
      audio.playPuzzleStep();
    }
  });

  let toastTimeoutId: number | null = null;
  const showToast = (message: string): void => {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');

    if (toastTimeoutId !== null) {
      window.clearTimeout(toastTimeoutId);
    }

    toastTimeoutId = window.setTimeout(() => {
      toastEl.classList.add('hidden');
      toastTimeoutId = null;
    }, TOAST_DURATION_MS);
  };

  let dayBannerTimeoutId: number | null = null;
  const showDayTransition = (day: number): void => {
    const ev = DAILY_EVENTS[store.getState().dailyEvent];
    dayBannerEl.textContent =
      ev.id !== 'none' ? `${formatDayBanner(day)} · ${ev.title}` : formatDayBanner(day);
    dayBannerEl.classList.remove('hidden');
    void dayBannerEl.offsetWidth;
    dayBannerEl.classList.add('is-visible');

    if (dayBannerTimeoutId !== null) {
      window.clearTimeout(dayBannerTimeoutId);
    }
    dayBannerTimeoutId = window.setTimeout(() => {
      dayBannerEl.classList.remove('is-visible');
      dayBannerTimeoutId = window.setTimeout(() => {
        dayBannerEl.classList.add('hidden');
        dayBannerTimeoutId = null;
      }, 360);
    }, 1250);
  };

  const bubbleCooldownById = new Map<string, number>();
  const activeBubbleTimers = new Map<string, number>();
  let lastGlobalStressedBarkAt = 0;

  const clearSpeechBubbles = (): void => {
    for (const timer of activeBubbleTimers.values()) {
      window.clearTimeout(timer);
    }
    activeBubbleTimers.clear();
    bubbleLayerEl.innerHTML = '';
  };

  const showSpeechBubble = (coworkerId: string, text: string, durationMs = 2600): void => {
    const coworker = coworkerById.get(coworkerId);
    if (!coworker) return;
    const rt = coworkerRuntimes.find((r) => r.id === coworkerId);
    const bx = rt ? rt.x : coworker.x;
    const by = rt ? rt.y : coworker.y;

    const existing = bubbleLayerEl.querySelector(`[data-bubble-for="${coworkerId}"]`);
    existing?.remove();

    const prevTimer = activeBubbleTimers.get(coworkerId);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }

    const bubble = document.createElement('div');
    bubble.className = 'speech-bubble';
    bubble.dataset.bubbleFor = coworkerId;
    bubble.textContent = text;
    bubble.style.left = `${((bx + 8) / baseWidth) * 100}%`;
    bubble.style.top = `${(Math.max(18, by - 2) / baseHeight) * 100}%`;
    bubbleLayerEl.appendChild(bubble);

    const timer = window.setTimeout(() => {
      bubble.remove();
      activeBubbleTimers.delete(coworkerId);
    }, durationMs);
    activeBubbleTimers.set(coworkerId, timer);
  };

  const showPlayerBubble = (text: string, durationMs = 2400): void => {
    const key = '__player__';
    const existing = bubbleLayerEl.querySelector(`[data-bubble-for="${key}"]`);
    existing?.remove();

    const prevTimer = activeBubbleTimers.get(key);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }

    const bubble = document.createElement('div');
    bubble.className = 'speech-bubble';
    bubble.dataset.bubbleFor = key;
    bubble.textContent = text;
    bubble.style.left = `${((player.x + player.width / 2) / baseWidth) * 100}%`;
    bubble.style.top = `${(Math.max(18, player.y - 18) / baseHeight) * 100}%`;
    bubbleLayerEl.appendChild(bubble);

    const timer = window.setTimeout(() => {
      bubble.remove();
      activeBubbleTimers.delete(key);
    }, durationMs);
    activeBubbleTimers.set(key, timer);
  };

  const showCatBubble = (text: string, durationMs = 2400): void => {
    const key = '__office_cat__';
    const existing = bubbleLayerEl.querySelector(`[data-bubble-for="${key}"]`);
    existing?.remove();

    const prevTimer = activeBubbleTimers.get(key);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }

    const bubble = document.createElement('div');
    bubble.className = 'speech-bubble';
    bubble.dataset.bubbleFor = key;
    bubble.textContent = text;
    bubble.style.left = `${((OFFICE_CAT_POS.x + 8) / baseWidth) * 100}%`;
    bubble.style.top = `${((OFFICE_CAT_POS.y - 6) / baseHeight) * 100}%`;
    bubbleLayerEl.appendChild(bubble);

    const timer = window.setTimeout(() => {
      bubble.remove();
      activeBubbleTimers.delete(key);
    }, durationMs);
    activeBubbleTimers.set(key, timer);
  };

  const saveProgress = (): void => {
    writeSaveSnapshot(createSnapshotFromState(store.getState()));
  };

  let dialogueBox: DialogueBox;
  let introCutscene: IntroCutscene;
  let puzzleHost: PuzzleHost;
  let itDeskModal: ItDeskModal;
  let arcadeModal: ArcadeModal;
  let crisisModal: CrisisModal;
  let docModal: DocModal;
  let eodModal: EodModal;
  let titleOverlay: TitleOverlay;
  let landingPage: LandingPage;
  let helpModal: HelpModal;
  let settingsModal: SettingsModal;
  let tutorialOverlay: TutorialOverlay;
  let helpdeskPanel: HelpdeskPanel;
  let hud: HudController;

  let pendingKbTip = false;
  let pendingCrisisTip = false;
  let hasEnteredShift = false;

  const isAnyOverlayOpen = (): boolean =>
    titleOverlay.isOpen() ||
    landingPage.isOpen() ||
    introCutscene.isActive() ||
    dialogueBox.isOpen() ||
    puzzleHost.isOpen() ||
    itDeskModal.isOpen() ||
    arcadeModal.isOpen() ||
    crisisModal.isOpen() ||
    docModal.isOpen() ||
    eodModal.isOpen() ||
    helpModal.isOpen() ||
    settingsModal.isOpen();

  const syncInputPause = (): void => {
    input.setPaused(isAnyOverlayOpen());
  };

  const applySettings = (patch: Partial<PlayerSettings>): void => {
    settings = { ...settings, ...patch, version: 1 };
    writePlayerSettings(settings);
    audio.setMuted(settings.muted);
    audio.setMusicEnabled(settings.musicEnabled);
    audio.setMusicVolume(settings.musicVolume);
    audio.setSfxVolume(settings.sfxVolume);
    dialogueBox.setSpeed(settings.dialogueSpeed);
    hud.syncAudioButtons();
  };

  const resetPlayerToSpawn = (): void => {
    player.x = officeMap.spawnPoint.x;
    player.y = officeMap.spawnPoint.y;
    player.facing = 'down';
    player.isMoving = false;
    player.coffeeBuffSeconds = 0;
    player.coffeeDrinkAnimSeconds = 0;
    player.coffeeCooldownSeconds = 0;
    player.coffeeCupsToday = 0;
    player.holdingCoffee = false;
    player.holdingSnack = false;
    player.snackCooldownSeconds = 0;
    walkTarget = null;
    stuckTimer = 0;
    catPetAnimSeconds = 0;
    catPerkCooldownSeconds = 0;
    activeChores = [];
    choreSpawnTimer = 8;
    giftedCoworkersToday.clear();
    arcadeDailyBonusClaimed = false;
    coworkerRuntimes = createCoworkerRuntimes(COWORKERS);
    crisisPanicBarkTimer = 1.2;
    audio.setCrisisMode(false);
    hud.updateCoffeePill(0, false, false);
  };

  const triggerCrisisDrill = (kind: CrisisKind): void => {
    audio.unlock();
    if (!store.triggerCrisisDrill(kind)) {
      audio.playChipClick();
      showToast('A crisis is already active or the shift has ended.');
    }
  };

  const nudgePlayerOutOfCatCollider = (): void => {
    const catCollider = officeMap.colliders.find((c) => c.requiresUpgrade === 'cozy_office_cat');
    if (!catCollider) return;
    const playerBox = { x: player.x, y: player.y, width: player.width, height: player.height };
    if (!rectsOverlap(playerBox, catCollider)) return;
    const playerCenterY = player.y + player.height / 2;
    const colliderCenterY = catCollider.y + catCollider.height / 2;
    player.y = playerCenterY < colliderCenterY ? 293 : catCollider.y + catCollider.height + 1;
  };

  const petOfficeCat = (): void => {
    audio.unlock();
    audio.playCatPurr();
    catPetAnimSeconds = 2.2;
    catPetCount += 1;
    const bark = CAT_PET_BARKS[(catPetCount - 1) % CAT_PET_BARKS.length] ?? 'Purrr~ ♥';
    showCatBubble(bark, 2400);

    if (catPerkCooldownSeconds <= 0) {
      const boosted = store.boostAllActivePatience(8);
      if (boosted > 0) {
        catPerkCooldownSeconds = 45;
        showToast('Petted the office cat! Cozy purrs calmed waiting coworkers (+8% Patience). ♥');
      } else {
        showToast('You gave the office tabby chin scratches. Purring loudly! ♥');
      }
    } else {
      showToast('The office tabby curls up happily and purrs against your hand. ♥');
    }
  };

  const drinkHeldCoffee = (): void => {
    if (!player.holdingCoffee) return;
    audio.unlock();
    const hasEspresso = store.getState().ownedUpgrades.includes('espresso_machine');
    const isFreeRoast = store.getState().dailyEvent === 'free_espresso';
    const buffSec = (hasEspresso ? 45 : 30) + (isFreeRoast ? 10 : 0);
    player.holdingCoffee = false;
    player.coffeeCupsToday += 1;
    player.coffeeBuffSeconds = buffSec;
    player.coffeeDrinkAnimSeconds = 0.85;
    audio.playCoffeeSip();
    hud.updateCoffeePill(player.coffeeBuffSeconds, false, player.holdingSnack);

    const bark = COFFEE_BARKS[(player.coffeeCupsToday - 1) % COFFEE_BARKS.length] ?? '☕ Ahh!';
    showPlayerBubble(bark, 2400);
    showToast(`Cup #${player.coffeeCupsToday}: ${hasEspresso ? 'Fresh espresso' : 'Fresh dark roast'}! +35% walk speed for ${buffSec}s.`);
  };

  const grabCoffee = (): void => {
    audio.unlock();
    if (player.holdingCoffee) {
      drinkHeldCoffee();
      return;
    }
    if (player.coffeeCooldownSeconds > 0) {
      audio.playChipClick();
      showToast(`Fresh pot is still brewing (${Math.ceil(player.coffeeCooldownSeconds)}s)...`);
      return;
    }

    const hasEspresso = store.getState().ownedUpgrades.includes('espresso_machine');
    const isFreeRoast = store.getState().dailyEvent === 'free_espresso';
    const rawCd = hasEspresso ? 7 : 12;
    player.holdingCoffee = true;
    player.coffeeCooldownSeconds = isFreeRoast ? Math.max(4, Math.round(rawCd * 0.5)) : rawCd;
    audio.playPuzzleStep();
    hud.updateCoffeePill(player.coffeeBuffSeconds, true, player.holdingSnack);
    showPlayerBubble(hasEspresso ? '☕ Double espresso!' : '☕ Grabbed a fresh cup!', 2000);
    showToast('Holding hot coffee! Walk around, press [E] to drink, or give it to a coworker.');
  };

  const eatHeldSnack = (): void => {
    if (!player.holdingSnack) return;
    audio.unlock();
    player.holdingSnack = false;
    player.coffeeBuffSeconds = Math.max(player.coffeeBuffSeconds, 18);
    audio.playCoffeeSip();
    hud.updateCoffeePill(player.coffeeBuffSeconds, player.holdingCoffee, false);
    const bark = SNACK_BARKS[Math.floor(Math.random() * SNACK_BARKS.length)] ?? '🍩 Yum!';
    showPlayerBubble(bark, 2200);
    showToast('Ate a glazed donut! Sweet energy boost (+35% walk speed for 18s).');
  };

  const grabSnack = (): void => {
    audio.unlock();
    if (player.holdingSnack) {
      eatHeldSnack();
      return;
    }
    if (player.snackCooldownSeconds > 0) {
      audio.playChipClick();
      showToast(`Restocking donut tray (${Math.ceil(player.snackCooldownSeconds)}s)...`);
      return;
    }
    player.holdingSnack = true;
    player.snackCooldownSeconds = 12;
    audio.playPuzzleStep();
    hud.updateCoffeePill(player.coffeeBuffSeconds, player.holdingCoffee, true);
    showPlayerBubble('🍩 Grabbed a glazed donut!', 2000);
    showToast('Holding a glazed donut! Press [E] to eat it, or share it with any coworker.');
  };

  const spawnRandomChore = (): void => {
    if (activeChores.length >= 2) return;
    const usedSpotIds = new Set(activeChores.map((c) => c.spotId));
    const available = CHORE_SPOTS.filter((s) => !usedSpotIds.has(s.spotId));
    if (available.length === 0) return;
    const pick = available[Math.floor(Math.random() * available.length)];
    if (!pick) return;
    choreCounter += 1;
    activeChores.push({ ...pick, id: `chore_${choreCounter}` });
  };

  const completeChore = (chore: OfficeChore): void => {
    audio.unlock();
    audio.playMinigameHit(2);
    activeChores = activeChores.filter((c) => c.id !== chore.id);
    store.grantSideActivityBonus(chore.rewardBudget, chore.rewardRep);
    saveProgress();
    showPlayerBubble(`✓ +$${chore.rewardBudget}`, 1800);
    showToast(`${chore.label} done! +$${chore.rewardBudget} Budget · +${chore.rewardRep} Rep.`);
  };

  const getIncomingAlertTicket = (): Ticket | null => {
    const state = store.getState();
    if (state.incomingAlertTicketId) {
      const incoming = state.tickets.find((t) => t.id === state.incomingAlertTicketId);
      if (incoming && isTicketNeedsRepair(incoming)) return incoming;
    }
    return state.tickets.find((t) => t.unread && isTicketNeedsRepair(t)) ?? null;
  };

  const handleFastForward = (): void => {
    audio.unlock();
    const skipped = store.fastForwardToNextTicket();
    if (!skipped) {
      audio.playChipClick();
      showToast('No more calls scheduled today — feel free to End Shift!');
      return;
    }
    audio.playCoffeeSip();
    showPlayerBubble('⏩ Taking a quick breather...', 2200);
    showToast('Took a coffee break — incoming call ringing in shortly!');
  };

  const openHelp = (): void => {
    if (settingsModal.isOpen()) settingsModal.close();
    if (!helpModal.isOpen()) helpModal.open();
  };

  const openSettings = (): void => {
    if (helpModal.isOpen()) helpModal.close();
    if (!settingsModal.isOpen()) settingsModal.open();
  };

  const openDocForTicket = (ticket: Ticket): void => {
    if (
      store.getState().eodOpen ||
      puzzleHost.isOpen() ||
      crisisModal.isOpen() ||
      arcadeModal.isOpen() ||
      docModal.isOpen() ||
      helpModal.isOpen() ||
      settingsModal.isOpen()
    ) {
      return;
    }
    if (itDeskModal.isOpen()) {
      itDeskModal.close();
    }
    if (dialogueBox.isOpen()) {
      dialogueBox.close();
    }
    docModal.open(ticket);
  };

  const maybeShowTip = (id: OnboardingTipId, badge: string, title: string, body: string): void => {
    if (settings.seenTips.includes(id)) return;
    if (tutorialOverlay.isActive() || introCutscene.isActive() || isAnyOverlayOpen()) return;
    if (!tutorialOverlay.showTip({ badge, title, body })) return;
    applySettings({ seenTips: [...settings.seenTips, id] });
  };

  const startDay1Onboarding = (enableGrace = true, showBannerDay: number | null = 1): void => {
    talkedToCoworker = false;
    store.setCutsceneActive(true);
    if (enableGrace) {
      store.setOnboardingGraceActive(true);
    }
    syncInputPause();
    introCutscene.start();
    // Remember banner preference via closure when cutscene completes
    cutsceneBannerDay = showBannerDay;
  };

  let cutsceneBannerDay: number | null = 1;

  tutorialOverlay = new TutorialOverlay({
    rootEl: tutorialRoot,
    appRootEl: appEl,
    onFinished: (skipped) => {
      store.setOnboardingGraceActive(false);
      applySettings({ tutorialCompleted: true });
      if (skipped) {
        showToast('Tutorial skipped. Press H for Controls or replay anytime in Settings.');
      }
    },
  });

  helpModal = new HelpModal({
    rootEl: utilityRoot,
    onOpenChange: (isOpen) => {
      store.setUtilityModalOpen(isOpen || settingsModal.isOpen());
      syncInputPause();
    },
  });

  settingsModal = new SettingsModal({
    rootEl: utilityRoot,
    getSettings: () => settings,
    hasSave: () => loadSaveSnapshot() !== null,
    onUpdateSettings: (patch) => {
      audio.unlock();
      applySettings(patch);
    },
    onReplayTutorial: () => {
      talkedToCoworker = false;
      pendingKbTip = false;
      applySettings({ tutorialCompleted: false, seenTips: [] });
      if (titleOverlay.isOpen() || landingPage.isOpen()) {
        const snap = loadSaveSnapshot();
        titleOverlay.hide();
        landingPage.hide();
        if (snap) {
          store.loadFromSnapshot(snap);
        } else {
          store.startNewGame();
          saveProgress();
        }
        hasEnteredShift = true;
        resetPlayerToSpawn();
        syncInputPause();
      }
      const st = store.getState();
      const enableGrace = st.day === 1 && st.tickets.filter((t) => t.status === 'closed').length === 0;
      startDay1Onboarding(enableGrace, null);
      showToast('Orientation restarted! You can Skip Intro anytime.');
    },
    onResetSave: () => {
      clearSaveSnapshot();
      introCutscene.cancel();
      store.setCutsceneActive(false);
      store.setOnboardingGraceActive(false);
      puzzleHost.clearProgress();
      crisisModal.clearProgress();
      clearSpeechBubbles();
      tutorialOverlay.hide();
      talkedToCoworker = false;
      pendingKbTip = false;
      pendingCrisisTip = false;
      applySettings({ tutorialCompleted: false, seenTips: [] });
      if (dialogueBox.isOpen()) dialogueBox.close();
      if (puzzleHost.isOpen()) puzzleHost.close();
      if (itDeskModal.isOpen()) itDeskModal.close();
      if (arcadeModal.isOpen()) arcadeModal.close();
      if (crisisModal.isOpen()) crisisModal.close();
      if (docModal.isOpen()) docModal.close();
      if (eodModal.isOpen()) eodModal.close();
      resetPlayerToSpawn();
      helpdeskPanel.setActiveTab('queue');

      if (titleOverlay.isOpen() || landingPage.isOpen()) {
        hasEnteredShift = false;
        titleOverlay.hide();
        landingPage.show({ snapshot: null, inActiveShift: false });
      } else {
        hasEnteredShift = true;
        store.startNewGame();
        startDay1Onboarding(true, 1);
      }
      syncInputPause();
      showToast('Local save data cleared.');
    },
    onTriggerCrisisDrill: (kind) => {
      triggerCrisisDrill(kind);
    },
    onOpenChange: (isOpen) => {
      store.setUtilityModalOpen(isOpen || helpModal.isOpen());
      syncInputPause();
    },
  });

  puzzleHost = new PuzzleHost({
    rootEl: modalRoot,
    getDay: () => store.getState().day,
    getHasToolkit: () => store.getState().ownedUpgrades.includes('precision_toolkit'),
    getIsGuidedSafe: () => store.getState().onboardingGraceActive,
    onOpenChange: (isOpen) => {
      store.setPuzzleOpen(isOpen);
      syncInputPause();
    },
    sfx: {
      hit: (combo) => {
        audio.unlock();
        audio.playMinigameHit(combo);
      },
      miss: () => {
        audio.unlock();
        audio.playMinigameMiss();
      },
      tear: () => {
        audio.unlock();
        audio.playMinigameTear();
      },
      lock: () => {
        audio.unlock();
        audio.playMinigameLock();
      },
    },
    onTicketSolved: (ticket, summary) => {
      audio.playPuzzleSolved();
      store.completeTicketFix(ticket.id, summary);
      showToast(`${ticket.id} fixed! Open Docs in Helpdesk or at your IT Desk to close.`);
      if (ticket.requesterId) {
        const pool =
          store.getState().officeMood === 'happy' ? HAPPY_THANK_YOU_BARKS : THANK_YOU_BARKS;
        const bark = pool[Math.floor(Math.random() * pool.length)] ?? 'Thanks, IT!';
        showSpeechBubble(ticket.requesterId, bark, 3200);
      }
    },
    onTicketFailed: (ticket) => {
      audio.playMinigameMiss();
      const res = store.penalizeFailedRepair(ticket.id, 20, 5);
      saveProgress();
      if (ticket.requesterId) {
        const rt = coworkerRuntimes.find((r) => r.id === ticket.requesterId);
        if (rt) {
          rt.annoyedTimer = 5.0;
        }
        const bark =
          ANNOYED_REPAIR_BARKS[Math.floor(Math.random() * ANNOYED_REPAIR_BARKS.length)] ??
          'Whoa, easy on my PC!!';
        showSpeechBubble(ticket.requesterId, bark, 3400);
      }
      const repNote = res.repLost > 0 ? ` · -${res.repLost} Rep` : '';
      showToast(
        `Repair stopped on ${ticket.id} (3/3 strikes)! ${ticket.requesterName} is annoyed (-20% Patience${repNote}). Progress reset — try again!`,
      );
    },
  });

  itDeskModal = new ItDeskModal({
    rootEl: modalRoot,
    store,
    getCoffeeCupsToday: () => player.coffeeCupsToday,
    onOpenChange: (isOpen) => {
      store.setDeskOpen(isOpen);
      syncInputPause();
    },
    onOpenDoc: openDocForTicket,
    onPurchaseUpgrade: (id) => {
      if (store.purchaseUpgrade(id)) {
        audio.unlock();
        audio.playPurchase();
        if (id === 'cozy_office_cat') {
          nudgePlayerOutOfCatCollider();
        }
        saveProgress();
        showToast('Upgrade installed! Check out your office.');
      }
    },
    onEndShift: () => {
      store.triggerEndShift();
    },
    onFastForward: () => {
      handleFastForward();
    },
    onOpenArcade: () => {
      audio.unlock();
      audio.playPcBoot();
      arcadeModal.open();
    },
  });

  crisisModal = new CrisisModal({
    rootEl: modalRoot,
    getDay: () => store.getState().day,
    getHasToolkit: () => store.getState().ownedUpgrades.includes('precision_toolkit'),
    onOpenChange: (isOpen) => {
      store.setCrisisOpen(isOpen);
      syncInputPause();
    },
    sfx: {
      hit: (combo) => {
        audio.unlock();
        audio.playMinigameHit(combo);
      },
      miss: () => {
        audio.unlock();
        audio.playMinigameMiss();
      },
      tear: () => {
        audio.unlock();
        audio.playMinigameTear();
      },
      lock: () => {
        audio.unlock();
        audio.playMinigameLock();
      },
    },
    onCrisisSolved: (kind, grade) => {
      audio.unlock();
      audio.playCrisisVictory();
      audio.setCrisisMode(false);
      const reward = store.completeCrisis(kind, grade);
      saveProgress();
      const label = CRISIS_SOLVED_LABELS[kind];
      showToast(
        reward.kbUnlocked
          ? `${label} (Grade ${grade})! +$${reward.budgetEarned} · +${reward.repEarned} Rep — Incident KB unlocked!`
          : `${label} (Grade ${grade})! +$${reward.budgetEarned} · +${reward.repEarned} Rep!`,
      );
      COWORKERS.slice(0, 4).forEach((cw, idx) => {
        const bark = CRISIS_CHEER_BARKS[idx % CRISIS_CHEER_BARKS.length] ?? 'YOU SAVED US!!';
        showSpeechBubble(cw.id, bark, 3400);
      });
    },
  });

  arcadeModal = new ArcadeModal({
    rootEl: modalRoot,
    getHighScore: () => store.getState().arcadeHighScore,
    getDailyBonusClaimed: () => arcadeDailyBonusClaimed,
    getIncomingTicketAlert: getIncomingAlertTicket,
    onScoreMilestone: (score) => {
      if (arcadeDailyBonusClaimed) return;
      arcadeDailyBonusClaimed = true;
      store.grantSideActivityBonus(10, 5);
      saveProgress();
      showToast(`Packet Snake milestone (${score} pts)! +$10 Budget & +5 Rep bonus!`);
    },
    onNewHighScore: (score) => {
      if (store.recordArcadeScore(score)) {
        saveProgress();
        showToast(`New Packet Snake high score: ${score} pts!`);
      }
    },
    onOpenChange: () => {
      syncInputPause();
    },
    onBackToWork: () => {
      audio.unlock();
      audio.playChipClick();
    },
    sfx: {
      eat: () => {
        audio.unlock();
        audio.playMinigameHit(1);
      },
      bonus: () => {
        audio.unlock();
        audio.playCoffeeSip();
      },
      crash: () => {
        audio.unlock();
        audio.playMinigameMiss();
      },
    },
  });

  docModal = new DocModal({
    rootEl: modalRoot,
    onOpenChange: (isOpen) => {
      store.setDocModalOpen(isOpen);
      syncInputPause();
    },
    onSubmitDoc: (ticketId, doc) => {
      const result = store.submitTicketDocumentation(ticketId, doc);
      if (result) {
        audio.playTicketClosed();
        saveProgress();
        if (result.kbUnlocked && !settings.seenTips.includes('first_kb')) {
          pendingKbTip = true;
        }
        const gradeBonusNote =
          result.repairGrade === 'S'
            ? ' (S-Grade +10 Rep / +$15!)'
            : result.repairGrade === 'A'
              ? ' (A-Grade +5 Rep / +$5)'
              : '';
        showToast(
          result.kbUnlocked
            ? `${ticketId} closed (+${result.repEarned} Rep${gradeBonusNote}) — KB article unlocked!`
            : `${ticketId} closed (${result.accuracyPct}% Doc Quality, +${result.repEarned} Rep${gradeBonusNote}).`,
        );
      }
      return result;
    },
  });

  eodModal = new EodModal({
    rootEl: modalRoot,
    onOpenChange: (isOpen) => {
      if (!isOpen) {
        store.setEodOpen(false);
      }
      syncInputPause();
    },
    onStartNextDay: () => {
      audio.unlock();
      audio.playChipClick();
      puzzleHost.clearProgress();
      crisisModal.clearProgress();
      clearSpeechBubbles();
      store.startNextDay();
      saveProgress();
      resetPlayerToSpawn();
      helpdeskPanel.setActiveTab('queue');
      showDayTransition(store.getState().day);
    },
  });

  dialogueBox = new DialogueBox(dialogueRoot, atlas, (isOpen) => {
    store.setDialogueOpen(isOpen);
    syncInputPause();
    if (!isOpen && introCutscene?.isActive()) {
      introCutscene.notifyDialogueClosed();
    }
  });
  dialogueBox.setSpeed(settings.dialogueSpeed);

  introCutscene = new IntroCutscene({
    rootEl: cutsceneRoot,
    player,
    getCoworkerRuntimes: () => coworkerRuntimes,
    getPlayerName: () => store.getState().playerName,
    onSubmitPlayerName: (name) => {
      store.setPlayerName(name);
      saveProgress();
    },
    spawnPoint: officeMap.spawnPoint,
    openDialogue: (session) => dialogueBox.open(session),
    closeDialogue: () => dialogueBox.close(),
    showCoworkerBubble: showSpeechBubble,
    showPlayerBubble,
    playFootstep: () => audio.playFootstep(false),
    playDialogueBlip: () => audio.playDialogueBlip(),
    onComplete: () => {
      store.setCutsceneActive(false);
      syncInputPause();
      tutorialOverlay.start();
      tutorialOverlay.sync(store.getState(), talkedToCoworker);
      if (cutsceneBannerDay !== null) {
        showDayTransition(cutsceneBannerDay);
      } else {
        showToast('Orientation started! Follow the card in the top-left corner.');
      }
    },
  });

  titleOverlay = new TitleOverlay({
    rootEl: titleRoot,
    onContinue: (snapshot) => {
      audio.unlock();
      audio.playChipClick();
      puzzleHost.clearProgress();
      crisisModal.clearProgress();
      clearSpeechBubbles();
      store.loadFromSnapshot(snapshot);
      resetPlayerToSpawn();
      syncInputPause();
      showDayTransition(snapshot.day);
    },
    onNewGame: () => {
      audio.unlock();
      audio.playChipClick();
      clearSaveSnapshot();
      puzzleHost.clearProgress();
      crisisModal.clearProgress();
      clearSpeechBubbles();
      talkedToCoworker = false;
      store.startNewGame();
      saveProgress();
      resetPlayerToSpawn();
      syncInputPause();
      if (!settings.tutorialCompleted) {
        startDay1Onboarding(true, 1);
      } else {
        showDayTransition(1);
      }
    },
    onOpenHelp: openHelp,
    onOpenSettings: openSettings,
  });

  landingPage = new LandingPage({
    rootEl: landingRoot,
    atlas,
    onResumeShift: () => {
      audio.unlock();
      audio.playChipClick();
      store.setTitleOpen(false);
      syncInputPause();
    },
    onContinue: (snapshot) => {
      audio.unlock();
      audio.playChipClick();
      hasEnteredShift = true;
      puzzleHost.clearProgress();
      crisisModal.clearProgress();
      clearSpeechBubbles();
      store.loadFromSnapshot(snapshot);
      resetPlayerToSpawn();
      syncInputPause();
      showDayTransition(snapshot.day);
    },
    onNewGame: () => {
      audio.unlock();
      audio.playChipClick();
      hasEnteredShift = true;
      clearSaveSnapshot();
      puzzleHost.clearProgress();
      crisisModal.clearProgress();
      clearSpeechBubbles();
      talkedToCoworker = false;
      store.startNewGame();
      saveProgress();
      resetPlayerToSpawn();
      syncInputPause();
      if (!settings.tutorialCompleted) {
        startDay1Onboarding(true, 1);
      } else {
        showDayTransition(1);
      }
    },
    onOpenHelp: openHelp,
    onOpenSettings: openSettings,
  });

  hud = new HudController(store, audio, {
    onOpenHome: () => {
      if (
        introCutscene.isActive() ||
        dialogueBox.isOpen() ||
        puzzleHost.isOpen() ||
        itDeskModal.isOpen() ||
        arcadeModal.isOpen() ||
        crisisModal.isOpen() ||
        docModal.isOpen() ||
        eodModal.isOpen()
      ) {
        showToast('Close the active panel or finish the intro before opening Home.');
        return;
      }
      if (helpModal.isOpen()) helpModal.close();
      if (settingsModal.isOpen()) settingsModal.close();
      const st = store.getState();
      store.setTitleOpen(true);
      landingPage.show({
        snapshot: createSnapshotFromState(st),
        inActiveShift: hasEnteredShift,
        activeDay: st.day,
      });
      syncInputPause();
    },
    onOpenHelp: openHelp,
    onOpenSettings: openSettings,
    onAudioToggle: (patch) => {
      applySettings(patch);
    },
  });

  helpdeskPanel = new HelpdeskPanel(store, {
    onOpenDoc: openDocForTicket,
    onEndShift: () => {
      store.triggerEndShift();
    },
    onFastForward: () => {
      handleFastForward();
    },
  });

  // Global H shortcut to toggle Controls & Quick Help
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.code !== 'KeyH') return;
    if (settingsModal.isOpen()) return;
    if (helpModal.isOpen()) {
      event.preventDefault();
      helpModal.close();
      return;
    }
    if (
      introCutscene.isActive() ||
      dialogueBox.isOpen() ||
      puzzleHost.isOpen() ||
      itDeskModal.isOpen() ||
      arcadeModal.isOpen() ||
      crisisModal.isOpen() ||
      docModal.isOpen() ||
      eodModal.isOpen()
    ) {
      return;
    }
    event.preventDefault();
    audio.unlock();
    audio.playChipClick();
    helpModal.open();
  });

  // React to incoming call alerts, crisis events, tutorial progress & automatic EOD transitions
  let lastIncomingAlertId: string | null = null;
  let lastActiveCrisisId: string | null = null;
  let lastCrisisExpiredSeen = 0;
  store.subscribe((state) => {
    audio.setMoodTempo(state.officeMood);

    const curCrisisId = state.activeCrisis?.id ?? null;
    if (curCrisisId && curCrisisId !== lastActiveCrisisId) {
      audio.playCrisisAlarm();
      audio.setCrisisMode(true);
      if (arcadeModal.isOpen()) arcadeModal.close();
      if (!settings.seenTips.includes('first_crisis')) {
        pendingCrisisTip = true;
      }
      showToast(`🚨 ${state.activeCrisis!.title}! Sprint to the Core Server Mainframe!`);
      const shuffled = COWORKERS.slice().sort(() => Math.random() - 0.5).slice(0, 3);
      shuffled.forEach((cw, idx) => {
        const bark = CRISIS_PANIC_BARKS[idx % CRISIS_PANIC_BARKS.length] ?? 'SERVER DOWN?!';
        showSpeechBubble(cw.id, bark, 2800);
      });
      crisisPanicBarkTimer = 1.6;
    } else if (!curCrisisId && lastActiveCrisisId) {
      audio.setCrisisMode(false);
    }
    lastActiveCrisisId = curCrisisId;

    if (state.lastCrisisExpiredSeq > lastCrisisExpiredSeen) {
      lastCrisisExpiredSeen = state.lastCrisisExpiredSeq;
      audio.playMinigameMiss();
      audio.setCrisisMode(false);
      if (crisisModal.isOpen()) crisisModal.close();
      showToast('Auto-failover restored the server, but downtime cost -25 Rep!');
      saveProgress();
    }

    if (state.incomingAlertTicketId && state.incomingAlertTicketId !== lastIncomingAlertId) {
      audio.playIncomingCall();
    }
    lastIncomingAlertId = state.incomingAlertTicketId;

    if (arcadeModal.isOpen()) {
      arcadeModal.syncIncomingAlert(getIncomingAlertTicket());
    }

    tutorialOverlay.sync(state, talkedToCoworker);

    if (state.eodOpen && !eodModal.isOpen()) {
      if (dialogueBox.isOpen()) dialogueBox.close();
      if (puzzleHost.isOpen()) puzzleHost.close();
      if (itDeskModal.isOpen()) itDeskModal.close();
      if (arcadeModal.isOpen()) arcadeModal.close();
      if (crisisModal.isOpen()) crisisModal.close();
      if (docModal.isOpen()) docModal.close();
      if (helpModal.isOpen()) helpModal.close();
      if (settingsModal.isOpen()) settingsModal.close();
      saveProgress();
      audio.playEndOfDay();
      eodModal.open(computeDailyReport(state), state.playerName);
      syncInputPause();
    }
  });

  const handleResize = (): void => {
    renderer.resize(stage);
  };
  handleResize();
  window.addEventListener('resize', handleResize);

  // Show Landing Page (Overview, Features, Mechanics & Updates) on startup
  landingPage.show({
    snapshot: loadSaveSnapshot(),
    inActiveShift: false,
  });
  syncInputPause();

  let lastPromptText = '';
  let lastTimestamp = performance.now();
  let elapsedSec = 0;
  let footstepCooldown = 0;
  let walkTarget: Vec2 | null = null;
  let stuckTimer = 0;
  let catPetAnimSeconds = 0;
  let catPerkCooldownSeconds = 0;
  let catPetCount = 0;
  let activeChores: OfficeChore[] = [];
  let choreSpawnTimer = 8;
  let choreCounter = 0;
  const giftedCoworkersToday = new Set<string>();
  let arcadeDailyBonusClaimed = false;
  let crisisPanicBarkTimer = 1.2;

  canvas.addEventListener('pointerdown', (event) => {
    if (isAnyOverlayOpen()) return;
    audio.unlock();
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * baseWidth;
    const y = ((event.clientY - rect.top) / rect.height) * baseHeight;
    walkTarget = {
      x: Math.max(18, Math.min(baseWidth - 18, x)),
      y: Math.max(36, Math.min(baseHeight - 20, y)),
    };
    stuckTimer = 0;
  });

  const isCoworkerAtDesk = (coworkerId: string): boolean => {
    const rt = coworkerRuntimes.find((r) => r.id === coworkerId);
    if (!rt) return true;
    return (
      rt.activityPhase === 'seated' &&
      !rt.panicking &&
      !rt.returning &&
      Math.hypot(rt.x - rt.homeX, rt.y - rt.homeY) < 6
    );
  };

  const openCoworkerDialogue = (coworker: CoworkerProfile): void => {
    audio.unlock();
    audio.playDialogueBlip();
    talkedToCoworker = true;
    tutorialOverlay.sync(store.getState(), talkedToCoworker);

    const state = store.getState();
    const ticket =
      findRepairableTicketForStation(state.tickets, coworker.stationId, state.activeTicketId) ??
      findRepairableTicketForRequester(state.tickets, coworker.id, state.activeTicketId);

    if (ticket) {
      const isRemoteStation = ticket.stationId !== coworker.stationId;
      const targetLabel = STATION_LABELS[ticket.stationId];

      const choices: DialogueChoice[] = isRemoteStation
        ? [
            {
              label: `I'll repair the ${targetLabel} now`,
              onSelect: () => {
                store.acknowledgeTicket(ticket.id);
                showToast(`${ticket.id} pinned — head to ${targetLabel}.`);
                return {
                  lines: [
                    `Awesome, thank you! The ${targetLabel} is highlighted on your floor map now.`,
                  ],
                };
              },
            },
            {
              label: 'Pin it, I will come back shortly',
              onSelect: () => {
                store.focusTicket(ticket.id);
                return {
                  lines: ['No problem at all—thanks for letting me know!'],
                };
              },
            },
          ]
        : [
            {
              label:
                ticket.status === 'in_progress'
                  ? 'Continue Repair Workbench'
                  : 'Start Repair Workbench',
              onSelect: () => {
                store.acknowledgeTicket(ticket.id);
                dialogueBox.close();
                puzzleHost.open(ticket);
              },
            },
            {
              label: 'Pin & Check Later',
              onSelect: () => {
                store.focusTicket(ticket.id);
                return {
                  lines: ['Sounds good! I pinned it to your Helpdesk queue so you won’t miss it.'],
                };
              },
            },
          ];

      if (player.holdingCoffee) {
        choices.unshift({
          label: '☕ Give Hot Coffee (+30% Patience & +5 Rep)',
          onSelect: () => {
            player.holdingCoffee = false;
            hud.updateCoffeePill(player.coffeeBuffSeconds, false, player.holdingSnack);
            store.boostCoworkerPatience(coworker.id, 30, 5);
            audio.playCoffeeSip();
            showSpeechBubble(coworker.id, 'OMG thank you!! ☕', 3000);
            showToast(`Gave coffee to ${coworker.name}! +30% Patience & +5 Rep.`);
            return {
              lines: ['Oh wow, fresh coffee?! Thank you so much—take your time fixing this!'],
            };
          },
        });
      }
      if (player.holdingSnack) {
        choices.unshift({
          label: '🍩 Share Glazed Donut (+25% Patience & +4 Rep)',
          onSelect: () => {
            player.holdingSnack = false;
            hud.updateCoffeePill(player.coffeeBuffSeconds, player.holdingCoffee, false);
            store.boostCoworkerPatience(coworker.id, 25, 4);
            audio.playCoffeeSip();
            showSpeechBubble(coworker.id, 'Donut rescue!! 🍩', 3000);
            showToast(`Shared a donut with ${coworker.name}! +25% Patience & +4 Rep.`);
            return {
              lines: ['A fresh glazed donut?! Okay, you officially saved my morning. No rush on the fix!'],
            };
          },
        });
      }

      dialogueBox.open({
        speakerName: coworker.name,
        speakerRole: coworker.role,
        portraitKey: coworker.portraitKey,
        badgeText: ticket.id,
        lines: ticket.dialogueLines,
        choices,
      });
      return;
    }

    const fixedTicket = findFixedTicketForRequester(state.tickets, coworker.id);
    if (fixedTicket) {
      dialogueBox.open({
        speakerName: coworker.name,
        speakerRole: coworker.role,
        portraitKey: coworker.portraitKey,
        badgeText: 'Fixed!',
        lines: [
          `Thanks again for fixing ${fixedTicket.title}! Everything is running smoothly now.`,
          'Just submit the ticket documentation to officially close it out!',
        ],
        choices: [
          {
            label: `Document ${fixedTicket.id} now`,
            onSelect: () => {
              dialogueBox.close();
              docModal.open(fixedTicket);
            },
          },
          {
            label: 'Happy to help!',
            onSelect: () => {
              dialogueBox.close();
            },
          },
        ],
      });
      return;
    }

    const banterChoices: DialogueChoice[] = coworker.banter.replies.map((reply) => ({
      label: reply.label,
      onSelect: () => ({
        lines: [reply.response],
      }),
    }));

    const giftAlreadyToday = giftedCoworkersToday.has(coworker.id);
    if (player.holdingCoffee) {
      banterChoices.unshift({
        label: giftAlreadyToday
          ? '☕ Share Hot Coffee'
          : '☕ Share Hot Coffee (+4 Rep)',
        onSelect: () => {
          player.holdingCoffee = false;
          hud.updateCoffeePill(player.coffeeBuffSeconds, false, player.holdingSnack);
          audio.playCoffeeSip();
          showSpeechBubble(coworker.id, 'You are the best! ☕', 2800);
          if (!giftAlreadyToday) {
            giftedCoworkersToday.add(coworker.id);
            store.grantSideActivityBonus(0, 4);
            saveProgress();
            showToast(`Shared coffee with ${coworker.name}! +4 Rep.`);
          } else {
            showToast(`Shared another cup of coffee with ${coworker.name}!`);
          }
          return {
            lines: ['Wait, for me?! Warm coffee makes this whole floor ten times cozier. Thank you!'],
          };
        },
      });
    }
    if (player.holdingSnack) {
      banterChoices.unshift({
        label: giftAlreadyToday
          ? '🍩 Share Glazed Donut'
          : '🍩 Share Glazed Donut (+4 Rep)',
        onSelect: () => {
          player.holdingSnack = false;
          hud.updateCoffeePill(player.coffeeBuffSeconds, player.holdingCoffee, false);
          audio.playCoffeeSip();
          showSpeechBubble(coworker.id, 'Yay, donut! 🍩', 2800);
          if (!giftAlreadyToday) {
            giftedCoworkersToday.add(coworker.id);
            store.grantSideActivityBonus(0, 4);
            saveProgress();
            showToast(`Shared a donut with ${coworker.name}! +4 Rep.`);
          } else {
            showToast(`Shared another glazed donut with ${coworker.name}!`);
          }
          return {
            lines: ['Ooh, from the new snack bar?! You seriously know the way to my heart. Thanks!'],
          };
        },
      });
    }

    dialogueBox.open({
      speakerName: coworker.name,
      speakerRole: coworker.role,
      portraitKey: coworker.portraitKey,
      lines: [coworker.banter.greeting],
      choices: banterChoices,
    });
  };

  const frame = (timestamp: number): void => {
    const dt = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    elapsedSec += clampedDt;

    dialogueBox.update(dt);
    introCutscene.update(clampedDt);
    store.tick(dt);

    const state = store.getState();
    const overlayOpen = isAnyOverlayOpen();

    tickPlayerCoffee(player, dt, overlayOpen || state.paused || state.shiftEnded);
    hud.updateCoffeePill(player.coffeeBuffSeconds, player.holdingCoffee, player.holdingSnack);

    if (!overlayOpen && !introCutscene.isActive() && !tutorialOverlay.isActive()) {
      if (pendingCrisisTip && state.activeCrisis) {
        pendingCrisisTip = false;
        maybeShowTip(
          'first_crisis',
          'Tip · Emergency',
          'Emergency Crisis!',
          'Normal ticket patience is frozen! Sprint to the flashing Core Server Mainframe (top-left) before the timer hits zero.',
        );
      } else if (pendingKbTip && state.knowledgeBase.length > 0) {
        const before = settings.seenTips.includes('first_kb');
        maybeShowTip(
          'first_kb',
          'Tip · Knowledge Base',
          'Knowledge Base Unlocked!',
          'Accurate 3/3 docs unlock KB articles. Repeat tickets show a green KB Match hint right on the card!',
        );
        if (!before && settings.seenTips.includes('first_kb')) {
          pendingKbTip = false;
        }
      } else if (
        !settings.seenTips.includes('first_shop') &&
        state.budget >= 90 &&
        state.ownedUpgrades.length === 0
      ) {
        maybeShowTip(
          'first_shop',
          'Tip · IT Shop',
          'IT Shop Ready!',
          'You have enough budget for your first office upgrade! Press E at your IT Desk PC and open the IT Shop tab.',
        );
      } else if (
        !settings.seenTips.includes('first_downtime') &&
        !state.onboardingGraceActive &&
        state.totalTicketsClosed >= 1 &&
        state.tickets.every((t) => t.status === 'closed') &&
        state.scheduledSpawns.some((s) => !s.spawned)
      ) {
        maybeShowTip(
          'first_downtime',
          'Tip · Break Time',
          'Quiet Moment in the Office',
          'Grab Coffee or Donuts in the Break Room (top-right), tidy glowing chores, or hit Skip to Next Call in Helpdesk!',
        );
      }
    }

    if (!overlayOpen && catPetAnimSeconds > 0) {
      catPetAnimSeconds = Math.max(0, catPetAnimSeconds - clampedDt);
    }
    if (!overlayOpen && !state.paused && !state.shiftEnded && catPerkCooldownSeconds > 0) {
      catPerkCooldownSeconds = Math.max(0, catPerkCooldownSeconds - clampedDt);
    }
    if (!overlayOpen && !state.paused && !state.shiftEnded && !introCutscene.isActive()) {
      const busyCoworkerIds = new Set<string>();
      for (const ticket of state.tickets) {
        if (!isTicketNeedsRepair(ticket)) continue;
        if (ticket.requesterId) busyCoworkerIds.add(ticket.requesterId);
        const stationCw = coworkerByStation.get(ticket.stationId);
        if (stationCw) busyCoworkerIds.add(stationCw.id);
      }

      const activityEvents = updateCoworkerRuntimes(
        coworkerRuntimes,
        clampedDt,
        Boolean(state.activeCrisis),
        officeMap,
        state.ownedUpgrades,
        PANIC_WAYPOINTS,
        busyCoworkerIds,
        !state.onboardingGraceActive && !state.activeCrisis,
      );
      for (const ev of activityEvents) {
        const pool =
          ev.kind === 'coffee'
            ? NPC_COFFEE_BARKS
            : ev.kind === 'donut'
              ? NPC_DONUT_BARKS
              : ev.kind === 'cat'
                ? NPC_CAT_BARKS
                : NPC_ARCADE_BARKS;
        const bark = pool[Math.floor(Math.random() * pool.length)] ?? pool[0];
        showSpeechBubble(ev.coworkerId, bark, 2500);
        if (ev.kind === 'cat') {
          showCatBubble('Purrr~ ♥', 2400);
        }
      }
      if (state.activeCrisis) {
        crisisPanicBarkTimer -= clampedDt;
        if (crisisPanicBarkTimer <= 0) {
          crisisPanicBarkTimer = 2.0 + Math.random() * 1.2;
          const cw = COWORKERS[Math.floor(Math.random() * COWORKERS.length)];
          if (cw) {
            const bark =
              CRISIS_PANIC_BARKS[Math.floor(Math.random() * CRISIS_PANIC_BARKS.length)] ?? 'IT HELP!!';
            showSpeechBubble(cw.id, bark, 2200);
          }
        }
      }
      if (!state.onboardingGraceActive && activeChores.length < 2) {
        choreSpawnTimer -= clampedDt;
        if (choreSpawnTimer <= 0) {
          spawnRandomChore();
          choreSpawnTimer = 28 + Math.random() * 10;
        }
      }
    }

    if (!overlayOpen) {
      let move = input.getMoveVector();
      if (move.x !== 0 || move.y !== 0) {
        walkTarget = null;
        stuckTimer = 0;
      } else if (walkTarget) {
        const cx = player.x + player.width / 2;
        const cy = player.y + player.height / 2;
        const dx = walkTarget.x - cx;
        const dy = walkTarget.y - cy;
        const dist = Math.hypot(dx, dy);
        if (dist <= 4) {
          walkTarget = null;
          stuckTimer = 0;
        } else {
          move = { x: dx / dist, y: dy / dist };
        }
      }

      const prevX = player.x;
      const prevY = player.y;
      const baseSpeedMult = state.ownedUpgrades.includes('comfy_sneakers') ? 1.15 : 1.0;
      updatePlayer(player, move, dt, officeMap, baseSpeedMult, state.ownedUpgrades);

      if (walkTarget) {
        const moved = Math.hypot(player.x - prevX, player.y - prevY);
        if (moved < 0.08) {
          stuckTimer += dt;
          if (stuckTimer >= 0.35) {
            walkTarget = null;
            stuckTimer = 0;
          }
        } else {
          stuckTimer = 0;
        }
      }

      if (player.isMoving) {
        footstepCooldown -= dt;
        if (footstepCooldown <= 0) {
          const isFast = player.coffeeBuffSeconds > 0;
          audio.playFootstep(isFast);
          footstepCooldown = isFast ? 0.2 : 0.28;
        }
      } else {
        footstepCooldown = 0.05;
      }
    } else {
      walkTarget = null;
    }

    const rawNearby = findNearestInteractable(player, officeMap, state.ownedUpgrades);
    const nearby = (() => {
      if (!rawNearby) return null;
      const cw = coworkerByStation.get(rawNearby.id);
      if (!cw || isCoworkerAtDesk(cw.id)) return rawNearby;
      const localTicket = findRepairableTicketForStation(
        state.tickets,
        cw.stationId,
        state.activeTicketId,
      );
      return localTicket ? rawNearby : null;
    })();
    const nearbyChore = findNearestChore(player, activeChores);

    const nearbyHasTicket = (() => {
      if (!nearby) return false;
      const cw = coworkerByStation.get(nearby.id);
      if (cw) {
        return Boolean(
          findRepairableTicketForStation(state.tickets, cw.stationId, state.activeTicketId) ??
            findRepairableTicketForRequester(state.tickets, cw.id, state.activeTicketId),
        );
      }
      return Boolean(findRepairableTicketForStation(state.tickets, nearby.id, state.activeTicketId));
    })();

    let useChore = false;
    if (nearbyChore && !nearbyHasTicket) {
      if (!nearby) {
        useChore = true;
      } else {
        const px = player.x + player.width / 2;
        const py = player.y + player.height / 2;
        const ncx = nearby.bounds.x + nearby.bounds.width / 2;
        const ncy = nearby.bounds.y + nearby.bounds.height / 2;
        const choreDistSq = (nearbyChore.x - px) ** 2 + (nearbyChore.y - py) ** 2;
        const nearDistSq = (ncx - px) ** 2 + (ncy - py) ** 2;
        useChore = choreDistSq <= nearDistSq;
      }
    }

    const activeInteractable = useChore ? null : nearby;
    const highlightedChore = useChore ? nearbyChore : null;
    let nextPrompt = '';

    if (highlightedChore && !overlayOpen) {
      nextPrompt = `[E] ${highlightedChore.label} (+$${highlightedChore.rewardBudget} · +${highlightedChore.rewardRep} Rep)`;
    } else if (activeInteractable && !overlayOpen) {
      const coworker = coworkerByStation.get(activeInteractable.id);
      if (coworker) {
        if (!isCoworkerAtDesk(coworker.id)) {
          const localTicket = findRepairableTicketForStation(
            state.tickets,
            coworker.stationId,
            state.activeTicketId,
          );
          if (localTicket) {
            nextPrompt = `[E] Repair ${coworker.name}'s PC (${localTicket.id})`;
          }
        } else {
          const ticket =
            findRepairableTicketForStation(state.tickets, coworker.stationId, state.activeTicketId) ??
            findRepairableTicketForRequester(state.tickets, coworker.id, state.activeTicketId);
          nextPrompt = ticket
            ? `[E] Talk to ${coworker.name} (${ticket.id})`
            : `[E] Talk to ${coworker.name}`;

          if (ticket) {
            const lastBarkAt = bubbleCooldownById.get(coworker.id) ?? 0;
            const cooldownMs = state.officeMood === 'stressed' ? 7500 : BUBBLE_COOLDOWN_MS;
            if (timestamp - lastBarkAt >= cooldownMs) {
              bubbleCooldownById.set(coworker.id, timestamp);
              const barkText =
                state.officeMood === 'stressed'
                  ? STRESSED_BARKS[Math.floor(Math.random() * STRESSED_BARKS.length)] ??
                    `${ticket.title}...`
                  : `${ticket.title}...`;
              showSpeechBubble(coworker.id, barkText, 2600);
            }
          }
        }
      } else if (activeInteractable.id === 'it_desk') {
        const undoc = findNextUndocumentedTicket(state.tickets);
        nextPrompt = undoc
          ? '[E] Use IT Desk Computer (Docs Ready!)'
          : '[E] Use IT Desk Computer';
      } else if (activeInteractable.id === 'coffee_maker') {
        nextPrompt = player.holdingCoffee
          ? '[E] Drink Held Coffee (+Speed)'
          : player.coffeeCooldownSeconds > 0
            ? `[E] Coffee Maker (Brewing ${Math.ceil(player.coffeeCooldownSeconds)}s)`
            : '[E] Grab Hot Coffee';
      } else if (activeInteractable.id === 'snack_bar') {
        nextPrompt = player.holdingSnack
          ? '[E] Eat Held Donut (+Speed)'
          : player.snackCooldownSeconds > 0
            ? `[E] Snack Bar (Restocking ${Math.ceil(player.snackCooldownSeconds)}s)`
            : '[E] Grab Glazed Donut';
      } else if (activeInteractable.id === 'arcade_cabinet') {
        nextPrompt = '[E] Play Packet Snake Arcade';
      } else if (activeInteractable.id === 'server_mainframe') {
        nextPrompt = state.activeCrisis
          ? state.activeCrisis.kind === 'cyber_breach'
            ? '[E] 🚨 CONTAIN CYBER BREACH!'
            : '[E] 🔥 RESTORE CORE SERVER!'
          : '[E] Inspect Core Server Mainframe';
      } else if (activeInteractable.id === 'office_cat') {
        nextPrompt = '[E] Pet Office Cat';
      } else {
        const ticket = findRepairableTicketForStation(
          state.tickets,
          activeInteractable.id,
          state.activeTicketId,
        );
        nextPrompt = ticket
          ? `[E] Repair ${activeInteractable.label} (${ticket.id})`
          : `[E] Inspect ${activeInteractable.label}`;
      }
    } else if (!overlayOpen && player.holdingCoffee && player.coffeeDrinkAnimSeconds <= 0) {
      nextPrompt = '[E] Drink Coffee (+Speed)';
    } else if (!overlayOpen && player.holdingSnack) {
      nextPrompt = '[E] Eat Donut (+Speed)';
    }

    if (nextPrompt !== lastPromptText) {
      lastPromptText = nextPrompt;
      if (nextPrompt) {
        promptEl.textContent = nextPrompt;
        promptEl.classList.remove('hidden');
      } else {
        promptEl.textContent = '';
        promptEl.classList.add('hidden');
      }
    }

    if (!overlayOpen && input.consumeInteract()) {
      if (highlightedChore) {
        completeChore(highlightedChore);
      } else if (activeInteractable) {
        const coworker = coworkerByStation.get(activeInteractable.id);
        if (coworker) {
          if (isCoworkerAtDesk(coworker.id)) {
            openCoworkerDialogue(coworker);
          } else {
            const localTicket = findRepairableTicketForStation(
              state.tickets,
              coworker.stationId,
              state.activeTicketId,
            );
            if (localTicket) {
              store.acknowledgeTicket(localTicket.id);
              puzzleHost.open(localTicket);
            }
          }
        } else if (activeInteractable.id === 'it_desk') {
          audio.unlock();
          audio.playPcBoot();
          itDeskModal.open('tickets');
        } else if (activeInteractable.id === 'coffee_maker') {
          grabCoffee();
        } else if (activeInteractable.id === 'snack_bar') {
          grabSnack();
        } else if (activeInteractable.id === 'arcade_cabinet') {
          audio.unlock();
          audio.playPcBoot();
          arcadeModal.open();
        } else if (activeInteractable.id === 'server_mainframe') {
          if (state.activeCrisis) {
            audio.unlock();
            audio.playPcBoot();
            crisisModal.open(state.activeCrisis);
          } else {
            showToast(`${activeInteractable.label} — ${activeInteractable.description}`);
          }
        } else if (activeInteractable.id === 'office_cat') {
          petOfficeCat();
        } else {
          const ticket = findRepairableTicketForStation(
            state.tickets,
            activeInteractable.id,
            state.activeTicketId,
          );
          if (ticket) {
            store.acknowledgeTicket(ticket.id);
            puzzleHost.open(ticket);
          } else {
            showToast(`${activeInteractable.label} — ${activeInteractable.description}`);
          }
        }
      } else if (player.holdingCoffee) {
        drinkHeldCoffee();
      } else if (player.holdingSnack) {
        eatHeldSnack();
      }
    }

    // Periodic floor-wide impatient bark when office is stressed
    if (
      !overlayOpen &&
      state.officeMood === 'stressed' &&
      timestamp - lastGlobalStressedBarkAt >= 9000
    ) {
      const urgentTicket = state.tickets.find(
        (t) =>
          isTicketNeedsRepair(t) &&
          t.requesterId !== null &&
          (t.truePriority === 'urgent' || t.patience < 45),
      );
      if (urgentTicket && urgentTicket.requesterId) {
        lastGlobalStressedBarkAt = timestamp;
        const bark =
          STRESSED_BARKS[Math.floor(Math.random() * STRESSED_BARKS.length)] ?? 'Any update, IT?!';
        showSpeechBubble(urgentTicket.requesterId, bark, 2600);
      }
    }

    const latestState = store.getState();
    const markers = buildStationMarkers(latestState.tickets, latestState.activeTicketId);
    const activeTicket = latestState.activeTicketId
      ? latestState.tickets.find(
          (t) => t.id === latestState.activeTicketId && isTicketNeedsRepair(t),
        ) ?? null
      : null;

    renderer.render(
      player,
      COWORKERS,
      overlayOpen ? null : activeInteractable,
      markers,
      activeTicket ? activeTicket.stationId : null,
      elapsedSec,
      latestState.officeMood,
      latestState.ownedUpgrades,
      latestState.clockMinutes,
      overlayOpen ? null : walkTarget,
      catPetAnimSeconds,
      activeChores,
      overlayOpen ? null : highlightedChore,
      coworkerRuntimes,
      latestState.activeCrisis,
    );

    window.requestAnimationFrame(frame);
  };

  window.requestAnimationFrame(frame);
}

bootstrap();
