import Phaser from 'phaser'
import { CollectionScene } from './view/CollectionScene.ts'
import { CombatScene } from './view/CombatScene.ts'
import { DungeonScene } from './view/DungeonScene.ts'
import { MenuScene } from './view/MenuScene.ts'
import { ShopScene } from './view/ShopScene.ts'
import { SquadScene } from './view/SquadScene.ts'
import { TournamentScene } from './view/TournamentScene.ts'
import { L, VIEW } from './view/layout.ts'
import { colorToCss } from './view/presentation.ts'
import { resolveScene } from './view/routing.ts'

const sceneMap = {
  menu: MenuScene,
  combat: CombatScene,
  collection: CollectionScene,
  squad: SquadScene,
  dungeon: DungeonScene,
  shop: ShopScene,
  tournament: TournamentScene,
} as const

const startKey = resolveScene(window.location.search)

const allScenes = [
  MenuScene,
  CombatScene,
  CollectionScene,
  SquadScene,
  DungeonScene,
  ShopScene,
  TournamentScene,
]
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
