import { describe, expect, it } from 'vitest'

const ENGINE_SOURCES = import.meta.glob('../engine/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const ENGINE_MODULES = Object.entries(ENGINE_SOURCES)

describe('view/engine boundary', () => {
  it('scans the engine sources', () => {
    expect(ENGINE_MODULES.length).toBeGreaterThan(0)
  })

  it.each(ENGINE_MODULES)('%s does not import Phaser', (_path, source) => {
    expect(source).not.toMatch(/from\s+['"]phaser['"]/)
    expect(source).not.toMatch(/import\s*\(\s*['"]phaser['"]\s*\)/)
  })
})
