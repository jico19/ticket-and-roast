import type { DailyEventId } from './dailyEvents';
import { getCareerRank, type UpgradeId } from './upgrades';
import type { OfficeMood } from '../types/state';
import type {
  DocEvaluation,
  DocFormOptions,
  DocOption,
  KnowledgeBaseEntry,
  Ticket,
  TicketDocumentation,
} from '../types/ticket';

export const ROOT_CAUSE_OPTIONS: readonly DocOption[] = [
  // Hardware
  { id: 'rc_ram_swap', label: 'Faulty RAM Module', category: 'hardware' },
  { id: 'rc_loose_cable', label: 'Loose Power / SATA Cable', category: 'hardware' },
  { id: 'rc_dust_clean', label: 'Dust Buildup on Fan & Vents', category: 'hardware' },
  { id: 'rc_thermal_paste', label: 'Dried Thermal Paste Under Cooler', category: 'hardware' },
  { id: 'rc_ups_surge', label: 'Tripped UPS Breaker & Voltage Surge', category: 'hardware' },
  { id: 'rc_pc_part_swap', label: 'Failed Internal PC Component (GPU/SSD/PSU)', category: 'hardware' },
  { id: 'rc_laptop_repair', label: 'Faulty Laptop Ribbon or Swollen Battery', category: 'hardware' },
  { id: 'rc_cpu_replace', label: 'Failed CPU Processor / Socket Fault', category: 'hardware' },
  // Software
  { id: 'rc_kill_process', label: 'Runaway High-CPU Process', category: 'software' },
  { id: 'rc_install_driver', label: 'Missing Device Driver', category: 'software' },
  { id: 'rc_restart_service', label: 'Stopped Background Service', category: 'software' },
  { id: 'rc_phishing_inspect', label: 'Phishing & Spoofed Emails', category: 'software' },
  { id: 'rc_bios_boot', label: 'Corrupted BIOS Boot Order (PXE First)', category: 'software' },
  { id: 'rc_bios_update', label: 'Outdated BIOS Firmware Version', category: 'software' },
  { id: 'rc_os_install', label: 'Corrupted OS Boot Partition', category: 'software' },
  { id: 'rc_bsod_storm', label: 'Faulty Kernel Security Update (BSOD Fleet Crash)', category: 'software' },
  // Network
  { id: 'rc_power_cycle', label: 'Unresponsive Router Session', category: 'network' },
  { id: 'rc_ip_conflict', label: 'IP Address Conflict (Static)', category: 'network' },
  { id: 'rc_patch_cable', label: 'Unplugged Ethernet Patch Cable', category: 'network' },
  { id: 'rc_lan_pipe_router', label: 'Broken LAN Backplane Routing', category: 'network' },
  { id: 'rc_firewall_lock', label: 'Firewall Port Rule Out of Sync', category: 'network' },
  { id: 'rc_cctv_install', label: 'Unmounted / Offline CCTV Dome Camera', category: 'network' },
  { id: 'rc_rj45_crimp', label: 'Damaged RJ45 Plug / Bad T568B Wiring', category: 'network' },
  { id: 'rc_cyber_breach', label: 'Ransomware Cyber Breach & Spoofed Intrusion', category: 'network' },
  { id: 'rc_ssl_cert_meltdown', label: 'Expired / Invalid X.509 SSL/TLS Certificate Chain', category: 'network' },
  { id: 'rc_server_outage', label: 'Core Server Short & Cluster Outage', category: 'hardware' },
  // Printer
  { id: 'rc_paper_jam', label: 'Paper Jam in Tray / Rollers', category: 'printer' },
  { id: 'rc_replace_toner', label: 'Empty Toner Cartridge', category: 'printer' },
  { id: 'rc_flush_queue', label: 'Stuck / Corrupt Print Job', category: 'printer' },
  { id: 'rc_cmyk_align', label: 'Misaligned CMYK Printheads', category: 'printer' },
  { id: 'rc_printer_network', label: 'Printer Disconnected from Office Network', category: 'printer' },
  { id: 'rc_scanner_adf', label: 'Smudged Scanner Glass & Loose ADF Rollers', category: 'printer' },
];

export const ACTION_OPTIONS: readonly DocOption[] = [
  // Hardware
  { id: 'act_ram_swap', label: 'Replaced Faulty RAM with Spare', category: 'hardware' },
  { id: 'act_loose_cable', label: 'Reseated Internal Cable Firmly', category: 'hardware' },
  { id: 'act_dust_clean', label: 'Cleaned Dust with Compressed Air', category: 'hardware' },
  { id: 'act_thermal_paste', label: 'Spread Thermal Paste & Torqued Clamp', category: 'hardware' },
  { id: 'act_ups_surge', label: 'Reset Breaker & Balanced 120V AC', category: 'hardware' },
  { id: 'act_pc_part_swap', label: 'Diagnosed, Unscrewed & Swapped PC Part', category: 'hardware' },
  { id: 'act_laptop_repair', label: 'Isolated Battery, Unscrewed & Replaced Part', category: 'hardware' },
  { id: 'act_cpu_replace', label: 'Aligned Pin-1, Seated CPU & Locked ZIF', category: 'hardware' },
  // Software
  { id: 'act_kill_process', label: 'Terminated Rogue Process', category: 'software' },
  { id: 'act_install_driver', label: 'Installed Missing Driver Package', category: 'software' },
  { id: 'act_restart_service', label: 'Restarted Stopped Sync Service', category: 'software' },
  { id: 'act_phishing_inspect', label: 'Quarantined 3 Phishing Emails', category: 'software' },
  { id: 'act_bios_boot', label: 'Set NVMe #1, Disabled PXE & POSTed', category: 'software' },
  { id: 'act_bios_update', label: 'Connected AC, Flashed v2.10 ROM & Rebooted', category: 'software' },
  { id: 'act_os_install', label: 'Formatted OS Volume & Applied Policies', category: 'software' },
  { id: 'act_bsod_storm', label: 'Traced Dump, Unlocked BitLocker, Purged Driver & Patched Fleet', category: 'software' },
  // Network
  { id: 'act_power_cycle', label: 'Power-Cycled Router (Ordered)', category: 'network' },
  { id: 'act_ip_conflict', label: 'Switched to DHCP & Renewed Lease', category: 'network' },
  { id: 'act_patch_cable', label: 'Matched & Plugged Patch Cable', category: 'network' },
  { id: 'act_lan_pipe_router', label: 'Rotated LAN Circuit Tiles to Connect', category: 'network' },
  { id: 'act_firewall_lock', label: 'Matched Port Rules & Committed FW', category: 'network' },
  { id: 'act_cctv_install', label: 'Mounted Dome, Ran PoE, Focused & Paired NVR', category: 'network' },
  { id: 'act_rj45_crimp', label: 'Wired T568B, Crimped RJ45 & Tested Pins', category: 'network' },
  { id: 'act_cyber_breach', label: 'Traced, Quarantined, Decrypted & Locked Perimeter', category: 'network' },
  { id: 'act_ssl_cert_meltdown', label: 'Audited Chain, Issued SHA-256 Cert, Wired Trust & Filtered TLS', category: 'network' },
  { id: 'act_server_outage', label: 'Isolated Short, Cold-Booted & Stabilized Cluster', category: 'hardware' },
  // Printer
  { id: 'act_paper_jam', label: 'Cleared Jammed Paper Smoothly', category: 'printer' },
  { id: 'act_replace_toner', label: 'Swapped Empty Toner for Fresh', category: 'printer' },
  { id: 'act_flush_queue', label: 'Paused, Cancelled Job & Resumed', category: 'printer' },
  { id: 'act_cmyk_align', label: 'Aligned C/M/Y/K Printheads & Tested', category: 'printer' },
  { id: 'act_printer_network', label: 'Set SSID/IP/9100 & Printed Config Page', category: 'printer' },
  { id: 'act_scanner_adf', label: 'Scrubbed Glass, Locked ADF & Test Scanned', category: 'printer' },
];

export const VERIFICATION_OPTIONS: readonly DocOption[] = [
  { id: 'ver_hardware', label: 'POST / Power-On Boot Verified', category: 'hardware' },
  { id: 'ver_software', label: 'OS Healthy & Tested with User', category: 'software' },
  { id: 'ver_network', label: 'Green Link LEDs / Ping Verified', category: 'network' },
  { id: 'ver_printer', label: 'Crisp Test Page Printed', category: 'printer' },
];

interface VariantAnswerKey {
  rootCauseId: string;
  actionId: string;
  verificationId: string;
  kbSymptom: string;
  kbRootCause: string;
  kbRecommendedFix: string;
}

const VARIANT_KEYS: Readonly<Record<string, VariantAnswerKey>> = {
  ram_swap: {
    rootCauseId: 'rc_ram_swap',
    actionId: 'act_ram_swap',
    verificationId: 'ver_hardware',
    kbSymptom: 'Startup beep code with black screen',
    kbRootCause: 'Faulty RAM module in Slot B',
    kbRecommendedFix: 'Unclip latches, swap with spare 8GB stick, run POST test',
  },
  loose_cable: {
    rootCauseId: 'rc_loose_cable',
    actionId: 'act_loose_cable',
    verificationId: 'ver_hardware',
    kbSymptom: 'Sudden power loss or No Boot Device error',
    kbRootCause: 'Loose internal power or SATA drive cable',
    kbRecommendedFix: 'Open side panel, reseat cable firmly, verify boot',
  },
  dust_clean: {
    rootCauseId: 'rc_dust_clean',
    actionId: 'act_dust_clean',
    verificationId: 'ver_hardware',
    kbSymptom: 'Loud fan noise and overheating tower',
    kbRootCause: 'Dust buildup blocking CPU cooler airflow',
    kbRecommendedFix: 'Sweep dust clumps with compressed air, verify temps',
  },
  kill_process: {
    rootCauseId: 'rc_kill_process',
    actionId: 'act_kill_process',
    verificationId: 'ver_software',
    kbSymptom: 'Frozen app or severe desktop lag (~99% CPU)',
    kbRootCause: 'Runaway high-CPU background process',
    kbRecommendedFix: 'Open Task Manager, end rogue process, check CPU graph',
  },
  install_driver: {
    rootCauseId: 'rc_install_driver',
    actionId: 'act_install_driver',
    verificationId: 'ver_software',
    kbSymptom: 'Missing audio or hardware device after update',
    kbRootCause: 'Missing or uninstalled device driver',
    kbRecommendedFix: 'Install matching AudioHD driver package from IT USB',
  },
  restart_service: {
    rootCauseId: 'rc_restart_service',
    actionId: 'act_restart_service',
    verificationId: 'ver_software',
    kbSymptom: 'Email/calendar refusing to sync updates',
    kbRootCause: 'Stopped background sync service',
    kbRecommendedFix: 'Check status, restart calendar-sync, verify sync',
  },
  power_cycle: {
    rootCauseId: 'rc_power_cycle',
    actionId: 'act_power_cycle',
    verificationId: 'ver_network',
    kbSymptom: 'Frequent Wi-Fi / WAN dropouts across office',
    kbRootCause: 'Unresponsive router WAN session',
    kbRecommendedFix: 'Unplug router, discharge 3s, reconnect & watch LEDs',
  },
  ip_conflict: {
    rootCauseId: 'rc_ip_conflict',
    actionId: 'act_ip_conflict',
    verificationId: 'ver_network',
    kbSymptom: 'Duplicate IP address warning knocking PC offline',
    kbRootCause: 'Static IP colliding with office printer',
    kbRecommendedFix: 'Switch PC to DHCP, renew lease, run gateway ping',
  },
  patch_cable: {
    rootCauseId: 'rc_patch_cable',
    actionId: 'act_patch_cable',
    verificationId: 'ver_network',
    kbSymptom: 'Dead wired port or slow shared drive speeds',
    kbRootCause: 'Unplugged or misrouted switch patch cable',
    kbRecommendedFix: 'Match VLAN cable color (Blue -> Port 3) until green',
  },
  paper_jam: {
    rootCauseId: 'rc_paper_jam',
    actionId: 'act_paper_jam',
    verificationId: 'ver_printer',
    kbSymptom: 'Paper jam alert or crunch sound during printing',
    kbRootCause: 'Jammed sheet caught inside Tray 2 rollers',
    kbRecommendedFix: 'Open cover, pull sheet slowly upward, close & test print',
  },
  replace_toner: {
    rootCauseId: 'rc_replace_toner',
    actionId: 'act_replace_toner',
    verificationId: 'ver_printer',
    kbSymptom: 'Faded pages with white streaks down the middle',
    kbRootCause: 'Empty black toner cartridge (0%)',
    kbRecommendedFix: 'Recycle empty toner, seat fresh cartridge, print test page',
  },
  flush_queue: {
    rootCauseId: 'rc_flush_queue',
    actionId: 'act_flush_queue',
    verificationId: 'ver_printer',
    kbSymptom: 'All office print jobs stuck behind one broken doc',
    kbRootCause: 'Corrupt print job blocking spooler queue',
    kbRecommendedFix: 'Pause spooler, cancel corrupt job, resume & test print',
  },
  thermal_paste: {
    rootCauseId: 'rc_thermal_paste',
    actionId: 'act_thermal_paste',
    verificationId: 'ver_hardware',
    kbSymptom: 'CPU thermal throttling at 92°C under light load',
    kbRootCause: 'Dried thermal paste under CPU heatsink',
    kbRecommendedFix: 'Spread fresh paste evenly & torque bracket screws',
  },
  ups_surge: {
    rootCauseId: 'rc_ups_surge',
    actionId: 'act_ups_surge',
    verificationId: 'ver_hardware',
    kbSymptom: 'Backup UPS clicking with tripped breaker alarm',
    kbRootCause: 'Voltage surge tripping main UPS breaker',
    kbRecommendedFix: 'Reset Main Surge breaker & balance 120V AC output',
  },
  phishing_inspect: {
    rootCauseId: 'rc_phishing_inspect',
    actionId: 'act_phishing_inspect',
    verificationId: 'ver_software',
    kbSymptom: 'Urgent fake payroll/wire emails hitting inbox',
    kbRootCause: 'Spoofed phishing domains bypassing filter',
    kbRecommendedFix: 'Check sender & links; quarantine phishing mail only',
  },
  bios_boot: {
    rootCauseId: 'rc_bios_boot',
    actionId: 'act_bios_boot',
    verificationId: 'ver_software',
    kbSymptom: 'PC boots into BIOS with PXE Boot Failed error',
    kbRootCause: 'Corrupted boot order placing PXE ahead of SSD',
    kbRecommendedFix: 'Move NVMe0 SSD to #1, disable PXE & verify POST',
  },
  lan_pipe_router: {
    rootCauseId: 'rc_lan_pipe_router',
    actionId: 'act_lan_pipe_router',
    verificationId: 'ver_network',
    kbSymptom: 'Desk LAN dead after patch panel coupling shift',
    kbRootCause: 'Broken routing across 4×4 LAN backplane',
    kbRecommendedFix: 'Rotate fiber tiles WAN→Desk avoiding red stubs',
  },
  firewall_lock: {
    rootCauseId: 'rc_firewall_lock',
    actionId: 'act_firewall_lock',
    verificationId: 'ver_network',
    kbSymptom: 'Firewall blocking HTTPS & SSH traffic',
    kbRootCause: 'Firewall port rule sequence out of sync',
    kbRecommendedFix: 'Repeat 3 port flash sequences & commit rule set',
  },
  cmyk_align: {
    rootCauseId: 'rc_cmyk_align',
    actionId: 'act_cmyk_align',
    verificationId: 'ver_printer',
    kbSymptom: 'Color flyers printing with double ghost outlines',
    kbRootCause: 'Misaligned CMYK printhead nozzles',
    kbRecommendedFix: 'Align C, M, Y & K channels then print test sheet',
  },
  pc_part_swap: {
    rootCauseId: 'rc_pc_part_swap',
    actionId: 'act_pc_part_swap',
    verificationId: 'ver_hardware',
    kbSymptom: 'Tower fails POST (d6 / A2 / 00) from dead GPU, SSD, or PSU',
    kbRootCause: 'Failed internal PC component detected via multimeter',
    kbRecommendedFix: 'Probe bays, unclip & unscrew, match spec spare, torque & burn-in',
  },
  cyber_breach: {
    rootCauseId: 'rc_cyber_breach',
    actionId: 'act_cyber_breach',
    verificationId: 'ver_network',
    kbSymptom: 'Sudden red-alert ransomware intrusion threatening Payroll Core',
    kbRootCause: 'Compromised external IP/port spreading across office LAN bridges',
    kbRecommendedFix: 'Trace logs, quarantine bridges, decrypt 4-byte key & lock firewall',
  },
  server_outage: {
    rootCauseId: 'rc_server_outage',
    actionId: 'act_server_outage',
    verificationId: 'ver_hardware',
    kbSymptom: 'Core Server Mainframe overheating & full office cluster offline',
    kbRootCause: 'Over-current blade short cascading across cluster dependencies',
    kbRecommendedFix: 'Isolate faulty breaker, cold-boot in order, stabilize 120V & failover',
  },
  bsod_storm: {
    rootCauseId: 'rc_bsod_storm',
    actionId: 'act_bsod_storm',
    verificationId: 'ver_software',
    kbSymptom: 'Fleet-wide Blue Screen boot loops after auto-pushed kernel update',
    kbRootCause: 'Faulty security .sys driver deployed to office workstations',
    kbRecommendedFix: 'Cross-check dumps, unlock BitLocker, purge .sys, lock policies, route boot & patch fleet',
  },
  ssl_cert_meltdown: {
    rootCauseId: 'rc_ssl_cert_meltdown',
    actionId: 'act_ssl_cert_meltdown',
    verificationId: 'ver_network',
    kbSymptom: 'Office-wide HTTPS, Mail & SSO certificate failures throwing TLS errors',
    kbRootCause: 'Expired, revoked, or spoofed X.509 certificate in the trust chain',
    kbRecommendedFix: 'Audit chain, sign SHA-256 CSR, wire trust chain, harden ciphers & filter TLS handshakes',
  },
  laptop_repair: {
    rootCauseId: 'rc_laptop_repair',
    actionId: 'act_laptop_repair',
    verificationId: 'ver_hardware',
    kbSymptom: 'Laptop screen flickering or trackpad bulging from swollen pack',
    kbRootCause: 'Damaged eDP display ribbon or swollen Li-Ion battery',
    kbRecommendedFix: 'Unplug 11.4V battery, open ZIF clip, unscrew & swap part safely',
  },
  cpu_replace: {
    rootCauseId: 'rc_cpu_replace',
    actionId: 'act_cpu_replace',
    verificationId: 'ver_hardware',
    kbSymptom: 'Dead tower after thermal spike; no CPU POST init',
    kbRootCause: 'Failed processor in AM5 or LGA1700 socket',
    kbRecommendedFix: 'Lift ZIF lever, match socket/65W TDP, align Pin-1 & lock arm',
  },
  bios_update: {
    rootCauseId: 'rc_bios_update',
    actionId: 'act_bios_update',
    verificationId: 'ver_software',
    kbSymptom: 'Stability bugs & security alert requiring BIOS v2.10',
    kbRootCause: 'Outdated motherboard firmware (v1.40)',
    kbRecommendedFix: 'Plug AC/UPS, flash signed board-matched ROM & load defaults',
  },
  os_install: {
    rootCauseId: 'rc_os_install',
    actionId: 'act_os_install',
    verificationId: 'ver_software',
    kbSymptom: 'Endless boot loop after corrupted PixelOS update',
    kbRootCause: 'Damaged OS partition requiring clean reinstall',
    kbRecommendedFix: 'Format PixelOS_Corrupt only, apply Corp-Domain & BitLocker',
  },
  cctv_install: {
    rootCauseId: 'rc_cctv_install',
    actionId: 'act_cctv_install',
    verificationId: 'ver_network',
    kbSymptom: 'New security camera unmounted or missing from NVR grid',
    kbRootCause: 'Unwired PoE dome camera awaiting focus & RTSP pairing',
    kbRecommendedFix: 'Torque bracket, run PoE Cat6, aim/focus & pair free NVR ch',
  },
  rj45_crimp: {
    rootCauseId: 'rc_rj45_crimp',
    actionId: 'act_rj45_crimp',
    verificationId: 'ver_network',
    kbSymptom: 'Intermittent desk LAN drop from snapped RJ45 clip',
    kbRootCause: 'Damaged Ethernet terminator / out-of-order twisted pairs',
    kbRecommendedFix: 'Order T568B pairs 1–6, crimp pins/clamp & pass LAN tester',
  },
  printer_network: {
    rootCauseId: 'rc_printer_network',
    actionId: 'act_printer_network',
    verificationId: 'ver_printer',
    kbSymptom: 'Shared office printer offline after Wi-Fi / IP reset',
    kbRootCause: 'Wrong SSID, IP address, or port instead of TCP/IP 9100',
    kbRecommendedFix: 'Apply PixelOffice-5G + reserved IP + TCP 9100 & test print',
  },
  scanner_adf: {
    rootCauseId: 'rc_scanner_adf',
    actionId: 'act_scanner_adf',
    verificationId: 'ver_printer',
    kbSymptom: 'Black vertical streaks on scans & ADF paper skew',
    kbRootCause: 'Toner smudges on glass & loose ADF feed roller clips',
    kbRecommendedFix: 'Scrub glass avoiding optical rail, lock 2 clips & test scan',
  },
};

export const TOTAL_KB_ARTICLES = Object.keys(VARIANT_KEYS).length;

const CRISIS_DOC_IDS: ReadonlySet<string> = new Set([
  'rc_cyber_breach',
  'rc_server_outage',
  'rc_bsod_storm',
  'rc_ssl_cert_meltdown',
  'act_cyber_breach',
  'act_server_outage',
  'act_bsod_storm',
  'act_ssl_cert_meltdown',
]);

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function stableShuffle<T>(items: readonly T[], seedText: string): T[] {
  const result = items.slice();
  let seed = hashSeed(seedText);
  for (let i = result.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const cur = result[i];
    const swap = result[j];
    if (cur !== undefined && swap !== undefined) {
      result[i] = swap;
      result[j] = cur;
    }
  }
  return result;
}

function buildFourOptions(
  pool: readonly DocOption[],
  correctId: string,
  ticketSeed: string,
): DocOption[] {
  const correct = pool.find((opt) => opt.id === correctId) ?? pool[0];
  if (!correct) return [];

  const sameCategory = stableShuffle(
    pool.filter(
      (opt) =>
        opt.id !== correct.id &&
        !CRISIS_DOC_IDS.has(opt.id) &&
        opt.category === correct.category,
    ),
    `${ticketSeed}_same`,
  );
  const otherCategory = stableShuffle(
    pool.filter(
      (opt) =>
        opt.id !== correct.id &&
        !CRISIS_DOC_IDS.has(opt.id) &&
        opt.category !== correct.category,
    ),
    `${ticketSeed}_other`,
  );

  const picked: DocOption[] = [correct];
  for (const candidate of [...sameCategory, ...otherCategory]) {
    if (picked.length >= 4) break;
    picked.push(candidate);
  }

  return stableShuffle(picked, ticketSeed);
}

export function getAnswerKeyForVariant(puzzleVariant: string): VariantAnswerKey {
  const key = VARIANT_KEYS[puzzleVariant];
  if (key) return key;
  return VARIANT_KEYS.loose_cable as VariantAnswerKey;
}

export function getDocFormOptions(ticket: Ticket): DocFormOptions {
  const key = getAnswerKeyForVariant(ticket.puzzleVariant);
  return {
    rootCauses: buildFourOptions(ROOT_CAUSE_OPTIONS, key.rootCauseId, `${ticket.id}_rc`),
    actions: buildFourOptions(ACTION_OPTIONS, key.actionId, `${ticket.id}_act`),
    verifications: VERIFICATION_OPTIONS,
  };
}

function labelFor(pool: readonly DocOption[], id: string): string {
  return pool.find((opt) => opt.id === id)?.label ?? id;
}

export interface DocEvalOptions {
  ownedUpgrades?: readonly UpgradeId[];
  reputation?: number;
  dailyEvent?: DailyEventId;
}

export function evaluateTicketDocumentation(
  ticket: Ticket,
  doc: TicketDocumentation,
  existingKb: readonly KnowledgeBaseEntry[],
  day: number,
  officeMood: OfficeMood = 'okay',
  options?: DocEvalOptions,
): DocEvaluation {
  const key = getAnswerKeyForVariant(ticket.puzzleVariant);

  const rootCauseCorrect = doc.rootCauseId === key.rootCauseId;
  const actionCorrect = doc.actionTakenId === key.actionId;
  const verificationCorrect = doc.verificationId === key.verificationId;

  const correctCount =
    (rootCauseCorrect ? 1 : 0) + (actionCorrect ? 1 : 0) + (verificationCorrect ? 1 : 0);
  const accuracyPct = Math.round((correctCount / 3) * 100);
  const perfect = correctCount === 3;

  const slaBonus = ticket.patience >= 50 ? 5 : 0;
  let repEarned = 8 + slaBonus;
  let budgetEarned = 10;

  if (perfect) {
    repEarned = 25 + slaBonus;
    budgetEarned = 35;
  } else if (correctCount === 2) {
    repEarned = 15 + slaBonus;
    budgetEarned = 20;
  }

  const repairGrade = ticket.repairGrade;
  const repairBonusRep = repairGrade === 'S' ? 10 : repairGrade === 'A' ? 5 : 0;
  const repairBonusBudget = repairGrade === 'S' ? 15 : repairGrade === 'A' ? 5 : 0;
  repEarned += repairBonusRep;
  budgetEarned += repairBonusBudget;

  const triagePerfect =
    ticket.triage.category === ticket.trueCategory &&
    ticket.triage.priority === ticket.truePriority;
  const triageBonusRep = triagePerfect ? 5 : 0;
  const triageBonusBudget = triagePerfect ? 5 : 0;
  repEarned += triageBonusRep;
  budgetEarned += triageBonusBudget;

  const owned = options?.ownedUpgrades ?? [];
  const rankBonusBudget = getCareerRank(options?.reputation ?? 0).budgetBonus;
  const monitorBonusBudget = owned.includes('smart_monitor') ? 5 : 0;
  budgetEarned += rankBonusBudget + monitorBonusBudget;

  const moodBonusRep = officeMood === 'happy' ? Math.round(repEarned * 0.2) : 0;
  const moodBonusBudget = officeMood === 'happy' ? Math.round(budgetEarned * 0.2) : 0;
  repEarned += moodBonusRep;
  budgetEarned += moodBonusBudget;

  if (options?.dailyEvent === 'wifi_heatwave') {
    repEarned = Math.round(repEarned * 1.4);
    budgetEarned = Math.round(budgetEarned * 1.4);
  }

  const alreadyUnlocked = existingKb.some((entry) => entry.variantKey === ticket.puzzleVariant);
  let kbUnlocked = false;
  let kbEntry: KnowledgeBaseEntry | undefined;

  if (perfect && !alreadyUnlocked) {
    kbUnlocked = true;
    kbEntry = {
      id: `kb_${ticket.puzzleVariant}`,
      variantKey: ticket.puzzleVariant,
      category: ticket.trueCategory,
      symptom: key.kbSymptom,
      rootCause: key.kbRootCause,
      recommendedFix: key.kbRecommendedFix,
      unlockedDay: day,
    };
  }

  return {
    rootCauseCorrect,
    actionCorrect,
    verificationCorrect,
    correctCount,
    accuracyPct,
    perfect,
    expectedRootCauseLabel: labelFor(ROOT_CAUSE_OPTIONS, key.rootCauseId),
    expectedActionLabel: labelFor(ACTION_OPTIONS, key.actionId),
    expectedVerificationLabel: labelFor(VERIFICATION_OPTIONS, key.verificationId),
    repEarned,
    budgetEarned,
    ...(repairGrade ? { repairGrade } : {}),
    repairBonusRep,
    repairBonusBudget,
    moodBonusRep,
    moodBonusBudget,
    triageBonusRep,
    triageBonusBudget,
    kbUnlocked,
    kbEntry,
  };
}
