import Phaser from 'phaser'
import { loadCards } from '../engine/cards.ts'
import { buyCard, ensureShop, listOffers, type ShopEntry } from '../engine/economy.ts'
import { MetaStore } from '../engine/meta.ts'
import type { Card } from '../engine/types.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { L, VIEW } from './layout.ts'
import { colorToCss } from './presentation.ts'
import { SCENES } from './routing.ts'

const CARD_SCALE = 0.78
const CARD_W = L.cardW * CARD_SCALE
const CARD_H = L.cardH * CARD_SCALE
const OFFER_GAP = 96
const CARD_TOP = L.headerH + L.margin + 16
const BUTTON_WIDTH = CARD_W
const BUTTON_HEIGHT = 54

interface OfferButtonState {
  active: boolean
  label: string
}

/**
 * Shop view. Gold and stock live in `MetaState` and `economy.ts`; this scene
 * only renders offers and forwards purchases to the engine + MetaStore.
 */
export class ShopScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []

  constructor() {
    super(SCENES.shop)
  }

  create(): void {
    this.cards = loadCards()
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)

    // Persist the roll the first time the shop is opened, so the displayed
    // stock and the seed in MetaState always match.
    ensureShop(this.store.state, this.cards)
    this.store.save()

    this.buildHeader()
    this.buildOffers()
  }

  private buildHeader(): void {
    this.add.text(L.margin, 28, 'Магазин', {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
    })

    this.add.text(L.margin, 70, 'Три предложения · сток обновляется после забега', {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
    })

    this.nav(L.margin + 200, 38, '→ Меню', SCENES.menu)
    this.nav(L.margin + 360, 38, '→ Коллекция', SCENES.collection)
    this.nav(L.margin + 520, 38, '→ Отряд', SCENES.squad)

    const right = VIEW.W - L.margin
    this.add
      .text(right, 28, `Золото: ${this.store.state.gold}`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(1, 0)
    this.add
      .text(right, 58, `Камни: ${this.store.state.stones} ◆`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setOrigin(1, 0)

    if (this.store.warning) {
      this.add.text(L.margin, 98, this.store.warning, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.warning),
        wordWrap: { width: VIEW.W - L.margin * 2, useAdvancedWrap: true },
      })
    }
  }

  private nav(x: number, y: number, label: string, scene: string): void {
    this.add
      .text(x, y, label, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scene.start(scene))
  }

  private buildOffers(): void {
    const offers = listOffers(this.store.state, this.cards)

    if (offers.length === 0) {
      this.add
        .text(VIEW.W / 2, VIEW.H / 2, 'Все карты уже в коллекции', {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.dim),
        })
        .setOrigin(0.5)
      return
    }

    const totalWidth =
      offers.length * CARD_W + Math.max(offers.length - 1, 0) * OFFER_GAP
    const startX = (VIEW.W - totalWidth) / 2

    offers.forEach((offer, index) => {
      const x = startX + index * (CARD_W + OFFER_GAP)
      this.buildOffer(offer, x)
    })
  }

  private buildOffer(offer: ShopEntry, x: number): void {
    new CardView(this, x, CARD_TOP, this.vmFor(offer.card), CARD_SCALE)

    this.add
      .text(x + CARD_W / 2, CARD_TOP + CARD_H + 28, `${offer.price} золота`, {
        fontFamily: L.family.sans,
        fontSize: L.font.h2,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)

    const state = this.buttonState(offer)
    const y = CARD_TOP + CARD_H + 82
    const button = this.add
      .rectangle(x + CARD_W / 2, y, BUTTON_WIDTH, BUTTON_HEIGHT, state.active ? L.color.accent : L.color.surface2)
      .setStrokeStyle(2, state.active ? L.color.gold : L.color.line)

    this.add
      .text(x + CARD_W / 2, y, state.label, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(state.active ? L.color.ink : L.color.mute),
      })
      .setOrigin(0.5)

    if (!state.active) return

    button
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.buy(offer.cardId))
  }

  private buttonState(offer: ShopEntry): OfferButtonState {
    if (offer.sold) return { active: false, label: 'Куплено' }
    if (offer.owned) return { active: false, label: 'Уже в коллекции' }
    if (!offer.affordable) return { active: false, label: 'Не хватает золота' }
    return { active: true, label: 'Купить' }
  }

  private vmFor(card: Card): CardVM {
    const stats = card.levels[0]
    return {
      id: card.id,
      name: card.name,
      faction: card.faction,
      cls: card.cls,
      level: 1,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive: false,
    }
  }

  private buy(cardId: string): void {
    const result = buyCard(this.store.state, cardId, this.cards)
    if (!result.ok) return

    this.store.save()
    this.scene.restart()
  }
}
