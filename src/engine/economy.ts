import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import type { MetaState, ShopOffer, ShopState } from './meta.ts'
import { mulberry32 } from './rng.ts'
import type { Card } from './types.ts'

export type BuyBlockReason =
  | 'unknown-card'
  | 'not-in-stock'
  | 'already-sold'
  | 'already-owned'
  | 'not-enough-gold'

export interface BuyCardResult {
  ok: boolean
  reason: BuyBlockReason | null
  cardId: string
  /** Offer price, or 0 when the card is not in the stock at all. */
  price: number
  /** Gold after the attempt; unchanged when blocked. */
  gold: number
}

/** View-friendly offer: the raw stock entry plus the card definition. */
export interface ShopEntry {
  cardId: string
  card: Card
  price: number
  sold: boolean
  owned: boolean
  affordable: boolean
}

/**
 * Cards that may appear in the shop: every card the player does not own yet.
 * Bosses stay out of the shelf because they are unlocked through progression
 * (2 faction cards at level 2), not bought. The pool shrinks as cards enter
 * `owned`, so bought or otherwise acquired cards can never be offered again.
 */
function shopCandidates(state: MetaState, cards: readonly Card[]): Card[] {
  const owned = new Set(state.owned.map((item) => item.cardId))
  return cards.filter((card) => !card.isBoss && !owned.has(card.id))
}

function priceFor(rng: () => number): number {
  const [min, max] = balance.economy.cardPriceRange
  return min + Math.floor(rng() * (max - min + 1))
}

function generateOffers(
  state: MetaState,
  seed: number,
  cards: readonly Card[],
  exclude: ReadonlySet<string> = new Set(),
): ShopOffer[] {
  const rng = mulberry32(seed)
  const candidates = shopCandidates(state, cards).filter(
    (card) => !exclude.has(card.id),
  )

  // Seeded Fisher-Yates: the same shop seed always yields the same stock.
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1))
    const current = candidates[index]
    candidates[index] = candidates[swap]
    candidates[swap] = current
  }

  const size = Math.min(balance.economy.shopSize, candidates.length)
  const offers: ShopOffer[] = []

  for (let index = 0; index < size; index += 1) {
    offers.push({
      cardId: candidates[index].id,
      price: priceFor(rng),
      sold: false,
    })
  }

  return offers
}

/** Initializes the shop once; returns the persisted stock afterwards. */
export function ensureShop(
  state: MetaState,
  cards: readonly Card[] = loadCards(),
): ShopState {
  if (state.shop) return state.shop

  const seed = balance.combat.defaultSeed
  state.shop = { seed, offers: generateOffers(state, seed, cards) }
  return state.shop
}

function stockKey(offers: readonly ShopOffer[]): string {
  return offers
    .map((offer) => offer.cardId)
    .sort()
    .join('|')
}

export type ShopRerollBlockReason =
  | 'not-enough-stones'
  | 'no-unowned'
  | 'no-alternatives'

export interface ShopRerollState {
  active: boolean
  reason: ShopRerollBlockReason | null
  cost: number
}

export interface ShopRerollResult extends ShopRerollState {
  ok: boolean
  stones: number
}

/**
 * Whether the manual reroll button can be used. It needs a stone and at least
 * one unowned card that is not already on the current shelf, so every reroll
 * is guaranteed to show different cards.
 */
export function canRerollShop(
  state: MetaState,
  cards: readonly Card[] = loadCards(),
): ShopRerollState {
  const cost = balance.economy.shopRerollStoneCost
  const candidates = shopCandidates(state, cards)

  if (candidates.length === 0) {
    return { active: false, reason: 'no-unowned', cost }
  }

  const current = new Set((state.shop?.offers ?? []).map((offer) => offer.cardId))
  if (!candidates.some((card) => !current.has(card.id))) {
    return { active: false, reason: 'no-alternatives', cost }
  }

  if (state.stones < cost) {
    return { active: false, reason: 'not-enough-stones', cost }
  }

  return { active: true, reason: null, cost }
}

/**
 * Spends one stone and replaces the shelf with a seeded roll from unowned
 * cards, excluding everything currently on the shelf. A blocked reroll never
 * changes the stock or the stone balance.
 */
export function rerollShop(
  state: MetaState,
  cards: readonly Card[] = loadCards(),
): ShopRerollResult {
  const availability = canRerollShop(state, cards)
  if (!availability.active) {
    return {
      ok: false,
      active: false,
      reason: availability.reason,
      cost: availability.cost,
      stones: state.stones,
    }
  }

  const current = new Set((state.shop?.offers ?? []).map((offer) => offer.cardId))
  const baseSeed = state.shop?.seed ?? balance.combat.defaultSeed
  const seed = (baseSeed + 1) >>> 0
  const offers = generateOffers(state, seed, cards, current)

  state.stones -= availability.cost
  state.shop = { seed, offers }

  return {
    ok: true,
    active: true,
    reason: null,
    cost: availability.cost,
    stones: state.stones,
  }
}

/**
 * Replaces the stock with a new deterministic roll. Called after a cleared or
 * evacuated run; a failed run leaves the current stock untouched.
 */
export function restockShop(
  state: MetaState,
  cards: readonly Card[] = loadCards(),
): ShopState {
  const previous = state.shop ? stockKey(state.shop.offers) : null
  const baseSeed = state.shop?.seed ?? balance.combat.defaultSeed
  const attempts = shopCandidates(state, cards).length + 1

  let seed = baseSeed
  let offers = generateOffers(state, seed, cards)

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    seed = (baseSeed + attempt) >>> 0
    offers = generateOffers(state, seed, cards)
    if (previous === null || stockKey(offers) !== previous) break
  }

  state.shop = { seed, offers }
  return state.shop
}

/** Current stock resolved against cards.json, for the shop view. */
export function listOffers(
  state: MetaState,
  cards: readonly Card[] = loadCards(),
): ShopEntry[] {
  const shop = ensureShop(state, cards)
  const owned = new Set(state.owned.map((item) => item.cardId))
  const entries: ShopEntry[] = []

  for (const offer of shop.offers) {
    const card = cards.find((entry) => entry.id === offer.cardId)
    if (!card) continue

    entries.push({
      cardId: offer.cardId,
      card,
      price: offer.price,
      sold: offer.sold,
      owned: owned.has(offer.cardId),
      affordable: state.gold >= offer.price,
    })
  }

  return entries
}

/**
 * Buys one offer. On success the card enters the collection at level 1 / 0 XP
 * and gold is charged exactly once; a blocked purchase never mutates state.
 */
export function buyCard(
  state: MetaState,
  cardId: string,
  cards: readonly Card[] = loadCards(),
): BuyCardResult {
  const shop = ensureShop(state, cards)
  const card = cards.find((entry) => entry.id === cardId)

  if (!card) {
    return { ok: false, reason: 'unknown-card', cardId, price: 0, gold: state.gold }
  }

  const offer = shop.offers.find((entry) => entry.cardId === cardId)

  if (!offer) {
    return { ok: false, reason: 'not-in-stock', cardId, price: 0, gold: state.gold }
  }

  if (offer.sold) {
    return {
      ok: false,
      reason: 'already-sold',
      cardId,
      price: offer.price,
      gold: state.gold,
    }
  }

  if (state.owned.some((item) => item.cardId === cardId)) {
    return {
      ok: false,
      reason: 'already-owned',
      cardId,
      price: offer.price,
      gold: state.gold,
    }
  }

  if (state.gold < offer.price) {
    return {
      ok: false,
      reason: 'not-enough-gold',
      cardId,
      price: offer.price,
      gold: state.gold,
    }
  }

  state.gold -= offer.price
  state.owned.push({ cardId, level: 1, xp: 0 })
  offer.sold = true

  return {
    ok: true,
    reason: null,
    cardId,
    price: offer.price,
    gold: state.gold,
  }
}
