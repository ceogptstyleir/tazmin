import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./', import.meta.url)),
      // Allow importing server modules under the node test environment.
      'server-only': fileURLToPath(new URL('./tests/stubs/server-only.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    // تست‌های یکپارچه و دادهٔ نمونه فقط وقتی دیتابیس واقعی در دسترس است اجرا می‌شوند.
    exclude:
      process.env.RUN_DB_TESTS === '1' || process.env.RUN_SEED === '1'
        ? []
        : ['tests/integration.test.ts', 'tests/seed-demo.test.ts'],
    environment: 'node',
  },
})
