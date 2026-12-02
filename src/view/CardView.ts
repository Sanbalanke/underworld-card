import Phaser from 'phaser'
import { L } from './layout.ts'
import { FACTION_COLORS } from './presentation.ts'

export interface CardVM {
  id: string; name: string; faction: string; cls: string
  level: number; atk: number; hp: number; maxHp: number
  xp: number; xpMax: number
  artifact: string | null
  traitActive: boolean
  locked?: boolean
}

const ART_COLOR: Record<string, number> = {
  vitality: 0x5ac26f, sharpening: 0xe8b34b, regeneration: 0x4cc3ff, thorns: 0xe0453a,
}

export class CardView extends Phaser.GameObjects.Container {
  private g!: Phaser.GameObjects.Graphics
  private texts: Phaser.GameObjects.Text[] = []

  constructor(scene: Phaser.Scene, x: number, y: number, vm: CardVM, scale = 1) {
    super(scene, x, y)
    this.setScale(scale)
    scene.add.existing(this)
    this.build(vm)
  }

  refresh(vm: CardVM) { this.removeAll(true); this.texts = []; this.build(vm) }

  private txt(x: number, y: number, s: string, size: string, color: number, family: string = L.family.sans, origin = 0.5) {
    const t = this.scene.add.text(x, y, s, { fontFamily: family, fontSize: size, color: '#' + color.toString(16).padStart(6, '0') })
    t.setOrigin(origin); this.add(t); this.texts.push(t); return t
  }

  private build(vm: CardVM) {
    const W = L.cardW, H = L.cardH
    const col = FACTION_COLORS[vm.faction as keyof typeof FACTION_COLORS] ?? 0x7b6cf6
    this.g = this.scene.add.graphics(); this.add(this.g)
    const g = this.g

    g.fillStyle(L.color.surface, 1); g.fillRoundedRect(0, 0, W, H, 16)
    g.lineStyle(4, col, 1); g.strokeRoundedRect(2, 2, W - 4, H - 4, 14)
    g.fillStyle(col, 0.16); g.fillRoundedRect(12, 12, W - 24, H - 24, 10)
    g.lineStyle(1.5, col, 0.25)
    g.strokeCircle(W / 2, 180, 70); g.strokeCircle(W / 2, 180, 50); g.strokeCircle(W / 2, 180, 30)

    this.emblem(g, vm.cls, W / 2, 180, 1.5, col)

    g.fillStyle(L.color.bg, 0.8); g.fillRoundedRect(18, 18, 130, 26, 6)
    this.txt(28, 31, vm.name, L.font.cardName, L.color.ink, L.family.serif, 0)

    const fx = W - 42, fy = 42
    if (vm.traitActive && !vm.locked) {
      for (let r = 34; r >= 24; r -= 3) { g.fillStyle(col, 0.10); g.fillCircle(fx, fy, r) }
    }
    g.fillStyle(L.color.bg, 1); g.fillCircle(fx, fy, 24)
    g.lineStyle(3, col, 1); g.strokeCircle(fx, fy, 24)
    this.factionIcon(g, vm.faction, fx, fy, col)

    for (let i = 1; i <= 3; i++) {
      const dx = fx + (i - 2) * 16
      g.fillStyle(i <= vm.level ? L.color.gold : L.color.line, 1); g.fillCircle(dx, 80, 6)
      g.lineStyle(1.5, i <= vm.level ? 0xf4e3a8 : L.color.overlay, 1); g.strokeCircle(dx, 80, 6)
    }

    g.fillStyle(L.color.bg, 0.85); g.fillRoundedRect(12, 300, W - 24, 52, 8)
    this.emblem(g, vm.cls, 40, 326, 0.32, col)
    this.txt(100, 326, String(vm.atk), L.font.cardNum, L.color.ink, L.family.sans, 0)
    this.txt(164, 326, String(Math.max(vm.hp, 0)), L.font.cardNum, L.color.ink, L.family.sans, 0)
    this.artifactIcon(g, vm.artifact, 246, 326)

    const hpR = Phaser.Math.Clamp(vm.hp / vm.maxHp, 0, 1)
    g.fillStyle(L.color.overlay, 1); g.fillRoundedRect(20, 362, W - 40, 12, 6)
    g.fillStyle(hpR > 0.5 ? L.color.success : hpR > 0.25 ? L.color.warning : L.color.danger, 1)
    g.fillRoundedRect(20, 362, (W - 40) * hpR, 12, 6)
    const xpR = Phaser.Math.Clamp(vm.xp / vm.xpMax, 0, 1)
    g.fillStyle(L.color.overlay, 1); g.fillRoundedRect(20, 382, W - 40, 10, 5)
    g.fillStyle(L.color.xp, 0.9); g.fillRoundedRect(20, 382, (W - 40) * xpR, 10, 5)

    if (vm.locked) {
      g.fillStyle(L.color.bg, 0.72); g.fillRoundedRect(12, 12, W - 24, H - 24, 10)
      g.lineStyle(5, L.color.mute, 1)
      g.beginPath(); g.moveTo(40, 120); g.lineTo(W - 40, 260); g.strokePath()
      g.beginPath(); g.moveTo(W - 40, 120); g.lineTo(40, 260); g.strokePath()
      g.fillStyle(L.color.gold, 1); g.fillRoundedRect(W / 2 - 16, 176, 32, 26, 5)
      g.lineStyle(4, L.color.gold, 1); g.strokeCircle(W / 2, 172, 12)
      this.txt(W / 2, 300, 'Цепи не сняты', L.font.small, L.color.dim)
    }
    this.setSize(W, H)
  }

  private emblem(g: Phaser.GameObjects.Graphics, cls: string, cx: number, cy: number, s: number, col: number) {
    g.lineStyle(6 * s, col, 1)
    const P = (x: number, y: number) => [cx + (x - 50) * s, cy + (y - 50) * s] as const
    const line = (a: readonly [number, number], b: readonly [number, number]) => {
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokePath()
    }
    if (cls === 'warrior') { line(P(50, 15), P(50, 85)); g.fillStyle(col, 1); g.fillTriangle(...P(50, 25), ...P(26, 48), ...P(50, 40)); g.fillTriangle(...P(50, 25), ...P(74, 48), ...P(50, 40)) }
    else if (cls === 'archer') { line(P(30, 15), P(30, 85)); line(P(30, 50), P(78, 50)); line(P(78, 50), P(66, 42)); line(P(78, 50), P(66, 58)) }
    else if (cls === 'mage') { g.fillStyle(col, 1); g.fillCircle(cx, cy, 18 * s); g.fillTriangle(...P(50, 12), ...P(56, 40), ...P(44, 40)) }
    else if (cls === 'rider') { line(P(25, 80), P(40, 45)); line(P(40, 45), P(55, 60)); line(P(55, 60), P(70, 25)); line(P(25, 80), P(75, 80)) }
    else { g.fillStyle(col, 1); g.fillTriangle(...P(25, 70), ...P(50, 30), ...P(75, 70)); g.fillRect(cx - 25 * s, cy + 24 * s, 50 * s, 8 * s) }
  }

  private factionIcon(g: Phaser.GameObjects.Graphics, f: string, cx: number, cy: number, col: number) {
    g.fillStyle(col, 1)
    if (f === 'light') { g.fillCircle(cx, cy, 9); g.lineStyle(3, col, 1); for (let a = 0; a < 8; a++) { const r = a * Math.PI / 4; g.beginPath(); g.moveTo(cx + 13 * Math.cos(r), cy + 13 * Math.sin(r)); g.lineTo(cx + 18 * Math.cos(r), cy + 18 * Math.sin(r)); g.strokePath() } }
    else if (f === 'darkness') { g.fillCircle(cx, cy, 12); g.fillStyle(L.color.bg, 1); g.fillCircle(cx + 6, cy - 3, 10) }
    else if (f === 'horde') { g.fillTriangle(cx - 10, cy - 10, cx - 2, cy - 10, cx - 8, cy + 12); g.fillTriangle(cx + 10, cy - 10, cx + 2, cy - 10, cx + 8, cy + 12) }
    else { g.fillTriangle(cx - 10, cy - 6, cx, cy + 12, cx - 4, cy - 10); g.fillTriangle(cx + 10, cy - 6, cx, cy + 12, cx + 4, cy - 10) }
  }

  private artifactIcon(g: Phaser.GameObjects.Graphics, a: string | null, cx: number, cy: number) {
    if (!a) { g.lineStyle(2, L.color.mute, 1); g.strokeCircle(cx, cy, 9); return }
    const col = ART_COLOR[a] ?? L.color.xp
    g.fillStyle(col, 1)
    if (a === 'vitality') { g.fillCircle(cx - 4, cy - 3, 5); g.fillCircle(cx + 4, cy - 3, 5); g.fillTriangle(cx - 9, cy - 1, cx + 9, cy - 1, cx, cy + 10) }
    else if (a === 'sharpening') { g.fillTriangle(cx, cy - 12, cx + 6, cy + 4, cx - 6, cy + 4); g.fillTriangle(cx, cy + 12, cx + 6, cy + 4, cx - 6, cy + 4) }
    else if (a === 'regeneration') { g.lineStyle(4, col, 1); g.strokeCircle(cx, cy, 8); g.fillTriangle(cx + 8, cy - 10, cx + 8, cy - 2, cx, cy - 4) }
    else { g.fillTriangle(cx - 10, cy + 8, cx - 6, cy - 6, cx - 2, cy + 8); g.fillTriangle(cx - 2, cy + 8, cx + 2, cy - 10, cx + 6, cy + 8); g.fillTriangle(cx + 6, cy + 8, cx + 10, cy - 4, cx + 14, cy + 8) }
  }
}
