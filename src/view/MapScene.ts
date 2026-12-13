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
import { MetaStore } from '../engine/meta.ts'
import { xpProgress } from '../engine/progression.ts'
import {
  bannerFactions,
  baseCardId,
  canEnterDungeon,
  squadRunCards,
} from '../engine/squad.ts'
import type { Card, CombatClass } from '../engine/types.ts'
import { xpFromHits } from '../engine/xp.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { addCampaignVictoryOverlay } from './campaignVictory.ts'
import { CombatRunner } from './combatRunner.ts'
import { runResultView } from './dungeonResults.ts'
import { EventFeed } from './eventFeed.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { addSceneNav } from './navBar.ts'
import {
  ARTIFACT_GLYPHS,
  ARTIFACT_LABELS,
  colorToCss,
  defaultSpeed,
  formatEvent,
  otherSpeed,
  type SideNames,
} from './presentation.ts'
import { summarizeCombat } from './results.ts'
import { SCENES } from './routing.ts'
import {
  addEventPanelBackground,
  addSceneBackground,
  dungeonBackgroundName,
  preloadSceneBackground,
  type EventBackgroundName,
  type SceneBackgroundName,
} from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { audio, playCombatEventSound } from './audio.ts'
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
const DUEL_SCALE = 0.9
const DUEL_RESULT_DELAY_MS = 500

const NODE_GLYPHS: Record<GraphNodeType, string> = {
  entrance: '⚒',
  enemy: '⚔',
  trap: '▲',
  chest: '⌂',
  boss: '☠',
  exit: '⎋',
}

const NODE_LABELS: Record<GraphNodeType, string> = {
  entrance: 'Вход',
  enemy: 'Враг',
  trap: 'Ловушка',
  chest: 'Сундук',
  boss: 'Босс',
  exit: 'Выход',
}

const NODE_COLORS: Record<GraphNodeType, number> = {
  entrance: L.color.xp,
  enemy: L.color.danger,
  trap: L.color.warning,
  chest: L.color.gold,
  boss: L.color.danger,
  exit: L.color.success,
}

interface DuelView {
  prepared: PreparedGraphDuel
  node: GraphNode
  names: SideNames
  feed: EventFeed
  cards: Record<Side, CardView>
  log: Phaser.GameObjects.Text
  runner: CombatRunner
  highlights: Record<Side, Phaser.GameObjects.Rectangle>
  soundCursor: number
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

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.duel?.runner.stop()
      this.duel = null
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
    this.buildHeader('Подземелье', 'Node-map · три данжа · сундуки, ловушки и босс')

    if (!canEnterDungeon(this.store.state.squad, this.cards)) {
      this.add.text(L.margin, 140, 'Сначала добавьте в отряд хотя бы одну карту.', {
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
        label: 'В отряд',
        onClick: () => startScene(this, SCENES.squad),
      })
      return
    }

    this.add.text(L.margin, 130, 'Выберите данж', {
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

    this.add.text(x + 24, y + 22, definition.name, {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })
    this.add.text(
      x + 24,
      y + 58,
      `Node-map · ${balance.nodeMap.columns} колонок · босс: ${boss?.name ?? definition.boss.cardId}`,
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
        ? 'Плотность: по правилам данжа'
        : `Плотность колонок: ${density.min}–${density.max} узлов`,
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
      label: 'Начать забег',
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
    this.journal = [`Забег начался: ${definition.name}`]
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
      definition.name,
      `Node-map · колонка ${column}/${balance.nodeMap.bossColumn} · узлов пройдено: ${run.visited.length}`,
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
          `${NODE_LABELS[node.type]} · c${node.column}${isFailed ? ' · закрыт' : ''}`,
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
      'Золотые узлы доступны · красный путь уже пройден · ✕ путь закрыт поражением',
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
    this.add.text(textX, 105, 'Отряд', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    const ready = new Set(enemyCardIds(run))
    run.dungeon.cards.forEach((card, index) => {
      const y = 142 + index * 46
      const alive = cardIsAlive(run.dungeon, card.cardId)
      const status = !alive
        ? { label: 'Мёртв', color: L.color.danger }
        : card.isBoss
          ? { label: 'Босс', color: L.color.gold }
          : ready.has(card.cardId)
            ? { label: 'Готов', color: L.color.success }
            : { label: 'Отдых', color: L.color.mute }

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
    this.add.text(textX, lootY, 'Добыча', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    this.add.text(textX, lootY + 32, `Золото: ${run.ledger.gold}`, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.gold),
    })
    this.add.text(textX, lootY + 56, `Камни: ${run.ledger.stones} ◆`, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.xp),
    })

    const journalY = lootY + 96
    this.add.text(textX, journalY, 'Журнал', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    const journalLines =
      this.journal.length === 0 ? ['Пока пусто'] : this.journal.slice(-7)
    this.add.text(textX, journalY + 32, journalLines.join('\n'), {
      fontFamily: L.family.sans,
      fontSize: L.font.tiny,
      color: colorToCss(L.color.dim),
      lineSpacing: 4,
      wordWrap: { width: L.panelW - L.margin * 2, useAdvancedWrap: true },
    })

    this.add.text(textX, journalY + 32 + 154, definition.name, {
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
      label: evacuate ? 'Эвакуация' : 'Эвакуация после c9',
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
          ? 'На босс-узле нет живой босс-карты'
          : 'Нет живой карты для этого события',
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
    if (this.overlay) {
      this.tweens.killTweensOf(this.overlay)
      this.overlay.destroy(true)
      this.overlay = null
    }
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

    const isTrap = node.type === 'trap'
    const layer = this.overlayLayer(isTrap)
    if (isTrap) {
      this.eventPlaque(layer, 1520, 880, L.color.warning, 'event-trap')
      this.contentPlaque(layer, VIEW.W / 2, 136, 980, 72)
    } else {
      layer.add(
        this.add
          .rectangle(VIEW.W / 2, VIEW.H / 2, 1520, 880, L.color.surface2)
          .setStrokeStyle(
            L.panel.strongStrokeWidth,
            node.type === 'boss' ? L.color.danger : L.color.line,
          ),
      )
    }
    const heading =
      node.type === 'boss'
        ? `Босс · колонка c${node.column}`
        : node.type === 'trap'
          ? `Ловушка · колонка c${node.column}`
          : `Враг · колонка c${node.column}`
    const hint =
      node.type === 'boss'
        ? 'В бой идёт только живая босс-карта'
        : node.type === 'trap'
          ? 'Выберите карту, которая проверит ловушку'
          : 'Выберите карту для дуэли'

    const headingText = this.add
      .text(VIEW.W / 2, 112, heading, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(
          node.type === 'boss'
            ? L.color.danger
            : node.type === 'trap'
              ? L.color.warning
              : L.color.gold,
        ),
      })
      .setOrigin(0.5)
    if (isTrap) this.shadow(headingText)
    layer.add(headingText)

    const hintText = this.add
      .text(VIEW.W / 2, 152, hint, {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)
    if (isTrap) this.shadow(hintText)
    layer.add(hintText)

    const gap = 30
    const columns = Math.min(5, cardIds.length)
    const rows = Math.ceil(cardIds.length / columns)
    const totalWidth = columns * CARD_W + (columns - 1) * gap
    const left = VIEW.W / 2 - totalWidth / 2
    const top = VIEW.H / 2 - (rows * (CARD_H + 58)) / 2 + 38

    cardIds.forEach((cardId, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      const x = left + column * (CARD_W + gap)
      const y = top + row * (CARD_H + 58)

      const card = new CardView(this, x, y, this.runCardVm(run, cardId), CARD_SCALE)
      card
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => {
          audio.play('deploy')
          this.clearOverlay()
          if (node.type === 'trap') {
            this.rollTrap(node, cardId)
          } else {
            this.startDuel(node, cardId)
          }
        })
      layer.add(card)

      const ring = this.add.graphics()
      ring.lineStyle(3, L.color.gold, 0.9)
      ring.strokeRoundedRect(x - 4, y - 4, CARD_W + 8, CARD_H + 8, 16)
      layer.add(ring)

      if (node.type === 'trap') {
        const runCard = run.dungeon.cards.find((entry) => entry.cardId === cardId)
        if (runCard) {
          const chance = Math.round(trapChance(node, runCard) * 100)
          const damage = trapDamage(node, runCard)
          const chanceText = this.add
            .text(x + CARD_W / 2, y + CARD_H + 12, `${chance}% получить ${damage} урона`, {
              fontFamily: L.family.sans,
              fontSize: L.font.small,
              color: colorToCss(L.color.warning),
            })
            .setOrigin(0.5, 0)
          this.shadow(chanceText)
          layer.add(chanceText)
        }
      }
    })

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: 930,
      width: 220,
      height: 48,
      label: 'Назад',
      parent: layer,
      onClick: () => {
        this.clearOverlay()
        this.busy = false
      },
    })
  }

  /** Chest nodes resolve immediately: no extra "open" confirmation screen. */
  private openChestNode(node: GraphNode): void {
    const run = this.run
    if (!run) return

    const reward = openChest(run)
    audio.play('chest')
    this.journal.push(
      `Сундук c${node.column}: +${reward.gold} золота, +${reward.stones} камень`,
    )
    this.showChestResult(node, reward)
  }

  private showChestResult(
    node: GraphNode,
    reward: { gold: number; stones: number },
  ): void {
    const layer = this.overlayLayer(true)
    this.eventPlaque(layer, 760, 420, L.color.gold, 'event-chest')
    this.contentPlaque(layer, VIEW.W / 2, VIEW.H / 2 - 70, 640, 190)

    const title = this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 120, `⌂ Сундук открыт · c${node.column}`, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)
    const rewardText = this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 58,
        `+${reward.gold} золота · +${reward.stones} камень`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(L.color.ink),
        },
      )
      .setOrigin(0.5)
    const hint = this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 16, 'Добыча добавлена в забег', {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)
    this.shadow(title)
    this.shadow(rewardText)
    this.shadow(hint)
    layer.add([title, rewardText, hint])

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: VIEW.H / 2 + 74,
      width: 260,
      height: 58,
      label: 'Дальше',
      primary: true,
      parent: layer,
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
        .text(VIEW.W / 2, VIEW.H / 2 - 110, `⎋ Выход · c${node.column}`, {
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
          'Эвакуироваться и сохранить добычу забега?',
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
      label: 'Эвакуация',
      primary: true,
      parent: layer,
      onClick: () => this.finish('evacuated'),
    })
    addOutlineButton(this, {
      x: VIEW.W / 2 + 170,
      y: VIEW.H / 2 + 60,
      width: 260,
      height: 58,
      label: 'Остаться',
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
        result.hit ? 'Ловушка сработала' : 'Ловушка не сработала',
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
        `Колонка c${node.column} · ${Math.round(result.chance * 100)}% получить ${result.damage} урона`,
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
          ? `${this.cardName(result.cardId)}: −${result.damage} HP · осталось ${result.hpAfter}`
          : `${this.cardName(result.cardId)}: увернулась`,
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
        .text(VIEW.W / 2, VIEW.H / 2 - 10, `${this.cardName(result.cardId)} погибла`, {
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
        ? `Ловушка c${node.column}: ${this.cardName(result.cardId)} −${result.damage} HP${result.died ? ' (погибла)' : ''}`
        : `Ловушка c${node.column}: ${this.cardName(result.cardId)} увернулась`,
    )

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: VIEW.H / 2 + 120,
      width: 260,
      height: 58,
      label: result.died ? 'К другим путям' : 'Дальше',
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
    const enemyCard = this.cards.find((card) => card.id === prepared.enemy.cardId)
    this.playDuel(prepared, node, {
      player: this.cardName(cardId),
      enemy: enemyCard?.name ?? prepared.enemy.cardId,
    })
  }

  private playDuel(
    prepared: PreparedGraphDuel,
    node: GraphNode,
    names: SideNames,
  ): void {
    const layer = this.overlayLayer()
    const feed = new EventFeed(names, 8)

    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, 1500, 860, L.color.surface)
        .setStrokeStyle(L.panel.strongStrokeWidth, node.type === 'boss' ? L.color.danger : L.color.line),
    )
    layer.add(
      this.add
        .text(
          VIEW.W / 2,
          158,
          node.type === 'boss' ? `Босс · c${node.column}` : `Дуэль · c${node.column}`,
          {
            fontFamily: L.family.serif,
            fontSize: L.font.title,
            color: colorToCss(node.type === 'boss' ? L.color.danger : L.color.gold),
          },
        )
        .setOrigin(0.5),
    )

    const initiative = prepared.combat.events.find(
      (event) => event.type === 'initiative',
    )
    if (initiative) {
      layer.add(
        this.add
          .text(VIEW.W / 2, 198, formatEvent(initiative, names), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0.5),
      )
    }

    const cardY = 240
    const playerX = VIEW.W / 2 - 140 - L.cardW * DUEL_SCALE
    const enemyX = VIEW.W / 2 + 140
    const centerY = cardY + (L.cardH * DUEL_SCALE) / 2
    const highlightWidth = L.cardW * DUEL_SCALE + 16
    const highlightHeight = L.cardH * DUEL_SCALE + 16
    const highlights: Record<Side, Phaser.GameObjects.Rectangle> = {
      player: this.add
        .rectangle(
          playerX + (L.cardW * DUEL_SCALE) / 2,
          centerY,
          highlightWidth,
          highlightHeight,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0),
      enemy: this.add
        .rectangle(
          enemyX + (L.cardW * DUEL_SCALE) / 2,
          centerY,
          highlightWidth,
          highlightHeight,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0),
    }
    layer.add(highlights.player)
    layer.add(highlights.enemy)

    const playerCard = new CardView(
      this,
      playerX,
      cardY,
      this.duelVm(prepared, names, 'player'),
      DUEL_SCALE,
    )
    const enemyCard = new CardView(
      this,
      enemyX,
      cardY,
      this.duelVm(prepared, names, 'enemy'),
      DUEL_SCALE,
    )
    layer.add(playerCard)
    layer.add(enemyCard)

    layer.add(
      this.add
        .text(VIEW.W / 2, centerY, 'VS', {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.mute),
        })
        .setOrigin(0.5),
    )

    layer.add(
      this.add
        .rectangle(VIEW.W / 2, 820, 1200, 190, L.color.surface2)
        .setStrokeStyle(2, L.color.line),
    )
    layer.add(
      this.add.text(VIEW.W / 2 - 580, 742, 'Журнал боя', {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      }),
    )
    const log = this.add.text(VIEW.W / 2 - 580, 775, '', {
      fontFamily: L.family.mono,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
      lineSpacing: 3,
      wordWrap: { width: 1160, useAdvancedWrap: true },
    })
    layer.add(log)

    const speedButton = addOutlineButton(this, {
      x: VIEW.W / 2 + 560,
      y: 158,
      width: 220,
      height: 48,
      label: 'Скорость: 1x',
      parent: layer,
      onClick: () => {
        const runner = this.duel?.runner
        if (!runner) return
        runner.setSpeed(otherSpeed(runner.currentSpeed))
        speedButton.setLabel(`Скорость: ${runner.currentSpeed}x`)
      },
    })

    const runner = new CombatRunner(prepared.combat, {
      tickMs: balance.combat.tickMs,
      speed: defaultSpeed(),
      onTick: () => this.refreshDuel(),
      onFinish: () => this.finishDuel(),
    })

    this.duel = {
      prepared,
      node,
      names,
      feed,
      cards: { player: playerCard, enemy: enemyCard },
      log,
      runner,
      highlights,
      soundCursor: 0,
    }

    revealLayer(this, layer)
    this.refreshDuel()
    runner.start()
  }

  private refreshDuel(): void {
    const duel = this.duel
    if (!duel) return

    const update = duel.feed.drain(duel.prepared.combat.events)
    if (update.added.length > 0) duel.log.setText(update.lines.join('\n'))

    const events = duel.prepared.combat.events
    for (; duel.soundCursor < events.length; duel.soundCursor += 1) {
      const event = events[duel.soundCursor]
      if (event) playCombatEventSound(event)
    }

    duel.cards.player.refresh(this.duelVm(duel.prepared, duel.names, 'player'))
    duel.cards.enemy.refresh(this.duelVm(duel.prepared, duel.names, 'enemy'))

    const combat = duel.prepared.combat
    for (const side of ['player', 'enemy'] as const) {
      const active = !combat.winner && combat.turn === side
      duel.highlights[side].setFillStyle(L.color.gold, active ? 0.1 : 0)
      duel.highlights[side].setStrokeStyle(4, L.color.gold, active ? 1 : 0)
    }
  }

  private finishDuel(): void {
    const duel = this.duel
    if (!duel || !this.run) return

    duel.runner.stop()
    this.time.delayedCall(DUEL_RESULT_DELAY_MS, () => {
      if (!this.run || this.duel !== duel) return

      const result = commitGraphDuel(this.run, duel.prepared)
      this.duel = null
      this.showDuelResult(duel, result)
    })
  }

  private showDuelResult(duel: DuelView, result: GraphDuelResult): void {
    const run = this.run
    if (!run) return

    const summary = summarizeCombat(duel.prepared.combat, duel.names)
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
        .text(VIEW.W / 2, VIEW.H / 2 - 286, win ? 'Победа' : 'Поражение', {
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
            `Тиков: ${summary.ticks} · удары: ${result.result.stats.hits} (+${xpFromHits(result.result.stats.hits)} XP)`,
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
              `${row.name}: урон ${row.dealt} · эффект ${row.effective} · получено ${row.taken}`,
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
          .text(VIEW.W / 2, VIEW.H / 2 + 26, `Золото: +${result.gold}`, {
            fontFamily: L.family.sans,
            fontSize: L.font.h2,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0.5),
      )
      if (result.stones > 0) {
        layer.add(
          this.add
            .text(VIEW.W / 2, VIEW.H / 2 + 56, `Камни: +${result.stones} ◆`, {
              fontFamily: L.family.sans,
              fontSize: L.font.small,
              color: colorToCss(L.color.xp),
            })
            .setOrigin(0.5),
        )
      }

      this.journal.push(
        result.nodeId === 'n10-boss'
          ? `Босс повержен: +${result.gold} золота, +${result.stones} камень`
          : `Победа c${duel.node.column}: +${result.gold} золота`,
      )
    } else {
      layer.add(
        this.add
          .text(
            VIEW.W / 2,
            VIEW.H / 2 + 26,
            `${duel.names.player} выбывает из забега`,
            {
              fontFamily: L.family.sans,
              fontSize: L.font.body,
              color: colorToCss(L.color.danger),
            },
          )
          .setOrigin(0.5),
      )
      this.journal.push(`Поражение c${duel.node.column}: ${duel.names.player} погибает`)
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
            `${ARTIFACT_GLYPHS[bossDrop]} Артефакт: ${ARTIFACT_LABELS[bossDrop]}`,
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
            alreadyOwned ? 'Уже в коллекции' : 'Добавлен в коллекцию',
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
      label: bossWin ? 'Завершить забег' : win ? 'Дальше' : 'К другим путям',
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
            this.journal.push('Поражение на боссе — забег провален')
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
    this.journal.push('Поражение: путь закрыт, выбери другой')

    if (availableNodeIds(run).length === 0) {
      this.journal.push('Путей не осталось — забег провален')
      wipeGraphSquad(run)
      this.finish('failed')
      return
    }

    if (!run.dungeon.cards.some((card) => cardIsAlive(run.dungeon, card.cardId))) {
      this.journal.push('Все карты отряда погибли — забег провален')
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
        .text(VIEW.W / 2, VIEW.H / 2 - 208, 'Добыча потеряна', {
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
          `Золото: ${resolution.gold > 0 ? '+' : ''}${resolution.gold}`,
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
          `Камни: ${resolution.stones > 0 ? '+' : ''}${resolution.stones} ◆`,
          {
            fontFamily: L.family.sans,
            fontSize: L.font.h2,
            color: colorToCss(resolution.stones > 0 ? L.color.xp : L.color.mute),
          },
        )
        .setOrigin(0.5)
    }

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 136, 'Опыт отряда', {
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
          `${this.cardName(delta.cardId)}: +${delta.hitXp} за удары · +${delta.outcomeBonus} бонус = ${sign}${delta.delta} XP`,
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
  ): CardVM {
    const combatant = prepared.combat[side]
    const run = this.run
    return {
      id: combatant.cardId,
      name: names[side],
      faction: combatant.faction,
      cls: combatant.cls,
      level: combatant.level ?? 1,
      atk: combatant.atk,
      hp: combatant.hp,
      maxHp: combatant.maxHp,
      dmg: combatant.dmg,
      speed: combatant.speed,
      xp: 0,
      xpMax: 1,
      artifact: side === 'player' ? (run?.dungeon.artifacts[0] ?? null) : null,
      traitActive: prepared.combat.traits[side].length > 0,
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
      name: definition?.name ?? baseId,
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
    if (direct) return direct.name

    const base = this.cards.find((card) => card.id === baseCardId(cardId))
    return base?.name ?? cardId
  }
}
