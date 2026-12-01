import { describe, expect, it } from 'vitest'

const ENGINE_SOURCES = import.meta.glob('./**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const ALLOWED_LITERALS = new Set([0, 1])

/**
 * Structural helpers whose numeric constants are algorithm/percent parameters,
 * not game balance. The list is asserted below so it cannot grow silently.
 */
const STRUCTURAL_EXEMPT_MODULES = new Set(['./rng.ts', './percent.ts'])

/**
 * Replaces comments and string/template contents with whitespace so numeric
 * tokens inside them do not count as code. Newlines are preserved so reported
 * line numbers stay correct.
 */
function stripNonCode(source: string): string {
  let result = ''
  let index = 0

  const keepNewlines = (chunk: string): string => {
    const newlines = chunk.split('\n').length - 1
    return newlines > 0 ? '\n'.repeat(newlines) : ' '
  }

  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]

    if (char === '/' && next === '/') {
      const start = index
      while (index < source.length && source[index] !== '\n') index += 1
      result += keepNewlines(source.slice(start, index))
      continue
    }

    if (char === '/' && next === '*') {
      const start = index
      index += 2
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) {
        index += 1
      }
      index += 2
      result += keepNewlines(source.slice(start, index))
      continue
    }

    if (char === '"' || char === "'" || char === '`') {
      const quote = char
      const start = index
      index += 1
      while (index < source.length) {
        if (source[index] === '\\') {
          index += 2
          continue
        }
        if (source[index] === quote) {
          index += 1
          break
        }
        index += 1
      }
      result += keepNewlines(source.slice(start, index))
      continue
    }

    result += char
    index += 1
  }

  return result
}

interface Offender {
  literal: string
  line: number
}

function findMagicNumbers(source: string): Offender[] {
  const code = stripNonCode(source)
  const offenders: Offender[] = []
  for (const match of code.matchAll(/(?<![\w$.])\d+(?:\.\d+)?(?![\w$])/g)) {
    const literal = match[0]
    if (ALLOWED_LITERALS.has(Number(literal))) continue
    const line = code.slice(0, match.index).split('\n').length
    offenders.push({ literal, line })
  }
  return offenders
}

const ENGINE_MODULES = Object.entries(ENGINE_SOURCES).filter(
  ([path]) => !path.endsWith('.test.ts') && !STRUCTURAL_EXEMPT_MODULES.has(path),
)

describe('engine numeric literals', () => {
  it('scans the engine modules', () => {
    expect(ENGINE_MODULES.length).toBeGreaterThan(0)
  })

  it('keeps the structural exemption list explicit', () => {
    expect([...STRUCTURAL_EXEMPT_MODULES]).toEqual(['./rng.ts', './percent.ts'])
  })

  it.each(ENGINE_MODULES)('%s has no magic numbers', (path, source) => {
    const offenders = findMagicNumbers(source)
    const report = offenders.map(({ literal, line }) => `${path}:${line}: ${literal}`)
    expect(report).toEqual([])
  })

  it('strips strings and comments before scanning', () => {
    const sample = [
      'const path = "art/card-3.png"',
      '// comment with 42',
      '/* block 99 */',
      'const value = 7',
    ].join('\n')
    expect(findMagicNumbers(sample)).toEqual([{ literal: '7', line: 4 }])
  })
})
