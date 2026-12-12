import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/**
 * Reachable-asset audit (DUN-04).
 *
 * Collects every image path the code can reach, compares it with the PNG files
 * that actually exist under `public/`, and writes `docs/assets-audit.md`.
 *
 * Sources of references:
 * - `SceneBackgroundName` union in `src/view/sceneBackground.ts` -> `bg/<name>.png`;
 * - `art` fields in `cards.json` and literal `art/<id>-<lvl>.png` strings;
 * - every quoted `.png` path in the TypeScript sources under `src`;
 * - `scene.load.image` / `this.load.image` call sites (for the report).
 *
 * Chains, locks and icons are procedural Graphics, not image assets; they are
 * reported separately so they are never mistaken for missing PNGs.
 */

const ROOT = process.cwd()
const PUBLIC_DIR = join(ROOT, 'public')
const REPORT_PATH = join(ROOT, 'docs', 'assets-audit.md')

type ReferenceSource = 'scene-background' | 'card-art' | 'source-literal' | 'load-image'

interface Reference {
  path: string
  sources: Set<ReferenceSource>
}

const references = new Map<string, Reference>()

function toPosix(value: string): string {
  return value.split(sep).join('/')
}

function normalisePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}

function addReference(value: string, source: ReferenceSource): void {
  const path = normalisePath(value.trim())
  if (!path || path.includes('${') || !path.toLowerCase().endsWith('.png')) return
  // Placeholder paths in comments/messages (`art/<id>-<lvl>.png`) are not files.
  if (/[<>|*?]/.test(path)) return
  if (path.startsWith('../') || path.startsWith('node_modules/')) return

  const existing = references.get(path)
  if (existing) {
    existing.sources.add(source)
    return
  }
  references.set(path, { path, sources: new Set([source]) })
}

function walkFiles(dir: string): string[] {
  const result: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const info = statSync(full)
    if (info.isDirectory()) result.push(...walkFiles(full))
    else result.push(full)
  }
  return result
}

function sourceFiles(): string[] {
  return walkFiles(join(ROOT, 'src')).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
  )
}

function readSceneBackgroundNames(): string[] {
  const file = join(ROOT, 'src', 'view', 'sceneBackground.ts')
  const text = readFileSync(file, 'utf8')
  const union = text.match(/export type SceneBackgroundName =([\s\S]*?)\n\n/)
  if (!union) return []

  return [...union[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
}

function collectSceneBackgrounds(): void {
  for (const name of readSceneBackgroundNames()) {
    addReference(`bg/${name}.png`, 'scene-background')
  }
}

function collectCardArt(): void {
  const cardsPath = join(ROOT, 'cards.json')
  const raw = readFileSync(cardsPath, 'utf8')
  for (const match of raw.matchAll(/"art"\s*:\s*"([^"]+\.png)"/g)) {
    addReference(match[1], 'card-art')
  }
  for (const match of raw.matchAll(/art\/[a-z0-9-]+-\d\.png/gi)) {
    addReference(match[0], 'card-art')
  }
}

const pngLiteral = /(['"`])([^'"`\n]*?\.png)\1/g

function collectSourceLiterals(): void {
  for (const file of sourceFiles()) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(pngLiteral)) {
      addReference(match[2], 'source-literal')
    }
  }
}

interface LoadImageCall {
  file: string
  line: number
}

function collectLoadImageCalls(): LoadImageCall[] {
  const calls: LoadImageCall[] = []
  for (const file of sourceFiles()) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    lines.forEach((line, index) => {
      if (/\b(?:scene|this)\.load\.image\s*\(/.test(line)) {
        calls.push({ file: toPosix(relative(ROOT, file)), line: index + 1 })
      }
    })
  }
  return calls
}

function collectActualFiles(): string[] {
  return walkFiles(PUBLIC_DIR)
    .map((file) => toPosix(relative(PUBLIC_DIR, file)))
    .filter((file) => file.toLowerCase().endsWith('.png'))
    .sort()
}

interface ProceduralHit {
  file: string
  terms: string[]
}

function collectProcedural(): ProceduralHit[] {
  const terms = ['drawChains', 'drawFactionIcon', 'locked', 'emblem']
  const hits = new Map<string, Set<string>>()

  for (const file of sourceFiles()) {
    if (!toPosix(relative(ROOT, file)).startsWith('src/view/')) continue
    const text = readFileSync(file, 'utf8')
    for (const term of terms) {
      if (!text.includes(term)) continue
      const relativeFile = toPosix(relative(ROOT, file))
      const found = hits.get(relativeFile) ?? new Set<string>()
      found.add(term)
      hits.set(relativeFile, found)
    }
  }

  return [...hits.entries()]
    .map(([file, found]) => ({ file, terms: [...found].sort() }))
    .sort((left, right) => left.file.localeCompare(right.file))
}

function expectedSpec(path: string): string {
  if (path.startsWith('bg/')) return '16:9, 2048×1152'
  if (path.startsWith('art/')) return '4:3, 2048×1536'
  return '—'
}

function formatSources(sources: Set<ReferenceSource>): string {
  return [...sources].sort().join(', ')
}

function renderList(paths: string[], actual: Set<string>, missing: boolean): string[] {
  if (paths.length === 0) return ['_Нет._', '']
  const lines = ['| Путь | Ожидаемый файл | Пропорция | Источник |', '|---|---|---|---|']
  for (const path of paths) {
    const file = `public/${path}`
    const spec = missing ? expectedSpec(path) : actual.has(path) ? expectedSpec(path) : '—'
    lines.push(
      `| \`${path}\` | \`${file}\` | ${spec} | ${formatSources(references.get(path)!.sources)} |`,
    )
  }
  lines.push('')
  return lines
}

function main(): void {
  collectSceneBackgrounds()
  collectCardArt()
  collectSourceLiterals()

  const actualFiles = collectActualFiles()
  const actual = new Set(actualFiles)
  const referenced = [...references.keys()].sort()

  const missing = referenced.filter((path) => !actual.has(path))
  const unused = actualFiles.filter((path) => !references.has(path))
  const ok = referenced.filter((path) => actual.has(path))
  const loadImageCalls = collectLoadImageCalls()
  const procedural = collectProcedural()

  const lines: string[] = [
    '# Аудит ассетов (DUN-04)',
    '',
    'Сгенерировано `tools/asset-audit.ts`: это аудит **достижимых ссылок в коде**,',
    'а не проверка текстур в рантайме. Ссылки собираются из `SceneBackgroundName`,',
    '`cards.json` (`art`), строковых литералов `.png` в `src/**/*.ts` и вызовов',
    '`load.image`. Сравнение идёт с фактическими `public/**/*.png`.',
    '',
    `- Ссылок в коде: **${referenced.length}**`,
    `- PNG в \`public/\`: **${actualFiles.length}**`,
    `- MISSING: **${missing.length}**`,
    `- UNUSED: **${unused.length}**`,
    `- OK: **${ok.length}**`,
    '',
    'Пропорции для генерации: фоны — 16:9 (2048×1152), арт карт — 4:3 (2048×1536).',
    '',
    '## MISSING — код ищет, файла нет',
    '',
    ...renderList(missing, actual, true),
    '## UNUSED — файл есть, код не ищет',
    '',
    ...renderList(unused, actual, false),
    '## OK — ссылка и файл совпадают',
    '',
    ...renderList(ok, actual, false),
    '## Процедурная графика (PNG не требуется)',
    '',
    'Цепи, замки и иконки фракций/классов рисуются `Phaser.GameObjects.Graphics`,',
    'поэтому для них нет и не должно быть PNG-файлов. В коде найдены:',
    '',
  ]

  if (procedural.length === 0) {
    lines.push('_Совпадений нет._')
  } else {
    lines.push('| Файл | Что рисуется в коде |', '|---|---|')
    for (const hit of procedural) {
      lines.push(`| \`${hit.file}\` | ${hit.terms.map((term) => `\`${term}\``).join(', ')} |`)
    }
  }

  lines.push(
    '',
    '## Вызовы `load.image`',
    '',
    'Динамические пути (`cardArtUrl`, `urlFor`) разрешаются через `cards.json` и',
    '`SceneBackgroundName`, поэтому отдельные ключи не дублируются в списках.',
    '',
  )
  if (loadImageCalls.length === 0) {
    lines.push('_Вызовов нет._')
  } else {
    lines.push('| Файл | Строка |', '|---|---:|')
    for (const call of loadImageCalls) {
      lines.push(`| \`${call.file}\` | ${call.line} |`)
    }
  }
  lines.push('')

  writeFileSync(REPORT_PATH, `${lines.join('\n')}\n`, 'utf8')

  console.log(
    `asset-audit: refs=${referenced.length} files=${actualFiles.length} missing=${missing.length} unused=${unused.length} ok=${ok.length}`,
  )
  if (missing.length > 0) console.log(`missing: ${missing.join(', ')}`)
  if (unused.length > 0) console.log(`unused: ${unused.join(', ')}`)
}

main()
