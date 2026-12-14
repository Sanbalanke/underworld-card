import Phaser from 'phaser'
import { loadCards } from '../engine/cards.ts'
import { MetaStore, type OwnedCard } from '../engine/meta.ts'
import { xpProgress } from '../engine/progression.ts'
import {
  SQUAD_SIZE,
  SQUAD_SLOT_CLASSES,
  bannerFactions,
  canEnterDungeon,
  isSquadComplete,
  squadFilledCount,
} from '../engine/squad.ts'
import { FACTIONS, type Card, type CombatClass, type Faction } from '../engine/types.ts'
import { cardName, className, factionName, t } from '../i18n.ts'
import { CardView, drawFactionIcon, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { addSceneNav } from './navBar.ts'
import {
  CLASS_GLYPHS,
  FACTION_COLORS,
  colorToCss,
} from './presentation.ts'
import { SCENES } from './routing.ts'
import { addSceneBackground, preloadSceneBackground } from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { audio } from './audio.ts'
import { beginScene, startScene } from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

const SLOT_SCALE = L.squadCardScale
const SLOT_W = L.cardW * SLOT_SCALE
const SLOT_H = L.cardH * SLOT_SCALE
const COLUMN_GAP = L.gap * 2
const GRID_TOP = L.headerH + 70
const PANEL_X = VIEW.W - L.panelW - L.edge
const PANEL_MID = PANEL_X + L.panelW / 2
const PANEL_X0 = PANEL_X + L.margin
const PANEL_W = L.panelW - L.margin * 2
const GAME_W = VIEW.W - L.panelW - L.edge * 2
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
  private panelLayer: Phaser.GameObjects.Container | null = null
  private slotsLayer: Phaser.GameObjects.Container | null = null

  constructor() {
    super(SCENES.squad)
  }

  preload(): void {
    preloadSceneBackground(this, 'squad')
    preloadCardArt(this)
  }

  create(): void {
    beginScene(this)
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

    this.panelLayer = null
    this.slotsLayer = null

    addSceneBackground(this, 'squad')
    this.buildHeader()
    this.buildPanel()
    this.refresh()
  }

  /**
   * Rebuilds only the mutable squad UI (panel content and card slots). The
   * background, header and panel frame stay on screen, so adding or removing a
   * card no longer restarts the scene or flashes through a blank frame.
   */
  private refresh(): void {
    this.panelLayer?.destroy(true)
    this.slotsLayer?.destroy(true)

    this.panelLayer = this.add.container(0, 0)
    this.buildPanelContent(this.panelLayer)

    this.slotsLayer = this.add.container(0, 0)
    this.buildSlots(this.slotsLayer)
  }

  private buildHeader(): void {
    this.add.text(L.margin, 28, t('squad.title'), {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })

    this.add.text(
      L.margin,
      70,
      t('squad.subtitle'),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
        shadow: TEXT_SHADOW,
      },
    )

    addSceneNav(this, SCENES.squad)

    if (this.store.warning) {
      this.add.text(L.margin, 104, t('meta.incompatibleSave'), {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.warning),
        wordWrap: { width: PANEL_X - L.margin - L.edge, useAdvancedWrap: true },
        shadow: TEXT_SHADOW,
      })
    }
  }

  private buildPanel(): void {
    this.add
      .rectangle(
        PANEL_MID,
        VIEW.H / 2,
        L.panelW,
        VIEW.H,
        L.color.surface,
        L.background.panelAlpha,
      )
      .setStrokeStyle(2, L.color.line)
  }

  private buildPanelContent(layer: Phaser.GameObjects.Container): void {
    const active = bannerFactions(this.store.state.squad, this.cards)
    this.buildBanner(layer, active)
    this.buildCollection(layer, active)
    this.buildStatus(layer)
  }

  private buildBanner(
    layer: Phaser.GameObjects.Container,
    active: readonly Faction[],
  ): void {
    layer.add(
      this.add.text(PANEL_X0, 112, t('squad.banner'), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      }),
    )
    layer.add(
      this.add.text(
        PANEL_X0,
        142,
        active.length > 0 ? t('squad.bannersActive') : t('squad.bannerEmpty'),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(active.length > 0 ? L.color.success : L.color.dim),
        },
      ),
    )

    const graphics = this.add.graphics()
    layer.add(graphics)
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

      layer.add(
        this.add
          .text(x, iconY + 36, factionName(faction), {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(enabled ? color : L.color.mute),
          })
          .setOrigin(0.5),
      )
    })
  }

  private buildCollection(
    layer: Phaser.GameObjects.Container,
    active: readonly Faction[],
  ): void {
    layer.add(
      this.add.text(PANEL_X0, 300, t('squad.collection'), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      }),
    )

    const hint =
      selectedSlot === null
        ? t('squad.pickClass')
        : t('squad.slot', { cls: className(SQUAD_SLOT_CLASSES[selectedSlot]) })
    layer.add(
      this.add.text(PANEL_X0, 328, hint, {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(selectedSlot === null ? L.color.dim : L.color.gold),
      }),
    )

    if (notice) {
      layer.add(
        this.add.text(PANEL_X0, 352, notice, {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.warning),
          wordWrap: { width: PANEL_W, useAdvancedWrap: true },
        }),
      )
    }

    const entries = this.ownedEntries().filter(
      (entry) =>
        selectedSlot === null ||
        entry.card.cls === SQUAD_SLOT_CLASSES[selectedSlot],
    )

    if (entries.length === 0) {
      layer.add(
        this.add.text(PANEL_X0, COLLECTION_TOP, t('squad.noCards'), {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.mute),
        }),
      )
      return
    }

    entries.slice(0, MAX_ROWS).forEach((entry, index) => {
      this.buildCollectionRow(layer, entry, COLLECTION_TOP + index * ROW_H, active)
    })

    if (entries.length > MAX_ROWS) {
      layer.add(
        this.add.text(
          PANEL_X0,
          COLLECTION_TOP + MAX_ROWS * ROW_H,
          t('squad.more', { count: entries.length - MAX_ROWS }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(L.color.mute),
          },
        ),
      )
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

  private buildCollectionRow(
    layer: Phaser.GameObjects.Container,
    entry: OwnedEntry,
    y: number,
    active: readonly Faction[],
  ): void {
    const { card, owned } = entry
    const color = FACTION_COLORS[card.faction]
    const row = this.add
      .rectangle(PANEL_X0, y, PANEL_W, ROW_H - 6, L.color.surface2)
      .setOrigin(0, 0.5)
      .setStrokeStyle(1.5, L.color.line)
      .setInteractive({ useHandCursor: true })
    row.on('pointerdown', () => {
      audio.play('press')
      this.place(card.id)
    })
    layer.add(row)

    const graphics = this.add.graphics()
    layer.add(graphics)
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

    layer.add(
      this.add.text(PANEL_X0 + 48, y - 12, cardName(card.id, card.name), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.ink),
      }),
    )
    layer.add(
      this.add.text(
        PANEL_X0 + 48,
        y + 6,
        t('common.factionLine', {
          faction: factionName(card.faction),
          cls: className(card.cls),
          level: owned.level,
        }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.dim),
        },
      ),
    )
  }

  private buildStatus(layer: Phaser.GameObjects.Container): void {
    const squad = this.store.state.squad
    const filled = squadFilledCount(squad)
    const canEnter = canEnterDungeon(squad, this.cards)
    const full = isSquadComplete(squad, this.cards)
    const text = full
      ? t('squad.filledFull', { filled, size: SQUAD_SIZE })
      : t('squad.filledMin', { filled, size: SQUAD_SIZE })

    layer.add(
      this.add.text(PANEL_X0, 920, text, {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(canEnter ? L.color.success : L.color.warning),
        wordWrap: { width: PANEL_W, useAdvancedWrap: true },
      }),
    )

    addOutlineButton(this, {
      x: PANEL_MID,
      y: VIEW.H - 70,
      width: PANEL_W,
      height: 56,
      label: t('squad.toDungeon'),
      enabled: canEnter,
      primary: canEnter,
      fontSize: L.font.h2,
      parent: layer,
      onClick: () => startScene(this, SCENES.dungeon),
    })
  }

  private buildSlots(layer: Phaser.GameObjects.Container): void {
    const active = bannerFactions(this.store.state.squad, this.cards)
    const groups = SQUAD_SLOT_CLASSES.filter(
      (cls, index, all) => all.indexOf(cls) === index,
    )
    const gridWidth =
      groups.length * SLOT_W + (groups.length - 1) * COLUMN_GAP
    const gridLeft = L.edge + (GAME_W - gridWidth) / 2
    const maxRows = Math.max(
      ...groups.map((cls) => SQUAD_SLOT_CLASSES.filter((slot) => slot === cls).length),
    )

    groups.forEach((cls, column) => {
      const slots = SQUAD_SLOT_CLASSES
        .map((slotClass, slot) => ({ slotClass, slot }))
        .filter((entry) => entry.slotClass === cls)
      const x = gridLeft + column * (SLOT_W + COLUMN_GAP)

      layer.add(
        this.add
          .text(x + SLOT_W / 2, GRID_TOP - 34, `${className(cls)} · ${slots.length}`, {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.ink),
          })
          .setOrigin(0.5),
      )

      slots.forEach((entry, row) => {
        const rowOffset = (maxRows - slots.length) / 2
        const y = GRID_TOP + (row + rowOffset) * (SLOT_H + L.gap * 2)
        this.buildSlot(layer, entry.slot, cls, x, y, active)
      })
    })
  }

  private buildSlot(
    layer: Phaser.GameObjects.Container,
    slot: number,
    cls: CombatClass,
    x: number,
    y: number,
    active: readonly Faction[],
  ): void {
    const selected = selectedSlot === slot
    const graphics = this.add.graphics()
    layer.add(graphics)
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
      view.on('pointerdown', () => {
        audio.play('press')
        this.clearSlot(slot)
      })
      layer.add(view)
      return
    }

    layer.add(
      this.add
        .text(x + SLOT_W / 2, y + SLOT_H / 2 - 16, CLASS_GLYPHS[cls], {
          fontFamily: L.family.sans,
          fontSize: '42px',
          color: colorToCss(selected ? L.color.gold : L.color.mute),
        })
        .setOrigin(0.5),
    )
    layer.add(
      this.add
        .text(
          x + SLOT_W / 2,
          y + SLOT_H / 2 + 26,
          selected ? t('squad.chooseCard') : cls === 'boss' ? t('squad.emptyOptional') : t('common.empty'),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(selected ? L.color.gold : L.color.dim),
          },
        )
        .setOrigin(0.5),
    )

    layer.add(
      this.add
        .rectangle(x + SLOT_W / 2, y + SLOT_H / 2, SLOT_W, SLOT_H, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => {
          audio.play('press')
          this.selectSlot(slot)
        }),
    )
  }

  private vmFor(card: Card, owned: OwnedCard, active: readonly Faction[]): CardVM {
    const stats = card.levels[owned.level - 1] ?? card.levels[0]
    const progress = xpProgress(owned, this.cards)
    const span = progress ? Math.max(progress.nextFloor - progress.currentFloor, 1) : 1

    return {
      id: card.id,
      name: cardName(card.id, card.name),
      faction: card.faction,
      cls: card.cls,
      level: owned.level,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      dmg: stats.dmg,
      speed: stats.speed,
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
    this.refresh()
  }

  private clearSlot(slot: number): void {
    this.store.decide((state) => {
      state.squad[slot] = null
    })
    selectedSlot = null
    notice = ''
    this.refresh()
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
      notice = t('squad.noSlot', { cls: className(card.cls) })
      this.refresh()
      return
    }

    this.store.decide((state) => {
      state.squad[target] = cardId
    })
    selectedSlot = null
    notice = ''
    this.refresh()
  }
}
