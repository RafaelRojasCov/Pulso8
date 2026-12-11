import { defineConfig, devices } from '@playwright/test';

/** Puerto propio (el 1420 es del servidor de desarrollo); PULSO8_E2E_PORT lo cambia para correr varias copias a la vez. */
const PORT = Number(process.env.PULSO8_E2E_PORT ?? 4799);

export default defineConfig({
  testDir: 'e2e',
  // Las medidas imprimen números y no afirman nada: solo corren con `pnpm e2e:medir`.
  testIgnore: process.env.PULSO8_MEDIR ? [] : ['**/medidas/**'],
  testMatch: process.env.PULSO8_MEDIR ? '**/medidas/*.spec.ts' : '**/*.spec.ts',
  // Todo lo que genera una ejecución va a carpetas fuera de git (ver .gitignore).
  outputDir: 'e2e-results/artifacts',
  reporter: [['list'], ['html', { outputFolder: 'e2e-results/report', open: 'never' }]],
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1440, height: 900 },
    locale: 'es-ES',
    acceptDownloads: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    // `pnpm e2e` ya ha construido la aplicación; aquí solo se sirve esa construcción.
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chromium', viewport: { width: 1440, height: 900 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
  ],
});
