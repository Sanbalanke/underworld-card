import Phaser from 'phaser'
import { CollectionScene } from './view/CollectionScene.ts'
import { CombatScene } from './view/CombatScene.ts'
import { L, VIEW } from './view/layout.ts'
import { colorToCss } from './view/presentation.ts'

const requestedScene = new URLSearchParams(window.location.search).get('scene')
const scenes =
  requestedScene === 'collection'
    ? [CollectionScene, CombatScene]
    : [CombatScene, CollectionScene]

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'app',
  width: VIEW.W,
  height: VIEW.H,
  backgroundColor: colorToCss(L.color.bg),
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: scenes,
}

new Phaser.Game(config)
