import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/target/**'] },
  },
  // El worker de exportación es un módulo: ES, no IIFE, para que lleve sus imports sin más.
  worker: { format: 'es' },
  clearScreen: false,
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}'] },
});
