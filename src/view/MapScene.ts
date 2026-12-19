import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { loadCards } from '../engine/cards.ts'
import { combatSpeed, type Side } from '../engine/combat.ts'
import {
  advanceTo,
  availableNodeIds,
  cardIsAlive,
  commitGraphDuel,
  eligibleCardIds,
  enemyCardIds,
  graphOutcome,
  markNodeFailed,
  openChest,
  prepareGraphDuel,
  resolveTrap,
  trapChance,
  trapDamage,
  wipeGraphSquad,
  type GraphDuelResult,
  type GraphNode,
  type GraphNodeType,
  type PreparedGraphDuel,
  type TrapResult,
} from '../engine/graphMeta.ts'
import {
  canEvacuate,
  dungeonArtifactId,
  dungeonBossFaction,
  finishRun,
  loadDungeonDefinitions,
  runDungeon,
  startGraphRun,
  type DungeonDefinition,
  type GraphRun,
  type RunResolution,
} from '../engine/dungeonMeta.ts'
import { enemyTraitsFor } from '../engine/dungeon.ts'
import { MetaStore } from '../engine/meta.ts'
import { xpProgress } from '../engine/progression.ts'
import {
  advanceDiceRound,
  canConfirm,
  resolveRound,
  type DiceEvent,
} from '../engine/diceCombat.ts'
import { COIN_FLIP_THRESHOLD, mulberry32 } from '../engine/rng.ts'
import {
  bannerFactions,
  baseCardId,
  canEnterDungeon,
  squadRunCards,
} from '../engine/squad.ts'
import type { Card, CombatClass, Faction } from '../engine/types.ts'
import { xpFromHits } from '../engine/xp.ts'
import { cardName as localizedCardName, className, factionName, t, traitName } from '../i18n.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { addCampaignVictoryOverlay } from './campaignVictory.ts'
import { clampScroll, dragScroll } from './collectionLayout.ts'
import { DiceDuelView } from './DiceDuelView.ts'
import { runResultView } from './dungeonResults.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { addSceneNav } from './navBar.ts'
import {
  ARTIFACT_GLYPHS,
  colorToCss,
  defaultSpeed,
  matrixHints,
  otherSpeed,
  type SideNames,
} from './presentation.ts'
import { summarizeDiceCombat } from './results.ts'
import { SCENES } from './routing.ts'
import {
  addEventPanelBackground,
  addSceneBackground,
  addSceneBackgroundCover,
  dungeonBackgroundName,
  preloadSceneBackground,
  type EventBackgroundName,
  type SceneBackgroundName,
} from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { audio } from './audio.ts'
import {
  beginScene,
  markOverlay,
  restartScene,
  revealLayer,
  revealNewChildren,
  startScene,
} from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'
import { addAudioToggle } from './audioToggle.ts'
import { addLocaleToggle } from './localeToggle.ts'

const CARD_SCALE = L.squadCardScale
const CARD_W = L.cardW * CARD_SCALE
const CARD_H = L.cardH * CARD_SCALE
const PANEL_X = VIEW.W - L.panelW - L.edge
const PANEL_MID = PANEL_X + L.panelW / 2
const GAME_W = VIEW.W - L.panelW - L.edge * 2
const MAP_LEFT = L.edge + 70
const MAP_RIGHT = PANEL_X - 34
const MAP_TOP = 132
const MAP_BOTTOM = VIEW.H - 44
const MAP_CENTER_Y = (MAP_TOP + MAP_BOTTOM) / 2
const MAP_WIDTH = MAP_RIGHT - MAP_LEFT
const NODE_RADIUS = 28

interface DuelView {
  prepared: PreparedGraphDuel
  node: GraphNode
  names: SideNames
  screen: DiceDuelView
  speed: number
  locked: boolean
  timers: Phaser.Time.TimerEvent[]
}

/** DUN-06 full-screen duel picker geometry. */
const PICKER_COLUMNS = 4
const PICKER_GAP_X = 48
const PICKER_GAP_Y = 30
const PICKER_VIEW_TOP = 128
const PICKER_VIEW_BOTTOM = VIEW.H - 96
const PICKER_GRID_TOP = PICKER_VIEW_TOP + 16
const PICKER_BADGE_H = 24
const PICKER_RIGHT_EDGE = PANEL_X - L.edge

/** TR-01 trait names shown on the enemy info panel. */
const TRAIT_TYPES: Record<Faction, string> = {
  light: 'suppress',
  darkness: 'revive',
  horde: 'berserk',
  demon: 'steal',
}

const NODE_GLYPHS: Record<GraphNodeType, string> = {
  entrance: '⚒',
  enemy: '⚔',
  trap: '▲',
  chest: '⌂',
  boss: '☠',
  exit: '⎋',
}

const NODE_COLORS: Record<GraphNodeType, number> = {
  entrance: L.color.xp,
  enemy: L.color.danger,
  trap: L.color.warning,
  chest: L.color.gold,
  boss: L.color.danger,
  exit: L.color.success,
}

interface NodePoint {
  x: number
  y: number
}

/**
 * DUN-02 node-map scene. It renders the seeded graph, owns movement between
 * nodes and forwards every event to `graphMeta.ts`; the scene itself only
 * decides where to draw and which button was pressed.
 */
export class MapScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []
  private definitions: DungeonDefinition[] = []
  private run: GraphRun | null = null
  private resolution: RunResolution | null = null
  private duel: DuelView | null = null
  private busy = false
  private journal: string[] = []
  private overlay: Phaser.GameObjects.Container | null = null
  /** Global input hooks owned by the current overlay and removed on close. */
  private overlayCleanup: (() => void) | null = null
  /** SEL-01: card chosen in the current picker; confirmation is the only deploy. */
  private selectedInstanceId: string | null = null
  private backgroundName: SceneBackgroundName = 'dungeon1'

  constructor() {
    super(SCENES.dungeon)
  }

  init(): void {
    this.store = MetaStore.load()
    const stored = this.store.state.run
    if (stored?.kind === 'dungeon') {
      this.backgroundName = dungeonBackgroundName(stored.dungeonId)
    }
  }

  preload(): void {
    preloadSceneBackground(this, this.backgroundName)
    preloadSceneBackground(this, 'event-chest')
    preloadSceneBackground(this, 'event-trap')
    preloadCardArt(this)
  }

  create(): void {
    beginScene(this)
    this.cards = loadCards()
    this.definitions = loadDungeonDefinitions(this.cards)
    attachAutosaveIndicator(this, this.store)
    this.busy = false
    this.duel = null
    this.overlay = null
    this.selectedInstanceId = null

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.duel?.screen.destroy()
      this.duel = null
      this.overlayCleanup?.()
      this.overlayCleanup = null
      this.overlay = null
    })

    const stored = this.store.state.run
    this.run =
      stored?.kind === 'dungeon' && stored.graph !== undefined
        ? (stored as GraphRun)
        : null

    if (this.run) {
      this.backgroundName = dungeonBackgroundName(this.run.dungeonId)
    }

    addSceneBackground(this, this.backgroundName)

    if (this.resolution) {
      const resolution = this.resolution
      this.resolution = null
      addAudioToggle(this)
      this.showResults(resolution)
      return
    }

    if (this.run) {
      if (graphOutcome(this.run) === 'failed') {
        const current = this.run.graph.nodes.find(
          (node) => node.id === this.run?.currentNode,
        )
        if (
          availableNodeIds(this.run).length === 0 &&
          current?.type !== 'boss' &&
          current?.type !== 'exit'
        ) {
          wipeGraphSquad(this.run)
        }
        this.finish('failed')
        return
      }
      if (this.run.pendingDuel) {
        // Resumed duels skip `buildMap`, which normally mounts the shared
        // header toggles; keep the global audio/locale controls available.
        addAudioToggle(this)
        addLocaleToggle(this)
        this.resumeDuel(this.run, this.run.pendingDuel)
        return
      }
      this.buildMap(this.run)
      return
    }

    this.buildStart()
  }

  private buildHeader(title: string, subtitle: string): void {
    const titleText = this.add.text(L.margin, 28, title, {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })

    this.add.text(L.margin, 70, subtitle, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
      shadow: TEXT_SHADOW,
    })

    const navStartX = Math.max(L.margin + 200, L.margin + titleText.width + 48)
    addSceneNav(this, SCENES.dungeon, 38, navStartX)
  }

  private buildStart(): void {
    this.buildHeader(t('map.title'), t('map.subtitle'))

    if (!canEnterDungeon(this.store.state.squad, this.cards)) {
      this.add.text(L.margin, 140, t('map.needCard'), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.warning),
        shadow: TEXT_SHADOW,
      })
      addOutlineButton(this, {
        x: L.margin + 130,
        y: 190,
        width: 260,
        height: 56,
        label: t('map.toSquad'),
        onClick: () => startScene(this, SCENES.squad),
      })
      return
    }

    this.add.text(L.margin, 130, t('map.chooseDungeon'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })

    this.definitions.forEach((definition, index) => {
      this.buildDungeonChoice(definition, index)
    })
  }

  private buildDungeonChoice(definition: DungeonDefinition, index: number): void {
    const width = 400
    const height = 320
    const gap = 30
    const total =
      this.definitions.length * width + (this.definitions.length - 1) * gap
    const startX = L.edge + (GAME_W - total) / 2
    const x = startX + index * (width + gap)
    const y = 190
    const boss = this.cards.find((card) => card.id === definition.boss.cardId)
    const density = balance.nodeMap.density[index] ?? balance.nodeMap.density[0]

    const rect = this.add
      .rectangle(x, y, width, height, L.color.surface2)
      .setOrigin(0, 0)
      .setStrokeStyle(2, L.color.line)
      .setInteractive({ useHandCursor: true })
    rect.on('pointerdown', () => this.begin(definition))

    this.add.text(x + 24, y + 22, t('dungeon.' + definition.id), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })
    this.add.text(
      x + 24,
      y + 58,
      t('map.dungeonLine', {
        columns: balance.nodeMap.columns,
        boss: localizedCardName(definition.boss.cardId, boss?.name ?? definition.boss.cardId),
      }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
        wordWrap: { width: width - 48, useAdvancedWrap: true },
      },
    )
    this.add.text(
      x + 24,
      y + 112,
      density === undefined
        ? t('map.densityFixed')
        : t('map.density', { min: density.min, max: density.max }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.ink),
      },
    )
    addOutlineButton(this, {
      x: x + 124,
      y: y + height - 48,
      width: 200,
      height: 48,
      label: t('map.startRun'),
      primary: true,
      onClick: () => this.begin(definition),
    })
  }

  private begin(definition: DungeonDefinition): void {
    if (!canEnterDungeon(this.store.state.squad, this.cards)) return

    const runCards = squadRunCards(
      this.store.state.squad,
      this.store.state.owned,
      this.cards,
    )
    const run = startGraphRun(runCards, definition.id, {
      artifacts: this.store.state.artifactsOwned,
      playerTraits: bannerFactions(this.store.state.squad, this.cards),
    })

    this.store.decide((state) => {
      state.run = run
    })
    this.run = run as GraphRun
    this.resolution = null
    this.journal = [t('map.runStarted', { name: t('dungeon.' + definition.id) })]
    audio.play('deploy')
    restartScene(this)
  }

  private buildMap(run: GraphRun): void {
    const definition = runDungeon(run)
    if (run.dungeon.bossFaction === undefined) {
      run.dungeon.bossFaction = dungeonBossFaction(definition, this.cards)
    }

    const current = run.currentNode
    const column = run.graph.nodes.find((node) => node.id === current)?.column ?? 0

    this.buildHeader(
      t('dungeon.' + definition.id),
      t('map.nodeLine', {
        column,
        bossColumn: balance.nodeMap.bossColumn,
        visited: run.visited.length,
      }),
    )

    this.buildMapArea(run)
    this.buildSidebar(run, definition)
  }

  private nodePositions(run: GraphRun): Map<string, NodePoint> {
    const byColumn = new Map<number, GraphNode[]>()
    for (const node of run.graph.nodes) {
      const column = byColumn.get(node.column) ?? []
      column.push(node)
      byColumn.set(node.column, column)
    }

    const positions = new Map<string, NodePoint>()
    const bossColumn = balance.nodeMap.bossColumn

    for (const [column, nodes] of byColumn) {
      const x = MAP_LEFT + (column / bossColumn) * MAP_WIDTH
      const count = nodes.length
      const spacing = Math.min(112, (MAP_BOTTOM - MAP_TOP) / (count + 1))
      const startY = MAP_CENTER_Y - ((count - 1) * spacing) / 2

      nodes.forEach((node, index) => {
        positions.set(node.id, { x, y: startY + index * spacing })
      })
    }

    return positions
  }

  private buildMapArea(run: GraphRun): void {
    const positions = this.nodePositions(run)
    const available = new Set(availableNodeIds(run))
    const visited = new Set(run.visited)
    const failed = new Set(run.failedNodes ?? [])
    const pathEdges = new Set<string>()
    for (let index = 1; index < run.visited.length; index += 1) {
      pathEdges.add(`${run.visited[index - 1]}->${run.visited[index]}`)
    }

    const g = this.add.graphics()

    for (const edge of run.graph.edges) {
      const from = positions.get(edge.from)
      const to = positions.get(edge.to)
      if (!from || !to) continue

      const key = `${edge.from}->${edge.to}`
      const active = edge.from === run.currentNode && available.has(edge.to)
      const blocked =
        failed.has(edge.to) || (failed.has(edge.from) && !pathEdges.has(key))

      if (pathEdges.has(key)) {
        g.lineStyle(8, 0x05030a, 0.55)
        g.lineBetween(from.x, from.y, to.x, to.y)
        g.lineStyle(5, L.color.danger, 0.9)
        g.lineBetween(from.x, from.y, to.x, to.y)
      } else {
        // A dark underlay keeps dashed lines readable on bright scene art.
        g.lineStyle(active ? 5 : 4, 0x05030a, 0.6)
        this.drawDashedLine(g, from.x, from.y, to.x, to.y)
        g.lineStyle(
          active ? 3 : 2,
          active ? L.color.gold : blocked ? L.color.mute : L.color.line,
          active ? 0.95 : blocked ? 0.4 : 0.65,
        )
        this.drawDashedLine(g, from.x, from.y, to.x, to.y)
      }
    }

    for (const node of run.graph.nodes) {
      const point = positions.get(node.id)
      if (!point) continue
      const isAvailable = available.has(node.id)
      const isVisited = visited.has(node.id)
      const isCurrent = node.id === run.currentNode
      const isFailed = failed.has(node.id)
      const color = NODE_COLORS[node.type]
      const stroke = isCurrent || isAvailable
        ? L.color.gold
        : isFailed
          ? L.color.mute
          : isVisited
            ? L.color.danger
            : color
      const fillAlpha = isFailed ? 0.12 : isVisited ? 0.28 : 0.46

      if (isAvailable) {
        const ring = this.add
          .circle(point.x, point.y, NODE_RADIUS + 8, 0xffffff, 0)
          .setStrokeStyle(2, L.color.gold, 0.75)
        this.tweens.add({
          targets: ring,
          alpha: 0.2,
          scale: 1.12,
          duration: 900,
          yoyo: true,
          repeat: -1,
        })
      }

      this.add
        .circle(point.x, point.y, NODE_RADIUS + 3, 0x05030a, 0.5)
      const circle = this.add
        .circle(point.x, point.y, NODE_RADIUS, color, fillAlpha)
        .setStrokeStyle(isCurrent || isAvailable ? 4 : 2, stroke, 1)

      this.add
        .text(point.x, point.y - 2, NODE_GLYPHS[node.type], {
          fontFamily: L.family.sans,
          fontSize: '28px',
          color: colorToCss(
            isFailed ? L.color.mute : isVisited ? L.color.danger : L.color.ink,
          ),
          shadow: TEXT_SHADOW,
        })
        .setOrigin(0.5)

      if (isFailed) {
        this.add
          .text(point.x + NODE_RADIUS * 0.72, point.y - NODE_RADIUS * 0.72, '✕', {
            fontFamily: L.family.sans,
            fontSize: '20px',
            color: colorToCss(L.color.danger),
            shadow: TEXT_SHADOW,
          })
          .setOrigin(0.5)
      }

      this.add
        .text(
          point.x,
          point.y + NODE_RADIUS + 8,
          t('map.nodeTitle', {
            label: t('map.node.' + node.type),
            column: node.column,
            failed: isFailed ? t('map.nodeFailed') : '',
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(
              isCurrent || isAvailable
                ? L.color.gold
                : isFailed
                  ? L.color.mute
                  : isVisited
                    ? L.color.danger
                    : L.color.dim,
            ),
            shadow: TEXT_SHADOW,
          },
        )
        .setOrigin(0.5, 0)

      if (isAvailable) {
        circle
          .setInteractive({ useHandCursor: true })
          .on('pointerdown', () => {
            audio.play('press')
            this.openNode(run, node)
          })
      }
    }

    this.add.text(
      MAP_LEFT,
      MAP_BOTTOM + 6,
      t('map.legend'),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.mute),
        shadow: TEXT_SHADOW,
      },
    )
  }

  private drawDashedLine(
    g: Phaser.GameObjects.Graphics,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): void {
    const dx = x2 - x1
    const dy = y2 - y1
    const length = Math.hypot(dx, dy)
    if (length <= 0) return

    const dash = 12
    const gap = 9
    const ux = dx / length
    const uy = dy / length

    for (let offset = 0; offset < length; offset += dash + gap) {
      const end = Math.min(offset + dash, length)
      g.beginPath()
      g.moveTo(x1 + ux * offset, y1 + uy * offset)
      g.lineTo(x1 + ux * end, y1 + uy * end)
      g.strokePath()
    }
  }

  private buildSidebar(run: GraphRun, definition: DungeonDefinition): void {
    this.add
      .rectangle(PANEL_X, 0, L.panelW, VIEW.H, L.color.surface, L.background.panelAlpha)
      .setOrigin(0, 0)
      .setStrokeStyle(2, L.color.line)

    const textX = PANEL_X + L.margin
    this.add.text(textX, 105, t('map.squad'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    const ready = new Set(enemyCardIds(run))
    run.dungeon.cards.forEach((card, index) => {
      const y = 142 + index * 46
      const alive = cardIsAlive(run.dungeon, card.cardId)
      const status = !alive
        ? { label: t('map.dead'), color: L.color.danger }
        : card.isBoss
          ? { label: t('map.boss'), color: L.color.gold }
          : ready.has(card.cardId)
            ? { label: t('map.ready'), color: L.color.success }
            : { label: t('map.rest'), color: L.color.mute }

      this.add.text(textX, y, this.cardName(card.cardId), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(alive ? L.color.ink : L.color.mute),
      })
      this.add.text(
        textX,
        y + 18,
        `HP ${Math.max(card.hp, 0)}/${card.maxHp} · ⚡${combatSpeed(card)} · ${status.label}`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(status.color),
        },
      )
    })

    const lootY = 142 + run.dungeon.cards.length * 46 + 20
    this.add.text(textX, lootY, t('map.loot'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    this.add.text(textX, lootY + 32, t('map.gold', { gold: run.ledger.gold }), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.gold),
    })
    this.add.text(textX, lootY + 56, t('map.stones', { stones: run.ledger.stones }), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.xp),
    })

    const journalY = lootY + 96
    this.add.text(textX, journalY, t('map.journal'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    const journalLines =
      this.journal.length === 0 ? [t('map.journalEmpty')] : this.journal.slice(-7)
    this.add.text(textX, journalY + 32, journalLines.join('\n'), {
      fontFamily: L.family.sans,
      fontSize: L.font.tiny,
      color: colorToCss(L.color.dim),
      lineSpacing: 4,
      wordWrap: { width: L.panelW - L.margin * 2, useAdvancedWrap: true },
    })

    this.add.text(textX, journalY + 32 + 154, t('dungeon.' + definition.id), {
      fontFamily: L.family.sans,
      fontSize: L.font.tiny,
      color: colorToCss(L.color.mute),
    })

    const evacuate = canEvacuate(run)
    addOutlineButton(this, {
      x: PANEL_MID,
      y: VIEW.H - 80,
      width: L.panelW - L.margin * 2,
      height: 58,
      label: evacuate
        ? t('map.evacuate')
        : t('map.evacuateAfter', { column: balance.nodeMap.bossColumn }),
      enabled: evacuate,
      tone: evacuate ? L.color.warning : L.color.mute,
      fontSize: L.font.h2,
      onClick: () => this.finish('evacuated'),
    })
  }

  private openNode(run: GraphRun, node: GraphNode): void {
    if (this.busy || !this.run) return
    if (!availableNodeIds(run).includes(node.id)) return

    if (node.type === 'exit') {
      this.busy = true
      this.showExit(node)
      return
    }

    if (node.type === 'chest') {
      this.busy = true
      this.openChestNode(node)
      return
    }

    const eligible = eligibleCardIds(run, node)
    if (eligible.length === 0) {
      this.fail(
        node.type === 'boss'
          ? t('map.noBossCard')
          : t('map.noCard'),
      )
      return
    }

    if (node.type === 'trap') {
      this.busy = true
      this.showCardPicker(node, eligible)
      return
    }

    this.busy = true
    this.showCardPicker(node, eligible)
  }

  private fail(reason: string): void {
    if (!this.run) return
    this.journal.push(reason)
    this.finish('failed')
  }

  private clearOverlay(): void {
    this.overlayCleanup?.()
    this.overlayCleanup = null
    this.selectedInstanceId = null
    if (this.overlay) {
      this.tweens.killTweensOf(this.overlay)
      this.overlay.destroy(true)
      this.overlay = null
    }
  }

  /** Chains another cleanup hook onto the overlay currently on screen. */
  private addOverlayCleanup(cleanup: () => void): void {
    const previous = this.overlayCleanup
    this.overlayCleanup = () => {
      previous?.()
      cleanup()
    }
  }

  /**
   * SEL-01 keyboard shortcuts: Enter confirms the current choice, Esc clears it
   * first and only then acts as "Back".
   */
  private bindPickerKeys(handlers: {
    confirm: () => void
    cancel: () => void
  }): void {
    const keyboard = this.input.keyboard
    if (!keyboard) return

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat) return
      if (event.key === 'Enter') {
        event.preventDefault()
        handlers.confirm()
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        handlers.cancel()
      }
    }

    keyboard.on('keydown', onKeyDown)
    this.addOverlayCleanup(() => keyboard.off('keydown', onKeyDown))
  }

  private overlayLayer(transparent = false): Phaser.GameObjects.Container {
    this.clearOverlay()
    const layer = this.add.container(0, 0).setDepth(100)
    this.overlay = layer

    // Event overlays leave the dungeon scene visible outside their frame; the
    // transparent hit area still blocks clicks on the map underneath.
    layer.add(
      this.add
        .rectangle(
          VIEW.W / 2,
          VIEW.H / 2,
          VIEW.W,
          VIEW.H,
          0x000000,
          transparent ? 0 : 0.82,
        )
        .setInteractive(),
    )

    revealLayer(this, layer)
    return layer
  }

  /**
   * Event frame: optional art is drawn inside the panel bounds (cover + crop)
   * while everything outside stays on the dungeon backdrop. Content gets its
   * own ~92% plaque + text shadow for readability.
   */
  private eventPlaque(
    layer: Phaser.GameObjects.Container,
    width: number,
    height: number,
    stroke: number,
    background?: EventBackgroundName,
  ): void {
    if (background) {
      layer.add(
        addEventPanelBackground(
          this,
          background,
          VIEW.W / 2,
          VIEW.H / 2,
          width,
          height,
          this.backgroundName,
        ),
      )
    }

    layer.add(
      this.add
        .rectangle(
          VIEW.W / 2,
          VIEW.H / 2,
          width,
          height,
          background ? 0x000000 : L.color.surface2,
          background ? 0 : L.background.panelAlpha,
        )
        .setStrokeStyle(L.panel.strongStrokeWidth, stroke),
    )
  }

  /** Local ~92% plaque behind a block of event text. */
  private contentPlaque(
    layer: Phaser.GameObjects.Container,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    layer.add(
      this.add
        .rectangle(x, y, width, height, L.color.surface2, L.background.panelAlpha)
        .setStrokeStyle(L.panel.strokeWidth, L.color.line),
    )
  }

  private shadow(text: Phaser.GameObjects.Text): Phaser.GameObjects.Text {
    return text.setShadow(
      TEXT_SHADOW.offsetX,
      TEXT_SHADOW.offsetY,
      TEXT_SHADOW.color,
      TEXT_SHADOW.blur,
      TEXT_SHADOW.fill,
    )
  }

  private showCardPicker(node: GraphNode, cardIds: string[]): void {
    const run = this.run
    if (!run) return

    // DUN-06: duels use the full-canvas picker; traps keep their framed event
    // overlay because they have no enemy preview.
    if (node.type !== 'trap') {
      this.showDuelCardPicker(node, cardIds)
      return
    }

    const layer = this.overlayLayer(true)
    this.eventPlaque(layer, 1520, 880, L.color.warning, 'event-trap')

    const headingText = this.add
      .text(VIEW.W / 2, 112, t('map.trapTitle', { column: node.column }), {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(L.color.warning),
      })
      .setOrigin(0.5)
    this.shadow(headingText)
    layer.add(headingText)

    const hintText = this.add
      .text(VIEW.W / 2, 152, t('map.trapHint'), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)
    this.shadow(hintText)
    layer.add(hintText)

    const gap = 30
    const columns = Math.min(5, cardIds.length)
    const rows = Math.ceil(cardIds.length / columns)
    const totalWidth = columns * CARD_W + (columns - 1) * gap
    const left = VIEW.W / 2 - totalWidth / 2
    const top = VIEW.H / 2 - (rows * (CARD_H + 58)) / 2 + 38

    const cards = new Map<
      string,
      {
        view: CardView
        ring: Phaser.GameObjects.Graphics
        badge: Phaser.GameObjects.Container
        baseY: number
      }
    >()

    const confirmW = 380
    const backW = 200
    const buttonGap = 24
    const buttonsLeft = VIEW.W / 2 - (confirmW + backW + buttonGap) / 2
    const confirmX = buttonsLeft + backW + buttonGap + confirmW / 2
    const backX = buttonsLeft + backW / 2

    const back = (): void => {
      this.clearOverlay()
      this.busy = false
    }

    const confirmSelection = (): void => {
      const cardId = this.selectedInstanceId
      if (!cardId) return
      audio.play('deploy')
      this.clearOverlay()
      this.rollTrap(node, cardId)
    }

    const confirm = addOutlineButton(this, {
      x: confirmX,
      y: 930,
      width: confirmW,
      height: 48,
      label: t('map.confirmTrap'),
      primary: true,
      enabled: false,
      disabledCursor: 'not-allowed',
      pressSound: false,
      parent: layer,
      onClick: confirmSelection,
    })

    const selectHint = this.add
      .text(confirmX + confirmW / 2 + 16, 930, t('map.selectHint'), {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.mute),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(0, 0.5)
    layer.add(selectHint)

    const setSelection = (next: string | null): void => {
      const previous = this.selectedInstanceId
      if (previous === next) return
      this.selectedInstanceId = next

      if (previous) {
        const entry = cards.get(previous)
        if (entry) {
          entry.view.setScale(CARD_SCALE)
          entry.view.y = entry.baseY
          entry.ring.setVisible(false)
          entry.badge.setVisible(false)
        }
      }
      if (next) {
        const entry = cards.get(next)
        if (entry) {
          entry.view.setScale(CARD_SCALE * 1.04)
          entry.view.y = entry.baseY - 8
          entry.ring.setVisible(true)
          entry.badge.setVisible(true)
        }
      }

      confirm.setEnabled(next !== null)
      selectHint.setVisible(next === null)
    }

    cardIds.forEach((cardId, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      const x = left + column * (CARD_W + gap)
      const y = top + row * (CARD_H + 58)

      const card = new CardView(this, x, y, this.runCardVm(run, cardId), CARD_SCALE)
      card
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => {
          audio.play('press')
          setSelection(this.selectedInstanceId === cardId ? null : cardId)
        })
      layer.add(card)

      const ring = this.add.graphics()
      ring.lineStyle(3, L.color.gold, 0.9)
      ring.strokeRoundedRect(x - 4, y - 4, CARD_W + 8, CARD_H + 8, 16)
      layer.add(ring)

      const selectRing = this.add.graphics()
      selectRing.lineStyle(8, L.color.gold, 0.22)
      selectRing.strokeRoundedRect(x - 12, y - 12, CARD_W + 24, CARD_H + 24, 22)
      selectRing.lineStyle(4, L.color.gold, 1)
      selectRing.strokeRoundedRect(x - 9, y - 9, CARD_W + 18, CARD_H + 18, 20)
      selectRing.setVisible(false)
      layer.add(selectRing)

      const badge = this.addPickerBadge(
        layer,
        x + CARD_W / 2,
        y + 52,
        t('map.selected'),
        L.color.gold,
      )
      badge.setVisible(false)

      cards.set(cardId, { view: card, ring: selectRing, badge, baseY: y })

      const runCard = run.dungeon.cards.find((entry) => entry.cardId === cardId)
      if (runCard) {
        const chance = Math.round(trapChance(node, runCard) * 100)
        const damage = trapDamage(node, runCard)
        const chanceText = this.add
          .text(x + CARD_W / 2, y + CARD_H + 12, t('map.trapOdds', { chance, damage }), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.warning),
          })
          .setOrigin(0.5, 0)
        this.shadow(chanceText)
        layer.add(chanceText)
      }
    })

    addOutlineButton(this, {
      x: backX,
      y: 930,
      width: backW,
      height: 48,
      label: t('map.back'),
      parent: layer,
      onClick: back,
    })

    this.bindPickerKeys({
      confirm: confirmSelection,
      cancel: () => {
        if (this.selectedInstanceId) setSelection(null)
        else back()
      },
    })
  }

  /**
   * DUN-06 duel selection screen. The dungeon cover fills the whole canvas so
   * the map UI is hidden without a dimming scrim; the player grid sits on the
   * left and the enemy inspector/reference panel is pinned to the right edge.
   */
  private showDuelCardPicker(node: GraphNode, cardIds: string[]): void {
    const run = this.run
    const enemy = node.enemy
    if (!run || !enemy) return

    const layer = this.overlayLayer(true)
    layer.add(
      addSceneBackgroundCover(
        this,
        this.backgroundName,
        VIEW.W / 2,
        VIEW.H / 2,
        VIEW.W,
        VIEW.H,
      ),
    )

    const enemyName = this.cardName(enemy.cardId)
    this.buildDuelPickerHeader(layer, node, enemyName)
    const updatePreview = this.buildDuelEnemyPanel(layer, run, enemy, enemyName)
    this.buildDuelCardGrid(layer, node, run, cardIds, updatePreview)
    // SEL-01: nothing is picked yet, so the panel starts on its empty state.
    updatePreview(null)
  }

  private buildDuelPickerHeader(
    layer: Phaser.GameObjects.Container,
    node: GraphNode,
    enemyName: string,
  ): void {
    const title = this.add.text(L.margin, 28, t('map.enemyTitle', { name: enemyName }), {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.gold),
    })
    this.shadow(title)

    const bossMark = node.type === 'boss' ? t('map.bossMark') : ''
    const subtitle = this.add.text(
      L.margin,
      76,
      t('map.duelSubtitle', { column: node.column, boss: bossMark }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )
    this.shadow(subtitle)

    const divider = this.add
      .rectangle(
        L.margin,
        112,
        PICKER_RIGHT_EDGE - L.margin,
        1,
        L.color.line,
        0.9,
      )
      .setOrigin(0, 0.5)

    layer.add([title, subtitle, divider])
  }

  /**
   * Right-edge enemy inspector. Returns the live preview updater so hovering a
   * player card changes initiative/matrix text without a click. The enemy is
   * the seeded `node.enemy` snapshot, the same object `prepareGraphDuel` reads.
   */
  private buildDuelEnemyPanel(
    layer: Phaser.GameObjects.Container,
    run: GraphRun,
    enemy: NonNullable<GraphNode['enemy']>,
    enemyName: string,
  ): (cardId: string | null) => void {
    const panelMid = PANEL_X + L.panelW / 2
    const innerX = PANEL_X + L.margin
    const innerW = L.panelW - L.margin * 2
    const traitActive = enemyTraitsFor(run.dungeon, enemy).length > 0

    layer.add(
      this.add
        .rectangle(
          panelMid,
          VIEW.H / 2,
          L.panelW,
          VIEW.H,
          L.color.surface,
          L.background.panelAlpha,
        )
        .setStrokeStyle(L.panel.strokeWidth, L.color.line),
    )

    const cardX = PANEL_X + (L.panelW - CARD_W) / 2
    const cardY = 28
    const enemyCard = new CardView(
      this,
      cardX,
      cardY,
      this.enemyCardVm(enemy, enemyName, traitActive),
      CARD_SCALE,
    )
    layer.add(enemyCard)

    const infoY = cardY + CARD_H + 18
    const identity = this.add.text(
      innerX,
      infoY,
      t('map.identity', {
        faction: factionName(enemy.faction),
        cls: className(enemy.cls),
        level: enemy.level ?? 1,
      }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(
          enemy.cls === 'boss' ? L.color.danger : L.color.ink,
        ),
      },
    )
    const damage = enemy.dmg
      ? `${enemy.dmg[0]}–${enemy.dmg[1]}`
      : String(enemy.atk)
    const stats = this.add.text(
      innerX,
      infoY + 24,
      t('map.stats', { damage, hp: enemy.hp, speed: combatSpeed(enemy) }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )
    layer.add([identity, stats])

    const hints = matrixHints(enemy.cls)
    const neutral = hints.strong.length === 0 && hints.weak.length === 0
    const matrixY = infoY + 56
    if (neutral) {
      layer.add(
        this.add.text(innerX, matrixY, t('map.matrixNeutral'), {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.mute),
        }),
      )
    } else {
      const strong = hints.strong.map((entry) => className(entry)).join(', ') || '—'
      const weak = hints.weak.map((entry) => className(entry)).join(', ') || '—'
      layer.add(
        this.add.text(innerX, matrixY, t('map.matrixStrong', { strong }), {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.matrixStrong),
        }),
      )
      layer.add(
        this.add.text(
          innerX,
          matrixY + 20,
          t('map.matrixWeak', { weak }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(L.color.matrixWeak),
          },
        ),
      )
    }

    const badgeY = matrixY + (neutral ? 34 : 56)
    const badgeH = 56
    const activeColor = traitActive ? L.color.success : L.color.mute
    const badge = this.add.graphics()
    badge.fillStyle(activeColor, 0.14)
    badge.fillRoundedRect(innerX, badgeY, innerW, badgeH, 10)
    badge.lineStyle(2, activeColor, traitActive ? 0.9 : 0.45)
    badge.strokeRoundedRect(innerX, badgeY, innerW, badgeH, 10)
    layer.add(badge)
    layer.add(
      this.add.text(
        innerX + 12,
        badgeY + 8,
        traitActive ? t('map.traitActive') : t('map.traitInactive'),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(activeColor),
        },
      ),
    )
    layer.add(
      this.add.text(
        innerX + 12,
        badgeY + 28,
        t('map.traitLine', {
          faction: factionName(enemy.faction),
          trait: traitName(TRAIT_TYPES[enemy.faction]),
          type: TRAIT_TYPES[enemy.faction],
        }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(traitActive ? L.color.ink : L.color.dim),
        },
      ),
    )

    const previewY = badgeY + badgeH + 24
    layer.add(
      this.add.text(innerX, previewY, t('map.previewTitle'), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      }),
    )
    const selected = this.add.text(innerX, previewY + 32, '', {
      fontFamily: L.family.sans,
      fontSize: L.font.tiny,
      color: colorToCss(L.color.dim),
      wordWrap: { width: innerW, useAdvancedWrap: true },
    })
    const initiative = this.add.text(innerX, previewY + 58, '', {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.gold),
      wordWrap: { width: innerW, useAdvancedWrap: true },
    })
    const matchup = this.add.text(innerX, previewY + 88, '', {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.ink),
      wordWrap: { width: innerW, useAdvancedWrap: true },
    })
    const hint = this.add.text(
      innerX,
      previewY + 118,
      t('map.previewHint'),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.mute),
        wordWrap: { width: innerW, useAdvancedWrap: true },
      },
    )
    layer.add([selected, initiative, matchup, hint])

    return (cardId) => {
      const player = cardId
        ? run.dungeon.cards.find((entry) => entry.cardId === cardId)
        : undefined
      if (!player || !cardId) {
        selected.setText(t('map.previewNone'))
        initiative.setText('')
        matchup.setText('')
        return
      }

      const playerName = this.cardName(cardId)
      selected.setText(t('map.previewCard', { name: playerName, level: player.level ?? 1 }))

      const playerSpeed = combatSpeed(player)
      const enemySpeed = combatSpeed(enemy)
      const tied = playerSpeed === enemySpeed
      // Equal speed is the same seeded coin flip as createCombat, so the
      // preview and the actual duel agree on who strikes first.
      const first: Side = tied
        ? mulberry32(run.dungeon.seed)() >= COIN_FLIP_THRESHOLD
          ? 'player'
          : 'enemy'
        : playerSpeed > enemySpeed
          ? 'player'
          : 'enemy'
      const firstName = first === 'player' ? playerName : enemyName
      initiative.setText(
        t('map.previewFirst', { name: firstName, player: playerSpeed, enemy: enemySpeed }),
      )

      const playerMult = balance.matrix[player.cls][enemy.cls]
      const enemyMult = balance.matrix[enemy.cls][player.cls]
      matchup.setText(
        t('map.previewDamage', {
          player: formatMultiplier(playerMult),
          enemy: formatMultiplier(enemyMult),
        }),
      )
    }
  }

  private buildDuelCardGrid(
    layer: Phaser.GameObjects.Container,
    node: GraphNode,
    run: GraphRun,
    cardIds: string[],
    updatePreview: (cardId: string | null) => void,
  ): void {
    const eligible = new Set(cardIds)
    const rowStep = CARD_H + PICKER_GAP_Y
    const gridWidth =
      PICKER_COLUMNS * CARD_W + (PICKER_COLUMNS - 1) * PICKER_GAP_X
    const gridLeft = Math.max((PICKER_RIGHT_EDGE - gridWidth) / 2, L.margin)
    const viewportHeight = PICKER_VIEW_BOTTOM - PICKER_VIEW_TOP
    const rows = Math.ceil(run.dungeon.cards.length / PICKER_COLUMNS)
    const contentHeight =
      PICKER_GRID_TOP -
      PICKER_VIEW_TOP +
      Math.max(rows - 1, 0) * rowStep +
      CARD_H +
      PICKER_GAP_Y
    const maxScroll = Math.max(contentHeight - viewportHeight, 0)

    const cardLayer = this.add.container(0, 0)
    layer.add(cardLayer)
    // WebGL only renders filter masks in Phaser 4; this is the same scroll
    // clipping pattern used by the collection grid.
    Phaser.Actions.AddMaskShape(cardLayer, {
      shape: 'rectangle',
      region: new Phaser.Geom.Rectangle(
        0,
        PICKER_VIEW_TOP,
        PICKER_RIGHT_EDGE,
        viewportHeight,
      ),
    })

    let scroll = 0
    let dragging = false
    let dragMoved = false
    let dragStartY = 0
    let dragStartScroll = 0
    const scrollBar = this.add.graphics()
    layer.add(scrollBar)

    const inViewport = (pointer: Phaser.Input.Pointer): boolean =>
      pointer.x <= PICKER_RIGHT_EDGE &&
      pointer.y >= PICKER_VIEW_TOP &&
      pointer.y <= PICKER_VIEW_BOTTOM

    const drawScrollBar = (): void => {
      scrollBar.clear()
      if (maxScroll <= 0) return
      const trackX = PICKER_RIGHT_EDGE - 12
      const trackY = PICKER_VIEW_TOP + 12
      const trackH = viewportHeight - 24
      const thumbH = Math.min(
        Math.max(trackH * (viewportHeight / contentHeight), 48),
        trackH,
      )
      const thumbY = trackY + (trackH - thumbH) * (scroll / maxScroll)
      scrollBar.fillStyle(L.scroll.track, 1)
      scrollBar.fillRoundedRect(
        trackX,
        trackY,
        L.scroll.width,
        trackH,
        L.scroll.width / 2,
      )
      scrollBar.fillStyle(L.scroll.thumb, 0.95)
      scrollBar.fillRoundedRect(
        trackX,
        thumbY,
        L.scroll.width,
        thumbH,
        L.scroll.width / 2,
      )
    }

    const setScroll = (value: number): void => {
      scroll = clampScroll(value, maxScroll)
      cardLayer.y = -scroll
      drawScrollBar()
    }

    let hoveredId: string | null = null
    const entries = new Map<
      string,
      {
        view: CardView
        ring: Phaser.GameObjects.Graphics
        badge: Phaser.GameObjects.Container
        baseY: number
      }
    >()

    const confirmW = 380
    const backW = 200
    const buttonGap = 24
    const buttonsLeft =
      PICKER_RIGHT_EDGE / 2 - (confirmW + backW + buttonGap) / 2
    const confirmX = buttonsLeft + backW + buttonGap + confirmW / 2
    const backX = buttonsLeft + backW / 2

    const back = (): void => {
      this.clearOverlay()
      this.busy = false
    }

    const confirmSelection = (): void => {
      const cardId = this.selectedInstanceId
      if (!cardId) return
      audio.play('deploy')
      this.clearOverlay()
      this.startDuel(node, cardId)
    }

    const confirm = addOutlineButton(this, {
      x: confirmX,
      y: VIEW.H - 52,
      width: confirmW,
      height: 52,
      label: t('map.confirmFight'),
      primary: true,
      enabled: false,
      disabledCursor: 'not-allowed',
      pressSound: false,
      parent: layer,
      onClick: confirmSelection,
    })

    const selectHint = this.add
      .text(
        confirmX + confirmW / 2 + 16,
        VIEW.H - 52,
        t('map.selectHint'),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.mute),
          shadow: TEXT_SHADOW,
        },
      )
      .setOrigin(0, 0.5)
    layer.add(selectHint)

    /**
     * SEL-01: the picked card is the only thing a grid click changes. The
     * confirmation button owns the actual deploy, and the preview stays pinned
     * to the selection while hover only drives the preview without one.
     */
    const setSelection = (next: string | null): void => {
      const previous = this.selectedInstanceId
      if (previous === next) return
      this.selectedInstanceId = next

      if (previous) {
        const entry = entries.get(previous)
        if (entry) {
          entry.view.setScale(CARD_SCALE)
          entry.view.y = entry.baseY
          entry.ring.setVisible(false)
          entry.badge.setVisible(false)
        }
      }
      if (next) {
        const entry = entries.get(next)
        if (entry) {
          entry.view.setScale(CARD_SCALE * 1.04)
          entry.view.y = entry.baseY - 8
          entry.ring.setVisible(true)
          entry.badge.setVisible(true)
        }
      }

      confirm.setEnabled(next !== null)
      selectHint.setVisible(next === null)
      updatePreview(next ?? hoveredId)
    }

    run.dungeon.cards.forEach((card, index) => {
      const column = index % PICKER_COLUMNS
      const row = Math.floor(index / PICKER_COLUMNS)
      const x = gridLeft + column * (CARD_W + PICKER_GAP_X)
      const y = PICKER_GRID_TOP + row * rowStep
      const view = new CardView(
        this,
        x,
        y,
        this.runCardVm(run, card.cardId),
        CARD_SCALE,
      )
      cardLayer.add(view)

      const alive = cardIsAlive(run.dungeon, card.cardId)
      const isEligible = eligible.has(card.cardId)
      const status = !alive
        ? { label: t('map.dead'), color: L.color.danger }
        : isEligible
          ? { label: t('map.ready'), color: L.color.success }
          : node.type === 'boss'
            ? { label: t('map.notBoss'), color: L.color.mute }
            : card.isBoss
              ? { label: t('map.boss'), color: L.color.gold }
              : { label: t('map.rest'), color: L.color.mute }

      if (isEligible) {
        const ring = this.add.graphics()
        ring.lineStyle(3, L.color.gold, 0.9)
        ring.strokeRoundedRect(x - 5, y - 5, CARD_W + 10, CARD_H + 10, 18)
        cardLayer.add(ring)

        const selectRing = this.add.graphics()
        selectRing.lineStyle(8, L.color.gold, 0.22)
        selectRing.strokeRoundedRect(x - 12, y - 12, CARD_W + 24, CARD_H + 24, 22)
        selectRing.lineStyle(4, L.color.gold, 1)
        selectRing.strokeRoundedRect(x - 9, y - 9, CARD_W + 18, CARD_H + 18, 20)
        selectRing.setVisible(false)
        cardLayer.add(selectRing)

        const badge = this.addPickerBadge(
          cardLayer,
          x + CARD_W / 2,
          y + 52,
          t('map.selected'),
          L.color.gold,
        )
        badge.setVisible(false)
        entries.set(card.cardId, {
          view,
          ring: selectRing,
          badge,
          baseY: y,
        })

        view
          .setInteractive({ useHandCursor: true })
          .on('pointerover', (pointer: Phaser.Input.Pointer) => {
            if (!inViewport(pointer)) return
            hoveredId = card.cardId
            if (this.selectedInstanceId === null) updatePreview(card.cardId)
          })
          .on('pointerout', () => {
            if (hoveredId === card.cardId) hoveredId = null
            if (this.selectedInstanceId === null) updatePreview(hoveredId)
          })
          .on('pointerup', (pointer: Phaser.Input.Pointer) => {
            if (dragMoved || !inViewport(pointer)) return
            audio.play('press')
            setSelection(
              this.selectedInstanceId === card.cardId ? null : card.cardId,
            )
          })
      } else {
        cardLayer.add(
          this.add.rectangle(
            x + CARD_W / 2,
            y + CARD_H / 2,
            CARD_W,
            CARD_H,
            0x05030a,
            0.42,
          ),
        )
      }

      this.addPickerBadge(
        cardLayer,
        x + CARD_W / 2,
        y + CARD_H + 6,
        status.label,
        status.color,
      )
    })

    drawScrollBar()

    if (maxScroll > 0) {
      const hint = this.add.text(
        L.margin,
        VIEW.H - 58,
        t('map.scrollHint'),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.dim),
        },
      )
      this.shadow(hint)
      layer.add(hint)
    }

    addOutlineButton(this, {
      x: backX,
      y: VIEW.H - 52,
      width: backW,
      height: 52,
      label: t('map.back'),
      parent: layer,
      onClick: back,
    })

    const onWheel = (
      pointer: Phaser.Input.Pointer,
      _objects: unknown,
      _deltaX: number,
      deltaY: number,
    ) => {
      if (inViewport(pointer)) setScroll(scroll + deltaY)
    }
    const onPointerDown = (pointer: Phaser.Input.Pointer) => {
      if (!inViewport(pointer)) return
      dragging = true
      dragMoved = false
      dragStartY = pointer.y
      dragStartScroll = scroll
    }
    const onPointerMove = (pointer: Phaser.Input.Pointer) => {
      if (!dragging || !pointer.isDown) return
      if (Math.abs(pointer.y - dragStartY) > 6) dragMoved = true
      if (dragMoved) {
        setScroll(dragScroll(dragStartScroll, dragStartY, pointer.y, maxScroll))
      }
    }
    const onPointerUp = () => {
      dragging = false
    }

    this.input.on('wheel', onWheel)
    this.input.on('pointerdown', onPointerDown)
    this.input.on('pointermove', onPointerMove)
    this.input.on('pointerup', onPointerUp)
    this.addOverlayCleanup(() => {
      this.input.off('wheel', onWheel)
      this.input.off('pointerdown', onPointerDown)
      this.input.off('pointermove', onPointerMove)
      this.input.off('pointerup', onPointerUp)
    })

    this.bindPickerKeys({
      confirm: confirmSelection,
      cancel: () => {
        if (this.selectedInstanceId) setSelection(null)
        else back()
      },
    })
  }

  private addPickerBadge(
    parent: Phaser.GameObjects.Container,
    cx: number,
    top: number,
    label: string,
    color: number,
  ): Phaser.GameObjects.Container {
    const text = this.add
      .text(0, 0, label, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(color),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(0.5)
    const width = Math.max(text.width + 24, 64)
    const bg = this.add
      .rectangle(0, 0, width, PICKER_BADGE_H, color, 0.16)
      .setStrokeStyle(1.5, color, 0.8)
    const badge = this.add.container(cx, top + PICKER_BADGE_H / 2, [bg, text])
    parent.add(badge)
    return badge
  }

  private enemyCardVm(
    enemy: NonNullable<GraphNode['enemy']>,
    name: string,
    traitActive: boolean,
  ): CardVM {
    return {
      id: enemy.cardId,
      name,
      faction: enemy.faction,
      cls: enemy.cls,
      level: enemy.level ?? 1,
      atk: enemy.atk,
      hp: enemy.hp,
      maxHp: enemy.maxHp,
      dmg: enemy.dmg,
      speed: enemy.speed,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive,
    }
  }

  /** Chest nodes resolve immediately: no extra "open" confirmation screen. */
  private openChestNode(node: GraphNode): void {
    const run = this.run
    if (!run) return

    const reward = openChest(run)
    audio.play('chest')
    this.journal.push(
      t('map.chestJournal', { column: node.column, gold: reward.gold, stones: reward.stones }),
    )
    this.showChestResult(node, reward)
  }

  private showChestResult(
    node: GraphNode,
    reward: { gold: number; stones: number },
  ): void {
    const layer = this.overlayLayer(true)
    // UI-05: the chest frame is 30% larger on both axes. Content lives in one
    // 1.3x container anchored to the canvas centre, so text and the button grow
    // and re-space with the frame instead of floating over a fixed backdrop.
    const scale = 1.3
    this.eventPlaque(layer, 760 * scale, 420 * scale, L.color.gold, 'event-chest')

    const content = this.add
      .container(
        (VIEW.W / 2) * (1 - scale),
        (VIEW.H / 2) * (1 - scale),
      )
      .setScale(scale)
    layer.add(content)

    const title = this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 120, t('map.chestTitle', { column: node.column }), {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)
    const rewardText = this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 58,
        t('map.chestLoot', { gold: reward.gold, stones: reward.stones }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(L.color.ink),
        },
      )
      .setOrigin(0.5)
    const hint = this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 16, t('map.chestAdded'), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)
    this.shadow(title)
    this.shadow(rewardText)
    this.shadow(hint)
    // No dark plaque: text sits directly on the chest art with its shadow.
    content.add([title, rewardText, hint])

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: VIEW.H / 2 + 74,
      width: 260,
      height: 58,
      label: t('map.next'),
      primary: true,
      parent: content,
      onClick: () => this.advanceOrFail(node),
    })
  }

  private showExit(node: GraphNode): void {
    const layer = this.overlayLayer()
    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, 760, 400, L.color.surface2)
        .setStrokeStyle(L.panel.strongStrokeWidth, L.color.success),
    )
    layer.add(
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 110, t('map.exitTitle', { column: node.column }), {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(L.color.success),
        })
        .setOrigin(0.5),
    )
    layer.add(
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 46,
          t('map.exitQuestion'),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.ink),
          },
        )
        .setOrigin(0.5),
    )

    addOutlineButton(this, {
      x: VIEW.W / 2 - 170,
      y: VIEW.H / 2 + 60,
      width: 260,
      height: 58,
      label: t('map.exitEvacuate'),
      primary: true,
      parent: layer,
      onClick: () => this.finish('evacuated'),
    })
    addOutlineButton(this, {
      x: VIEW.W / 2 + 170,
      y: VIEW.H / 2 + 60,
      width: 260,
      height: 58,
      label: t('map.stay'),
      parent: layer,
      onClick: () => {
        this.clearOverlay()
        this.busy = false
      },
    })
  }

  private rollTrap(node: GraphNode, cardId: string): void {
    const run = this.run
    if (!run) return
    const result = resolveTrap(run, node, cardId)
    this.showTrapResult(node, result)
  }

  private showTrapResult(node: GraphNode, result: TrapResult): void {
    audio.play(result.hit ? 'trapHit' : 'trapDodge')
    const layer = this.overlayLayer(true)
    this.eventPlaque(
      layer,
      900,
      520,
      result.hit ? L.color.danger : L.color.success,
      'event-trap',
    )
    this.contentPlaque(layer, VIEW.W / 2, VIEW.H / 2 - 95, 780, 230)

    const title = this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 176,
        result.hit ? t('map.trapFired') : t('map.trapNotFired'),
        {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(result.hit ? L.color.danger : L.color.success),
        },
      )
      .setOrigin(0.5)
    const detail = this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 110,
        t('map.trapResultLine', {
          column: node.column,
          chance: Math.round(result.chance * 100),
          damage: result.damage,
        }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.dim),
        },
      )
      .setOrigin(0.5)
    const outcome = this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 58,
        result.hit
          ? t('map.trapResultHit', {
              name: this.cardName(result.cardId),
              damage: result.damage,
              hp: result.hpAfter,
            })
          : t('map.trapResultEvade', { name: this.cardName(result.cardId) }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(result.hit ? L.color.danger : L.color.success),
        },
      )
      .setOrigin(0.5)
    this.shadow(title)
    this.shadow(detail)
    this.shadow(outcome)
    layer.add([title, detail, outcome])

    if (result.died) {
      const died = this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 10, t('map.trapResultDied', { name: this.cardName(result.cardId) }), {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.danger),
        })
        .setOrigin(0.5)
      this.shadow(died)
      layer.add(died)
    }

    this.journal.push(
      result.hit
        ? t('map.trapJournalHit', {
            column: node.column,
            name: this.cardName(result.cardId),
            damage: result.damage,
            died: result.died ? t('map.trapJournalDied') : '',
          })
        : t('map.trapJournalEvade', {
            column: node.column,
            name: this.cardName(result.cardId),
          }),
    )

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: VIEW.H / 2 + 120,
      width: 260,
      height: 58,
      label: result.died ? t('map.trapToOtherPaths') : t('map.next'),
      primary: true,
      parent: layer,
      onClick: () => {
        if (result.died) {
          this.failNode(node)
          return
        }
        this.advanceOrFail(node)
      },
    })
  }

  private startDuel(node: GraphNode, cardId: string): void {
    const run = this.run
    if (!run) return

    const prepared = prepareGraphDuel(run, node, cardId)
    run.pendingDuel = prepared
    this.store.recordRound(run)
    const enemyCard = this.cards.find((card) => card.id === prepared.enemy.cardId)
    this.playDuel(run, prepared, node, {
      player: this.cardName(cardId),
      enemy: localizedCardName(prepared.enemy.cardId, enemyCard?.name ?? prepared.enemy.cardId),
    })
  }

  private resumeDuel(run: GraphRun, prepared: PreparedGraphDuel): void {
    const node = run.graph.nodes.find((entry) => entry.id === prepared.node.id) ?? prepared.node
    const enemyCard = this.cards.find((card) => card.id === prepared.enemy.cardId)
    this.playDuel(run, prepared, node, {
      player: this.cardName(prepared.cardId),
      enemy: localizedCardName(prepared.enemy.cardId, enemyCard?.name ?? prepared.enemy.cardId),
    })
  }

  private playDuel(
    _run: GraphRun,
    prepared: PreparedGraphDuel,
    node: GraphNode,
    names: SideNames,
  ): void {
    const layer = this.overlayLayer()
    const state = prepared.dice
    const speed = defaultSpeed()

    const duel: DuelView = {
      prepared,
      node,
      names,
      screen: null as unknown as DiceDuelView,
      speed,
      locked: false,
      timers: [],
    }

    const screen = new DiceDuelView(this, {
      layer,
      state,
      nodeType: node.type === 'boss' ? 'boss' : 'enemy',
      column: node.column,
      names,
      playerVm: (hpOverride) => this.duelVm(prepared, names, 'player', hpOverride),
      enemyVm: (hpOverride) => this.duelVm(prepared, names, 'enemy', hpOverride),
      speed,
      onToggleSpeed: () => {
        if (this.duel !== duel) return
        duel.speed = otherSpeed(duel.speed)
        duel.screen.setSpeed(duel.speed)
      },
      onChange: () => this.persistDuel(duel),
      onConfirm: () => this.confirmDuel(duel),
    })
    duel.screen = screen
    this.duel = duel

    this.addOverlayCleanup(() => {
      for (const timer of duel.timers) timer.remove(false)
      duel.timers.length = 0
      screen.destroy()
    })

    if (state.winner !== null) {
      duel.locked = true
      screen.setBusy(true)
      this.scheduleDuel(duel, Math.max(200, Math.round(balance.dice.resolveStepMs / duel.speed)), () =>
        this.finishDuel(),
      )
    } else if (state.phase !== 'planning') {
      duel.locked = true
      screen.setBusy(true)
      advanceDiceRound(state)
      duel.locked = false
      screen.clearSelection()
      screen.setBusy(false)
      this.persistDuel(duel)
    }
  }

  private persistDuel(duel: DuelView): void {
    const run = this.run
    if (!run || this.duel !== duel) return
    run.pendingDuel = duel.prepared
    this.store.recordRound(run)
  }

  private scheduleDuel(duel: DuelView, delay: number, fn: () => void): void {
    const timer = this.time.delayedCall(delay, () => {
      const index = duel.timers.indexOf(timer)
      if (index >= 0) duel.timers.splice(index, 1)
      if (this.duel !== duel || !this.run) return
      fn()
    })
    duel.timers.push(timer)
  }

  private confirmDuel(duel: DuelView): void {
    if (this.duel !== duel || duel.locked || !this.run) return
    const state = duel.prepared.dice
    if (state.phase !== 'planning' || !canConfirm(state)) return
    const before = { player: state.player.hp, enemy: state.enemy.hp }
    if (!resolveRound(state)) return
    duel.locked = true
    // Keep the pre-resolution HP on screen until the reveal animation starts.
    duel.screen.setBusy(true)
    duel.screen.refresh({ hp: before, active: state.initiative.first })
    const events = state.events.slice(state.resolveStart)
    this.animateDuelRound(duel, events, before)
  }

  private animateDuelRound(
    duel: DuelView,
    events: readonly DiceEvent[],
    before: { player: number; enemy: number },
  ): void {
    const state = duel.prepared.dice
    const shown: Record<Side, number> = { player: before.player, enemy: before.enemy }
    const threshold = balance.dice.breakThreshold
    let cursor = 0

    const stepDelay = (): number =>
      Math.max(120, Math.round(balance.dice.resolveStepMs / duel.speed))

    const finishRound = (): void => {
      if (this.duel !== duel || !this.run) return
      duel.screen.refresh({
        hp: { player: state.player.hp, enemy: state.enemy.hp },
        active: null,
      })
      if (state.winner !== null) {
        this.finishDuel()
        return
      }
      advanceDiceRound(state)
      duel.locked = false
      duel.screen.clearSelection()
      duel.screen.setBusy(false)
      this.persistDuel(duel)
    }

    const next = (): void => {
      if (this.duel !== duel || !this.run) return
      const event = events[cursor]
      if (!event) {
        finishRound()
        return
      }
      cursor += 1
      this.applyDuelEvent(duel, event, shown, threshold)
      if (cursor >= events.length) {
        const delay = Math.max(200, Math.round(balance.dice.resultDelayMs / duel.speed))
        this.scheduleDuel(duel, delay, finishRound)
      } else {
        this.scheduleDuel(duel, stepDelay(), next)
      }
    }

    next()
  }

  private applyDuelEvent(
    duel: DuelView,
    event: DiceEvent,
    shown: Record<Side, number>,
    threshold: number,
  ): void {
    const state = duel.prepared.dice
    const refresh = (active: Side | null): void => {
      duel.screen.refresh({ hp: { ...shown }, active })
    }
    const subtract = (side: Side, amount: number): void => {
      shown[side] = Math.max(0, shown[side] - amount)
    }

    switch (event.type) {
      case 'reveal':
        audio.play('deploy')
        duel.screen.spawnBanner(t('dice.banner.reveal'), L.color.gold)
        refresh(state.initiative.first)
        break
      case 'counter':
        audio.play('press')
        if (event.blocked) {
          duel.screen.spawnFloater(
            event.side,
            t('dice.float.block'),
            L.color.success,
          )
        }
        refresh(event.side)
        break
      case 'attack':
        refresh(event.side)
        break
      case 'hit':
      case 'riposte': {
        subtract(event.dst, event.eff)
        audio.play('hit')
        const partial = event.type === 'hit' && event.partial === true
        duel.screen.spawnFloater(
          event.dst,
          event.type === 'riposte'
            ? t('dice.float.riposte', { amount: event.eff })
            : partial
              ? t('dice.float.partial', { amount: event.eff })
              : t('dice.float.hit', { amount: event.eff }),
          event.type === 'riposte'
            ? L.color.gold
            : partial
              ? L.color.warning
              : L.color.danger,
        )
        refresh(event.src)
        break
      }
      case 'thorns':
        subtract(event.dst, event.eff)
        audio.play('hit')
        duel.screen.spawnFloater(
          event.dst,
          t('dice.float.thorns', { amount: event.eff }),
          L.color.warning,
        )
        refresh(event.src)
        break
      case 'recovery':
        audio.play('deploy')
        duel.screen.spawnFloater(
          'player',
          t('dice.float.recovery', { gain: event.gain }),
          L.color.xp,
        )
        break
      case 'ability':
        if (event.active) {
          audio.play('artifact')
          duel.screen.spawnFloater(
            'player',
            t('dice.float.ability', {
              name: traitName(TRAIT_TYPES[event.faction]),
            }),
            L.color.gold,
          )
        } else {
          audio.play('press')
          duel.screen.spawnFloater(
            'player',
            t('dice.float.abilityOff'),
            L.color.mute,
          )
        }
        break
      case 'break':
        audio.play('press')
        duel.screen.spawnFloater(
          'player',
          t('dice.float.break', { value: event.value, max: threshold }),
          L.color.gold,
        )
        break
      case 'stun':
        audio.play('crit')
        duel.screen.spawnFloater(
          'enemy',
          t('dice.float.stun'),
          L.color.warning,
        )
        duel.screen.spawnBanner(t('dice.float.stun'), L.color.warning)
        refresh(event.side === 'enemy' ? 'enemy' : 'player')
        break
      case 'revive':
        shown[event.side] = event.hp
        audio.play('artifact')
        duel.screen.spawnFloater(
          event.side,
          t('dice.float.revive', { hp: event.hp }),
          L.color.success,
        )
        refresh(event.side)
        break
      case 'death':
        audio.play('hit')
        break
      default:
        break
    }
  }

  private finishDuel(): void {
    const duel = this.duel
    if (!duel || !this.run) return

    duel.locked = true
    const delay = Math.max(200, Math.round(balance.dice.resultDelayMs / duel.speed))
    this.scheduleDuel(duel, delay, () => {
      if (!this.run || this.duel !== duel) return
      const result = commitGraphDuel(this.run, duel.prepared)
      this.store.recordRound(this.run)
      this.duel = null
      this.showDuelResult(duel, result)
    })
  }


  private showDuelResult(duel: DuelView, result: GraphDuelResult): void {
    const run = this.run
    if (!run) return

    const summary = summarizeDiceCombat(duel.prepared.dice, duel.names)
    const win = result.winner === 'player'
    audio.play(win ? 'victory' : 'defeat')
    const layer = this.overlayLayer()

    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, 960, 700, L.color.surface2)
        .setStrokeStyle(L.panel.strongStrokeWidth, win ? L.color.success : L.color.danger),
    )
    layer.add(
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 286, win ? t('map.win') : t('map.lose'), {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(win ? L.color.success : L.color.danger),
        })
        .setOrigin(0.5),
    )
    layer.add(
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 240,
          `${duel.names.player} HP ${result.result.hpBefore} → ${result.result.hpAfter}`,
          {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.dim),
          },
        )
        .setOrigin(0.5),
    )

    if (summary) {
      layer.add(
        this.add
          .text(
            VIEW.W / 2,
            VIEW.H / 2 - 196,
            t('map.ticksHit', {
              ticks: summary.ticks,
              hits: result.result.stats.hits,
              xp: xpFromHits(result.result.stats.hits),
            }),
            {
              fontFamily: L.family.sans,
              fontSize: L.font.small,
              color: colorToCss(L.color.dim),
            },
          )
          .setOrigin(0.5),
      )

      summary.rows.forEach((row, index) => {
        layer.add(
          this.add
            .text(
              VIEW.W / 2,
              VIEW.H / 2 - 152 + index * 34,
              t('map.statsRow', {
                name: row.name,
                dealt: row.dealt,
                effective: row.effective,
                taken: row.taken,
              }),
              {
                fontFamily: L.family.sans,
                fontSize: L.font.small,
                color: colorToCss(L.color.ink),
              },
            )
            .setOrigin(0.5),
        )
      })
    }

    if (win) {
      layer.add(
        this.add
          .text(VIEW.W / 2, VIEW.H / 2 + 26, t('map.goldGain', { gold: result.gold }), {
            fontFamily: L.family.sans,
            fontSize: L.font.h2,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0.5),
      )
      if (result.stones > 0) {
        layer.add(
          this.add
            .text(VIEW.W / 2, VIEW.H / 2 + 56, t('map.stonesGain', { stones: result.stones }), {
              fontFamily: L.family.sans,
              fontSize: L.font.small,
              color: colorToCss(L.color.xp),
            })
            .setOrigin(0.5),
        )
      }

      this.journal.push(
        result.nodeId === 'n10-boss'
          ? t('map.bossDefeatedLoot', { gold: result.gold, stones: result.stones })
          : t('map.winLoot', { column: duel.node.column, gold: result.gold }),
      )
    } else {
      layer.add(
        this.add
          .text(
            VIEW.W / 2,
            VIEW.H / 2 + 26,
            t('map.cardOut', { name: duel.names.player }),
            {
              fontFamily: L.family.sans,
              fontSize: L.font.body,
              color: colorToCss(L.color.danger),
            },
          )
          .setOrigin(0.5),
      )
      this.journal.push(
        t('map.journalLoss', { column: duel.node.column, name: duel.names.player }),
      )
    }

    const bossWin = win && duel.node.type === 'boss'
    const bossDrop =
      bossWin && this.run ? dungeonArtifactId(this.run.dungeonId ?? '') : null
    if (bossDrop) {
      const alreadyOwned = this.store.state.artifactsOwned.includes(bossDrop)
      audio.play('artifact', 280)
      layer.add(
        this.add
          .rectangle(VIEW.W / 2, VIEW.H / 2 + 122, 560, 76, L.color.surface)
          .setStrokeStyle(2, L.color.gold),
      )
      layer.add(
        this.add
          .text(
            VIEW.W / 2,
            VIEW.H / 2 + 104,
            `${ARTIFACT_GLYPHS[bossDrop]} ${t('common.artifact', {
              name: t('artifact.' + bossDrop),
            })}`,
            {
              fontFamily: L.family.sans,
              fontSize: L.font.body,
              color: colorToCss(L.color.gold),
            },
          )
          .setOrigin(0.5),
      )
      layer.add(
        this.add
          .text(
            VIEW.W / 2,
            VIEW.H / 2 + 132,
            alreadyOwned ? t('common.alreadyOwned') : t('common.addedToCollection'),
            {
              fontFamily: L.family.sans,
              fontSize: L.font.small,
              color: colorToCss(alreadyOwned ? L.color.dim : L.color.success),
            },
          )
          .setOrigin(0.5),
      )
    }

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: VIEW.H / 2 + 236,
      width: 280,
      height: 58,
      label: bossWin
        ? t('map.finishRun')
        : win
          ? t('map.next')
          : t('map.toOtherPaths'),
      primary: true,
      parent: layer,
      onClick: () => {
        if (bossWin) {
          const graph = this.run
          if (graph) advanceTo(graph, duel.node.id)
          this.finish('cleared')
          return
        }
        if (!win) {
          if (duel.node.type === 'boss') {
            this.journal.push(t('map.journalBossLoss'))
            this.finish('failed')
            return
          }
          this.failNode(duel.node)
          return
        }
        this.advanceOrFail(duel.node)
      },
    })
  }

  private failNode(node: GraphNode): void {
    const run = this.run
    if (!run) return

    markNodeFailed(run, node.id)
    this.journal.push(t('map.journalPathClosed'))

    if (availableNodeIds(run).length === 0) {
      this.journal.push(t('map.journalNoPaths'))
      wipeGraphSquad(run)
      this.finish('failed')
      return
    }

    if (!run.dungeon.cards.some((card) => cardIsAlive(run.dungeon, card.cardId))) {
      this.journal.push(t('map.journalAllDead'))
      this.finish('failed')
      return
    }

    this.store.recordRound(run)
    this.clearOverlay()
    restartScene(this)
  }

  private advanceOrFail(node: GraphNode): void {
    const run = this.run
    if (!run) return

    advanceTo(run, node.id)
    if (graphOutcome(run) === 'failed') {
      this.finish('failed')
      return
    }

    this.store.recordRound(run)
    this.clearOverlay()
    restartScene(this)
  }

  private finish(outcome: 'cleared' | 'evacuated' | 'failed'): void {
    if (!this.run) return

    this.busy = true
    const resolution = finishRun(this.store, this.run, outcome)
    this.run = null
    this.resolution = resolution
    this.clearOverlay()
    restartScene(this)
  }

  private showResults(resolution: RunResolution): void {
    if (this.store.state.campaignWon) {
      this.store.decide((state) => {
        state.campaignWon = false
      })
      this.showCampaignVictory(resolution)
      return
    }

    const view = runResultView(resolution.outcome)
    audio.play(resolution.outcome === 'failed' ? 'defeat' : 'victory')
    const mark = markOverlay(this)

    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.82)
      .setInteractive()
    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 860, 780, L.color.surface2)
      .setStrokeStyle(L.panel.strongStrokeWidth, resolution.outcome === 'failed' ? L.color.danger : L.color.gold)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 330, view.title, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(
          resolution.outcome === 'failed' ? L.color.danger : L.color.gold,
        ),
      })
      .setOrigin(0.5)
    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 286, view.subtitle, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)

    if (resolution.outcome === 'failed') {
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 208, t('map.lootLost'), {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(L.color.danger),
        })
        .setOrigin(0.5)
    } else {
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 226,
          t('map.goldDelta', {
            sign: resolution.gold > 0 ? '+' : '',
            gold: resolution.gold,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.h2,
            color: colorToCss(resolution.gold > 0 ? L.color.gold : L.color.mute),
          },
        )
        .setOrigin(0.5)
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 190,
          t('map.stonesDelta', {
            sign: resolution.stones > 0 ? '+' : '',
            stones: resolution.stones,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.h2,
            color: colorToCss(resolution.stones > 0 ? L.color.xp : L.color.mute),
          },
        )
        .setOrigin(0.5)
    }

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 136, t('map.xpTitle'), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      })
      .setOrigin(0.5)

    resolution.xp.forEach((delta, index) => {
      const color =
        delta.delta > 0
          ? L.color.success
          : delta.delta < 0
            ? L.color.danger
            : L.color.mute
      const sign = delta.delta > 0 ? '+' : ''
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 96 + index * 32,
          t('map.xpLine', {
            name: this.cardName(delta.cardId),
            hitXp: delta.hitXp,
            bonus: delta.outcomeBonus,
            sign,
            delta: delta.delta,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(color),
          },
        )
        .setOrigin(0.5)
    })

    view.actions.forEach((action, index) => {
      const offset = (index - (view.actions.length - 1) / 2) * 280
      addOutlineButton(this, {
        x: VIEW.W / 2 + offset,
        y: VIEW.H / 2 + 270,
        width: 260,
        height: 58,
        label: action.label,
        primary: action.primary,
        onClick: () => {
          if (action.reset) this.store.newGame()
          startScene(this, action.scene)
        },
      })
    })

    revealNewChildren(this, mark)
  }

  private showCampaignVictory(resolution: RunResolution): void {
    addCampaignVictoryOverlay(
      this,
      this.store.state,
      { gold: resolution.gold, stones: resolution.stones },
      {
        menu: () => startScene(this, SCENES.menu),
        collection: () => startScene(this, SCENES.collection),
      },
    )
  }

  private duelVm(
    prepared: PreparedGraphDuel,
    names: SideNames,
    side: Side,
    hpOverride?: number,
  ): CardVM {
    const state = prepared.dice
    const combatant = state[side]
    const run = this.run
    return {
      id: combatant.cardId,
      name: names[side],
      faction: combatant.faction,
      cls: combatant.cls,
      level: combatant.level ?? 1,
      atk: combatant.atk,
      hp: hpOverride ?? combatant.hp,
      maxHp: combatant.maxHp,
      dmg: combatant.dmg,
      speed: combatant.speed,
      xp: 0,
      xpMax: 1,
      artifact: side === 'player' ? (run?.dungeon.artifacts[0] ?? null) : null,
      traitActive: state.traits[side].includes(combatant.faction),
    }
  }

  private runCardVm(run: GraphRun, cardId: string): CardVM {
    const card = run.dungeon.cards.find((entry) => entry.cardId === cardId)
    const baseId = baseCardId(cardId)
    const definition = this.cards.find((entry) => entry.id === baseId)
    const owned = this.store.state.owned.find((entry) => entry.cardId === baseId)
    const progress = owned ? xpProgress(owned, this.cards) : null
    const span = progress ? Math.max(progress.nextFloor - progress.currentFloor, 1) : 1
    const traits =
      run.dungeon.playerTraits ?? bannerFactions(this.store.state.squad, this.cards)

    return {
      id: cardId,
      name: localizedCardName(baseId, definition?.name ?? baseId),
      faction: card?.faction ?? 'light',
      cls: (card?.cls ?? 'warrior') as CombatClass,
      level: owned?.level ?? 1,
      atk: card?.atk ?? 1,
      hp: card?.hp ?? 0,
      maxHp: card?.maxHp ?? 1,
      dmg: card?.dmg,
      speed: card?.speed,
      xp: progress?.atMaxLevel
        ? 1
        : Math.max((progress?.xp ?? 0) - (progress?.currentFloor ?? 0), 0),
      xpMax: progress?.atMaxLevel ? 1 : span,
      artifact: run.dungeon.artifacts[0] ?? null,
      traitActive: card ? traits.includes(card.faction) : false,
    }
  }

  private cardName(cardId: string): string {
    const direct = this.cards.find((card) => card.id === cardId)
    if (direct) return localizedCardName(direct.id, direct.name)

    const base = this.cards.find((card) => card.id === baseCardId(cardId))
    return localizedCardName(baseCardId(cardId), base?.name ?? cardId)
  }
}

/** Two decimals keep matrix multipliers readable (×1.00, ×0.80, ×1.20). */
function formatMultiplier(value: number): string {
  return value.toFixed(2)
}
