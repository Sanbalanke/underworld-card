# Underworld Card

Прототип карточной игры про подземелья, отряд и кампанию. Стек: Phaser, TypeScript, Vite.

## Публичная сборка

Играбельная сборка: **https://sanbalanke.github.io/underworld-card/**

Статический `dist` опубликован через GitHub Pages (ветка `gh-pages`). Сборка использует
`base: './'`, поэтому тот же архив работает и на статических хостингах без настройки
путей. Чек-лист и результаты проверки — в `docs/qa-report.md`.

Для itch.io используется single-file сборка: `vite-plugin-singlefile` инлайнит JS и CSS
в `dist/index.html`, а данные (`cards.json`, `balance.json`, `factionBalance.json`) и
графика (`bg/`, `art/`) остаются внешними и запрашиваются относительно `index.html`.
Собрать и упаковать архив: `node package-itch.mjs` → `underworld-card-itch.zip`
(`index.html` в корне архива).

## Запуск

```bash
npm install
npm run dev
```

Откройте адрес из вывода Vite (обычно `http://localhost:5173/`). Для отладочного
входа в конкретную сцену можно добавить `?scene=menu|collection|shop|squad|dungeon|tournament|combat`.

Проверки:

```bash
npm test
npm run build
```

## Языки

Интерфейс доступен на русском и английском. Переключатель **RU/EN** находится в
правом верхнем углу рядом с кнопкой звука; выбранный язык сохраняется в
`localStorage` (`underworld-card-locale`) и применяется после перезагрузки.
По умолчанию используется русский.

## Управление

Мышь: выбор карт, слотов отряда, узлов карты подземелья и кнопок интерфейса.
Прокрутка колесом или перетаскивание работает в коллекции и на экранах выбора карт.
