import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { createCombat, type CombatState, type Side } from '../engine/combat.ts'
import { CardView, type CardVM } from './CardView.ts'
import { CombatRunner } from './combatRunner.ts'
import { createDemoFight } from './demoFight.ts'
import { EventFeed } from './eventFeed.ts'
import { L, VIEW } from './layout.ts'
import {
  defaultSpeed,
  formatEvent,
  otherSpeed,
  type SideNames,
} from './presentation.ts'
import { summarizeCombat } from './results.ts'
import { SCENES } from './routing.ts'

const CARD_SCALE = 1.1
const CARD_W = L.cardW * CARD_SCALE
const CARD_Y = L.headerH + L.margin * 2
const SIDE_PAD = L.margin * 8
const LOG_LIMIT = 8
const LOG_HEIGHT = 260
const LOG_Y = VIEW.H - 200
const RESULT_DELAY_MS = 700

/**
 * Combat presentation. The shared `CombatRunner` advances the engine clock and
 * the scene renders only from `CombatState`; it contains no combat formulas.
 */
export class CombatScene extends Phaser.Scene {
  private state!: CombatState
  private names!: SideNames
  private feed!: EventFeed
  private cards!: Record<Side, CardView>
  private logText!: Phaser.GameObjects.Text
  private speedLabel!: Phaser.GameObjects.Text
  private highlights!: Record<Side, Phaser.GameObjects.Rectangle>
  private runner: CombatRunner | null = null
  private resultShown = false

  constructor() {
    super(SCENES.combat)
  }

  create(): void {
    this.runner = null
    this.resultShown = false

    const demo = createDemoFight()
    this.names = { player: demo.player.name, enemy: demo.enemy.name }
    this.feed = new EventFeed(this.names, LOG_LIMIT)
    this.state = createCombat(demo.player.combatant, demo.enemy.combatant, {
      seed: balance.combat.defaultSeed,
    })

    this.buildHeader()
    this.buildHighlights()
    this.cards = {
      player: new CardView(this, SIDE_PAD, CARD_Y, this.vm('player'), CARD_SCALE),
      enemy: new CardView(this, VIEW.W - SIDE_PAD - CARD_W, CARD_Y, this.vm('enemy'), CARD_SCALE),
    }
    this.buildLog()

    this.refresh()
    this.startRunner()
  }

  private buildHeader(): void {
    this.add
      .text(VIEW.W / 2, L.margin, 'Underworld Card — бой', {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: '#efe9ff',
      })
      .setOrigin(0.5)

    this.add
      .text(VIEW.W / 2, L.margin + 40, `${this.names.player} против ${this.names.enemy}`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: '#a79fc4',
      })
      .setOrigin(0.5)

    const initiative = this.state.events.find((event) => event.type === 'initiative')
    if (initiative) {
      this.add
        .text(VIEW.W / 2, L.margin + 76, formatEvent(initiative, this.names), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: '#f4e3a8',
        })
        .setOrigin(0.5)
    }

    const nav = this.add
      .text(L.margin, L.margin, '→ Коллекция', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: '#4cc3ff',
      })
      .setInteractive({ useHandCursor: true })
    nav.on('pointerdown', () => this.scene.start(SCENES.collection))

    const menuNav = this.add
      .text(L.margin + 200, L.margin, '→ Меню', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: '#4cc3ff',
      })
      .setInteractive({ useHandCursor: true })
    menuNav.on('pointerdown', () => this.scene.start(SCENES.menu))

    const button = this.add
      .rectangle(VIEW.W - L.margin - 100, L.margin + 8, 200, 44, L.color.overlay)
      .setStrokeStyle(2, 0x7b6cf6)
      .setInteractive({ useHandCursor: true })
    this.speedLabel = this.add
      .text(VIEW.W - L.margin - 100, L.margin + 8, 'Скорость: 1x', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: '#e4dcff',
      })
      .setOrigin(0.5)
    button.on('pointerdown', () => this.toggleSpeed())
  }

  private buildHighlights(): void {
    const centerY = CARD_Y + (L.cardH * CARD_SCALE) / 2
    const width = CARD_W + 18
    const height = L.cardH * CARD_SCALE + 18

    this.highlights = {
      player: this.add
        .rectangle(SIDE_PAD + CARD_W / 2, centerY, width, height, L.color.gold, 0)
        .setStrokeStyle(4, L.color.gold, 0),
      enemy: this.add
        .rectangle(
          VIEW.W - SIDE_PAD - CARD_W / 2,
          centerY,
          width,
          height,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0),
    }
  }

  private updateHighlights(): void {
    for (const side of ['player', 'enemy'] as const) {
      const active = !this.state.winner && this.state.turn === side
      this.highlights[side].setFillStyle(L.color.gold, active ? 0.1 : 0)
      this.highlights[side].setStrokeStyle(4, L.color.gold, active ? 1 : 0)
    }
  }

  private buildLog(): void {
    this.add
      .rectangle(VIEW.W / 2, LOG_Y, VIEW.W - L.margin * 4, LOG_HEIGHT, L.color.surface)
      .setStrokeStyle(2, L.color.line)

    this.add.text(L.margin * 2, LOG_Y - LOG_HEIGHT / 2 + 20, 'Журнал боя', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: '#c9c1e6',
    })

    this.logText = this.add.text(L.margin * 2, LOG_Y - LOG_HEIGHT / 2 + 60, '', {
      fontFamily: L.family.mono,
      fontSize: L.font.small,
      color: '#cfc9e2',
      lineSpacing: 3,
      wordWrap: { width: VIEW.W - L.margin * 4 - 40, useAdvancedWrap: true },
    })
  }

  private vm(side: Side): CardVM {
    const combatant = this.state[side]
    return {
      id: combatant.cardId,
      name: this.names[side],
      faction: combatant.faction,
      cls: combatant.cls,
      level: combatant.level ?? 1,
      atk: combatant.atk,
      hp: combatant.hp,
      maxHp: combatant.maxHp,
      xp: 0,
      xpMax: 1,
      artifact: this.state.artifacts[side][0] ?? null,
      traitActive: this.state.traits[side].length > 0,
    }
  }

  private startRunner(): void {
    this.runner = new CombatRunner(this.state, {
      tickMs: balance.combat.tickMs,
      speed: defaultSpeed(),
      onTick: () => this.refresh(),
      onFinish: () => this.finishCombat(),
    })
    this.runner.start()

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.runner?.stop())
  }

  private finishCombat(): void {
    this.runner?.stop()
    this.time.delayedCall(RESULT_DELAY_MS, () => this.showResults())
  }

  private toggleSpeed(): void {
    if (this.state.winner || !this.runner) return

    this.runner.setSpeed(otherSpeed(this.runner.currentSpeed))
    this.speedLabel.setText(`Скорость: ${this.runner.currentSpeed}x`)
  }

  private refresh(): void {
    const update = this.feed.drain(this.state.events)
    if (update.added.length > 0) {
      this.logText.setText(update.lines.join('\n'))
    }
    this.cards.player.refresh(this.vm('player'))
    this.cards.enemy.refresh(this.vm('enemy'))
    this.updateHighlights()
  }

  private showResults(): void {
    if (this.resultShown) return

    const summary = summarizeCombat(this.state, this.names)
    if (!summary) return
    this.resultShown = true

    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.74)
      .setInteractive()
    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 700, 420, L.color.surface2)
      .setStrokeStyle(3, L.color.gold)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 140, `Победа: ${summary.winnerName}`, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: '#f4e3a8',
      })
      .setOrigin(0.5)
    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 80, `Тиков: ${summary.ticks}`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: '#b9b1d0',
      })
      .setOrigin(0.5)

    summary.rows.forEach((row, index) => {
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 20 + index * 40,
          `${row.name}: урон ${row.dealt} · эффект ${row.effective} · получено ${row.taken}`,
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: '#ddd6ee',
          },
        )
        .setOrigin(0.5)
    })

    const again = this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2 + 150, 240, 50, 0x5a49b8)
      .setStrokeStyle(2, L.color.gold)
      .setInteractive({ useHandCursor: true })
    this.add
      .text(VIEW.W / 2, VIEW.H / 2 + 150, 'Ещё бой', {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: '#ffffff',
      })
      .setOrigin(0.5)

    again.on('pointerdown', () => this.scene.restart())
  }
}
