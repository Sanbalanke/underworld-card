import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tools/sim.ts'],
    environment: 'node',
    testTimeout: 300000,
    fileParallelism: false,
  },
})
