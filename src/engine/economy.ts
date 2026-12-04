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
 * Cards that may appear in the shop. Bosses are excluded on purpose: they are
 * unlocked through progression (T-10), not bought, so selling them would skip
 * the faction unlock rule.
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
): ShopOffer[] {
  const rng = mulberry32(seed)
  const candidates = shopCandidates(state, cards)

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
