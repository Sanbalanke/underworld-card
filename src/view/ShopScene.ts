import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { loadCards } from '../engine/cards.ts'
import {
  buyCard,
  canRerollShop,
  ensureShop,
  listOffers,
  rerollShop,
  type ShopEntry,
  type ShopRerollBlockReason,
} from '../engine/economy.ts'
import { MetaStore } from '../engine/meta.ts'
import type { Card } from '../engine/types.ts'
import { cardName, t } from '../i18n.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { addSceneNav } from './navBar.ts'
import { colorToCss } from './presentation.ts'
import { SCENES } from './routing.ts'
import { addSceneBackground, preloadSceneBackground } from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { beginScene, restartScene } from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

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

  preload(): void {
    preloadSceneBackground(this, 'shop')
    preloadCardArt(this)
  }

  create(): void {
    beginScene(this)
    this.cards = loadCards()
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)

    // Persist the roll the first time the shop is opened, so the displayed
    // stock and the seed in MetaState always match.
    ensureShop(this.store.state, this.cards)
    this.store.save()

    addSceneBackground(this, 'shop')
    this.buildHeader()
    this.buildOffers()
  }

  private buildHeader(): void {
    this.add.text(L.margin, 28, t('shop.title'), {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })

    this.add.text(
      L.margin,
      70,
      t('shop.subtitle', { cost: balance.economy.shopRerollStoneCost }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
        shadow: TEXT_SHADOW,
      },
    )

    addSceneNav(this, SCENES.shop)

    const right = VIEW.W - L.margin - 110
    this.add
      .text(right, 28, t('common.gold', { gold: this.store.state.gold }), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.gold),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(1, 0)
    this.add
      .text(right, 58, t('common.stones', { stones: this.store.state.stones }), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(1, 0)

    if (this.store.warning) {
      this.add.text(L.margin, 98, t('meta.incompatibleSave'), {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.warning),
        wordWrap: { width: VIEW.W - L.margin * 2, useAdvancedWrap: true },
        shadow: TEXT_SHADOW,
      })
    }
  }

  private buildOffers(): void {
    const offers = listOffers(this.store.state, this.cards)

    if (offers.length === 0) {
      this.add
        .text(VIEW.W / 2, VIEW.H / 2, t('shop.allCollected'), {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.dim),
          shadow: TEXT_SHADOW,
        })
        .setOrigin(0.5)
      this.buildReroll(false)
      return
    }

    const totalWidth =
      offers.length * CARD_W + Math.max(offers.length - 1, 0) * OFFER_GAP
    const startX = (VIEW.W - totalWidth) / 2

    offers.forEach((offer, index) => {
      const x = startX + index * (CARD_W + OFFER_GAP)
      this.buildOffer(offer, x)
    })

    this.buildReroll(true)
  }

  private buildReroll(showReason: boolean): void {
    const availability = canRerollShop(this.store.state, this.cards)
    const buttonY = VIEW.H - 92
    const reason = this.rerollReason(availability.reason)

    if (showReason && reason) {
      this.add
        .text(VIEW.W / 2, buttonY - 42, reason, {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.warning),
          shadow: TEXT_SHADOW,
        })
        .setOrigin(0.5)
    }

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: buttonY,
      width: 440,
      height: 56,
      label: t('shop.reroll', { cost: availability.cost }),
      enabled: availability.active,
      onClick: () => this.reroll(),
    })
  }

  private rerollReason(reason: ShopRerollBlockReason | null): string | null {
    if (reason === 'no-unowned') return t('shop.allCollected')
    if (reason === 'no-alternatives') return t('shop.noAlternatives')
    if (reason === 'not-enough-stones') return t('shop.notEnoughStones')
    return null
  }

  private buildOffer(offer: ShopEntry, x: number): void {
    new CardView(this, x, CARD_TOP, this.vmFor(offer.card), CARD_SCALE)

    this.add
      .text(x + CARD_W / 2, CARD_TOP + CARD_H + 28, t('shop.price', { price: offer.price }), {
        fontFamily: L.family.sans,
        fontSize: L.font.h2,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)

    const state = this.buttonState(offer)
    const y = CARD_TOP + CARD_H + 82
    addOutlineButton(this, {
      x: x + CARD_W / 2,
      y,
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
      label: state.label,
      enabled: state.active,
      primary: state.active,
      onClick: () => this.buy(offer.cardId),
    })
  }

  private buttonState(offer: ShopEntry): OfferButtonState {
    if (offer.sold) return { active: false, label: t('shop.bought') }
    if (offer.owned) return { active: false, label: t('shop.alreadyOwned') }
    if (!offer.affordable) return { active: false, label: t('shop.notEnoughGold') }
    return { active: true, label: t('shop.buy') }
  }

  private vmFor(card: Card): CardVM {
    const stats = card.levels[0]
    return {
      id: card.id,
      name: cardName(card.id, card.name),
      faction: card.faction,
      cls: card.cls,
      level: 1,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      dmg: stats.dmg,
      speed: stats.speed,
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
    restartScene(this)
  }

  private reroll(): void {
    const result = rerollShop(this.store.state, this.cards)
    if (!result.ok) return

    this.store.save()
    restartScene(this)
  }
}
