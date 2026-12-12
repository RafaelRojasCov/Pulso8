import { useStore } from 'zustand';
import { create } from 'zustand';
import { es } from '../i18n/es';
import { hasExtension, PACK_EXTENSION } from '../platform/files';
import { createPackLibrary } from '../song/packLibrary';
import { createUserSounds, type PackMeta, type UserSound } from '../song/userSounds';
import { files } from './appSession';

/** Los paquetes de sonidos instalados en este equipo (IndexedDB, en la web y en el escritorio). */
export const packLibrary = createPackLibrary();

/** Mis sonidos: los sonidos propios, guardados en este equipo. */
export const userSounds = createUserSounds();

export function useUserSounds(): UserSound[] {
  return useStore(userSounds.store, (s) => s.sounds);
}

/** Se está arrastrando un paquete sobre la ventana (en el escritorio lo dice Tauri). */
export const usePackDrag = create<{ dragging: boolean }>()(() => ({ dragging: false }));

export function usePacks() {
  return useStore(packLibrary.store, (s) => s.packs);
}

const reasonOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : typeof error === 'string' && error ? error : es.file.unknownError;

/** Archivo que se soltó o se eligió: su nombre y cómo leerlo. */
export interface PackFile {
  name: string;
  text: string | (() => Promise<string>);
}

/** Instala cada archivo que sea un paquete; devuelve lo que pasó con cada uno, en español. */
export async function installPackFiles(list: readonly PackFile[]): Promise<string[]> {
  const messages: string[] = [];
  for (const file of list) {
    if (!hasExtension(file.name, PACK_EXTENSION)) {
      messages.push(es.packs.notAPackFile(file.name));
      continue;
    }
    let text: string;
    try {
      text = typeof file.text === 'string' ? file.text : await file.text();
    } catch (error) {
      messages.push(es.packs.readFailed(file.name, reasonOf(error)));
      continue;
    }
    messages.push((await packLibrary.install(text, file.name)).message);
  }
  return messages;
}

/** Abre el selector de archivos para un paquete y lo instala; null si se canceló. */
export async function pickAndInstallPack(): Promise<string | null> {
  let file;
  try {
    file = await files.open('pack');
  } catch (error) {
    return es.file.openFailedAny(reasonOf(error));
  }
  if (!file) return null;
  const [message] = await installPackFiles([file]);
  return message ?? null;
}

/** Cómo salió una exportación: el mensaje, y si fue bien. */
export interface ExportOutcome {
  ok: boolean;
  message: string;
}

/** Crea el paquete con los sonidos elegidos y pide dónde guardarlo; null si se canceló. */
export async function runUserPackExport(ids: readonly string[], meta: PackMeta): Promise<ExportOutcome | null> {
  const result = userSounds.exportPack(ids, meta);
  if (!result.ok) return { ok: false, message: result.error };
  try {
    const saved = await files.save(result.text, result.fileName);
    if (saved === null) return null;
  } catch (error) {
    return { ok: false, message: es.exportPack.saveFailed(reasonOf(error)) };
  }
  return { ok: true, message: es.exportPack.saved(result.fileName, ids.length) };
}

/** Exporta Mis sonidos como paquete: el mensaje de lo que pasó, o null si se canceló. */
export async function exportUserPack(ids: readonly string[], meta: PackMeta): Promise<string | null> {
  return (await runUserPackExport(ids, meta))?.message ?? null;
}
