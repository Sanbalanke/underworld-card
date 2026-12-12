# Аудит ассетов (DUN-04)

Сгенерировано `tools/asset-audit.ts`: это аудит **достижимых ссылок в коде**,
а не проверка текстур в рантайме. Ссылки собираются из `SceneBackgroundName`,
`cards.json` (`art`), строковых литералов `.png` в `src/**/*.ts` и вызовов
`load.image`. Сравнение идёт с фактическими `public/**/*.png`.

- Ссылок в коде: **70**
- PNG в `public/`: **68**
- MISSING: **2**
- UNUSED: **0**
- OK: **68**

Пропорции для генерации: фоны — 16:9 (2048×1152), арт карт — 4:3 (2048×1536).

## MISSING — код ищет, файла нет

| Путь | Ожидаемый файл | Пропорция | Источник |
|---|---|---|---|
| `bg/event-chest.png` | `public/bg/event-chest.png` | 16:9, 2048×1152 | scene-background |
| `bg/event-trap.png` | `public/bg/event-trap.png` | 16:9, 2048×1152 | scene-background |

## UNUSED — файл есть, код не ищет

_Нет._

## OK — ссылка и файл совпадают

| Путь | Ожидаемый файл | Пропорция | Источник |
|---|---|---|---|
| `art/darkness-ghost-rider-1.png` | `public/art/darkness-ghost-rider-1.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-ghost-rider-2.png` | `public/art/darkness-ghost-rider-2.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-ghost-rider-3.png` | `public/art/darkness-ghost-rider-3.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-mag-1.png` | `public/art/darkness-mag-1.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-mag-2.png` | `public/art/darkness-mag-2.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-mag-3.png` | `public/art/darkness-mag-3.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-mechnik-1.png` | `public/art/darkness-mechnik-1.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-mechnik-2.png` | `public/art/darkness-mechnik-2.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-mechnik-3.png` | `public/art/darkness-mechnik-3.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-reaper-1.png` | `public/art/darkness-reaper-1.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-reaper-2.png` | `public/art/darkness-reaper-2.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-reaper-3.png` | `public/art/darkness-reaper-3.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-strelok-1.png` | `public/art/darkness-strelok-1.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-strelok-2.png` | `public/art/darkness-strelok-2.png` | 4:3, 2048×1536 | card-art |
| `art/darkness-strelok-3.png` | `public/art/darkness-strelok-3.png` | 4:3, 2048×1536 | card-art |
| `art/demon-cultist-1.png` | `public/art/demon-cultist-1.png` | 4:3, 2048×1536 | card-art |
| `art/demon-cultist-2.png` | `public/art/demon-cultist-2.png` | 4:3, 2048×1536 | card-art |
| `art/demon-cultist-3.png` | `public/art/demon-cultist-3.png` | 4:3, 2048×1536 | card-art |
| `art/demon-fighter-1.png` | `public/art/demon-fighter-1.png` | 4:3, 2048×1536 | card-art |
| `art/demon-fighter-2.png` | `public/art/demon-fighter-2.png` | 4:3, 2048×1536 | card-art |
| `art/demon-fighter-3.png` | `public/art/demon-fighter-3.png` | 4:3, 2048×1536 | card-art |
| `art/demon-iskra-1.png` | `public/art/demon-iskra-1.png` | 4:3, 2048×1536 | card-art |
| `art/demon-iskra-2.png` | `public/art/demon-iskra-2.png` | 4:3, 2048×1536 | card-art |
| `art/demon-iskra-3.png` | `public/art/demon-iskra-3.png` | 4:3, 2048×1536 | card-art |
| `art/demon-knyaz-1.png` | `public/art/demon-knyaz-1.png` | 4:3, 2048×1536 | card-art |
| `art/demon-knyaz-2.png` | `public/art/demon-knyaz-2.png` | 4:3, 2048×1536 | card-art |
| `art/demon-knyaz-3.png` | `public/art/demon-knyaz-3.png` | 4:3, 2048×1536 | card-art |
| `art/demon-mystic-1.png` | `public/art/demon-mystic-1.png` | 4:3, 2048×1536 | card-art |
| `art/demon-mystic-2.png` | `public/art/demon-mystic-2.png` | 4:3, 2048×1536 | card-art |
| `art/demon-mystic-3.png` | `public/art/demon-mystic-3.png` | 4:3, 2048×1536 | card-art |
| `art/horde-cyclops-1.png` | `public/art/horde-cyclops-1.png` | 4:3, 2048×1536 | card-art |
| `art/horde-cyclops-2.png` | `public/art/horde-cyclops-2.png` | 4:3, 2048×1536 | card-art |
| `art/horde-cyclops-3.png` | `public/art/horde-cyclops-3.png` | 4:3, 2048×1536 | card-art |
| `art/horde-nalyotchik-1.png` | `public/art/horde-nalyotchik-1.png` | 4:3, 2048×1536 | card-art |
| `art/horde-nalyotchik-2.png` | `public/art/horde-nalyotchik-2.png` | 4:3, 2048×1536 | card-art |
| `art/horde-nalyotchik-3.png` | `public/art/horde-nalyotchik-3.png` | 4:3, 2048×1536 | card-art |
| `art/horde-rubaka-1.png` | `public/art/horde-rubaka-1.png` | 4:3, 2048×1536 | card-art |
| `art/horde-rubaka-2.png` | `public/art/horde-rubaka-2.png` | 4:3, 2048×1536 | card-art |
| `art/horde-rubaka-3.png` | `public/art/horde-rubaka-3.png` | 4:3, 2048×1536 | card-art |
| `art/horde-shaman-1.png` | `public/art/horde-shaman-1.png` | 4:3, 2048×1536 | card-art |
| `art/horde-shaman-2.png` | `public/art/horde-shaman-2.png` | 4:3, 2048×1536 | card-art |
| `art/horde-shaman-3.png` | `public/art/horde-shaman-3.png` | 4:3, 2048×1536 | card-art |
| `art/horde-vozhd-1.png` | `public/art/horde-vozhd-1.png` | 4:3, 2048×1536 | card-art |
| `art/horde-vozhd-2.png` | `public/art/horde-vozhd-2.png` | 4:3, 2048×1536 | card-art |
| `art/horde-vozhd-3.png` | `public/art/horde-vozhd-3.png` | 4:3, 2048×1536 | card-art |
| `art/light-arkhangel-1.png` | `public/art/light-arkhangel-1.png` | 4:3, 2048×1536 | card-art |
| `art/light-arkhangel-2.png` | `public/art/light-arkhangel-2.png` | 4:3, 2048×1536 | card-art |
| `art/light-arkhangel-3.png` | `public/art/light-arkhangel-3.png` | 4:3, 2048×1536 | card-art |
| `art/light-luchnik-1.png` | `public/art/light-luchnik-1.png` | 4:3, 2048×1536 | card-art |
| `art/light-luchnik-2.png` | `public/art/light-luchnik-2.png` | 4:3, 2048×1536 | card-art |
| `art/light-luchnik-3.png` | `public/art/light-luchnik-3.png` | 4:3, 2048×1536 | card-art |
| `art/light-mag-1.png` | `public/art/light-mag-1.png` | 4:3, 2048×1536 | card-art |
| `art/light-mag-2.png` | `public/art/light-mag-2.png` | 4:3, 2048×1536 | card-art |
| `art/light-mag-3.png` | `public/art/light-mag-3.png` | 4:3, 2048×1536 | card-art |
| `art/light-paladin-1.png` | `public/art/light-paladin-1.png` | 4:3, 2048×1536 | card-art |
| `art/light-paladin-2.png` | `public/art/light-paladin-2.png` | 4:3, 2048×1536 | card-art |
| `art/light-paladin-3.png` | `public/art/light-paladin-3.png` | 4:3, 2048×1536 | card-art |
| `art/light-strazh-1.png` | `public/art/light-strazh-1.png` | 4:3, 2048×1536 | card-art |
| `art/light-strazh-2.png` | `public/art/light-strazh-2.png` | 4:3, 2048×1536 | card-art |
| `art/light-strazh-3.png` | `public/art/light-strazh-3.png` | 4:3, 2048×1536 | card-art |
| `bg/collection.png` | `public/bg/collection.png` | 16:9, 2048×1152 | scene-background |
| `bg/dungeon1.png` | `public/bg/dungeon1.png` | 16:9, 2048×1152 | scene-background |
| `bg/dungeon2.png` | `public/bg/dungeon2.png` | 16:9, 2048×1152 | scene-background |
| `bg/dungeon3.png` | `public/bg/dungeon3.png` | 16:9, 2048×1152 | scene-background |
| `bg/menu.png` | `public/bg/menu.png` | 16:9, 2048×1152 | scene-background |
| `bg/shop.png` | `public/bg/shop.png` | 16:9, 2048×1152 | scene-background |
| `bg/squad.png` | `public/bg/squad.png` | 16:9, 2048×1152 | scene-background |
| `bg/tournament.png` | `public/bg/tournament.png` | 16:9, 2048×1152 | scene-background |

## Процедурная графика (PNG не требуется)

Цепи, замки и иконки фракций/классов рисуются `Phaser.GameObjects.Graphics`,
поэтому для них нет и не должно быть PNG-файлов. В коде найдены:

| Файл | Что рисуется в коде |
|---|---|
| `src/view/cardArt.ts` | `emblem` |
| `src/view/cardLayout.ts` | `locked` |
| `src/view/CardView.ts` | `drawFactionIcon`, `emblem`, `locked` |
| `src/view/collectionLayout.ts` | `locked` |
| `src/view/CollectionScene.ts` | `drawFactionIcon`, `locked` |
| `src/view/DungeonScene.ts` | `drawChains`, `locked` |
| `src/view/MapScene.ts` | `locked` |
| `src/view/SquadScene.ts` | `drawFactionIcon` |

## Вызовы `load.image`

Динамические пути (`cardArtUrl`, `urlFor`) разрешаются через `cards.json` и
`SceneBackgroundName`, поэтому отдельные ключи не дублируются в списках.

| Файл | Строка |
|---|---:|
| `src/view/cardArt.ts` | 49 |
| `src/view/sceneBackground.ts` | 143 |

