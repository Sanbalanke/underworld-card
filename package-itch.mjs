import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const distDir = join(root, 'dist')
const zipName = 'underworld-card-itch.zip'
const zipPath = join(root, zipName)

function fail(message, details = []) {
  console.error(`✗ ${message}`)
  for (const detail of details) console.error(`  ${detail}`)
  process.exit(1)
}

function assertBaseRelative() {
  const configPath = join(root, 'vite.config.ts')
  if (!existsSync(configPath)) fail('vite.config.ts не найден')
  const source = readFileSync(configPath, 'utf8')
  if (!/base\s*:\s*['"]\.\/['"]/.test(source)) {
    fail("vite.config.ts должен содержать base: './'")
  }
}

function ensurePublicData() {
  const files = [
    ['cards.json', 'public/cards.json'],
    ['balance.json', 'public/balance.json'],
    ['src/data/factionBalance.json', 'public/factionBalance.json'],
  ]
  mkdirSync(join(root, 'public'), { recursive: true })

  for (const [from, to] of files) {
    const source = join(root, from)
    const target = join(root, to)
    if (!existsSync(source)) fail(`не найден исходный файл данных: ${from}`)
    const needsCopy =
      !existsSync(target) || !readFileSync(source).equals(readFileSync(target))
    if (needsCopy) {
      copyFileSync(source, target)
      console.log(`копия данных: ${from} → ${to}`)
    }
  }
}

function build() {
  console.log('сборка: npm run build')
  const result =
    process.platform === 'win32'
      ? spawnSync('npm run build', { cwd: root, stdio: 'inherit', shell: true })
      : spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' })
  if (result.error) fail(`не удалось запустить npm run build: ${result.error.message}`)
  if (result.status !== 0) fail(`npm run build завершился с кодом ${result.status}`)
}

function checkIndexHtml() {
  const indexPath = join(distDir, 'index.html')
  if (!existsSync(indexPath)) fail('dist/index.html отсутствует')
  const html = readFileSync(indexPath, 'utf8')
  const absoluteRefs = [...html.matchAll(/(?:src|href)\s*=\s*["']\/[^"']*["']/gi)].map(
    (match) => match[0],
  )
  if (absoluteRefs.length > 0) {
    fail('dist/index.html содержит абсолютные src/href', absoluteRefs)
  }
}

function checkRequiredEntries() {
  const required = [
    'assets',
    'bg',
    'art',
    'cards.json',
    'balance.json',
    'factionBalance.json',
  ]
  const missing = required.filter((entry) => !existsSync(join(distDir, entry)))
  if (missing.length > 0) fail('в dist отсутствуют обязательные файлы/папки', missing)
}

function checkBundleForAbsolutePaths() {
  const assetsDir = join(distDir, 'assets')
  if (!existsSync(assetsDir)) fail('dist/assets отсутствует')
  const jsFiles = readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => join(assetsDir, entry.name))

  if (jsFiles.length === 0) fail('в dist/assets нет .js-файлов')

  const absoluteRuntime =
    /["'`]\/(?:bg\/|art\/|cards\.json|balance\.json|factionBalance\.json)/g
  const hits = []

  for (const file of jsFiles) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(absoluteRuntime)) {
      const line = source.slice(0, match.index).split('\n').length
      hits.push(`${relative(root, file)}:${line}: ${match[0]}`)
    }
  }

  if (hits.length > 0) {
    fail('в JS-бандле найдены абсолютные runtime-пути', hits)
  }
}

function listZipEntries(path) {
  const buffer = readFileSync(path)
  let eocd = -1
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 65557); index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index
      break
    }
  }
  if (eocd < 0) fail('не удалось прочитать zip: не найден EOCD')

  const total = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const names = []
  for (let index = 0; index < total; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      fail('не удалось прочитать zip: повреждён central directory')
    }
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString('utf8')
      .replace(/\\/g, '/')
    names.push(name)
    offset += 46 + nameLength + extraLength + commentLength
  }
  return names
}

function createZip() {
  if (existsSync(zipPath)) rmSync(zipPath, { force: true })

  if (process.platform === 'win32') {
    const result = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Compress-Archive -Path 'dist\\*' -DestinationPath 'underworld-card-itch.zip' -Force",
      ],
      { cwd: root, stdio: 'inherit' },
    )
    if (result.error) fail(`не удалось запустить Compress-Archive: ${result.error.message}`)
    if (result.status !== 0) fail(`Compress-Archive завершился с кодом ${result.status}`)
  } else {
    const entries = readdirSync(distDir)
    const result = spawnSync('zip', ['-r', zipPath, ...entries], {
      cwd: distDir,
      stdio: 'inherit',
    })
    if (result.error) fail(`не удалось запустить zip: ${result.error.message}`)
    if (result.status !== 0) fail(`zip завершился с кодом ${result.status}`)
  }

  if (!existsSync(zipPath)) fail(`zip не создан: ${zipName}`)
  const entries = listZipEntries(zipPath)
  if (!entries.includes('index.html')) {
    fail('в zip нет index.html в корне', entries.slice(0, 12))
  }
}

assertBaseRelative()
ensurePublicData()
build()
checkIndexHtml()
checkRequiredEntries()
checkBundleForAbsolutePaths()
console.log('✓ dist корректен')
createZip()
console.log('✓ zip готов')
console.log(`архив: ${zipName}`)
