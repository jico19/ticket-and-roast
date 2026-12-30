import type { CrisisPuzzleRenderer } from './crisisPuzzles';
import {
  clamp,
  drawLed,
  drawParticles,
  drawPopups,
  drawSaggingCable,
  drawTag,
  getCanvasPoint,
  getDayDifficulty,
  getRepairGrade,
  pointInBox,
  seededRng,
  spawnParticles,
  spawnPopup,
  updateParticles,
  updatePopups,
  type Box,
  type FloatingPopup,
  type Particle,
  type Point,
} from './puzzleCanvas';

const CANVAS_W = 640;
const CANVAS_H = 340;

function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

interface SslScenario {
  domain: string;
  typoDomain: string;
  wrongTld: string;
  fingerprint: string;
  decoyFp: string;
  algo: string;
  today: string;
  brokenIdx: number;
  brokenReason: 'expired' | 'revoked' | 'typo';
}

const SSL_SCENARIOS: readonly SslScenario[] = [
  {
    domain: '*.pixeloffice.internal',
    typoDomain: '*.pixel0ffice.internal',
    wrongTld: '*.pixeloffice.net',
    fingerprint: 'A9:4F:1C:7E',
    decoyFp: 'A9:4F:1D:7E',
    algo: 'RSA-4096 / SHA-256',
    today: '2026-12-30',
    brokenIdx: 2,
    brokenReason: 'expired',
  },
  {
    domain: '*.corp.pixelated.io',
    typoDomain: '*.c0rp.pixelated.io',
    wrongTld: '*.corp.pixelated.org',
    fingerprint: '7C:2B:E8:04',
    decoyFp: '7C:2B:E3:04',
    algo: 'ECDSA-P384 / SHA-256',
    today: '2026-12-30',
    brokenIdx: 1,
    brokenReason: 'revoked',
  },
  {
    domain: '*.intranet.pixel.dev',
    typoDomain: '*.lntranet.pixel.dev',
    wrongTld: '*.intranet.pixel.com',
    fingerprint: 'D4:81:6A:F2',
    decoyFp: 'D4:81:6B:F2',
    algo: 'RSA-4096 / SHA-256',
    today: '2026-12-30',
    brokenIdx: 3,
    brokenReason: 'typo',
  },
];

interface CertRecord {
  tab: string;
  cn: string;
  issuer: string;
  validUntil: string;
  status: string;
  sig: string;
}

interface CsrBundle {
  id: string;
  label: string;
  domain: string;
  algo: string;
  fp: string;
  valid: boolean;
  failReason: string;
}

interface TrustNode {
  id: 'root' | 'rogue' | 'inter' | 'revoked' | 'leaf' | 'expired';
  label: string;
  sub: string;
  col: number;
  box: Box;
  center: Point;
  isTrap: boolean;
}

interface TlsCard {
  id: number;
  proto: string;
  tag: string;
  x: number;
  lane: number;
  speed: number;
  isBad: boolean;
  blocked: boolean;
  resolved: boolean;
}

const PHASE_NAMES = [
  '1. Chain Audit',
  '2. CSR & Key',
  '3. Trust Wire',
  '4. Cipher Suite',
  '5. Gateway Order',
  '6. TLS Filter',
] as const;

const PHASE_DRAIN_PER_SEC = [0.85, 0.85, 0.95, 0.85, 0.85, 1.2] as const;

export const renderSslCertBoss: CrisisPuzzleRenderer = ({
  crisisId,
  day,
  hasToolkit,
  container,
  savedState,
  saveState,
  onSolved,
  sfx,
}) => {
  const diff = getDayDifficulty(day, hasToolkit);
  const rng = seededRng(`${crisisId}_${day}_ssl`);
  const scenario = SSL_SCENARIOS[Math.floor(rng() * SSL_SCENARIOS.length)] ?? SSL_SCENARIOS[0]!;

  let phase = clamp(typeof savedState.phase === 'number' ? Math.floor(savedState.phase) : 0, 0, 5);
  let mistakes = Math.max(
    0,
    typeof savedState.mistakes === 'number' ? Math.floor(savedState.mistakes) : 0,
  );
  let failedPct = 0;

  // --- Phase 0: X.509 Certificate Chain Forensics ---
  const certs: CertRecord[] = [
    {
      tab: 'Root CA',
      cn: 'PixelRoot CA G2',
      issuer: 'PixelRoot CA G2 (Self)',
      validUntil: '2034-06-01',
      status: 'ACTIVE',
      sig: 'SHA-256',
    },
    {
      tab: 'Intermediate CA',
      cn: 'PixelOffice Issuing CA',
      issuer: 'PixelRoot CA G2',
      validUntil: '2029-08-15',
      status: scenario.brokenReason === 'revoked' ? 'REVOKED (CRL)' : 'ACTIVE',
      sig: 'SHA-256',
    },
    {
      tab: 'Wildcard Leaf',
      cn: scenario.domain,
      issuer: 'PixelOffice Issuing CA',
      validUntil: scenario.brokenReason === 'expired' ? '2026-12-29' : '2027-09-10',
      status: 'ACTIVE',
      sig: 'SHA-256',
    },
    {
      tab: 'Gateway SAN',
      cn: scenario.brokenReason === 'typo' ? scenario.typoDomain : scenario.domain,
      issuer: 'PixelOffice Issuing CA',
      validUntil: '2028-04-20',
      status: 'ACTIVE',
      sig: 'SHA-256',
    },
  ];
  let selectedCertIdx = 0;

  // --- Phase 1: CSR & Key-Pair Security Audit ---
  const csrBundles: CsrBundle[] = seededShuffle(
    [
      {
        id: 'valid',
        label: 'BUNDLE-A',
        domain: scenario.domain,
        algo: scenario.algo,
        fp: scenario.fingerprint,
        valid: true,
        failReason: '',
      },
      {
        id: 'weak',
        label: 'BUNDLE-B',
        domain: scenario.domain,
        algo: 'RSA-2048 / SHA-1',
        fp: scenario.fingerprint,
        valid: false,
        failReason: 'Deprecated SHA-1 signature algorithm! CA policy requires SHA-256.',
      },
      {
        id: 'domain',
        label: 'BUNDLE-C',
        domain: scenario.wrongTld,
        algo: scenario.algo,
        fp: scenario.fingerprint,
        valid: false,
        failReason: `Domain mismatch! Got ${scenario.wrongTld} instead of ${scenario.domain}.`,
      },
      {
        id: 'fp',
        label: 'BUNDLE-D',
        domain: scenario.domain,
        algo: scenario.algo,
        fp: scenario.decoyFp,
        valid: false,
        failReason: `Key fingerprint mismatch! Expected ${scenario.fingerprint}.`,
      },
    ],
    rng,
  ).map((b, i) => ({ ...b, label: `CSR BUNDLE #${i + 1}` }));
  let selectedCsrId: string | null = null;

  // --- Phase 2: Trust Chain Drag-and-Wire ---
  const buildTrustNodes = (): TrustNode[] => {
    const cols: {
      col: number;
      x: number;
      a: { id: TrustNode['id']; label: string; sub: string; isTrap: boolean };
      b: { id: TrustNode['id']; label: string; sub: string; isTrap: boolean };
    }[] = [
      {
        col: 0,
        x: 42,
        a: { id: 'root', label: 'ROOT CA', sub: 'Trusted G2', isTrap: false },
        b: { id: 'rogue', label: 'ROGUE CA', sub: 'Untrusted', isTrap: true },
      },
      {
        col: 1,
        x: 248,
        a: { id: 'inter', label: 'INTERMEDIATE', sub: 'Active CA', isTrap: false },
        b: { id: 'revoked', label: 'REVOKED INT', sub: 'CRL Listed', isTrap: true },
      },
      {
        col: 2,
        x: 454,
        a: { id: 'leaf', label: 'NEW LEAF', sub: 'SHA-256 OK', isTrap: false },
        b: { id: 'expired', label: 'EXPIRED LEAF', sub: '2026-12-29', isTrap: true },
      },
    ];
    const rowY = [92, 198];
    const out: TrustNode[] = [];
    for (const c of cols) {
      const flip = rng() < 0.5;
      const top = flip ? c.b : c.a;
      const bot = flip ? c.a : c.b;
      [top, bot].forEach((n, rIdx) => {
        const box: Box = { x: c.x, y: rowY[rIdx]!, w: 144, h: 66 };
        out.push({
          ...n,
          col: c.col,
          box,
          center: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
        });
      });
    }
    return out;
  };
  let trustNodes: TrustNode[] = buildTrustNodes();
  let link1Done = false; // root -> inter
  let link2Done = false; // inter -> leaf
  let activeWireFrom: TrustNode['id'] | null = null;
  let draggingWire = false;
  let dragPointerPos: Point = { x: 0, y: 0 };
  let dragStartPos: Point = { x: 0, y: 0 };
  let dragMoved = false;

  const findTrustNode = (id: TrustNode['id']): TrustNode | undefined =>
    trustNodes.find((n) => n.id === id);

  // --- Phase 3: TLS Cipher Suite Switchboard ---
  interface CipherSwitch {
    id: string;
    label: string;
    target: boolean;
    memo: string;
    on: boolean;
  }
  const baseCiphers: Omit<CipherSwitch, 'on'>[] = [
    { id: 'tls10', label: 'TLS 1.0', target: false, memo: 'TLS 1.0: OFF (LEGACY)' },
    { id: 'tls11', label: 'TLS 1.1', target: false, memo: 'TLS 1.1: OFF (LEGACY)' },
    { id: 'tls12', label: 'TLS 1.2', target: true, memo: 'TLS 1.2: ON' },
    { id: 'tls13', label: 'TLS 1.3', target: true, memo: 'TLS 1.3: ON' },
    { id: 'rc4', label: 'RC4-MD5', target: false, memo: 'RC4-MD5: OFF (BROKEN)' },
    { id: 'aes256', label: 'AES-256-GCM', target: true, memo: 'AES-256-GCM: ON' },
  ];
  let cipherSwitches: CipherSwitch[] = [];
  const initCiphers = (): void => {
    cipherSwitches = baseCiphers.map((c) => ({ ...c, on: c.target }));
    const flipIndices = seededShuffle([0, 1, 2, 3, 4, 5], rng).slice(0, 3 + Math.floor(rng() * 2));
    for (const idx of flipIndices) {
      cipherSwitches[idx]!.on = !cipherSwitches[idx]!.target;
    }
  };
  initCiphers();
  const cipherMemoLines = seededShuffle(
    baseCiphers.map((c) => c.memo),
    rng,
  );

  // --- Phase 4: Zero-Downtime Gateway Rollout ---
  const gatewayOrders: readonly string[][] = [
    ['AUTH / SSO', 'MAIL SERVER', 'API GATEWAY', 'EDGE PROXY'],
    ['AUTH / SSO', 'API GATEWAY', 'MAIL SERVER', 'EDGE PROXY'],
    ['AUTH / SSO', 'API GATEWAY', 'EDGE PROXY', 'MAIL SERVER'],
  ];
  const requiredOrder =
    gatewayOrders[Math.floor(rng() * gatewayOrders.length)] ?? gatewayOrders[0]!;
  const deployRules = seededShuffle(
    [
      `${requiredOrder[1]} requires ${requiredOrder[0]}`,
      `${requiredOrder[2]} requires ${requiredOrder[1]}`,
      `${requiredOrder[3]} requires ${requiredOrder[2]}`,
    ],
    rng,
  );
  const gatewayChoices = seededShuffle(requiredOrder, rng);
  let deployedGateways: string[] = [];

  // --- Phase 5: Live HTTPS Handshake Filter ---
  const BAY_BOX: Box = { x: 24, y: 72, w: 592, h: 196 };
  const GATE_X = 250;
  const GATE_W = 156;
  const CARD_W = 136;
  const CARD_H = 66;
  const BLOCK_GOAL = 6;
  let tlsCards: TlsCard[] = [];
  let blockedCount = 0;
  let tlsSpawnTimer = 0.25;
  let tlsNextId = 1;
  let badStreak = 0;
  let goodStreak = 0;

  const resetTlsFilter = (): void => {
    tlsCards = [];
    blockedCount = 0;
    tlsSpawnTimer = 0.25;
    badStreak = 0;
    goodStreak = 0;
  };

  const spawnTlsCard = (): void => {
    let isBad = rng() < 0.64;
    if (goodStreak >= 2) isBad = true;
    if (badStreak >= 3) isBad = false;
    if (isBad) {
      badStreak += 1;
      goodStreak = 0;
    } else {
      goodStreak += 1;
      badStreak = 0;
    }

    const badDefs: readonly { proto: string; tag: string }[] = [
      { proto: 'TLS 1.0', tag: 'DOWNGRADE' },
      { proto: 'TLS 1.2', tag: 'EXPIRED CERT' },
      { proto: 'TLS 1.3', tag: 'SELF-SIGNED' },
    ];
    const picked = isBad
      ? badDefs[Math.floor(rng() * badDefs.length)]!
      : { proto: 'TLS 1.3', tag: 'VALID SNI' };

    const lane0Left = tlsCards.filter((c) => c.lane === 0).reduce((m, c) => Math.min(m, c.x), 999);
    const lane1Left = tlsCards.filter((c) => c.lane === 1).reduce((m, c) => Math.min(m, c.x), 999);
    const lane = lane0Left >= lane1Left ? 0 : 1;
    let speed = (68 + rng() * 14) * diff.speedMult;
    for (const c of tlsCards) {
      if (c.lane === lane) {
        speed = Math.min(speed, c.speed);
      }
    }

    tlsCards.push({
      id: tlsNextId++,
      proto: picked.proto,
      tag: picked.tag,
      x: BAY_BOX.x - CARD_W + 6,
      lane,
      speed,
      isBad,
      blocked: false,
      resolved: false,
    });
  };

  let hint = '';
  let shakeTime = 0;
  let shakeIntensity = 0;
  let disposed = false;
  let rafId = 0;
  let lastTs = performance.now();
  let lastSync = 0;
  const particles: Particle[] = [];
  const popups: FloatingPopup[] = [];

  const persist = (): void => {
    saveState({ phase, mistakes });
  };

  const triggerShake = (intensity: number, duration = 0.26): void => {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  };

  const resetCurrentPhase = (reason: string): void => {
    mistakes += 1;
    failedPct = 0;
    if (phase === 1) {
      selectedCsrId = null;
    } else if (phase === 2) {
      link1Done = false;
      link2Done = false;
      activeWireFrom = null;
      draggingWire = false;
      trustNodes = buildTrustNodes();
    } else if (phase === 3) {
      initCiphers();
    } else if (phase === 4) {
      deployedGateways = [];
    } else if (phase === 5) {
      resetTlsFilter();
    }
    hint = reason;
    sfx.tear();
    triggerShake(9, 0.34);
    spawnPopup(popups, 320, 152, 'PHASE RESET! CHECKPOINT HELD', '#ff9c94', 1.2);
    persist();
    syncUi();
  };

  const advancePhase = (msg: string): void => {
    hint = '';
    failedPct = 0;
    activeWireFrom = null;
    draggingWire = false;
    sfx.lock();
    spawnParticles(particles, 320, 152, 24, ['#5ce079', '#ffe07d', '#79f2d8']);
    spawnPopup(popups, 320, 128, msg, '#85f29f', 1.15);
    if (phase >= 5) {
      persist();
      const { grade } = getRepairGrade(mistakes);
      onSolved({ grade, mistakes });
      return;
    }
    phase += 1;
    if (phase === 5) {
      resetTlsFilter();
    }
    persist();
    syncUi();
  };

  const stepListHtml = PHASE_NAMES.map(
    (label, idx) => `<li class="puzzle-step" data-ssl-step="${idx}">${label}</li>`,
  ).join('');

  container.innerHTML = `
    <ul class="puzzle-step-list">${stepListHtml}</ul>
    <div class="puzzle-banner" data-ssl-banner></div>
    <div class="puzzle-canvas-wrap">
      <canvas class="puzzle-canvas" width="${CANVAS_W}" height="${CANVAS_H}" data-ssl-canvas></canvas>
    </div>
    <div class="puzzle-telemetry" data-ssl-telemetry></div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-ssl-canvas]');
  const ctx = canvas?.getContext('2d');
  const bannerEl = container.querySelector<HTMLElement>('[data-ssl-banner]');
  const telemetryEl = container.querySelector<HTMLElement>('[data-ssl-telemetry]');
  const stepEls = PHASE_NAMES.map((_, i) =>
    container.querySelector<HTMLElement>(`[data-ssl-step="${i}"]`),
  );

  if (!canvas || !ctx || !bannerEl || !telemetryEl) {
    throw new Error('Failed to mount SSL/TLS Cert Meltdown boss puzzle.');
  }

  const syncUi = (): void => {
    stepEls.forEach((el, idx) => {
      el?.classList.toggle('is-done', idx < phase);
      el?.classList.toggle('is-current', idx === phase);
    });
    const prompts = [
      `Inspect all 4 X.509 certs against TODAY ${scenario.today} & ${scenario.domain} — revoke the broken cert!`,
      `Match the CSR bundle with ${scenario.domain}, ${scenario.algo}, and FP ${scenario.fingerprint}!`,
      'Drag (or click-to-wire) the clean trust chain: ROOT CA → INTERMEDIATE → NEW LEAF!',
      'Toggle all 6 TLS cipher switches to match the Compliance Spec, then click APPLY CIPHER POLICY!',
      'Read the 3 dependency rules and deploy all 4 gateways in exact zero-downtime order!',
      'Click (or press Space at the WAF Gate) to BLOCK TLS 1.0 / EXPIRED / SELF-SIGNED — allow TLS 1.3 VALID!',
    ];
    bannerEl.textContent = hint || prompts[phase] || '';
    bannerEl.className = 'puzzle-banner puzzle-banner--danger';
    const { grade } = getRepairGrade(mistakes);
    telemetryEl.innerHTML = `
      <span>Failed HTTPS: <strong>${Math.round(failedPct)}%</strong></span>
      <span>Phase Checkpoint: <strong>${phase + 1} / 6</strong></span>
      <span>Mistakes: <strong>${mistakes}</strong> · Grade: <strong>${grade}</strong></span>
    `;
  };

  // --- Hitboxes ---
  const CERT_TAB_BOX = (i: number): Box => ({ x: 34, y: 84 + i * 52, w: 186, h: 42 });
  const REVOKE_CERT_BTN: Box = { x: 306, y: 266, w: 248, h: 38 };

  const CSR_CARD_BOX = (i: number): Box => ({
    x: i % 2 === 0 ? 24 : 328,
    y: i < 2 ? 102 : 190,
    w: 288,
    h: 78,
  });
  const SIGN_CSR_BTN: Box = { x: 206, y: 278, w: 228, h: 36 };

  const CIPHER_SW_BOX = (i: number): Box => ({
    x: 288 + (i % 2) * 168,
    y: 66 + Math.floor(i / 2) * 68,
    w: 158,
    h: 56,
  });
  const APPLY_CIPHER_BTN: Box = { x: 326, y: 278, w: 248, h: 38 };

  const GW_BTN_BOX = (i: number): Box => ({ x: 338, y: 58 + i * 62, w: 274, h: 48 });

  const tlsCardBox = (card: TlsCard): Box => ({
    x: card.x,
    y: BAY_BOX.y + (card.lane === 0 ? 22 : 108),
    w: CARD_W,
    h: CARD_H,
  });

  // --- Shared Chrome ---
  const drawFailedBar = (): void => {
    ctx.fillStyle = '#10241d';
    ctx.fillRect(24, 12, 592, 20);
    ctx.fillStyle = failedPct > 75 ? '#ff3f34' : failedPct > 45 ? '#f59f3d' : '#40b882';
    ctx.fillRect(26, 14, Math.round(588 * clamp(failedPct / 100, 0, 1)), 16);
    ctx.strokeStyle = '#92e8c0';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 12, 592, 20);
    ctx.fillStyle = '#fff9ed';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`FAILED HTTPS SESSIONS: ${Math.round(failedPct)}%`, 320, 26);
    ctx.textAlign = 'left';
  };

  const drawClueStrip = (): void => {
    if (phase < 1) return;
    ctx.fillStyle = '#122921';
    ctx.fillRect(24, 323, 592, 14);
    ctx.fillStyle = '#92f0c5';
    ctx.font = 'bold 9.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `CASE CLUE — DOMAIN: ${scenario.domain}  ·  FP: ${scenario.fingerprint}  ·  ALGO: ${scenario.algo}`,
      320,
      333,
    );
    ctx.textAlign = 'left';
  };

  // --- Phase Renderers ---
  const drawPhase0 = (): void => {
    ctx.fillStyle = '#13241f';
    ctx.fillRect(24, 42, 206, 276);
    ctx.strokeStyle = '#4c826b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 42, 206, 276);
    drawTag(ctx, 40, 50, 'X.509 CERT CHAIN', '#1a382e', '#ffe399');

    certs.forEach((c, i) => {
      const b = CERT_TAB_BOX(i);
      const sel = selectedCertIdx === i;
      ctx.fillStyle = sel ? '#245242' : '#1b3029';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = sel ? '#ffe07d' : '#4a7564';
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(`${i + 1}. ${c.tab}`, b.x + 12, b.y + 25);
    });

    const cur = certs[selectedCertIdx] ?? certs[0]!;
    ctx.fillStyle = '#142126';
    ctx.fillRect(244, 42, 372, 276);
    ctx.strokeStyle = '#4c826b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(244, 42, 372, 276);
    drawTag(ctx, 258, 50, `INSPECTOR: ${cur.tab.toUpperCase()}`, '#1d3630', '#92f0c5');

    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(`TODAY: ${scenario.today}  ·  TARGET: ${scenario.domain}`, 258, 88);

    const fields: [string, string][] = [
      ['COMMON NAME:', cur.cn],
      ['ISSUED BY:', cur.issuer],
      ['VALID UNTIL:', cur.validUntil],
      ['CRL STATUS:', cur.status],
      ['SIGNATURE:', cur.sig],
    ];
    fields.forEach(([k, v], idx) => {
      const y = 122 + idx * 27;
      ctx.fillStyle = '#1c2f36';
      ctx.fillRect(256, y - 16, 348, 22);
      ctx.fillStyle = '#9ac9b8';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(k, 264, y);
      ctx.fillStyle = '#f2faf6';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(v, 368, y);
    });

    ctx.fillStyle = '#c95046';
    ctx.fillRect(REVOKE_CERT_BTN.x, REVOKE_CERT_BTN.y, REVOKE_CERT_BTN.w, REVOKE_CERT_BTN.h);
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(REVOKE_CERT_BTN.x, REVOKE_CERT_BTN.y, REVOKE_CERT_BTN.w, REVOKE_CERT_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      'REVOKE & REISSUE CERT',
      REVOKE_CERT_BTN.x + REVOKE_CERT_BTN.w / 2,
      REVOKE_CERT_BTN.y + 23,
    );
    ctx.textAlign = 'left';
  };

  const drawPhase1 = (): void => {
    ctx.fillStyle = '#163027';
    ctx.fillRect(24, 42, 592, 48);
    ctx.strokeStyle = '#62bd96';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 42, 592, 48);
    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CA ISSUANCE POLICY — MATCH ALL 3 FIELDS EXACTLY', 320, 60);
    ctx.fillStyle = '#e8fff4';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(
      `${scenario.domain}  ·  ${scenario.algo}  ·  FP ${scenario.fingerprint}`,
      320,
      79,
    );
    ctx.textAlign = 'left';

    csrBundles.forEach((b, i) => {
      const box = CSR_CARD_BOX(i);
      const sel = selectedCsrId === b.id;
      ctx.fillStyle = sel ? '#234f40' : '#182429';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = sel ? '#ffe07d' : '#4a7063';
      ctx.lineWidth = sel ? 3 : 1.5;
      ctx.strokeRect(box.x, box.y, box.w, box.h);

      ctx.fillStyle = '#92f0c5';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(b.label, box.x + 12, box.y + 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(`CN: ${b.domain}`, box.x + 12, box.y + 37);
      ctx.fillStyle = '#dceee6';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(`ALG: ${b.algo}`, box.x + 12, box.y + 53);
      ctx.fillStyle = '#ffe899';
      ctx.fillText(`FP:  ${b.fp}`, box.x + 12, box.y + 68);
    });

    const ready = selectedCsrId !== null;
    ctx.fillStyle = ready ? '#2f8a63' : '#32403c';
    ctx.fillRect(SIGN_CSR_BTN.x, SIGN_CSR_BTN.y, SIGN_CSR_BTN.w, SIGN_CSR_BTN.h);
    ctx.strokeStyle = ready ? '#ffe07d' : '#222b28';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(SIGN_CSR_BTN.x, SIGN_CSR_BTN.y, SIGN_CSR_BTN.w, SIGN_CSR_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SIGN & ISSUE CERT', SIGN_CSR_BTN.x + SIGN_CSR_BTN.w / 2, SIGN_CSR_BTN.y + 22);
    ctx.textAlign = 'left';
  };

  const drawPhase2 = (): void => {
    ctx.fillStyle = '#111f1b';
    ctx.fillRect(24, 42, 592, 274);
    ctx.strokeStyle = '#4d7d68';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 42, 592, 274);
    drawTag(ctx, 42, 52, 'WIRE VALID CHAIN: ROOT CA ▶ INTERMEDIATE ▶ NEW LEAF', '#1a362c', '#ffe399');

    // Completed wires
    if (link1Done) {
      const r = findTrustNode('root')!;
      const it = findTrustNode('inter')!;
      drawSaggingCable(ctx, { x: r.box.x + r.box.w, y: r.center.y }, { x: it.box.x, y: it.center.y }, '#5ce079', '#102418', 12);
    }
    if (link2Done) {
      const it = findTrustNode('inter')!;
      const lf = findTrustNode('leaf')!;
      drawSaggingCable(ctx, { x: it.box.x + it.box.w, y: it.center.y }, { x: lf.box.x, y: lf.center.y }, '#5ce079', '#102418', 12);
    }

    // Active drag / armed wire preview
    if (activeWireFrom && draggingWire) {
      const src = findTrustNode(activeWireFrom);
      if (src) {
        drawSaggingCable(
          ctx,
          { x: src.box.x + src.box.w, y: src.center.y },
          dragPointerPos,
          '#ffe07d',
          '#291f08',
          18,
        );
      }
    }

    // Column arrows hint
    ctx.fillStyle = '#6ba38c';
    ctx.font = 'bold 18px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('▶', 217, 184);
    ctx.fillText('▶', 423, 184);
    ctx.textAlign = 'left';

    // Nodes
    for (const node of trustNodes) {
      const isArmed = activeWireFrom === node.id;
      const isWired =
        (node.id === 'root' && link1Done) ||
        (node.id === 'inter' && (link1Done || link2Done)) ||
        (node.id === 'leaf' && link2Done);

      ctx.fillStyle = isWired ? '#1d4732' : isArmed ? '#4a3d1a' : '#1b2b2e';
      ctx.fillRect(node.box.x, node.box.y, node.box.w, node.box.h);
      ctx.strokeStyle = isWired ? '#5ce079' : isArmed ? '#ffe07d' : '#58787a';
      ctx.lineWidth = isWired || isArmed ? 3 : 2;
      ctx.strokeRect(node.box.x, node.box.y, node.box.w, node.box.h);

      drawLed(ctx, node.box.x + 16, node.box.y + 18, isWired ? 'green' : isArmed ? 'amber' : 'off', 4.5);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.fillText(node.label, node.box.x + 28, node.box.y + 22);
      ctx.fillStyle = '#c2ddd4';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(node.sub, node.box.x + 14, node.box.y + 46);
    }

    ctx.fillStyle = '#b4e8d1';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `LINKS: ${(link1Done ? 1 : 0) + (link2Done ? 1 : 0)} / 2  ·  DRAG OR CLICK SOURCE THEN TARGET`,
      320,
      298,
    );
    ctx.textAlign = 'left';
  };

  const drawPhase3 = (): void => {
    ctx.fillStyle = '#142621';
    ctx.fillRect(24, 42, 248, 274);
    ctx.strokeStyle = '#538a72';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 42, 248, 274);
    drawTag(ctx, 42, 52, 'TLS COMPLIANCE SPEC', '#1d382f', '#ffe399');

    ctx.fillStyle = '#dcf5ea';
    ctx.font = 'bold 11px Consolas, monospace';
    cipherMemoLines.forEach((line, i) => {
      ctx.fillText(`• ${line}`, 36, 108 + i * 32);
    });

    drawTag(ctx, 336, 42, 'CLICK SWITCHES TO TOGGLE ON / OFF', '#152e26', '#92f0c5');
    cipherSwitches.forEach((sw, i) => {
      const b = CIPHER_SW_BOX(i);
      ctx.fillStyle = sw.on ? '#1c422c' : '#3d2020';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = sw.on ? '#5ce079' : '#df5a4f';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      drawLed(ctx, b.x + 18, b.y + 28, sw.on ? 'green' : 'red', 5.5);
      ctx.fillStyle = '#fffdf8';
      ctx.font = 'bold 10.5px Consolas, monospace';
      ctx.fillText(sw.label, b.x + 32, b.y + 24);
      ctx.fillStyle = sw.on ? '#9df2b8' : '#ffb3ac';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(sw.on ? '[ ON  ]' : '[ OFF ]', b.x + 32, b.y + 42);
    });

    ctx.fillStyle = '#3b8c5c';
    ctx.fillRect(APPLY_CIPHER_BTN.x, APPLY_CIPHER_BTN.y, APPLY_CIPHER_BTN.w, APPLY_CIPHER_BTN.h);
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(APPLY_CIPHER_BTN.x, APPLY_CIPHER_BTN.y, APPLY_CIPHER_BTN.w, APPLY_CIPHER_BTN.h);
    ctx.fillStyle = '#fffdf8';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('APPLY CIPHER POLICY', APPLY_CIPHER_BTN.x + APPLY_CIPHER_BTN.w / 2, APPLY_CIPHER_BTN.y + 23);
    ctx.textAlign = 'left';
  };

  const drawPhase4 = (): void => {
    ctx.fillStyle = '#142420';
    ctx.fillRect(24, 44, 296, 268);
    ctx.strokeStyle = '#50826c';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 44, 296, 268);
    drawTag(ctx, 40, 56, 'DEPLOY DEPENDENCY SPEC', '#1b362e', '#ffe399');

    ctx.fillStyle = '#dcf5ea';
    ctx.font = 'bold 10.5px Consolas, monospace';
    deployRules.forEach((r, i) => {
      ctx.fillText(`• ${r}`, 38, 120 + i * 36);
    });
    ctx.fillStyle = '#89bfa8';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(`DEPLOYED: ${deployedGateways.length} / 4`, 38, 250);
    ctx.fillStyle = '#9df2b8';
    ctx.font = 'bold 9.5px Consolas, monospace';
    ctx.fillText(deployedGateways.join(' → ') || '(none)', 38, 272);

    gatewayChoices.forEach((gw, i) => {
      const b = GW_BTN_BOX(i);
      const done = deployedGateways.includes(gw);
      ctx.fillStyle = done ? '#1c422c' : '#1f3033';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = done ? '#5ce079' : '#588278';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = done ? '#9df2b8' : '#f2faf6';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(done ? `${gw} ✓` : gw, b.x + b.w / 2, b.y + 28);
      ctx.textAlign = 'left';
    });
  };

  const drawPhase5 = (): void => {
    ctx.fillStyle = '#132b22';
    ctx.fillRect(24, 40, 592, 24);
    ctx.strokeStyle = '#53a682';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 40, 592, 24);
    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `BLOCK: TLS 1.0 / EXPIRED / SELF-SIGNED  ·  ALLOW: TLS 1.3 VALID  ·  BLOCKED: ${blockedCount} / ${BLOCK_GOAL}`,
      320,
      56,
    );
    ctx.textAlign = 'left';

    ctx.save();
    ctx.beginPath();
    ctx.rect(BAY_BOX.x, BAY_BOX.y, BAY_BOX.w, BAY_BOX.h);
    ctx.clip();

    ctx.fillStyle = '#101a1c';
    ctx.fillRect(BAY_BOX.x, BAY_BOX.y, BAY_BOX.w, BAY_BOX.h);

    ctx.fillStyle = 'rgba(64, 184, 130, 0.14)';
    ctx.fillRect(GATE_X, BAY_BOX.y, GATE_W, BAY_BOX.h);
    ctx.strokeStyle = '#5ce09a';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(GATE_X, BAY_BOX.y + 1, GATE_W, BAY_BOX.h - 2);
    ctx.setLineDash([]);

    ctx.strokeStyle = '#243c38';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(BAY_BOX.x, BAY_BOX.y + 98);
    ctx.lineTo(BAY_BOX.x + BAY_BOX.w, BAY_BOX.y + 98);
    ctx.stroke();

    for (const card of tlsCards) {
      const b = tlsCardBox(card);
      const isBlocked = card.blocked;
      ctx.fillStyle = isBlocked ? '#4f2222' : '#1f2e33';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = isBlocked ? '#ff6b61' : '#5f8782';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.fillText(card.proto, b.x + 10, b.y + 24);
      ctx.fillStyle = isBlocked ? '#ffb3ac' : '#ffe899';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(isBlocked ? 'BLOCKED ✕' : card.tag, b.x + 10, b.y + 48);
    }

    ctx.restore();

    ctx.strokeStyle = '#4c826b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(BAY_BOX.x, BAY_BOX.y, BAY_BOX.w, BAY_BOX.h);

    ctx.fillStyle = '#b4e8d1';
    ctx.font = 'bold 10.5px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      'CLICK ANY BAD HANDSHAKE  OR  PRESS SPACE AT THE WAF GATE',
      320,
      298,
    );
    ctx.textAlign = 'left';
  };

  // --- Phase Logic ---
  const checkCsrBundle = (): void => {
    const bundle = csrBundles.find((b) => b.id === selectedCsrId);
    if (!bundle) return;
    if (bundle.valid) {
      advancePhase('CERT SIGNED & ISSUED!');
    } else {
      mistakes += 1;
      failedPct = Math.min(100, failedPct + 10);
      hint = bundle.failReason;
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 320, 266, 'BAD CSR (+10%)', '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const attemptTrustWire = (fromId: TrustNode['id'], toId: TrustNode['id']): void => {
    if (fromId === toId) return;
    const dst = findTrustNode(toId);
    const pt = dst?.center ?? { x: 320, y: 170 };

    if (fromId === 'root' && toId === 'inter') {
      if (link1Done) {
        spawnPopup(popups, pt.x, pt.y - 16, 'ALREADY LINKED', '#ffe07d', 0.7);
        return;
      }
      link1Done = true;
      sfx.hit(1);
      spawnParticles(particles, pt.x, pt.y, 14, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, pt.x, pt.y - 16, 'ROOT → INTER OK!', '#85f29f', 0.85);
      if (link1Done && link2Done) advancePhase('TRUST CHAIN WIRED!');
      return;
    }
    if (fromId === 'inter' && toId === 'leaf') {
      if (link2Done) {
        spawnPopup(popups, pt.x, pt.y - 16, 'ALREADY LINKED', '#ffe07d', 0.7);
        return;
      }
      link2Done = true;
      sfx.hit(2);
      spawnParticles(particles, pt.x, pt.y, 14, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, pt.x, pt.y - 16, 'INTER → LEAF OK!', '#85f29f', 0.85);
      if (link1Done && link2Done) advancePhase('TRUST CHAIN WIRED!');
      return;
    }

    mistakes += 1;
    failedPct = Math.min(100, failedPct + 9);
    if (fromId === 'root' && toId === 'leaf') {
      hint = 'Cannot skip the Intermediate CA! Wire ROOT CA → INTERMEDIATE → NEW LEAF.';
    } else if (
      fromId === 'rogue' ||
      toId === 'rogue' ||
      fromId === 'revoked' ||
      toId === 'revoked' ||
      fromId === 'expired' ||
      toId === 'expired'
    ) {
      hint = 'Untrusted/revoked/expired node rejected! Use ROOT CA, INTERMEDIATE, and NEW LEAF only.';
    } else {
      hint = 'Wrong trust direction! Wire left-to-right: ROOT CA → INTERMEDIATE → NEW LEAF.';
    }
    sfx.miss();
    triggerShake(7, 0.25);
    spawnPopup(popups, pt.x, pt.y - 16, 'BAD LINK (+9%)', '#ff9c94', 0.9);
    persist();
    syncUi();
  };

  const checkCiphers = (): void => {
    const wrongCount = cipherSwitches.filter((sw) => sw.on !== sw.target).length;
    if (wrongCount === 0) {
      advancePhase('CIPHERS HARDENED!');
    } else {
      mistakes += 1;
      failedPct = Math.min(100, failedPct + 9);
      hint = `${wrongCount} cipher switch(es) still violate the TLS Compliance Spec!`;
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, 450, 266, `${wrongCount} MISMATCH (+9%)`, '#ff9c94', 0.9);
      persist();
      syncUi();
    }
  };

  const blockTlsCard = (card: TlsCard): void => {
    if (card.blocked || card.resolved) return;
    const b = tlsCardBox(card);
    if (card.isBad) {
      card.blocked = true;
      blockedCount += 1;
      sfx.hit(blockedCount);
      spawnParticles(particles, b.x + b.w / 2, b.y + b.h / 2, 14, ['#5ce079', '#ffe07d']);
      spawnPopup(popups, b.x + b.w / 2, b.y - 6, `BLOCKED ${blockedCount}/${BLOCK_GOAL}!`, '#85f29f', 0.85);
      if (blockedCount >= BLOCK_GOAL) {
        advancePhase('HTTPS SECURED!');
        return;
      }
      syncUi();
    } else {
      card.resolved = true;
      mistakes += 1;
      failedPct = Math.min(100, failedPct + 9);
      hint = 'Dropped valid TLS 1.3 traffic! Only block TLS 1.0, EXPIRED, or SELF-SIGNED.';
      sfx.miss();
      triggerShake(7, 0.25);
      spawnPopup(popups, b.x + b.w / 2, b.y - 6, 'REAL TRAFFIC DROPPED! (+9%)', '#ff9c94', 0.95);
      persist();
      syncUi();
    }
  };

  const blockGateCard = (): void => {
    const gateCenter = GATE_X + GATE_W / 2;
    const target = tlsCards
      .filter((c) => !c.blocked && !c.resolved)
      .filter((c) => {
        const mid = c.x + CARD_W / 2;
        return mid >= GATE_X - 24 && mid <= GATE_X + GATE_W + 24;
      })
      .sort((a, b) => {
        if (a.isBad !== b.isBad) return a.isBad ? -1 : 1;
        return Math.abs(a.x + CARD_W / 2 - gateCenter) - Math.abs(b.x + CARD_W / 2 - gateCenter);
      })[0];
    if (target) blockTlsCard(target);
  };

  // --- Loop ---
  const update = (dt: number): void => {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }
    updateParticles(particles, dt);
    updatePopups(popups, dt);

    const drain = PHASE_DRAIN_PER_SEC[phase] ?? 0.9;
    failedPct = Math.min(100, failedPct + drain * dt);
    if (failedPct >= 100) {
      resetCurrentPhase('Failed HTTPS hit 100%! Phase reset — checkpoint saved.');
      return;
    }

    if (phase === 5) {
      tlsSpawnTimer -= dt;
      if (tlsSpawnTimer <= 0) {
        spawnTlsCard();
        tlsSpawnTimer = clamp(2.15 - blockedCount * 0.08, 1.35, 2.2);
      }
      const nextCards: TlsCard[] = [];
      for (const card of tlsCards) {
        card.x += card.speed * dt;
        if (card.x > BAY_BOX.x + BAY_BOX.w + 8) {
          if (!card.blocked && !card.resolved) {
            if (card.isBad) {
              mistakes += 1;
              failedPct = Math.min(100, failedPct + 9);
              hint = `${card.proto} (${card.tag}) slipped through! Block weak/expired/self-signed handshakes.`;
              sfx.miss();
              triggerShake(6, 0.22);
              spawnPopup(popups, 540, 160, 'BAD TLS BREACHED (+9%)', '#ff9c94', 0.9);
              persist();
            } else {
              spawnPopup(popups, 548, 160, '200 OK ✓', '#85f29f', 0.75);
            }
            syncUi();
          }
          continue;
        }
        nextCards.push(card);
      }
      tlsCards = nextCards;
    }

    if (performance.now() - lastSync >= 140) {
      lastSync = performance.now();
      syncUi();
    }
  };

  const renderFrame = (ts: number): void => {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05);
    lastTs = ts;
    update(dt);
    if (disposed) return;

    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }
    ctx.fillStyle = '#0d1a16';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawFailedBar();
    if (phase === 0) drawPhase0();
    else if (phase === 1) drawPhase1();
    else if (phase === 2) drawPhase2();
    else if (phase === 3) drawPhase3();
    else if (phase === 4) drawPhase4();
    else drawPhase5();
    drawClueStrip();
    drawParticles(ctx, particles);
    drawPopups(ctx, popups);
    ctx.restore();

    rafId = window.requestAnimationFrame(renderFrame);
  };

  // --- Events ---
  const onPointerDown = (event: PointerEvent): void => {
    const pt = getCanvasPoint(canvas, event);
    hint = '';

    if (phase === 0) {
      certs.forEach((_, i) => {
        if (pointInBox(pt, CERT_TAB_BOX(i))) {
          selectedCertIdx = i;
          sfx.hit(0);
        }
      });
      if (pointInBox(pt, REVOKE_CERT_BTN)) {
        if (selectedCertIdx === scenario.brokenIdx) {
          advancePhase('BROKEN CERT REVOKED!');
        } else {
          mistakes += 1;
          failedPct = Math.min(100, failedPct + 11);
          hint =
            selectedCertIdx === 0
              ? 'Never revoke Root CA! Inspect Intermediate, Leaf, and Gateway SAN carefully.'
              : `${certs[selectedCertIdx]!.tab} is valid — check dates, CRL status, and exact domain spelling!`;
          sfx.miss();
          triggerShake(7, 0.25);
          spawnPopup(popups, 430, 256, 'VALID CERT! (+11%)', '#ff9c94', 0.9);
          persist();
          syncUi();
        }
      }
      return;
    }

    if (phase === 1) {
      csrBundles.forEach((b, i) => {
        if (pointInBox(pt, CSR_CARD_BOX(i))) {
          selectedCsrId = b.id;
          sfx.hit(0);
        }
      });
      if (pointInBox(pt, SIGN_CSR_BTN)) {
        checkCsrBundle();
      }
      return;
    }

    if (phase === 2) {
      const hitNode = trustNodes.find((n) => pointInBox(pt, n.box));
      if (!hitNode) {
        activeWireFrom = null;
        draggingWire = false;
        return;
      }
      if (activeWireFrom === hitNode.id) {
        activeWireFrom = null;
        draggingWire = false;
        return;
      }
      if (activeWireFrom && activeWireFrom !== hitNode.id) {
        const isTrapNode = (id: TrustNode['id']): boolean =>
          id === 'rogue' || id === 'revoked' || id === 'expired';
        if (isTrapNode(activeWireFrom) && !isTrapNode(hitNode.id)) {
          activeWireFrom = hitNode.id;
          draggingWire = true;
          dragStartPos = pt;
          dragPointerPos = pt;
          dragMoved = false;
          canvas.setPointerCapture(event.pointerId);
          sfx.hit(0);
          return;
        }
        const fromId = activeWireFrom;
        activeWireFrom = null;
        draggingWire = false;
        attemptTrustWire(fromId, hitNode.id);
        return;
      }
      activeWireFrom = hitNode.id;
      draggingWire = true;
      dragStartPos = pt;
      dragPointerPos = pt;
      dragMoved = false;
      canvas.setPointerCapture(event.pointerId);
      sfx.hit(0);
      return;
    }

    if (phase === 3) {
      for (let i = 0; i < cipherSwitches.length; i += 1) {
        if (pointInBox(pt, CIPHER_SW_BOX(i))) {
          cipherSwitches[i]!.on = !cipherSwitches[i]!.on;
          sfx.hit(0);
          return;
        }
      }
      if (pointInBox(pt, APPLY_CIPHER_BTN)) {
        checkCiphers();
      }
      return;
    }

    if (phase === 4) {
      for (let i = 0; i < gatewayChoices.length; i += 1) {
        if (pointInBox(pt, GW_BTN_BOX(i))) {
          const gw = gatewayChoices[i]!;
          if (deployedGateways.includes(gw)) return;
          const expected = requiredOrder[deployedGateways.length];
          if (gw === expected) {
            deployedGateways.push(gw);
            sfx.hit(deployedGateways.length);
            if (deployedGateways.length >= 4) {
              advancePhase('GATEWAYS UPDATED!');
              return;
            }
            syncUi();
          } else {
            mistakes += 1;
            failedPct = Math.min(100, failedPct + 9);
            deployedGateways = [];
            hint = `TLS MISMATCH! ${gw} deployed before its dependency — sequence reset.`;
            sfx.tear();
            triggerShake(8, 0.28);
            spawnPopup(popups, 320, 152, 'CASCADE RESET (+9%)', '#ff9c94', 0.95);
            persist();
            syncUi();
          }
          return;
        }
      }
      return;
    }

    // Phase 5: click directly on an active handshake card (clipped to BAY_BOX)
    if (!pointInBox(pt, BAY_BOX)) return;
    for (let i = tlsCards.length - 1; i >= 0; i -= 1) {
      const card = tlsCards[i]!;
      if (!card.blocked && !card.resolved && pointInBox(pt, tlsCardBox(card))) {
        blockTlsCard(card);
        return;
      }
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (phase !== 2 || !draggingWire) return;
    const pt = getCanvasPoint(canvas, event);
    dragPointerPos = pt;
    if (Math.hypot(pt.x - dragStartPos.x, pt.y - dragStartPos.y) > 8) {
      dragMoved = true;
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    if (phase !== 2 || !draggingWire) return;
    draggingWire = false;
    if (!dragMoved || !activeWireFrom) return;
    const pt = getCanvasPoint(canvas, event);
    const targetNode = trustNodes.find((n) => pointInBox(pt, n.box));
    if (targetNode && targetNode.id !== activeWireFrom) {
      const fromId = activeWireFrom;
      activeWireFrom = null;
      attemptTrustWire(fromId, targetNode.id);
    }
  };

  const onPointerCancel = (event: PointerEvent): void => {
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    draggingWire = false;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (phase === 1 && event.code === 'Enter') {
      event.preventDefault();
      checkCsrBundle();
      return;
    }
    if (phase === 5 && event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      blockGateCard();
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);
  syncUi();
  rafId = window.requestAnimationFrame(renderFrame);

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('keydown', onKeyDown);
  };
};
