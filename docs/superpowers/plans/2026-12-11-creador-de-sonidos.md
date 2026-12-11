# Creador de sonidos y de paquetes: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crear, generar y guardar sonidos de los cinco tipos (melodía, armonía, bajo, ruido, sample) dentro de Pulso8, en **Mis sonidos**, y exportarlos como `.pulso8pack`.

**Architecture:**
- **Mis sonidos** es un paquete local reservado (`mis-sonidos`), guardado en IndexedDB como `packLibrary`, y publicado en la biblioteca como presets.
- Unas funciones puras convierten las perillas en las cuatro secuencias del chip y los audios en DPCM.
- Un diálogo React une todo y escucha cada cambio con `playback.preview`.
- No se toca el motor Rust ni los formatos de canción y de paquete.

**Tech Stack:** TypeScript, React 19, zustand, idb-keyval, Vitest con happy-dom, Playwright, Tauri 2.

**Spec:** `docs/superpowers/specs/2026-12-11-creador-de-sonidos-design.md`. Léelo entero antes de empezar; la sección 7 tiene decisiones que no se repiten aquí.

## Global Constraints

- Textos de la interfaz en castellano, en `src/i18n/es.ts`, con el tono de los que ya hay. Nada de texto fijo en los componentes.
- Ningún cambio en `crates/` (motor), en el formato de canción (`Song.version` sigue en 3) ni en el de paquete (`formatVersion` sigue en 1).
- Límites del chip, tal como están en `PACK_LIMITS` y `RANGES` (`src/song/pack.ts`):
  - 32 pasos por secuencia;
  - samples de 1 a 4081 bytes;
  - 64 sonidos y 16 samples por paquete; Mis sonidos usa los mismos límites.
- Velocidad DPCM: `1_789_773 / 54` Hz, la misma constante que hoy usa `src/song/samples.ts`.
- Pruebas en silencio: nada suena por los altavoces del Mac. Vitest no tiene audio; en Playwright no se pulsa Reproducir sin silenciar antes.
- `pnpm test` y `pnpm build` en verde antes de abrir el PR. Si se toca la interfaz, también `pnpm e2e`.
- Git:
  - commits con la dirección del repositorio (`15277835+RafaelRojasCov@users.noreply.github.com`, ya configurada);
  - cada mensaje acaba con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  - cada PR acaba con `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Accesible con teclado y lector de pantalla, como el resto de la app (axe en e2e).

## Review Focus

1. **Mis sonidos guardado por una versión anterior o dañado.** Al cargar no se pierde nada: lo ilegible se conserva tal cual y lo demás se carga. (Tarea 1: `keeps unreadable sounds on load`.)
2. **Un paquete exportado lo rechaza el propio instalador.** Todo lo que sale de `exportPack` debe pasar `parsePack`. (Tarea 1: `export round-trips through parsePack`. Tarea 6: e2e de exportar e instalar.)
3. **Un audio importado largo, mudo o estéreo.**
   - Un audio largo se corta a 4081 bytes y se avisa.
   - Un audio en silencio devuelve un error claro, no un sample vacío.
   - Un audio estéreo se mezcla a mono.

   (Tarea 3: `importAudio` con esos tres casos.)
4. **El azar o una plantilla producen secuencias fuera de rango.** Pasa si `loop >= release`, si hay más de 32 pasos o en el triángulo con timbre distinto de 0. (Tarea 2: cada plantilla y 200 semillas por tipo pasan `parsePack`.)
5. **Escuchar un tipo que la canción no tiene** (por ejemplo, un sample sin pista DPCM). Tiene que sonar o avisar; nunca puede fallar en silencio ni lanzar un error. (Tarea 4: prueba de `previewSound` sin pista de ese tipo.)

---

## Oleada 1 (en paralelo; no comparten archivos)

### Task 1: Mis sonidos (datos, validación y exportación)

**Modelo:** Sonnet. **Rama:** `feat/mis-sonidos`.

**Files:**
- Modify: `src/song/pack.ts`: id reservado, `validateSound` y `slugify`.
- Modify: `src/song/presets.ts`: hueco propio para Mis sonidos y `own`.
- Create: `src/song/userSounds.ts`, `src/song/userSounds.test.ts`
- Modify: `src/song/pack.test.ts`, `src/song/presets.test.ts`
- Modify: `src/ui/packActions.ts`, `src/main.tsx`: crear y cargar al arrancar.
- Modify: `src/i18n/es.ts`: sección `userSounds`.

**Interfaces:**
- Produces, en `src/song/pack.ts`:
  - `export const USER_PACK_ID = 'mis-sonidos'`, añadido a `RESERVED_IDS`. Instalar un paquete con ese id da el error `reservedId`.
  - `export function slugify(text: string): string`:
    - minúsculas sin tildes, con guiones y hasta `PACK_LIMITS.id`;
    - `'sonido'` si queda vacío;
    - cumple `SLUG`.
  - `export type SoundCheck = { ok: true; sound: PackSound } | { ok: false; error: string; reason: 'name' | 'other' }`.
  - `export function validateSound(value: unknown, samples: Record<string, string>, taken: { ids: ReadonlySet<string>; names: ReadonlySet<string> }): SoundCheck`:
    - aplica las mismas reglas que `sound()`, que ahora la usa;
    - `names` va plegado con `toLocaleLowerCase('es')`;
    - `reason: 'name'` para `duplicateName` y `builtInName`, para que la interfaz marque el campo de nombre;
    - los mensajes no llevan «El sonido N» delante: dicen el problema y, si lo hay, el nombre del sonido.
- Produces, en `src/song/presets.ts`:
  - `Preset.own?: true`;
  - `export function setUserPresets(presets: readonly Preset[]): void`;
  - `libraryPresets()` en este orden: incorporados, Mis sonidos y luego paquetes.
- Produces, en `src/song/userSounds.ts`:
  ```ts
  export const USER_SOUNDS_KEY = 'pulso8:mis-sonidos';
  export interface UserSoundInput {
    category: PresetCategory;
    group?: string;
    /** `id` se ignora al añadir: se saca del nombre. */
    instrument: Instrument;
    pitch: number;
    /** Sample DPCM en base64; obligatorio si `instrument.kind === 'dpcm'`. */
    sample?: string;
  }
  export interface UserSound extends UserSoundInput { id: string; presetId: string }
  export type SaveResult =
    | { ok: true; sound: UserSound; message: string }
    | { ok: false; error: string; reason: 'name' | 'full' | 'other' };
  export interface PackMeta { id: string; name: string; version: string; author: string; description: string }
  export type ExportResult = { ok: true; text: string; fileName: string } | { ok: false; error: string };
  export function userPresetId(id: string): string; // `pack:mis-sonidos/<id>`, como `packPresets`
  export function createUserSounds(deps?: { kv?: KeyValue; publish?: (p: readonly Preset[]) => void; readTimeout?: number }): {
    store: StoreApi<{ sounds: UserSound[] }>;
    load(): Promise<'none' | 'loaded' | 'unavailable'>;
    add(input: UserSoundInput): Promise<SaveResult>;
    update(id: string, input: UserSoundInput): Promise<SaveResult>;
    remove(id: string): Promise<boolean>;
    get(id: string): UserSound | undefined;
    /** «X (copia)», «X (copia 2)»…, a 40 caracteres y libre en Mis sonidos y entre los incorporados. */
    copyName(name: string): string;
    exportPack(ids: readonly string[], meta: PackMeta): ExportResult;
  };
  ```
  - Formato guardado: `{ version: 1, sounds: unknown[], samples: Record<string, string> }`.
  - El sample de un sonido se guarda con la clave `<id del sonido>`.
  - Los samples que no usa nadie no se guardan.
  - Los presets se publican con `packPresets({ id: USER_PACK_ID, name: es.userSounds.name, ... })` más `own: true`.
- Produces, en `src/ui/packActions.ts`:
  - `export const userSounds = createUserSounds()`;
  - `export function useUserSounds(): UserSound[]`.
  - `src/main.tsx` lo carga junto a `packLibrary.load()`.

- [ ] **Step 1: Escribir las pruebas que fallan** en `pack.test.ts`, `presets.test.ts` y `userSounds.test.ts`, con un `KeyValue` en memoria como en `packLibrary.test.ts`:

  **`pack.test.ts` y `presets.test.ts`**
  - `rejects the reserved user pack id`: `parsePack` de un paquete con `id: 'mis-sonidos'` da `ok: false` y el error dice `reservedId`.
  - `slugify`: `'Bajo Ñandú 2'` da `'bajo-nandu-2'`, `'  '` da `'sonido'` y `'a'.repeat(60)` da una cadena de 48 caracteres.
  - `validateSound flags name clashes`: un nombre de un incorporado («Bombo») da `reason: 'name'`.
  - `user presets go between built-in and packs`.

  **`userSounds.test.ts`**
  - `starts empty and loads empty`: `load()` sin nada guardado da `'none'` y `sounds` queda vacío.
  - `add derives a unique id`: dos «Láser» dan los ids `laser` y `laser-2`. No: el nombre repetido falla con `reason: 'name'`. Prueba también `copyName('Láser')`, que da `'Láser (copia)'`.
  - `add publishes presets marked own`: el preset publicado tiene `own: true`, `pack.id === 'mis-sonidos'` e id `userPresetId(id)`.
  - `update keeps the id`.
  - `remove drops unused samples from storage`.
  - `dpcm without sample fails`.
  - `full at 64 sounds`: el 65.º da `reason: 'full'`.
  - `keeps unreadable sounds on load`: uno válido y uno dañado cargan 1 sonido. Tras `add`, el dañado sigue en lo guardado.
  - `export round-trips through parsePack`: dos sonidos, uno de ellos `dpcm`, exportados con `meta`. `parsePack(text)` da `ok`, con los mismos sonidos y solo el sample usado. `fileName` es `safeFileName(meta.name, 'pulso8pack')`.
  - `export refuses empty selection or bad meta`: una selección vacía o `author: ''` dan `ok: false` con un mensaje en castellano.
- [ ] **Step 2: Ejecutar** `pnpm vitest run src/song/userSounds.test.ts src/song/pack.test.ts src/song/presets.test.ts`. Esperado: FALLAN.
- [ ] **Step 3: Implementar.**
  - En `pack.ts`, extraer `validateSound` de `sound()` sin cambiar los mensajes actuales de `parsePack`. Las pruebas existentes de `pack.test.ts` deben seguir en verde.
  - `userSounds.ts` sigue el patrón de `packLibrary.ts`: cola de escrituras, `writable` y `readTimeout`.
- [ ] **Step 4: Ejecutar** `pnpm test && pnpm build`. Esperado: todo en verde.
- [ ] **Step 5: Commit y PR** a `main`: `feat: Mis sonidos, sonidos propios guardados en el equipo y exportables como paquete`.

### Task 2: Generación (perillas, plantillas y azar)

**Modelo:** Opus. **Rama:** `feat/generador-de-sonidos`.

**Files:**
- Create: `src/sound/types.ts`, `src/sound/shape.ts`, `src/sound/templates.ts`, `src/sound/randomize.ts`, con sus pruebas `*.test.ts`.

**Interfaces:**
- Consumes: `Instrument`, `Macro` y `TrackKind` de `src/song/types.ts`; `PresetCategory` y `DRUM_GROUPS` de `src/song/presets.ts`. Usa `parsePack` de `src/song/pack.ts` solo en las pruebas.
- Produces, en `src/sound/types.ts`:
  ```ts
  export type SoundType = 'melodia' | 'armonia' | 'bajo' | 'ruido' | 'sample';
  export const SOUND_TYPES: readonly SoundType[];
  export const TYPE_KIND: Record<SoundType, TrackKind>; // melodia/armonia→pulse, bajo→triangle, ruido→noise, sample→dpcm
  export const TYPE_CATEGORIES: Record<SoundType, readonly PresetCategory[]>; // la tabla de la sección 7.5 del spec; la primera es la de por omisión
  export function typeOf(kind: TrackKind, category: PresetCategory): SoundType; // pulse+arpegios→armonia
  export type ChordKind = 'none' | 'major' | 'minor' | 'sus4' | 'seventh' | 'fifth' | 'octave';
  export interface Shape {
    attack: number;       // cuadros, 0–15
    decay: number;        // cuadros, 0–30
    sustain: number;      // volumen sostenido, 0–15
    release: number;      // cuadros, 0–15
    vibratoDelay: number; // cuadros, 0–20
    vibratoDepth: number; // 1/16 de semitono, 0–48
    vibratoSpeed: number; // cuadros por ciclo, 4–16
    sweep: number;        // semitonos de partida respecto a la nota, -24–24 (en ruido: pasos del índice, -15–15)
    sweepFrames: number;  // cuadros que tarda en llegar, 0–30
    timbre: number;       // pulso: 0–3 (ciclo); ruido: 0 largo, 1 corto; otros: 0
    chord: ChordKind;     // solo armonía
    chordSpeed: number;   // cuadros por nota del arpegio, 1–4
  }
  export const SHAPE_RANGES: Record<Exclude<keyof Shape, 'chord'>, { min: number; max: number; step: number }>;
  /** Qué perillas se ven en cada tipo (el sample no tiene: usa las de la tarea 3). */
  export const SHAPE_KNOBS: Record<SoundType, readonly (keyof Shape)[]>;
  export const DEFAULT_SHAPE: Shape;
  ```
- Produces, en `src/sound/shape.ts`:
  - `export function shapeToMacros(type: SoundType, shape: Shape): Pick<Instrument, 'volume' | 'arpeggio' | 'pitch' | 'timbre'>`;
  - en `sample`, devuelve volumen `[15]` y el resto `[0]`.
- Produces, en `src/sound/templates.ts`:
  - `export interface Template { id: string; name: string; type: SoundType; category: PresetCategory; group?: string; pitch: number; shape: Shape }`;
  - `export const TEMPLATES: readonly Template[]`, con 5–7 plantillas por tipo salvo `sample` (0), y nombres en castellano, cortos y sin repetir los de `BUILT_IN_PRESETS`;
  - `export function templatesFor(type: SoundType): readonly Template[]`.
- Produces, en `src/sound/randomize.ts`:
  - `export function randomShape(type: SoundType, seed: number): Shape`;
  - es determinista por semilla y elige en rangos que suenan bien, no en todo el rango.

Cómo se construye cada secuencia (la decisión de diseño que el implementador no debe reinventar):

- **Volumen:** subida en `attack` cuadros hasta 15 y bajada en `decay` cuadros hasta `sustain`.
  - El `loop` está en el paso de `sustain` y el `release` en el primer paso de la cola.
  - La cola baja de `sustain` a 0 en `release` cuadros.
  - Con `release = 0`, no hay cola y `release` es `-1`.
  - En el triángulo, el volumen solo es 0 o 15.
- **Desvío fino (`pitch`):**
  - Barrido: va de `sweep*16` a 0 en `sweepFrames` cuadros.
  - Vibrato: tras `vibratoDelay` cuadros firmes, un ciclo de `vibratoSpeed` cuadros con amplitud `vibratoDepth`, con `loop` en el inicio del ciclo.
  - Si el barrido y el vibrato no caben juntos en 32 pasos, gana el barrido y el vibrato se recorta.
- **Arpegio:**
  - En armonía, las notas del acorde (`major` = 0, 4, 7; `minor` = 0, 3, 7; `sus4` = 0, 5, 7; `seventh` = 0, 4, 7, 10; `fifth` = 0, 7; `octave` = 0, 12), cada una repetida `chordSpeed` cuadros, con `loop` en 0.
  - En ruido, `sweep` va al arpegio, en pasos del índice.
  - En los demás, `[0]`.
- **Timbre:** `[shape.timbre]`.
- Toda secuencia cumple: 1–32 valores, dentro de `RANGES[...][kind]`, y `loop < release` cuando hay los dos.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `shapeToMacros builds an ADSR`: con `attack 2, decay 2, sustain 8, release 3`, el volumen es `[8, 15, 12, 8, 5, 3, 0]` (o el redondeo que fijes, escrito en la prueba), con `loop` en el paso del 8 y `release` en el primer paso de la cola.
  - `triangle volume is on/off`: todos los valores son 0 o 15.
  - `major chord arpeggio`: con `chordSpeed 2`, el arpegio es `[0, 0, 4, 4, 7, 7]` y `loop` es 0.
  - `every template is a valid pack sound`: cada plantilla, envuelta en un paquete mínimo con `parsePack`, da `ok`.
  - `random shapes stay valid`: 200 semillas por tipo pasan `parsePack`.
  - `random is deterministic`: la misma semilla da la misma `Shape`.
  - `typeOf`: `pulse` con `arpegios` da `'armonia'`; `pulse` con `efectos` da `'melodia'`.
- [ ] **Step 2: Ejecutar** `pnpm vitest run src/sound`. Esperado: FALLAN.
- [ ] **Step 3: Implementar** según las reglas de arriba. Las plantillas deben sonar a lo que dicen; usa `src/song/presets.ts` como referencia de valores que ya suenan bien.
- [ ] **Step 4: Ejecutar** `pnpm test && pnpm build`. Esperado: todo en verde.
- [ ] **Step 5: Commit y PR** a `main`: `feat: generador de sonidos (perillas, plantillas y al azar) para los cinco tipos`.

### Task 3: Samples (DPCM, importar audio, sintetizar golpes y abrir binario)

**Modelo:** Opus. **Rama:** `feat/samples-propios`.

**Files:**
- Create: `src/sound/dpcm.ts`, `src/sound/importAudio.ts`, `src/sound/drumSynth.ts`, con sus pruebas.
- Modify: `src/song/samples.ts`: usa `encodeVoice` de `dpcm.ts`, sin cambiar ni un byte.
- Modify: `src/platform/files.ts`, `src/platform/web.ts`, `src/platform/tauri.ts` y sus pruebas: `openBinary`.
- Modify: `src/i18n/es.ts`: sección `sampleImport`, con los errores de importación.

**Interfaces:**
- Produces, en `src/sound/dpcm.ts`:
  ```ts
  export const DPCM_RATE_HZ = 1_789_773 / 54;
  export const DPCM_MAX_BYTES = 4081;
  export type Voice = (t: number, dt: number) => number;
  /** El `encode` actual de samples.ts, movido tal cual. */
  export function encodeVoice(voice: Voice, seconds: number, amplitude: number): Uint8Array;
  /** PCM mono (-1..1) a `rate` Hz → DPCM a la velocidad 15, con fundido final. */
  export function encodePcm(pcm: Float32Array, rate: number): { bytes: Uint8Array; seconds: number; truncated: boolean };
  /** Para dibujar la onda: niveles del chip (0..126) pasados a -1..1. */
  export function decodeDpcm(bytes: Uint8Array): Float32Array;
  ```
- Produces, en `src/sound/importAudio.ts`:
  ```ts
  export interface DecodedAudio { sampleRate: number; numberOfChannels: number; getChannelData(channel: number): Float32Array }
  export type ImportResult = { ok: true; bytes: Uint8Array; seconds: number; truncated: boolean } | { ok: false; error: string };
  export async function importAudio(data: ArrayBuffer, decode?: (data: ArrayBuffer) => Promise<DecodedAudio>): Promise<ImportResult>;
  ```
  - Por omisión, `decode` usa `new OfflineAudioContext(1, 1, 44100).decodeAudioData`.
  - El proceso es: mezcla a mono, recorta el silencio del principio y del final (umbral -48 dBFS), normaliza el pico a 0,9, remuestrea linealmente a `DPCM_RATE_HZ` y aplica `encodePcm`.
  - Errores en castellano:
    - no se puede leer el audio;
    - el audio está en silencio.
- Produces, en `src/sound/drumSynth.ts`:
  - `export type DrumModel = 'bombo' | 'caja' | 'tom' | 'palmas' | 'cencerro' | 'impacto'`;
  - `export interface DrumParams { model: DrumModel; tone: number /* 0..1, de grave a agudo */; punch: number /* 0..1, caída del tono */; decay: number /* 0..1, corta a larga */; noise: number /* 0..1 */ }`;
  - `export const DRUM_DEFAULTS: Record<DrumModel, DrumParams>`;
  - `export function synthDrum(params: DrumParams): Uint8Array`, que reutiliza los generadores de `samples.ts` parametrizados y el `encodeVoice`.
- Produces, en `src/platform/files.ts`:
  - `FilePort.openBinary(kind: 'audio'): Promise<{ name: string; bytes: Uint8Array } | null>`, con extensiones `wav`, `mp3`, `ogg`, `flac`, `m4a`, `aac` y `dmc`.
  - Un `.dmc` se devuelve tal cual: la interfaz lo detecta por la extensión y no lo decodifica.
  - En la web usa un `<input type="file">`; en el escritorio, el diálogo de Tauri y `readFile`.
  - Si hace falta permiso en `src-tauri/capabilities/default.json`, se añade.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `built-in samples are byte-identical`:
    - antes de tocar nada, guarda en una prueba el SHA-256 (o `contentHash`) de cada sample de `makeSamples()`;
    - tras mover `encode` a `encodeVoice`, todos deben ser iguales.
  - `encodePcm round-trips a sine`: un seno de 200 Hz pasado por `encodePcm` y `decodeDpcm` se correlaciona con el original por encima de 0,8.
  - `encodePcm truncates long audio`: 2 s dan 4081 bytes, `truncated: true` y el último nivel cerca de 0 (fundido).
  - `importAudio mixes stereo, trims and normalizes`, con un `decode` falso: dos canales opuestos de distinto volumen. El resultado no está vacío y empieza tras el silencio inicial.
  - `importAudio rejects silence`.
  - `importAudio rejects undecodable data`: el `decode` falso lanza un error y el resultado es `ok: false` con un mensaje en castellano.
  - `synthDrum is deterministic and within limits`: los mismos parámetros dan los mismos bytes, de 1 a 4081.
  - `openBinary` en la web y en Tauri, con los dobles que ya usan `web.test.ts` y `tauri.test.ts`.
- [ ] **Step 2: Ejecutar** `pnpm vitest run src/sound src/song/samples.test.ts src/platform`. Esperado: FALLAN.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Ejecutar** `pnpm test && pnpm build`. Esperado: todo en verde, incluido `src/song/golden.test.ts` sin cambios.
- [ ] **Step 5: Commit y PR** a `main`: `feat: samples propios (importar audio, sintetizar golpes y codificar en DPCM)`.

---

## Oleada 2 (tras unir la oleada 1 en `main`)

### Task 4: Diálogo «Creador de sonidos»

**Modelo:** Opus. **Rama:** `feat/creador-de-sonidos`.

**Files:**
- Create: `src/ui/creator/CreatorDialog.tsx`, `ShapeKnobs.tsx`, `MacroEditor.tsx`, `SamplePanel.tsx`, `creatorState.ts`, `previewSound.ts`, con sus pruebas.
- Modify:
  - `src/ui/SoundLibrary.tsx`: **Nuevo sonido**, **Editar**, **Editar una copia**, **Borrar** y la marca de Mis sonidos.
  - `src/ui/pattern/TrackRow.tsx`: **Editar el sonido**.
  - `src/i18n/es.ts`: sección `creator`.
- Modify, si hace falta: `src/audio/playback.ts` y `src/song/compile.ts`, para escuchar sin pista de ese tipo (spec, sección 7.6).

**Interfaces:**
- Consumes:
  - `userSounds` y `useUserSounds` (Task 1); `UserSoundInput` y `SaveResult` (Task 1);
  - `shapeToMacros`, `TEMPLATES`, `randomShape`, `SHAPE_KNOBS`, `SHAPE_RANGES` y `typeOf` (Task 2);
  - `importAudio`, `synthDrum`, `decodeDpcm` y `files.openBinary` (Task 3);
  - `applyPreset` y `Knob` (ya existen).
- Produces:
  - `export function openCreator(source: { kind: 'new' } | { kind: 'edit'; id: string } | { kind: 'copy'; presetId: string } | { kind: 'track'; trackId: string }): void`;
  - `export function previewSound(instrument: Instrument, pitch: number, samples?: Record<string, string>): 'played' | 'busy'`. Devuelve `'busy'` con la canción sonando.

- [ ] Las pruebas de `creatorState.ts` (puras) y de los componentes (Testing Library), como mínimo:
  - cambiar de tipo reinicia la forma con la plantilla por omisión del tipo;
  - mover una perilla tras editar a mano en **Avanzado** sustituye las secuencias;
  - **Guardar** con un nombre repetido marca el campo de nombre y no cierra;
  - **Editar una copia** de un incorporado propone «X (copia)»;
  - **Aplicar a la pista** se deshace con un solo deshacer;
  - `previewSound` sin pista de ese tipo suena (`'played'`) sin lanzar ningún error;
  - el diálogo pasa axe y se maneja entero con teclado.
- [ ] `pnpm test && pnpm build && pnpm e2e` en verde, sin que suene nada.
- [ ] Commit y PR: `feat: creador de sonidos en la app (tipos, plantillas, perillas, avanzado y samples)`.

### Task 5: Mis sonidos en «Paquetes de sonidos» y exportar paquete

**Modelo:** Sonnet. **Rama:** `feat/exportar-paquete`. Va en paralelo con la tarea 4.

**Files:**
- Modify: `src/ui/PacksDialog.tsx` y su prueba; `src/ui/packActions.ts`.
- Create: `src/ui/ExportPackForm.tsx` y su prueba.
- Modify: `src/i18n/es.ts`, solo en una sección nueva, `exportPack`.

**Interfaces:**
- Consumes: `userSounds.exportPack`, `useUserSounds` y `slugify` (Task 1); `files.save(text, name)`.
- Produces: `export async function exportUserPack(ids: readonly string[], meta: PackMeta): Promise<string | null>`. Devuelve el mensaje, o `null` si se canceló.
- [ ] Pruebas:
  - Mis sonidos aparece arriba con su cuenta y sin **Desinstalar**;
  - con 0 sonidos, **Exportar paquete…** está deshabilitado y explica por qué;
  - el `id` se sugiere con `slugify(nombre)` mientras no se edite a mano;
  - un error de `exportPack` se muestra junto al formulario;
  - al guardar, se llama a `files.save` con `fileName`.
- [ ] `pnpm test && pnpm build` en verde. Commit y PR: `feat: exportar Mis sonidos como paquete .pulso8pack`.

### Task 6: e2e y documentación

**Modelo:** Sonnet para los e2e y Haiku para la documentación. **Rama:** `feat/creador-e2e-docs`. Va después de unir las tareas 4 y 5.

- [ ] `e2e/creador.spec.ts`, en silencio:
  - crear un sonido de cada tipo y guardarlo;
  - verlo en la biblioteca con su marca;
  - ponerlo en una pista;
  - exportar dos sonidos como paquete, instalar el archivo exportado (con otro `id`) y comprobar que aparecen;
  - axe del diálogo.
- [ ] `docs/paquetes-de-sonidos.md`: sección «Crear sonidos y paquetes en Pulso8». `README.md`: una línea.
- [ ] `pnpm e2e` en verde. Commit y PR: `test: e2e del creador de sonidos y guía de uso`.
