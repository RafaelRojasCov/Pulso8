import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type SoundPack, parsePack } from '../pack';

/** Solo para las pruebas: el texto del paquete de ejemplo de examples/. */
export function examplePackText(): string {
  // Desde la raíz del proyecto, donde corre vitest (con happy-dom, `import.meta.url` no es un archivo).
  return readFileSync(resolve(process.cwd(), 'examples/sonidos-extra.pulso8pack'), 'utf8');
}

/** Solo para las pruebas: el paquete de ejemplo, ya leído. */
export function examplePack(): SoundPack {
  const result = parsePack(examplePackText());
  if (!result.ok) throw new Error(result.error);
  return result.pack;
}
