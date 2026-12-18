import { describe, it } from 'vitest'
import { balance } from '../src/engine/balance.ts'
import { loadCards } from '../src/engine/cards.ts'
import type { Combatant } from '../src/engine/combat.ts'
import {
  autoPlayDiceDuel,
  createDiceCombat,
} from '../src/engine/diceCombat.ts'
import {
  advanceTo,
  availableNodeIds,
  bossCardIds,
  cardIsAlive,
  commitGraphDuel,
  eligibleCardIds,
  graphOutcome,
  markNodeFailed,
  nodeById,
  openChest,
  prepareGraphDuel,
  resolveTrap,
  wipeGraphSquad,
  type GraphNode,
  type GraphRunState,
} from '../src/engine/graphMeta.ts'
import {
  loadDungeonDefinitions,
  resolveRun,
  startGraphRun,
  type GraphRun,
} from '../src/engine/dungeonMeta.ts'
import { createNewGame, type MetaState } from '../src/engine/meta.ts'
import { levelUp, unlockBosses } from '../src/engine/progression.ts'
import type { RunOutcome } from '../src/engine/progression.ts'
import { bannerFactions, squadRunCards } from '../src/engine/squad.ts'
import {
  COMBAT_CLASSES,
  FACTIONS,
  type CombatClass,
  type Faction,
} from '../src/engine/types.ts'

const DUNGEON_IDS = ['ashen-crypt', 'sunken-temple', 'abyss-throne'] as const
const RUNS = Number(process.env.SIM_N ?? 1000)
const VERBOSE = process.env.SIM_VERBOSE === '1'
const TRACE = process.env.SIM_TRACE === '1'

type DungeonId = (typeof DUNGEON_IDS)[number]

interface DuelSample {
  nodeType: 'enemy' | 'boss'
  playerFaction: Faction
  playerClass: CombatClass
  playerLevel: number
  enemyFaction: Faction
  enemyClass: CombatClass
  enemyLevel: number
  won: boolean
  /** Mirror probes only: did the equal-speed coin flip give the player first move? */
  firstPlayer?: boolean
}

interface RunResult {
  outcome: RunOutcome | 'aborted'
  steps: number
  pathColumns: number[]
  fights: number
  traps: number
  trapHits: number
  chests: number
  skips: number
  gold: number
  stones: number
  hitXp: number
  outcomeXp: number
  survivors: number
  bossAttempted: boolean
  bossWon: boolean
  duels: DuelSample[]
}

interface Tally {
  runs: number
  cleared: number
  evacuated: number
  failed: number
  aborted: number
  steps: number
  pathLength: number
  fights: number
  traps: number
  trapHits: number
  chests: number
  skips: number
  skipRuns: number
  gold: number
  stones: number
  hitXp: number
  outcomeXp: number
  survivors: number
  bossAttempts: number
  bossWins: number
}

function emptyTally(): Tally {
  return {
    runs: 0,
    cleared: 0,
    evacuated: 0,
    failed: 0,
    aborted: 0,
    steps: 0,
    pathLength: 0,
    fights: 0,
    traps: 0,
    trapHits: 0,
    chests: 0,
    skips: 0,
    skipRuns: 0,
    gold: 0,
    stones: 0,
    hitXp: 0,
    outcomeXp: 0,
    survivors: 0,
    bossAttempts: 0,
    bossWins: 0,
  }
}

function addRun(tally: Tally, result: RunResult): void {
  tally.runs += 1
  if (result.outcome === 'cleared') tally.cleared += 1
  else if (result.outcome === 'evacuated') tally.evacuated += 1
  else if (result.outcome === 'failed') tally.failed += 1
  else tally.aborted += 1
  tally.steps += result.steps
  tally.pathLength += result.pathColumns.length - 1
  tally.fights += result.fights
  tally.traps += result.traps
  tally.trapHits += result.trapHits
  tally.chests += result.chests
  tally.skips += result.skips
  if (result.skips > 0) tally.skipRuns += 1
  tally.gold += result.gold
  tally.stones += result.stones
  tally.hitXp += result.hitXp
  tally.outcomeXp += result.outcomeXp
  tally.survivors += result.survivors
  if (result.bossAttempted) tally.bossAttempts += 1
  if (result.bossWon) tally.bossWins += 1
}

function percent(part: number, total: number): number {
  return total === 0 ? 0 : (part / total) * 100
}

function fmt(value: number, digits = 1): string {
  return value.toFixed(digits)
}

function cloneState(state: MetaState): MetaState {
  return structuredClone(state)
}

type FoughtAt = Map<string, number>

function averageDamage(card: GraphRunState['dungeon']['cards'][number]): number {
  return ((card.dmg?.[0] ?? card.atk) + (card.dmg?.[1] ?? card.atk)) / 2
}

/**
 * The engine's rotation only benches a card when another card enters a duel.
 * A human playing the intended "rest until everyone else has fought" rule
 * would not send the same low-hp card into back-to-back fights, so the sim
 * tracks that rule locally instead of exploiting the implementation detail.
 */
function isResting(
  run: GraphRunState,
  cardId: string,
  foughtAt: FoughtAt,
): boolean {
  const fought = foughtAt.get(cardId)
  if (fought === undefined) return false

  return run.dungeon.cards.some(
    (card) =>
      card.cardId !== cardId &&
      !card.isBoss &&
      cardIsAlive(run.dungeon, card.cardId) &&
      (foughtAt.get(card.cardId) ?? -1) <= fought,
  )
}

function duelScore(
  run: GraphRunState,
  cardId: string,
  enemy: NonNullable<GraphNode['enemy']>,
): number {
  const card = run.dungeon.cards.find((entry) => entry.cardId === cardId)!
  const playerDamage = averageDamage(card)
  const enemyDamage = averageDamage(enemy)
  const offense = playerDamage / Math.max(enemy.hp, 1)
  const defense = Math.max(card.hp, 1) / Math.max(enemyDamage, 1)
  const first = (card.speed ?? 0) >= (enemy.speed ?? 0) ? 1.1 : 0.9
  return offense * defense * first
}

/** One simulated player decision: choices intentionally mirror a reasonable human. */
function chooseCard(
  run: GraphRunState,
  node: GraphNode,
  foughtAt: FoughtAt,
): string | undefined {
  const ids = eligibleCardIds(run, node)
  if (ids.length === 0) return undefined

  if (node.type === 'trap') {
    // Fast cards dodge traps; low value is the tie-break for a failed dodge.
    return [...ids].sort((a, b) => {
      const left = run.dungeon.cards.find((card) => card.cardId === a)!
      const right = run.dungeon.cards.find((card) => card.cardId === b)!
      return (
        (right.speed ?? 0) - (left.speed ?? 0) ||
        averageDamage(left) - averageDamage(right) ||
        left.cardId.localeCompare(right.cardId)
      )
    })[0]
  }

  if (node.type === 'boss') return ids[0]
  if (!node.enemy) return ids[0]

  const rested = ids.filter((id) => !isResting(run, id, foughtAt))
  const pool = rested.length > 0 ? rested : ids

  return [...pool].sort((a, b) => {
    return (
      duelScore(run, b, node.enemy!) - duelScore(run, a, node.enemy!) ||
      a.localeCompare(b)
    )
  })[0]
}

function chooseNext(run: GraphRunState): GraphNode | null {
  const ids = availableNodeIds(run)
  if (ids.length === 0) return null
  const nodes = ids.map((id) => nodeById(run.graph, id))

  const chest = nodes.find((node) => node.type === 'chest')
  if (chest) return chest

  const boss = nodes.find((node) => node.type === 'boss')
  const exit = nodes.find((node) => node.type === 'exit')
  if (boss) {
    // A living boss card can win the run; without one the only sane move is out.
    return bossCardIds(run).length > 0 ? boss : (exit ?? boss)
  }

  const enemy = nodes.find((node) => node.type === 'enemy')
  if (enemy) return enemy

  const trap = nodes.find((node) => node.type === 'trap')
  if (trap) return trap

  return nodes[0] ?? null
}

function aliveCount(run: GraphRunState): number {
  return run.dungeon.cards.filter((card) => cardIsAlive(run.dungeon, card.cardId)).length
}

function failNode(run: GraphRunState): 'failed' | 'continue' {
  if (availableNodeIds(run).length === 0) {
    wipeGraphSquad(run)
    return 'failed'
  }
  if (aliveCount(run) === 0) return 'failed'
  return 'continue'
}

function recordDuel(
  run: GraphRunState,
  node: GraphNode,
  cardId: string,
  won: boolean,
  samples: DuelSample[],
): void {
  const card = run.dungeon.cards.find((entry) => entry.cardId === cardId)
  if (!card || !node.enemy) return
  samples.push({
    nodeType: node.type === 'boss' ? 'boss' : 'enemy',
    playerFaction: card.faction,
    playerClass: card.cls,
    playerLevel: card.level ?? 1,
    enemyFaction: node.enemy.faction,
    enemyClass: node.enemy.cls,
    enemyLevel: node.enemy.level ?? 1,
    won,
  })
}

function simulateRun(
  state: MetaState,
  dungeonId: DungeonId,
  seed: number,
  artifacts: readonly string[] = state.artifactsOwned,
): RunResult {
  const cards = loadCards()
  const squad = state.squad
  const runCards = squadRunCards(
    squad,
    state.owned,
    cards,
  )
  const run = startGraphRun(runCards, dungeonId, {
    seed,
    artifacts: artifacts as GraphRun['dungeon']['artifacts'],
    playerTraits: bannerFactions(squad, cards),
  }) as GraphRun

  const result: RunResult = {
    outcome: 'aborted',
    steps: 0,
    pathColumns: [run.graph.nodes.find((node) => node.id === run.currentNode)!.column],
    fights: 0,
    traps: 0,
    trapHits: 0,
    chests: 0,
    skips: 0,
    gold: 0,
    stones: 0,
    hitXp: 0,
    outcomeXp: 0,
    survivors: 0,
    bossAttempted: false,
    bossWon: false,
    duels: [],
  }

  const foughtAt: FoughtAt = new Map()
  let guard = 0
  let outcome: RunOutcome | null = null

  while (outcome === null && guard < 200) {
    guard += 1
    if (run.dungeon.finished) {
      outcome = 'failed'
      break
    }

    const node = chooseNext(run)
    if (!node) {
      outcome = 'failed'
      break
    }

    if (node.type === 'exit') {
      outcome = 'evacuated'
      break
    }

    if (node.type === 'chest') {
      result.chests += 1
      openChest(run)
      advanceTo(run, node.id)
      result.pathColumns.push(node.column)
      result.steps += 1
      if (graphOutcome(run) === 'failed') {
        outcome = 'failed'
        break
      }
      continue
    }

    const cardId = chooseCard(run, node, foughtAt)
    if (!cardId) {
      outcome = 'failed'
      break
    }

    if (TRACE) {
      const card = run.dungeon.cards.find((entry) => entry.cardId === cardId)!
      console.log(
        `TRACE step=${guard} from=${run.currentNode} node=${node.id}/${node.type}/c${node.column} card=${cardId}/${card.faction}/${card.cls} hp=${card.hp}/${card.maxHp}`,
      )
    }

    if (node.type === 'trap') {
      result.traps += 1
      const trap = resolveTrap(run, node, cardId)
      if (trap.hit) result.trapHits += 1
      if (TRACE) {
        console.log(
          `TRACE trap hit=${trap.hit} chance=${fmt(trap.chance * 100)} dmg=${trap.damage} hpAfter=${trap.hpAfter} died=${trap.died}`,
        )
      }
      if (trap.died) {
        markNodeFailed(run, node.id)
        result.steps += 1
        if (failNode(run) === 'failed') {
          outcome = 'failed'
          break
        }
        continue
      }
      advanceTo(run, node.id)
      result.pathColumns.push(node.column)
      result.steps += 1
      if (graphOutcome(run) === 'failed') {
        outcome = 'failed'
        break
      }
      continue
    }

    // Enemy or boss duel.
    const prepared = prepareGraphDuel(run, node, cardId)
    autoPlayDiceDuel(prepared.dice)
    const committed = commitGraphDuel(run, prepared)
    foughtAt.set(cardId, run.round)
    const won = committed.winner === 'player'
    if (TRACE) {
      console.log(
        `TRACE duel vs ${node.enemy?.cardId}/${node.enemy?.faction}/${node.enemy?.cls} L${node.enemy?.level} winner=${committed.winner} playerHp=${committed.result.hpAfter} rounds=${prepared.dice.round}`,
      )
    }
    result.fights += 1
    recordDuel(run, node, cardId, won, result.duels)
    if (node.type === 'boss') {
      result.bossAttempted = true
      result.bossWon = won
    }

    if (!won) {
      if (node.type === 'boss') {
        outcome = 'failed'
        break
      }
      markNodeFailed(run, node.id)
      result.steps += 1
      if (failNode(run) === 'failed') {
        outcome = 'failed'
        break
      }
      continue
    }

    advanceTo(run, node.id)
    result.pathColumns.push(node.column)
    result.steps += 1
    if (node.type === 'boss') {
      outcome = 'cleared'
      break
    }
    if (graphOutcome(run) === 'failed') {
      outcome = 'failed'
      break
    }
  }

  if (outcome === null) outcome = 'failed'
  result.outcome = outcome

  for (let index = 1; index < result.pathColumns.length; index += 1) {
    const jump = result.pathColumns[index] - result.pathColumns[index - 1]
    if (jump === balance.nodeMap.skip) result.skips += 1
  }

  result.survivors = aliveCount(run)

  // Resolve the run exactly as the scene does, so XP/gold/stones are real.
  const resolution = resolveRun(state, run, outcome)
  result.gold = resolution.gold
  result.stones = resolution.stones
  result.hitXp = resolution.xp.reduce((sum, delta) => sum + delta.hitXp, 0)
  result.outcomeXp = resolution.xp.reduce((sum, delta) => sum + delta.outcomeBonus, 0)

  return result
}

function starterState(): MetaState {
  return createNewGame()
}

function withBoss(
  state: MetaState,
  bossId: string,
  bossLevel: number,
  regularLevel = 1,
): MetaState {
  const next = cloneState(state)
  next.owned = next.owned.map((entry) => ({ ...entry, level: regularLevel }))
  if (!next.owned.some((entry) => entry.cardId === bossId)) {
    next.owned.push({ cardId: bossId, level: bossLevel, xp: 0 })
  } else {
    next.owned = next.owned.map((entry) =>
      entry.cardId === bossId ? { ...entry, level: bossLevel } : entry,
    )
  }
  next.squad[8] = bossId
  return next
}

interface Profile {
  id: string
  label: string
  state: MetaState
}

function profiles(): Profile[] {
  const starter = starterState()
  return [
    { id: 'starter', label: 'стартовый отряд без босса', state: starter },
    {
      id: 'boss1',
      label: 'стартовый отряд + светлый босс ур.1',
      state: withBoss(starter, 'light-arkhangel', 1, 1),
    },
    {
      id: 'boss2',
      label: 'обычные ур.2 + светлый босс ур.2',
      state: withBoss(starter, 'light-arkhangel', 2, 2),
    },
    {
      id: 'boss3',
      label: 'обычные ур.3 + светлый босс ур.3',
      state: withBoss(starter, 'light-arkhangel', 3, 3),
    },
  ]
}

function runProfile(profile: Profile, dungeonId: DungeonId, runs: number): {
  tally: Tally
  duels: DuelSample[]
} {
  const tally = emptyTally()
  const duels: DuelSample[] = []
  for (let index = 0; index < runs; index += 1) {
    const state = cloneState(profile.state)
    const seed = 1000 + index * 17 + DUNGEON_IDS.indexOf(dungeonId) * 101
    const result = simulateRun(state, dungeonId, seed)
    addRun(tally, result)
    duels.push(...result.duels)
  }
  return { tally, duels }
}

interface DuelTally {
  fights: number
  wins: number
}

function duelWinrates(
  duels: DuelSample[],
  key: (sample: DuelSample) => string | null,
): Map<string, DuelTally> {
  const map = new Map<string, DuelTally>()
  for (const sample of duels) {
    const value = key(sample)
    if (value === null) continue
    const tally = map.get(value) ?? { fights: 0, wins: 0 }
    tally.fights += 1
    if (sample.won) tally.wins += 1
    map.set(value, tally)
  }
  return map
}

function printRunTable(title: string, rows: Array<{ label: string; tally: Tally }>): void {
  console.log(`\n### ${title}\n`)
  console.log(
    '| Профиль | Успех | Cleared | Evacuated | Failed | Бои | Ловушки | Ловушки: попадания | Сундуки | Путь | Skip+2 (забеги) | Золото | Камни | XP удары | XP исход |',
  )
  console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const row of rows) {
    const t = row.tally
    console.log(
      `| ${row.label} | ${fmt(percent(t.cleared + t.evacuated, t.runs))}% | ${fmt(percent(t.cleared, t.runs))}% | ${fmt(percent(t.evacuated, t.runs))}% | ${fmt(percent(t.failed, t.runs))}% | ${fmt(t.fights / t.runs, 2)} | ${fmt(t.traps / t.runs, 2)} | ${fmt(percent(t.trapHits, t.traps))}% | ${fmt(t.chests / t.runs, 2)} | ${fmt(t.pathLength / t.runs, 2)} | ${fmt(percent(t.skipRuns, t.runs))}% | ${fmt(t.gold / t.runs, 0)} | ${fmt(t.stones / t.runs, 2)} | ${fmt(t.hitXp / t.runs, 1)} | ${fmt(t.outcomeXp / t.runs, 1)} |`,
    )
  }
}

function printDuelTable(
  title: string,
  duels: DuelSample[],
  keyName: string,
  key: (sample: DuelSample) => string | null,
  minFights = 30,
): void {
  const map = duelWinrates(duels, key)
  console.log(`\n### ${title}\n`)
  console.log(`| ${keyName} | Бои | Победы | Винрейт |`)
  console.log('|---|---:|---:|---:|')
  for (const [value, tally] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (tally.fights < minFights) continue
    console.log(
      `| ${value} | ${tally.fights} | ${tally.wins} | ${fmt(percent(tally.wins, tally.fights))}% |`,
    )
  }
}

function profileForDungeon(profileId: string, dungeonId: DungeonId): Profile {
  const all = profiles()
  if (profileId !== 'auto') {
    return all.find((entry) => entry.id === profileId) ?? all[0]
  }
  if (dungeonId === 'ashen-crypt') return all[1]
  if (dungeonId === 'sunken-temple') return all[2]
  return all[3]
}

function main(): void {
  const cards = loadCards()
  const definitions = loadDungeonDefinitions(cards)
  console.log(`# BAL-02 simulation (${RUNS} runs per dungeon/profile)`)
  console.log(`\nDungeons: ${definitions.map((entry) => entry.name).join(', ')}`)
  console.log(
    `Thresholds: ${balance.xp.thresholds.join(' / ')} XP, stones L2=${balance.economy.stoneCostLevel2}, L3=${balance.economy.stoneCostLevel3}`,
  )

  const group = process.env.SIM_GROUP ?? 'level'
  const allDuels: DuelSample[] = []

  if (group === 'profiles') {
    const allProfiles = profiles()
    for (const dungeonId of DUNGEON_IDS) {
      const rows = allProfiles.map((profile) => {
        const { tally, duels } = runProfile(profile, dungeonId, RUNS)
        allDuels.push(...duels)
        return { label: profile.label, tally }
      })
      printRunTable(`Данж ${dungeonId} — профили`, rows)
    }
  } else {
    for (const dungeonId of DUNGEON_IDS) {
      const profile = profileForDungeon(process.env.SIM_PROFILE ?? 'auto', dungeonId)
      const { tally, duels } = runProfile(profile, dungeonId, RUNS)
      allDuels.push(...duels)
      printRunTable(`Данж ${dungeonId} — ${profile.label}`, [
        { label: profile.label, tally },
      ])
    }
  }

  printDuelTable(
    'Винрейты фракций (обычные бои)',
    allDuels.filter((sample) => sample.nodeType === 'enemy'),
    'Фракция',
    (sample) => sample.playerFaction,
  )
  printDuelTable(
    'Винрейты классов (обычные бои)',
    allDuels.filter((sample) => sample.nodeType === 'enemy'),
    'Класс',
    (sample) => sample.playerClass,
  )
  printDuelTable(
    'Боссы (все бои с боссом)',
    allDuels.filter((sample) => sample.nodeType === 'boss'),
    'Фракция игрока',
    (sample) => sample.playerFaction,
  )

  if (VERBOSE) {
    console.log('\nDuel samples:', allDuels.length)
  }
}

/**
 * Meta pacing probe: play a fresh save on the first dungeon with the starter
 * squad, buy level-ups as soon as XP and stones allow, and report when the
 * first level 2 and the first unlocked boss appear. The dungeon itself is not
 * replayed with the unlocked boss here; run profiles cover that separately.
 */
function simulatePacing(maxRuns: number): void {
  const state = starterState()
  const cards = loadCards()
  let firstLevel2 = 0
  let firstBoss = 0
  let firstBossId = ''
  let totalGold = 0
  let totalStones = 0

  for (let runIndex = 1; runIndex <= maxRuns; runIndex += 1) {
    const result = simulateRun(state, 'ashen-crypt', 5000 + runIndex * 13)
    totalGold += result.gold
    totalStones += result.stones
    // The engine has already applied XP through resolveRun.

    let upgraded = true
    while (upgraded) {
      upgraded = false
      const candidates = state.owned
        .map((owned) => ({ owned, card: cards.find((entry) => entry.id === owned.cardId) }))
        .filter((entry) => entry.card !== undefined)
        .sort((a, b) => b.owned.xp - a.owned.xp)
      for (const { owned } of candidates) {
        const check = levelUp(state, owned.cardId, cards)
        if (check.ok) {
          if (check.nextLevel === 2 && firstLevel2 === 0) firstLevel2 = runIndex
          upgraded = true
          const added = unlockBosses(state, cards)
          if (added.length > 0 && firstBoss === 0) {
            firstBoss = runIndex
            firstBossId = added[0]
          }
          break
        }
      }
    }

    if (firstBoss > 0) break
  }

  console.log('\n### Пейсинг мета-прогрессии (стартовый отряд, данж 1)\n')
  console.log('| Метрика | Значение |')
  console.log('|---|---:|')
  console.log(`| Первый уровень 2 | забег ${firstLevel2 || '—'} |`)
  console.log(`| Первый разблокированный босс | забег ${firstBoss || '—'}${firstBossId ? ` (${firstBossId})` : ''} |`)
  console.log(`| Накоплено золота к этому моменту | ${totalGold} |`)
  console.log(`| Накоплено камней к этому моменту | ${totalStones} |`)
  console.log(`| Порог L2 / L3 | ${balance.xp.thresholds.join(' / ')} XP |`)
  console.log(`| Стоимость L2 / L3 | ${balance.economy.stoneCostLevel2} / ${balance.economy.stoneCostLevel3} камня |`)
}

/** Clean stat/matrix parity probe: no traits, no artifacts, full hp. */
function simulateDuelBalance(fightsPerPair = 40): void {
  const cards = loadCards()
  const regular = cards.filter((card) => !card.isBoss)

  const combatant = (
    faction: Faction,
    cls: CombatClass,
    level: number,
  ): Combatant | null => {
    const card = regular.find(
      (entry) => entry.faction === faction && entry.cls === cls,
    )
    const stats = card?.levels[level - 1]
    if (!card || !stats) return null
    return {
      cardId: card.id,
      faction: card.faction,
      cls: card.cls,
      atk: stats.atk,
      maxHp: stats.hp,
      hp: stats.hp,
      dmg: stats.dmg,
      speed: stats.speed,
      level,
    }
  }

  const duelSamples: DuelSample[] = []
  for (const level of [1, 2, 3]) {
    let seed = 7000 + level * 1000
    for (const playerFaction of FACTIONS) {
      for (const playerClass of COMBAT_CLASSES) {
        if (playerClass === 'boss') continue
        const player = combatant(playerFaction, playerClass, level)
        if (!player) continue
        for (const enemyFaction of FACTIONS) {
          for (const enemyClass of COMBAT_CLASSES) {
            if (enemyClass === 'boss') continue
            const enemy = combatant(enemyFaction, enemyClass, level)
            if (!enemy) continue
            for (let fight = 0; fight < fightsPerPair; fight += 1) {
              seed += 1
              const combat = autoPlayDiceDuel(createDiceCombat(player, enemy, { seed }))
              const playerWon = combat.winner === 'player'
              // CBT-01 role-balanced matrix: credit the winning card with a win
              // and the losing card with a loss regardless of which side got
              // the smart player policy. This cancels the acting-side
              // Intent & Break edge so stats parity is measured instead.
              duelSamples.push({
                nodeType: 'enemy',
                playerFaction,
                playerClass,
                playerLevel: level,
                enemyFaction,
                enemyClass,
                enemyLevel: level,
                won: playerWon,
              })
              duelSamples.push({
                nodeType: 'enemy',
                playerFaction: enemyFaction,
                playerClass: enemyClass,
                playerLevel: level,
                enemyFaction: playerFaction,
                enemyClass: playerClass,
                enemyLevel: level,
                won: !playerWon,
              })
            }
          }
        }
      }
    }
  }

  printDuelTable(
    'Изолированные дуэли: фракции (обе роли, без трейтов и артефактов)',
    duelSamples,
    'Фракция',
    (sample) => sample.playerFaction,
  )
  printDuelTable(
    'Изолированные дуэли: классы (обе роли, без трейтов и артефактов)',
    duelSamples,
    'Класс',
    (sample) => sample.playerClass,
  )
  if (VERBOSE) {
    printDuelTable(
      'Изолированные дуэли: фракция/класс',
      duelSamples,
      'Фракция/класс',
      (sample) => `${sample.playerFaction}/${sample.playerClass}`,
    )
  }
}

/**
 * Mirror probe (INIT-01): the same faction/class/level on both sides. With
 * equal effective speed the initiative is a seeded coin flip, so the player
 * should win about half of these fights. Includes boss mirrors separately.
 */
function simulateMirrorDuels(fightsPerPair = 200): void {
  const cards = loadCards()
  const samples: DuelSample[] = []

  for (const level of [1, 2, 3]) {
    let seed = 9000 + level * 1000
    for (const faction of FACTIONS) {
      for (const cls of COMBAT_CLASSES) {
        const card = cards.find((entry) => entry.faction === faction && entry.cls === cls)
        const stats = card?.levels[level - 1]
        if (!card || !stats) continue

        const fighter: Combatant = {
          cardId: card.id,
          faction: card.faction,
          cls: card.cls,
          atk: stats.atk,
          maxHp: stats.hp,
          hp: stats.hp,
          dmg: stats.dmg,
          speed: stats.speed,
          level,
        }

        for (let fight = 0; fight < fightsPerPair; fight += 1) {
          seed += 1
          const combat = autoPlayDiceDuel(
            createDiceCombat(fighter, fighter, {
              seed,
              playerTraits: [faction],
              enemyTraits: [faction],
            }),
          )
          samples.push({
            nodeType: cls === 'boss' ? 'boss' : 'enemy',
            playerFaction: faction,
            playerClass: cls,
            playerLevel: level,
            enemyFaction: faction,
            enemyClass: cls,
            enemyLevel: level,
            won: combat.winner === 'player',
            firstPlayer: combat.initiative.first === 'player',
          })
        }
      }
    }
  }

  console.log('\n### Зеркальные дуэли (та же фракция/класс/уровень)\n')
  console.log('| Срез | Бои | Победы | Винрейт | Первый ход игрока (coin flip) |')
  console.log('|---|---:|---:|---:|---:|')
  const rows: Array<[string, DuelSample[]]> = [
    ['Все зеркала', samples],
    ['Только боссы', samples.filter((sample) => sample.playerClass === 'boss')],
    ...([1, 2, 3] as const).map(
      (level): [string, DuelSample[]] => [
        `Уровень ${level}`,
        samples.filter((sample) => sample.playerLevel === level),
      ],
    ),
  ]
  for (const [label, subset] of rows) {
    const wins = subset.filter((sample) => sample.won).length
    const first = subset.filter((sample) => sample.firstPlayer).length
    console.log(
      `| ${label} | ${subset.length} | ${wins} | ${fmt(percent(wins, subset.length))}% | ${fmt(percent(first, subset.length))}% |`,
    )
  }

  printDuelTable('Зеркала: фракции', samples, 'Фракция', (sample) => sample.playerFaction)
  printDuelTable('Зеркала: классы', samples, 'Класс', (sample) => sample.playerClass)
}

describe('BAL-02 node-map simulation', () => {
  it('runs the configured simulation and prints tables', () => {
    main()
    simulateDuelBalance(Number(process.env.SIM_DUELS ?? 40))
    simulateMirrorDuels(Number(process.env.SIM_MIRROR ?? 200))
    if (process.env.SIM_PACING === '1') {
      simulatePacing(Number(process.env.SIM_PACING_RUNS ?? 20))
    }
  }, 300000)
})
