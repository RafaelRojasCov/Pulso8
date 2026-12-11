import { isTauri } from '@tauri-apps/api/core';
import type { Host } from './files';
import { createWebHost } from './web';

/** La plataforma donde corre la aplicación. El código de Tauri solo se carga en el escritorio. */
export async function loadHost(): Promise<Host> {
  if (isTauri()) {
    try {
      return (await import('./tauri')).createTauriHost();
    } catch {
      // Sin los módulos de escritorio se puede seguir con el navegador: descargas y subidas.
    }
  }
  return createWebHost();
}
