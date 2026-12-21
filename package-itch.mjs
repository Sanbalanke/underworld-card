import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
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

function checkInlineIndexHtml() {
  const indexPath = join(distDir, 'index.html')
  if (!existsSync(indexPath)) fail('dist/index.html отсутствует')
  const html = readFileSync(indexPath, 'utf8')

  const moduleScript = html.match(/<script\b[^>]*\btype=["']module["'][^>]*>/i)
  if (!moduleScript) {
    fail('dist/index.html не содержит инлайновый <script type="module">')
  }
  if (/\bsrc\s*=/i.test(moduleScript[0])) {
    fail('module-скрипт в dist/index.html всё ещё внешний (есть src)', moduleScript[0])
  }

  if (!/<style\b[^>]*>/i.test(html)) {
    fail('dist/index.html не содержит инлайн-стилей (<style>)')
  }

  const externalScripts = [
    ...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["'][^"']*["'][^>]*>/gi),
  ].map((match) => match[0])
  if (externalScripts.length > 0) {
    fail('dist/index.html ссылается на внешние скрипты', externalScripts)
  }

  const assetRefs = [...html.matchAll(/["'(]\.?\/?assets\/[^"')\s]*/gi)].map(
    (match) => match[0],
  )
  if (assetRefs.length > 0) {
    fail('dist/index.html всё ещё ссылается на assets/*', assetRefs.slice(0, 10))
  }

  const absoluteRefs = [...html.matchAll(/(?:src|href)\s*=\s*["']\/[^"']*["']/gi)].map(
    (match) => match[0],
  )
  if (absoluteRefs.length > 0) {
    fail('dist/index.html содержит абсолютные src/href', absoluteRefs)
  }

  const absoluteRuntime =
    /["'`]\/(?:bg\/|art\/|cards\.json|balance\.json|factionBalance\.json)/g
  const runtimeHits = []
  for (const match of html.matchAll(absoluteRuntime)) {
    const line = html.slice(0, match.index).split('\n').length
    runtimeHits.push(`dist/index.html:${line}: ${match[0]}`)
  }
  if (runtimeHits.length > 0) {
    fail('в inline-JS найдены абсолютные runtime-пути', runtimeHits)
  }
}

function checkRequiredEntries() {
  const required = [
    'bg',
    'art',
    'cards.json',
    'balance.json',
    'factionBalance.json',
  ]
  const missing = required.filter((entry) => !existsSync(join(distDir, entry)))
  if (missing.length > 0) fail('в dist отсутствуют обязательные файлы/папки', missing)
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
    names.push(name)
    offset += 46 + nameLength + extraLength + commentLength
  }
  return names
}

function createZip() {
  if (existsSync(zipPath)) rmSync(zipPath, { force: true })

  if (process.platform === 'win32') {
    const command = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$src = (Resolve-Path 'dist').Path
$dst = Join-Path (Get-Location).Path '${zipName}'
$zip = [System.IO.Compression.ZipFile]::Open($dst, 'Create')
try {
  Get-ChildItem -LiteralPath $src -Recurse -File | ForEach-Object {
    $entry = $_.FullName.Substring($src.Length + 1).Replace('\\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entry, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}
`
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', command],
      { cwd: root, stdio: 'inherit' },
    )
    if (result.error) fail(`не удалось запустить .NET ZipFile: ${result.error.message}`)
    if (result.status !== 0) fail(`.NET ZipFile завершился с кодом ${result.status}`)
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

  const backslash = entries.filter((entry) => entry.includes('\\'))
  if (backslash.length > 0) {
    fail('zip содержит обратные слэши вместо прямых', backslash.slice(0, 10))
  }

  const prefixed = entries.filter(
    (entry) => entry === 'dist' || entry.startsWith('dist/') || entry.startsWith('./'),
  )
  if (prefixed.length > 0) {
    fail('zip содержит лишний префикс пути (index.html должен быть в корне)', prefixed.slice(0, 10))
  }

  if (!entries.includes('index.html')) {
    fail('в zip нет index.html в корне', entries.slice(0, 12))
  }

  const missing = []
  if (!entries.some((entry) => entry.startsWith('bg/'))) missing.push('bg/')
  if (!entries.some((entry) => entry.startsWith('art/'))) missing.push('art/')
  for (const file of ['cards.json', 'balance.json', 'factionBalance.json']) {
    if (!entries.includes(file)) missing.push(file)
  }
  if (missing.length > 0) {
    fail('в zip отсутствуют обязательные файлы/папки', missing)
  }
}

assertBaseRelative()
ensurePublicData()
build()
checkInlineIndexHtml()
checkRequiredEntries()
createZip()
console.log('✓ single-file index.html + zip корректен')
console.log(`архив: ${zipName}`)
