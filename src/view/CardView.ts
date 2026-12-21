import Phaser from 'phaser'
import { combatSpeed } from '../engine/combat.ts'
import type { CombatClass } from '../engine/types.ts'
import { cardName as localizedCardName, t } from '../i18n.ts'
import {
  CARD_NAME_PLATE,
  CARD_STAT_COLUMNS,
  cardArtRect,
  cardNameMaxWidth,
  cardNamePlateRect,
  ellipsize,
  textOrigin,
} from './cardLayout.ts'
import { cardArtFitTexture } from './cardArt.ts'
import { L } from './layout.ts'
import { FACTION_COLORS } from './presentation.ts'

export interface CardVM {
  id: string; name: string; faction: string; cls: string
  level: number; atk: number; hp: number; maxHp: number
  dmg?: [number, number]; speed?: number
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

  /**
   * Phaser offsets a container hit area by its display origin while the card
   * graphics start at (0, 0). Without this correction the clickable rectangle
   * sits up-left of the visible card and overlaps header navigation.
   */
  override setInteractive(
    hitArea?: Phaser.Types.Input.InputConfiguration | Phaser.Geom.Rectangle,
    callback?: Phaser.Types.Input.HitAreaCallback,
    dropZone?: boolean,
  ): this {
    super.setInteractive(hitArea as never, callback, dropZone)

    if (this.input?.hitArea instanceof Phaser.Geom.Rectangle) {
      this.input.hitArea.x = this.displayOriginX
      this.input.hitArea.y = this.displayOriginY
    }

    return this
  }

  private txt(x: number, y: number, s: string, size: string, color: number, family: string = L.family.sans, origin = 0.5) {
    const t = this.scene.add.text(x, y, s, { fontFamily: family, fontSize: size, color: '#' + color.toString(16).padStart(6, '0') })
    t.setOrigin(origin); this.add(t); this.texts.push(t); return t
  }

  private build(vm: CardVM) {
    const W = L.cardW, H = L.cardH
    const col = FACTION_COLORS[vm.faction as keyof typeof FACTION_COLORS] ?? 0x7b6cf6

    // Background stays behind the optional illustration; every later graphic
    // (name plate, stats, chains) is drawn into `g` above it.
    const bg = this.scene.add.graphics(); this.add(bg)
    bg.fillStyle(L.color.surface, 1); bg.fillRoundedRect(0, 0, W, H, 16)
    bg.lineStyle(4, col, 1); bg.strokeRoundedRect(2, 2, W - 4, H - 4, 14)
    bg.fillStyle(col, 0.16); bg.fillRoundedRect(12, 12, W - 24, H - 24, 10)

    const hasArt = this.addArtwork(vm)

    this.g = this.scene.add.graphics(); this.add(this.g)
    const g = this.g

    if (!hasArt) {
      g.lineStyle(1.5, col, 0.25)
      g.strokeCircle(W / 2, 180, 70); g.strokeCircle(W / 2, 180, 50); g.strokeCircle(W / 2, 180, 30)
      this.emblem(g, vm.cls, W / 2, 180, 1.5, col)
    }

    const plate = cardNamePlateRect()
    g.fillStyle(L.color.bg, 0.8)
    g.fillRoundedRect(plate.x, plate.y, plate.width, plate.height, 6)
    const displayName = localizedCardName(vm.id, vm.name)
    const name = this.txt(
      plate.x + CARD_NAME_PLATE.padding,
      plate.y + plate.height / 2,
      displayName,
      L.font.cardName,
      L.color.ink,
      L.family.serif,
      0,
    )
    name.setOrigin(0, 0.5)
    name.setText(
      ellipsize(displayName, cardNameMaxWidth(), (value) => {
        name.setText(value)
        return name.width
      }),
    )

    const fx = W - 42, fy = 42
    const factionR = L.factionIconSize
    if (vm.traitActive && !vm.locked) {
      for (let r = factionR + 10; r >= factionR; r -= 3) {
        g.fillStyle(col, 0.10); g.fillCircle(fx, fy, r)
      }
    }
    g.fillStyle(L.color.bg, 1); g.fillCircle(fx, fy, factionR)
    g.lineStyle(3, col, 1); g.strokeCircle(fx, fy, factionR)
    drawFactionIcon(g, vm.faction, fx, fy, col)

    for (let i = 1; i <= 3; i++) {
      const dx = fx + (i - 2) * 16
      g.fillStyle(i <= vm.level ? L.color.gold : L.color.line, 1); g.fillCircle(dx, 80, 6)
      g.lineStyle(1.5, i <= vm.level ? 0xf4e3a8 : L.color.overlay, 1); g.strokeCircle(dx, 80, 6)
    }

    g.fillStyle(L.color.bg, 0.85); g.fillRoundedRect(12, 300, W - 24, 52, 8)
    const stat = CARD_STAT_COLUMNS
    const rowY = 326
    if (vm.locked) {
      // Locked bosses keep the exact same fixed columns as owned cards: the
      // glyph, attack, health, speed and artifact cells all show "?".
      const glyph = stat.glyph
      const attack = stat.attack
      const health = stat.health
      const speed = stat.speed
      const artifact = stat.artifact
      this.txt(glyph.x, rowY, '?', L.font.cardNum, L.color.ink, L.family.sans, textOrigin(glyph.align))
      this.txt(attack.x, rowY, '?', L.font.cardNum, L.color.ink, L.family.sans, textOrigin(attack.align))
      this.txt(health.x, rowY, '?', L.font.cardNum, L.color.ink, L.family.sans, textOrigin(health.align))
      this.txt(speed.x, rowY, '?', L.font.cardNum, L.color.ink, L.family.sans, textOrigin(speed.align))
      this.txt(artifact.x, rowY, '?', L.font.cardNum, L.color.ink, L.family.sans, textOrigin(artifact.align))
    } else {
      this.emblem(g, vm.cls, stat.glyph.x, rowY, 0.32, col)
      const damage = vm.dmg ? `${vm.dmg[0]}–${vm.dmg[1]}` : String(vm.atk)
      this.txt(stat.attack.x, rowY, damage, L.font.cardNum, L.color.ink, L.family.sans, textOrigin(stat.attack.align))
      this.txt(stat.health.x, rowY, String(Math.max(vm.hp, 0)), L.font.cardNum, L.color.ink, L.family.sans, textOrigin(stat.health.align))
      const speed = vm.speed ?? combatSpeed({ cls: vm.cls as CombatClass, level: vm.level })
      this.speedStat(g, speed, stat.speed.x, rowY)
      this.artifactIcon(g, vm.artifact, stat.artifact.x, rowY)
    }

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
      this.txt(W / 2, 300, t('common.chains'), L.font.small, L.color.dim)
    }
    this.setSize(W, H)
  }

  /**
   * Draws the optional illustration into the fixed portrait slot. Missing
   * textures return false so the caller keeps the class emblem fallback.
   */
  private addArtwork(vm: CardVM): boolean {
    const rect = cardArtRect()
    const texture = cardArtFitTexture(
      this.scene,
      vm.id,
      vm.level,
      rect.width,
      rect.height,
    )
    if (!texture) return false

    const image = this.scene.add.image(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
      texture,
    )
    image.setOrigin(0.5)
    this.add(image)
    return true
  }

  private emblem(g: Phaser.GameObjects.Graphics, cls: string, cx: number, cy: number, s: number, col: number) {
    const P = (x: number, y: number) => [cx + (x - 50) * s, cy + (y - 50) * s] as const
    const V = (x: number, y: number) => new Phaser.Math.Vector2(cx + (x - 50) * s, cy + (y - 50) * s)
    const points = (pts: ReadonlyArray<readonly [number, number]>) =>
      pts.map(([x, y]) => V(x, y))
    const line = (a: readonly [number, number], b: readonly [number, number]) => {
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokePath()
    }

    if (cls === 'warrior') {
      g.lineStyle(6 * s, col, 1)
      line(P(50, 12), P(50, 88))
      g.fillStyle(col, 1)
      g.fillPoints(points([[50, 20], [30, 26], [26, 44], [38, 40], [50, 36]]), true)
      g.fillPoints(points([[50, 20], [70, 26], [74, 44], [62, 40], [50, 36]]), true)
    } else if (cls === 'archer') {
      g.lineStyle(5 * s, col, 1)
      g.strokePoints(points([[34, 14], [26, 32], [26, 68], [34, 86]]), false)
      line(P(34, 14), P(34, 86))
      line(P(34, 50), P(80, 50))
      g.fillStyle(col, 1)
      g.fillTriangle(...P(80, 50), ...P(68, 42), ...P(68, 58))
      line(P(38, 44), P(44, 50))
      line(P(38, 56), P(44, 50))
    } else if (cls === 'mage') {
      g.lineStyle(6 * s, col, 1)
      line(P(50, 14), P(50, 86))
      g.fillStyle(col, 1)
      g.fillCircle(cx, cy + (30 - 50) * s, 12 * s)
      line(P(50, 18), P(50, 12))
      line(P(50, 42), P(50, 48))
      line(P(38, 30), P(32, 30))
      line(P(62, 30), P(68, 30))
    } else if (cls === 'rider') {
      g.lineStyle(8 * s, col, 1)
      g.strokePoints(points([[30, 30], [50, 50], [30, 70]]), false)
      g.strokePoints(points([[50, 30], [70, 50], [50, 70]]), false)
    } else {
      g.fillStyle(col, 1)
      g.fillPoints(points([[24, 72], [24, 40], [36, 52], [50, 28], [64, 52], [76, 40], [76, 72]]), true)
      g.fillRect(cx + (24 - 50) * s, cy + (74 - 50) * s, 52 * s, 8 * s)
    }
  }

  /**
   * Speed sits in the same bottom row as attack and health: the number uses
   * the shared 20px stat font and the shared vertical centre. The lightning
   * mark is a small fixed glyph to the left, not a pill that changes the
   * number's size or placement.
   */
  private speedStat(
    g: Phaser.GameObjects.Graphics,
    speed: number,
    cx: number,
    cy: number,
  ) {
    const gx = cx - L.speedPipSize - 6

    g.fillStyle(L.color.xp, 1)
    g.fillPoints(
      [
        new Phaser.Math.Vector2(gx - 6, cy - 9),
        new Phaser.Math.Vector2(gx, cy - 9),
        new Phaser.Math.Vector2(gx - 4, cy),
        new Phaser.Math.Vector2(gx + 2, cy),
        new Phaser.Math.Vector2(gx - 7, cy + 10),
        new Phaser.Math.Vector2(gx - 2, cy + 1),
        new Phaser.Math.Vector2(gx - 8, cy + 1),
      ],
      true,
    )

    this.txt(cx, cy, String(speed), L.font.cardNum, L.color.ink, L.family.sans, 0.5)
  }

  private artifactIcon(g: Phaser.GameObjects.Graphics, a: string | null, cx: number, cy: number) {
    if (!a) {
      g.lineStyle(2, L.color.mute, 1)
      g.strokeCircle(cx, cy, L.artifactIconSize)
      return
    }
    const col = ART_COLOR[a] ?? L.color.xp
    g.fillStyle(col, 1)
    if (a === 'vitality') { g.fillCircle(cx - 4, cy - 3, 5); g.fillCircle(cx + 4, cy - 3, 5); g.fillTriangle(cx - 9, cy - 1, cx + 9, cy - 1, cx, cy + 10) }
    else if (a === 'sharpening') { g.fillTriangle(cx, cy - 12, cx + 6, cy + 4, cx - 6, cy + 4); g.fillTriangle(cx, cy + 12, cx + 6, cy + 4, cx - 6, cy + 4) }
    else if (a === 'regeneration') { g.lineStyle(4, col, 1); g.strokeCircle(cx, cy, 8); g.fillTriangle(cx + 8, cy - 10, cx + 8, cy - 2, cx, cy - 4) }
    else { g.fillTriangle(cx - 10, cy + 8, cx - 6, cy - 6, cx - 2, cy + 8); g.fillTriangle(cx - 2, cy + 8, cx + 2, cy - 10, cx + 6, cy + 8); g.fillTriangle(cx + 6, cy + 8, cx + 10, cy - 4, cx + 14, cy + 8) }
  }
}

/** Draws a faction glyph; shared by cards and the collection banner. */
export function drawFactionIcon(
  g: Phaser.GameObjects.Graphics,
  faction: string,
  cx: number,
  cy: number,
  color: number,
): void {
  g.fillStyle(color, 1)
  if (faction === 'light') {
    g.fillCircle(cx, cy, 9)
    g.lineStyle(3, color, 1)
    for (let a = 0; a < 8; a += 1) {
      const r = (a * Math.PI) / 4
      g.beginPath()
      g.moveTo(cx + 13 * Math.cos(r), cy + 13 * Math.sin(r))
      g.lineTo(cx + 18 * Math.cos(r), cy + 18 * Math.sin(r))
      g.strokePath()
    }
  } else if (faction === 'darkness') {
    g.fillCircle(cx, cy, 12)
    g.fillStyle(L.color.bg, 1)
    g.fillCircle(cx + 6, cy - 3, 10)
  } else if (faction === 'horde') {
    g.fillTriangle(cx - 10, cy - 10, cx - 2, cy - 10, cx - 8, cy + 12)
    g.fillTriangle(cx + 10, cy - 10, cx + 2, cy - 10, cx + 8, cy + 12)
  } else {
    g.fillTriangle(cx - 10, cy - 6, cx, cy + 12, cx - 4, cy - 10)
    g.fillTriangle(cx + 10, cy - 6, cx, cy + 12, cx + 4, cy - 10)
  }
}
