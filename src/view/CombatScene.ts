import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import {
  createCombat,
  tick,
  type CombatState,
  type Side,
} from '../engine/combat.ts'
import { createDemoFight, type DemoFighter } from './demoFight.ts'
import { EventFeed } from './eventFeed.ts'
import {
  CLASS_GLYPHS,
  CLASS_LABELS,
  FACTION_COLORS,
  FACTION_LABELS,
  colorToCss,
  hpRatio,
  otherSpeed,
  tickDelay,
  type SideNames,
  type Speed,
} from './presentation.ts'
import { summarizeCombat } from './results.ts'

const GAME_WIDTH = 960
const GAME_HEIGHT = 720

const PANEL_WIDTH = 300
const PANEL_HEIGHT = 250
const PANEL_Y = 250

const BAR_WIDTH = 240
const BAR_HEIGHT = 22
const BAR_Y = 352

const LOG_LIMIT = 8
const RESULT_DELAY_MS = 700

interface PanelView {
  hpFill: Phaser.GameObjects.Rectangle
  hpText: Phaser.GameObjects.Text
  statsText: Phaser.GameObjects.Text
}

/**
 * Combat presentation. The scene advances the engine clock and renders only
 * from `CombatState` (hp/stats) and newly appended events; it contains no
 * combat formulas of its own.
 */
export class CombatScene extends Phaser.Scene {
  private state!: CombatState
  private names!: SideNames
  private feed!: EventFeed
  private panels!: Record<Side, PanelView>
  private logText!: Phaser.GameObjects.Text
  private speedLabel!: Phaser.GameObjects.Text
  private timer: Phaser.Time.TimerEvent | null = null
  private speed: Speed = 1
  private resultShown = false

  constructor() {
    super('combat')
  }

  create(): void {
    this.speed = 1
    this.timer = null
    this.resultShown = false

    const demo = createDemoFight()
    this.names = { player: demo.player.name, enemy: demo.enemy.name }
    this.feed = new EventFeed(this.names, LOG_LIMIT)
    this.state = createCombat(demo.player.combatant, demo.enemy.combatant, {
      seed: balance.combat.defaultSeed,
    })

    this.buildHeader()
    this.panels = {
      player: this.buildPanel(230, demo.player),
      enemy: this.buildPanel(730, demo.enemy),
    }
    this.buildLog()

    this.refresh()
    this.startTimer()
  }

  private buildHeader(): void {
    this.add
      .text(GAME_WIDTH / 2, 34, 'Underworld Card — бой', {
        fontFamily: 'Georgia, serif',
        fontSize: '28px',
        color: '#efe9ff',
      })
      .setOrigin(0.5)

    this.add
      .text(GAME_WIDTH / 2, 68, `${this.names.player} против ${this.names.enemy}`, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '16px',
        color: '#a79fc4',
      })
      .setOrigin(0.5)

    const button = this.add
      .rectangle(GAME_WIDTH - 110, 42, 180, 40, 0x2c2743)
      .setStrokeStyle(2, 0x7b6cf6)
      .setInteractive({ useHandCursor: true })

    this.speedLabel = this.add
      .text(GAME_WIDTH - 110, 42, 'Скорость: 1x', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '16px',
        color: '#e4dcff',
      })
      .setOrigin(0.5)

    button.on('pointerdown', () => this.toggleSpeed())
  }

  private buildPanel(x: number, fighter: DemoFighter): PanelView {
    const { combatant, name } = fighter
    const color = FACTION_COLORS[combatant.faction]
    const css = colorToCss(color)

    this.add
      .rectangle(x, PANEL_Y, PANEL_WIDTH, PANEL_HEIGHT, 0x1d1930)
      .setStrokeStyle(3, color)
    this.add.rectangle(
      x,
      PANEL_Y - PANEL_HEIGHT / 2 + 5,
      PANEL_WIDTH - 6,
      6,
      color,
    )

    this.add
      .text(x, 178, CLASS_GLYPHS[combatant.cls], {
        fontFamily: 'Arial, sans-serif',
        fontSize: '46px',
        color: css,
      })
      .setOrigin(0.5)

    this.add
      .text(x, 218, name, {
        fontFamily: 'Georgia, serif',
        fontSize: '21px',
        color: '#f4efe8',
        align: 'center',
        wordWrap: { width: PANEL_WIDTH - 40, useAdvancedWrap: true },
      })
      .setOrigin(0.5, 0)

    this.add
      .text(
        x,
        286,
        `${FACTION_LABELS[combatant.faction]} · ${CLASS_LABELS[combatant.cls]}`,
        { fontFamily: 'Arial, sans-serif', fontSize: '15px', color: css },
      )
      .setOrigin(0.5)

    const statsText = this.add
      .text(x, 312, '', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '16px',
        color: '#d8d2ea',
      })
      .setOrigin(0.5)

    this.add
      .rectangle(x, BAR_Y, BAR_WIDTH, BAR_HEIGHT, 0x0b0912)
      .setStrokeStyle(1, 0x4a4266)

    const hpFill = this.add
      .rectangle(x - BAR_WIDTH / 2, BAR_Y, BAR_WIDTH, BAR_HEIGHT - 6, 0x5ac26f)
      .setOrigin(0, 0.5)

    const hpText = this.add
      .text(x, BAR_Y, '', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '14px',
        color: '#ffffff',
      })
      .setOrigin(0.5)

    return { hpFill, hpText, statsText }
  }

  private buildLog(): void {
    this.add
      .rectangle(GAME_WIDTH / 2, 590, 880, 190, 0x17131f)
      .setStrokeStyle(2, 0x352f4d)

    this.add.text(60, 506, 'Журнал боя', {
      fontFamily: 'Georgia, serif',
      fontSize: '17px',
      color: '#c9c1e6',
    })

    this.logText = this.add.text(60, 534, '', {
      fontFamily: 'Consolas, monospace',
      fontSize: '13px',
      color: '#cfc9e2',
      lineSpacing: 2,
      wordWrap: { width: 840, useAdvancedWrap: true },
    })
  }

  private startTimer(): void {
    this.timer = this.time.addEvent({
      delay: tickDelay(balance.combat.tickMs, this.speed),
      loop: true,
      callback: this.onTick,
      callbackScope: this,
    })
  }

  private stopTimer(): void {
    if (!this.timer) return
    this.time.removeEvent(this.timer)
    this.timer = null
  }

  private onTick(): void {
    if (this.state.winner) return

    tick(this.state)
    this.refresh()

    if (this.state.winner) {
      this.stopTimer()
      this.time.delayedCall(RESULT_DELAY_MS, () => this.showResults())
    }
  }

  private toggleSpeed(): void {
    if (this.state.winner) return

    this.speed = otherSpeed(this.speed)
    this.speedLabel.setText(`Скорость: ${this.speed}x`)

    if (this.timer) {
      this.stopTimer()
      this.startTimer()
    }
  }

  private refresh(): void {
    const update = this.feed.drain(this.state.events)
    if (update.added.length > 0) {
      this.logText.setText(update.lines.join('\n'))
    }
    this.updatePanel('player')
    this.updatePanel('enemy')
  }

  private updatePanel(side: Side): void {
    const combatant = this.state[side]
    const panel = this.panels[side]
    const ratio = hpRatio(combatant.hp, combatant.maxHp)

    panel.hpFill.setScale(ratio, 1)
    panel.hpFill.setFillStyle(ratio > 0.5 ? 0x5ac26f : ratio > 0.25 ? 0xe0a63c : 0xd9534f)
    panel.hpText.setText(`HP ${Math.max(combatant.hp, 0)} / ${combatant.maxHp}`)
    panel.statsText.setText(`ATK ${combatant.atk}`)
  }

  private showResults(): void {
    if (this.resultShown) return

    const summary = summarizeCombat(this.state, this.names)
    if (!summary) return
    this.resultShown = true

    this.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH,
        GAME_HEIGHT,
        0x000000,
        0.74,
      )
      .setInteractive()

    this.add
      .rectangle(GAME_WIDTH / 2, 360, 580, 380, 0x1b1729)
      .setStrokeStyle(3, 0xd9b45a)

    this.add
      .text(GAME_WIDTH / 2, 214, `Победа: ${summary.winnerName}`, {
        fontFamily: 'Georgia, serif',
        fontSize: '30px',
        color: '#f4e3a8',
        align: 'center',
        wordWrap: { width: 520, useAdvancedWrap: true },
      })
      .setOrigin(0.5)

    this.add
      .text(GAME_WIDTH / 2, 266, `Тиков: ${summary.ticks}`, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '16px',
        color: '#b9b1d0',
      })
      .setOrigin(0.5)

    summary.rows.forEach((row, index) => {
      this.add
        .text(
          GAME_WIDTH / 2,
          320 + index * 40,
          `${row.name}: урон ${row.dealt} · эффект ${row.effective} · получено ${row.taken}`,
          {
            fontFamily: 'Arial, sans-serif',
            fontSize: '14px',
            color: '#ddd6ee',
            align: 'center',
            wordWrap: { width: 520, useAdvancedWrap: true },
          },
        )
        .setOrigin(0.5)
    })

    const again = this.add
      .rectangle(GAME_WIDTH / 2, 448, 220, 46, 0x5a49b8)
      .setStrokeStyle(2, 0xd9b45a)
      .setInteractive({ useHandCursor: true })

    this.add
      .text(GAME_WIDTH / 2, 448, 'Ещё бой', {
        fontFamily: 'Georgia, serif',
        fontSize: '20px',
        color: '#ffffff',
      })
      .setOrigin(0.5)

    again.on('pointerdown', () => this.scene.restart())
  }
}
