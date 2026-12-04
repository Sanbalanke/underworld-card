import Phaser from 'phaser'
import { CollectionScene } from './view/CollectionScene.ts'
import { CombatScene } from './view/CombatScene.ts'
import { DungeonScene } from './view/DungeonScene.ts'
import { ShopScene } from './view/ShopScene.ts'
import { SquadScene } from './view/SquadScene.ts'
import { L, VIEW } from './view/layout.ts'
import { colorToCss } from './view/presentation.ts'

const requestedScene = new URLSearchParams(window.location.search).get('scene')
const sceneMap = {
  combat: CombatScene,
  collection: CollectionScene,
  squad: SquadScene,
  dungeon: DungeonScene,
  shop: ShopScene,
} as const

type SceneKey = keyof typeof sceneMap

const startKey: SceneKey =
  requestedScene !== null && requestedScene in sceneMap
    ? (requestedScene as SceneKey)
    : 'combat'

const allScenes = [CombatScene, CollectionScene, SquadScene, DungeonScene, ShopScene]
const startScene = sceneMap[startKey]
const scenes = [startScene, ...allScenes.filter((scene) => scene !== startScene)]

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
