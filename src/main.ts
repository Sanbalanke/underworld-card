import Phaser from 'phaser'
import { CombatScene } from './view/CombatScene.ts'

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'app',
  width: 960,
  height: 720,
  backgroundColor: '#100e18',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [CombatScene],
}

new Phaser.Game(config)
