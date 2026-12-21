export const VIEW = { W: 1920, H: 1080 } as const

/** Full-size duel card footprint shared by CardViews, control and intent. */
const FULL_CARD_W = 300
const FULL_CARD_H = 420

/** Soft shadow for labels drawn directly over scene art (UI-04). */
export const TEXT_SHADOW = {
  offsetX: 0,
  offsetY: 2,
  color: '#05030a',
  blur: 6,
  fill: true,
} as const

export const L = {
  margin: 32,
  /** Small gutter between the game area and the right-side panels. */
  edge: 12,
  gap: 16,
  headerH: 96,
  /** Inner left/right padding of the large framed panels. */
  panelPad: 48,
  /** Canonical card scale shared by the squad and dungeon rosters. */
  squadCardScale: 0.7,
  panelW: 430,
  cardW: FULL_CARD_W,
  cardH: FULL_CARD_H,
  /** CBT-07: one footprint for both duel panels and both CardViews. */
  controlCardW: FULL_CARD_W,
  controlCardH: FULL_CARD_H,
  intentCardW: FULL_CARD_W,
  intentCardH: FULL_CARD_H,
  /** Action-row cards: 8×216 + 7×10 = 1798, exactly the 1920 row width. */
  actionCardW: 216,
  actionCardH: 310,
  actionCardGap: 10,
  dieSize: 58,
  miniDieSize: 34,
  factionIconSize: 24,
  speedPipSize: 20,
  artifactIconSize: 10,
  /** Shared meter tokens: player stamina, enemy stamina and Break pips. */
  meter: {
    labelSize: '13px',
    pipH: 18,
    pipGap: 4,
    breakGap: 8,
    radius: 5,
    strokeWidth: 1.5,
  },
  /** Shared header controls so help/speed/RU/EN/mute sit on one baseline. */
  headerBtnH: 44,
  headerCenterY: 38,
  headerBtnGap: 12,
  headerToggleGap: 8,
  cellW: 320,
  cellH: 460,
  font: {
    title: '30px', h2: '20px', body: '16px', small: '13px', tiny: '11px',
    cardName: '15px', cardNum: '20px',
    actionTitle: '20px', actionMeta: '13px', actionDesc: '14px', actionPreview: '16px',
  },
  family: { serif: 'Georgia, serif', sans: 'Arial, sans-serif', mono: 'Consolas, monospace' },
  color: {
    bg: 0x0d0a14, surface: 0x171322, surface2: 0x1d1930, overlay: 0x241d3a,
    line: 0x352f4d, ink: 0xf4efe8, dim: 0xa79fc4, mute: 0x6f6790,
    gold: 0xd9b45a, xp: 0x4cc3ff, success: 0x5ac26f, warning: 0xe0a63c, danger: 0xd9534f,
    accent: 0x5a49b8,
    /** Muted pair for the class-matrix hints under dungeon cards. */
    matrixStrong: 0x8fbf8a, matrixWeak: 0xcf8a86,
  },
  /** Shared outline-button tokens (UI-02). */
  button: {
    radius: 10,
    strokeWidth: 2,
    fillAlpha: 0.08,
    hoverFillAlpha: 0.16,
    pressScale: 0.97,
    glowAlpha: 0.28,
    focusAlpha: 0.9,
  },
  /** Shared panel frame tokens used by overlays and fixed side panels. */
  panel: {
    radius: 14,
    strokeWidth: 2,
    strongStrokeWidth: 3,
  },
  /** Custom scrollbar palette; browser defaults are never visible. */
  scroll: {
    width: 6,
    track: 0x241d3a,
    thumb: 0xd9b45a,
    thumbHover: 0xf4e3a8,
  },
  /** Shared motion tokens for scene changes and overlay reveals. */
  motion: {
    sceneFadeMs: 180,
    overlayFadeMs: 170,
    overlayScaleFrom: 0.985,
  },
  background: {
    /** Large panels are nearly opaque so bright art never hurts readability. */
    panelAlpha: 0.92,
  },
} as const

export const cols = (density: number) => density
export const gridX = (i: number, density: number) =>
  L.margin + (i % density) * (L.cellW + L.gap)
export const gridY = (i: number, density: number) =>
  L.headerH + L.margin + Math.floor(i / density) * (L.cellH + L.gap)
