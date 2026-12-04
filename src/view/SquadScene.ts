import Phaser from 'phaser'
import { loadCards } from '../engine/cards.ts'
import { MetaStore, type OwnedCard } from '../engine/meta.ts'
import { xpProgress } from '../engine/progression.ts'
import {
  SQUAD_SIZE,
  SQUAD_SLOT_CLASSES,
  bannerFactions,
  squadIssues,
} from '../engine/squad.ts'
import { FACTIONS, type Card, type CombatClass, type Faction } from '../engine/types.ts'
import { CardView, drawFactionIcon, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { L, VIEW } from './layout.ts'
import {
  CLASS_GLYPHS,
  CLASS_LABELS,
  FACTION_COLORS,
  FACTION_LABELS,
  colorToCss,
} from './presentation.ts'
import { SCENES } from './routing.ts'

const SLOT_SCALE = 0.7
const SLOT_W = L.cardW * SLOT_SCALE
const SLOT_H = L.cardH * SLOT_SCALE
const COLUMN_GAP = L.gap * 2
const GRID_TOP = L.headerH + 70
const PANEL_X = VIEW.W - L.panelW
const PANEL_MID = PANEL_X + L.panelW / 2
const PANEL_X0 = PANEL_X + L.margin
const PANEL_W = L.panelW - L.margin * 2
const COLLECTION_TOP = 380
const ROW_H = 46
const MAX_ROWS = 10

let selectedSlot: number | null = null
let notice = ''

interface OwnedEntry {
  card: Card
  owned: OwnedCard
}

/**
 * Squad view. Validation, banner factions and run-card instances live in
 * `squad.ts`; the scene only exposes the nine class slots and forwards choices
 * through `MetaStore`.
 */
export class SquadScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []

  constructor() {
    super(SCENES.squad)
  }

  create(): void {
    this.cards = loadCards()
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)

    if (
      selectedSlot !== null &&
      (selectedSlot < 0 ||
        selectedSlot >= SQUAD_SIZE ||
        this.store.state.squad[selectedSlot] !== null)
    ) {
      selectedSlot = null
    }

    this.buildHeader()
    this.buildPanel()
    this.buildSlots()
  }

  private buildHeader(): void {
    this.add.text(L.margin, 28, 'Отряд', {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
    })

    this.add.text(
      L.margin,
      70,
      '2 воина · 2 лучника · 2 мага · 2 всадника · 1 босс',
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )

    this.nav(L.margin + 200, 38, '→ Меню', SCENES.menu)
    this.nav(L.margin + 360, 38, '→ Коллекция', SCENES.collection)
    this.nav(L.margin + 520, 38, '→ Бой', SCENES.combat)

    if (this.store.warning) {
      this.add.text(L.margin, 104, this.store.warning, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.warning),
        wordWrap: { width: PANEL_X - L.margin * 2, useAdvancedWrap: true },
      })
    }
  }

  private nav(x: number, y: number, label: string, scene: string): void {
    // scene is a SceneKey from routing.ts; kept as string for Phaser's API.
    this.add
      .text(x, y, label, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scene.start(scene))
  }

  private buildPanel(): void {
    this.add
      .rectangle(PANEL_MID, VIEW.H / 2, L.panelW, VIEW.H, L.color.surface)
      .setStrokeStyle(2, L.color.line)

    const active = bannerFactions(this.store.state.squad, this.cards)
    this.buildBanner(active)
    this.buildCollection(active)
    this.buildStatus()
  }

  private buildBanner(active: readonly Faction[]): void {
    this.add.text(PANEL_X0, 112, 'Знамя отряда', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    this.add.text(
      PANEL_X0,
      142,
      active.length > 0 ? 'Баннеры боссов активны' : 'Босс в отряде активирует знамя',
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(active.length > 0 ? L.color.success : L.color.dim),
      },
    )

    const graphics = this.add.graphics()
    const spacing = 76
    const iconY = 204
    const startX = PANEL_MID - ((FACTIONS.length - 1) * spacing) / 2

    FACTIONS.forEach((faction, index) => {
      const x = startX + index * spacing
      const enabled = active.includes(faction)
      const color = FACTION_COLORS[faction]

      if (enabled) {
        graphics.fillStyle(color, 0.12)
        graphics.fillCircle(x, iconY, 36)
        graphics.fillStyle(color, 0.18)
        graphics.fillCircle(x, iconY, 31)
      }

      graphics.fillStyle(L.color.overlay, 1)
      graphics.fillCircle(x, iconY, 26)
      graphics.lineStyle(2, enabled ? color : L.color.line, 1)
      graphics.strokeCircle(x, iconY, 26)
      drawFactionIcon(graphics, faction, x, iconY, enabled ? color : L.color.mute)

      this.add
        .text(x, iconY + 36, FACTION_LABELS[faction], {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(enabled ? color : L.color.mute),
        })
        .setOrigin(0.5)
    })
  }

  private buildCollection(active: readonly Faction[]): void {
    this.add.text(PANEL_X0, 300, 'Коллекция', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    const hint =
      selectedSlot === null
        ? 'Клик по пустому слоту выбирает класс'
        : `Слот: ${CLASS_LABELS[SQUAD_SLOT_CLASSES[selectedSlot]]}`
    this.add.text(PANEL_X0, 328, hint, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(selectedSlot === null ? L.color.dim : L.color.gold),
    })

    if (notice) {
      this.add.text(PANEL_X0, 352, notice, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.warning),
        wordWrap: { width: PANEL_W, useAdvancedWrap: true },
      })
    }

    const entries = this.ownedEntries().filter(
      (entry) =>
        selectedSlot === null ||
        entry.card.cls === SQUAD_SLOT_CLASSES[selectedSlot],
    )

    if (entries.length === 0) {
      this.add.text(PANEL_X0, COLLECTION_TOP, 'Нет подходящих карт', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.mute),
      })
      return
    }

    entries.slice(0, MAX_ROWS).forEach((entry, index) => {
      this.buildCollectionRow(entry, COLLECTION_TOP + index * ROW_H, active)
    })

    if (entries.length > MAX_ROWS) {
      this.add.text(PANEL_X0, COLLECTION_TOP + MAX_ROWS * ROW_H, `Ещё ${entries.length - MAX_ROWS}`, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.mute),
      })
    }
  }

  private ownedEntries(): OwnedEntry[] {
    const entries: OwnedEntry[] = []

    for (const owned of this.store.state.owned) {
      const card = this.cards.find((item) => item.id === owned.cardId)
      if (card) entries.push({ card, owned })
    }

    return entries
  }

  private buildCollectionRow(entry: OwnedEntry, y: number, active: readonly Faction[]): void {
    const { card, owned } = entry
    const color = FACTION_COLORS[card.faction]
    const row = this.add
      .rectangle(PANEL_X0, y, PANEL_W, ROW_H - 6, L.color.surface2)
      .setOrigin(0, 0.5)
      .setStrokeStyle(1.5, L.color.line)
      .setInteractive({ useHandCursor: true })
    row.on('pointerdown', () => this.place(card.id))

    const graphics = this.add.graphics()
    const iconX = PANEL_X0 + 24
    graphics.fillStyle(L.color.overlay, 1)
    graphics.fillCircle(iconX, y, 15)
    graphics.lineStyle(2, color, 1)
    graphics.strokeCircle(iconX, y, 15)
    drawFactionIcon(graphics, card.faction, iconX, y, color)

    if (active.includes(card.faction)) {
      graphics.lineStyle(2, color, 0.5)
      graphics.strokeCircle(iconX, y, 18)
    }

    this.add.text(PANEL_X0 + 48, y - 12, card.name, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.ink),
    })
    this.add.text(
      PANEL_X0 + 48,
      y + 6,
      `${FACTION_LABELS[card.faction]} · ${CLASS_LABELS[card.cls]} · ур. ${owned.level}`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.dim),
      },
    )
  }

  private buildStatus(): void {
    const issues = squadIssues(this.store.state.squad, this.cards)
    const complete = issues.length === 0
    const missingClasses = [
      ...new Set(
        issues.flatMap((issue) =>
          issue.slot === null ? [] : [SQUAD_SLOT_CLASSES[issue.slot]],
        ),
      ),
    ]
    const text = complete
      ? 'Отряд готов · знамёна активны'
      : missingClasses.length > 0
        ? `Заполните: ${missingClasses.map((cls) => CLASS_LABELS[cls]).join(', ')}`
        : 'Отряд не готов'

    this.add.text(PANEL_X0, 920, text, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(complete ? L.color.success : L.color.warning),
      wordWrap: { width: PANEL_W, useAdvancedWrap: true },
    })

    const button = this.add
      .rectangle(
        PANEL_MID,
        VIEW.H - 70,
        PANEL_W,
        56,
        complete ? L.color.accent : L.color.surface2,
      )
      .setStrokeStyle(2, complete ? L.color.gold : L.color.line)

    this.add
      .text(PANEL_MID, VIEW.H - 70, '→ В данж', {
        fontFamily: L.family.sans,
        fontSize: L.font.h2,
        color: colorToCss(complete ? L.color.ink : L.color.mute),
      })
      .setOrigin(0.5)

    if (complete) {
      button
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.scene.start(SCENES.dungeon))
    }
  }

  private buildSlots(): void {
    const active = bannerFactions(this.store.state.squad, this.cards)
    const groups = SQUAD_SLOT_CLASSES.filter(
      (cls, index, all) => all.indexOf(cls) === index,
    )
    const gridWidth =
      groups.length * SLOT_W + (groups.length - 1) * COLUMN_GAP
    const gridLeft = L.margin + (PANEL_X - L.margin - gridWidth) / 2
    const maxRows = Math.max(
      ...groups.map((cls) => SQUAD_SLOT_CLASSES.filter((slot) => slot === cls).length),
    )

    groups.forEach((cls, column) => {
      const slots = SQUAD_SLOT_CLASSES
        .map((slotClass, slot) => ({ slotClass, slot }))
        .filter((entry) => entry.slotClass === cls)
      const x = gridLeft + column * (SLOT_W + COLUMN_GAP)

      this.add
        .text(x + SLOT_W / 2, GRID_TOP - 34, `${CLASS_LABELS[cls]} · ${slots.length}`, {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0.5)

      slots.forEach((entry, row) => {
        const rowOffset = (maxRows - slots.length) / 2
        const y = GRID_TOP + (row + rowOffset) * (SLOT_H + L.gap * 2)
        this.buildSlot(entry.slot, cls, x, y, active)
      })
    })
  }

  private buildSlot(
    slot: number,
    cls: CombatClass,
    x: number,
    y: number,
    active: readonly Faction[],
  ): void {
    const selected = selectedSlot === slot
    const graphics = this.add.graphics()
    graphics.fillStyle(L.color.surface2, 0.65)
    graphics.fillRoundedRect(x - 10, y - 10, SLOT_W + 20, SLOT_H + 20, 18)
    graphics.lineStyle(selected ? 3 : 2, selected ? L.color.gold : L.color.line, 1)
    graphics.strokeRoundedRect(x - 10, y - 10, SLOT_W + 20, SLOT_H + 20, 18)

    const cardId = this.store.state.squad[slot]
    const card = cardId ? this.cards.find((item) => item.id === cardId) : undefined
    const owned = cardId
      ? this.store.state.owned.find((item) => item.cardId === cardId)
      : undefined

    if (card && owned) {
      const view = new CardView(
        this,
        x,
        y,
        this.vmFor(card, owned, active),
        SLOT_SCALE,
      )
      view.setInteractive({ useHandCursor: true })
      view.on('pointerdown', () => this.clearSlot(slot))
      return
    }

    this.add
      .text(x + SLOT_W / 2, y + SLOT_H / 2 - 16, CLASS_GLYPHS[cls], {
        fontFamily: L.family.sans,
        fontSize: '42px',
        color: colorToCss(selected ? L.color.gold : L.color.mute),
      })
      .setOrigin(0.5)
    this.add
      .text(
        x + SLOT_W / 2,
        y + SLOT_H / 2 + 26,
        selected ? 'Выберите карту' : 'Пусто',
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(selected ? L.color.gold : L.color.dim),
        },
      )
      .setOrigin(0.5)

    this.add
      .rectangle(x + SLOT_W / 2, y + SLOT_H / 2, SLOT_W, SLOT_H, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.selectSlot(slot))
  }

  private vmFor(card: Card, owned: OwnedCard, active: readonly Faction[]): CardVM {
    const stats = card.levels[owned.level - 1] ?? card.levels[0]
    const progress = xpProgress(owned, this.cards)
    const span = progress ? Math.max(progress.nextFloor - progress.currentFloor, 1) : 1

    return {
      id: card.id,
      name: card.name,
      faction: card.faction,
      cls: card.cls,
      level: owned.level,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      xp: progress?.atMaxLevel
        ? 1
        : Math.max((progress?.xp ?? 0) - (progress?.currentFloor ?? 0), 0),
      xpMax: progress?.atMaxLevel ? 1 : span,
      artifact: null,
      traitActive: active.includes(card.faction),
    }
  }

  private selectSlot(slot: number): void {
    selectedSlot = slot
    notice = ''
    this.scene.restart()
  }

  private clearSlot(slot: number): void {
    this.store.decide((state) => {
      state.squad[slot] = null
    })
    selectedSlot = null
    notice = ''
    this.scene.restart()
  }

  private place(cardId: string): void {
    const card = this.cards.find((item) => item.id === cardId)
    if (!card) return

    const squad = this.store.state.squad
    const selectedEmpty =
      selectedSlot !== null &&
      squad[selectedSlot] === null &&
      SQUAD_SLOT_CLASSES[selectedSlot] === card.cls
    const target = selectedEmpty
      ? selectedSlot!
      : squad.findIndex(
          (entry, slot) => entry === null && SQUAD_SLOT_CLASSES[slot] === card.cls,
        )

    if (target < 0) {
      notice = `Нет свободного слота: ${CLASS_LABELS[card.cls]}`
      this.scene.restart()
      return
    }

    this.store.decide((state) => {
      state.squad[target] = cardId
    })
    selectedSlot = null
    notice = ''
    this.scene.restart()
  }
}
