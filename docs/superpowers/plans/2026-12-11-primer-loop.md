# Pulso8, plan 1: del audio al primer loop

> **Para agentes:** SUB-SKILL OBLIGATORIA: usar superpowers:subagent-driven-development (recomendada) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** componer un loop de 8 bits en modo NES, guardarlo y exportarlo en WAV, en macOS y en web (fases 0 y 1 del diseño).

**Arquitectura:** un motor en Rust compilado a WebAssembly suena en un AudioWorklet y exporta en un Web Worker. React es dueño de la canción: la «compila» a una lista plana de notas y se la envía entera al motor. El motor solo sabe tocar esa lista, así que la playlist del plan 2 no lo cambia.

**Stack:** Rust 1.95, Tauri 2, TypeScript 7, React 19, Vite 8, Tailwind CSS 4, Motion 15, Lucide, Zustand 5, Immer, idb-keyval, Vitest 5, Playwright. pnpm.

**Diseño:** `docs/superpowers/specs/2026-12-11-estudio-8bits-design.md`

**Planes siguientes:** plan 2 (Canción, Mezcla, editor de sonido, modo Libre, importar samples y OGG) y plan 3 (Windows, Linux, publicación web, inglés y pulido). Cada uno se escribe al terminar el anterior.

## Restricciones globales

- Chip 2A03 NTSC, reloj de 1 789 773 Hz. Secuencias de instrumento a 60 por segundo.
- 24 divisiones (ticks) por paso, 4 pasos por negra: **96 ticks por negra**. Tempo 60–240. Compás 3/4 o 4/4. Patrones de 1 a 16 compases.
- Modo NES: 5 pistas fijas, una nota a la vez por pista.
- El motor no reserva memoria mientras suena. Sin `SharedArrayBuffer`.
- `crates/engine` no depende de navegador ni de Tauri.
- Todo funciona a 44 100 y a 48 000 Hz.
- Interfaz: una ventana, sin ventanas flotantes; tema oscuro; mínimo 1280 × 720; contraste AA; foco visible; animaciones de 120–200 ms; se respeta `prefers-reduced-motion`.
- Todos los textos visibles están en español y viven en `src/i18n/es.ts`.
- Deshacer: 200 pasos. Al menos 24 presets originales. Nada copiado de FL Studio.
- Commits locales. No se crea repositorio remoto ni se publica nada en este plan.

## Review Focus

1. **Editar mientras suena** (borrar o mover la nota que está sonando): nunca queda una nota pegada ni se reinicia la reproducción. → Tarea 4.
2. **Escribir en un campo de texto:** el espacio y las letras no reproducen ni tocan notas. → Tarea 7.
3. **Notas fuera del patrón** (al acortarlo, o notas que cruzan el final): no suenan de más ni se borran. → Tarea 6.
4. **Exportar un patrón vacío o con todo silenciado:** aviso claro en vez de un archivo mudo. → Tarea 11.
5. **Abrir, crear o cerrar con cambios sin guardar:** se pregunta antes de perderlos. → Tarea 10.

## Estructura de archivos

| Ruta | Responsabilidad |
|---|---|
| `crates/engine/src/tuning.rs` | De nota MIDI a periodo del chip |
| `crates/engine/src/{pulse,triangle,noise,dpcm}.rs` | Un canal del chip cada uno |
| `crates/engine/src/blip.rs` | Convierte escalones en audio sin aliasing |
| `crates/engine/src/mixer.rs` | Mezcla del chip y filtros de salida |
| `crates/engine/src/macros.rs` | Secuencias de instrumento a 60 Hz |
| `crates/engine/src/song.rs` | Lee la canción compilada |
| `crates/engine/src/engine.rs` | Reproducción, voces, posición y ondas |
| `crates/engine-wasm/src/lib.rs` | Funciones exportadas a WebAssembly |
| `public/pulso8-worklet.js` | AudioWorklet (JS plano, sin empaquetar) |
| `src/audio/` | `wasm.ts`, `player.ts`, `exportWorker.ts`, `wav.ts` |
| `src/song/` | `types.ts`, `factory.ts`, `compile.ts`, `store.ts`, `file.ts`, `scales.ts`, `presets.ts`, `samples.ts`, `demo.ts` |
| `src/platform/` | `files.ts` (interfaz), `web.ts`, `tauri.ts` |
| `src/ui/` | `App.tsx`, `TopBar`, `SoundLibrary`, `pattern/`, `piano/`, `ExportDialog`, `useShortcuts.ts` |
| `src-tauri/` | Escritorio |

---

### Task 1: Esqueleto y prueba de audio (fase 0)

**Archivos:** crear `Cargo.toml` (workspace), `crates/engine`, `crates/engine-wasm`, `package.json`, `vite.config.ts`, `src/main.tsx`, `src/spike/AudioSpike.tsx`, `public/pulso8-worklet.js`, `src-tauri/`, `.gitignore`, `scripts/build-wasm.sh`.

**Produce:** `pnpm dev`, `pnpm build`, `pnpm test`, `pnpm wasm` (compila y copia a `public/pulso8.wasm`) y `pnpm tauri dev`.

- [ ] **Paso 1:** `git init` y primer commit con `docs/`.
- [ ] **Paso 2:** crear el proyecto Vite + React + TypeScript con Tailwind (`@tailwindcss/vite`) y Tauri 2, identificador `app.pulso8.studio`, ventana de 1280 × 800 con mínimo 1280 × 720. CSP con `script-src 'self' 'wasm-unsafe-eval'`.
- [ ] **Paso 3:** motor desechable: pulso al 25 % en arpegio Do-Mi-Sol más ruido. El worklet recibe los **bytes** del `.wasm` por mensaje y los compila dentro, porque enviar el módulo ya compilado no es fiable en todos los navegadores.
- [ ] **Paso 4:** `AudioSpike` muestra un botón «Reproducir», los segundos transcurridos y la deriva en ms entre `performance.now()` y `AudioContext.currentTime`.
- [ ] **Paso 5:** ejecutar 5 minutos en web y en `pnpm tauri dev`. **Pasa si** la deriva queda por debajo de 20 ms y el usuario no oye cortes. Si falla en Tauri, parar y replantear con el enfoque B.
- [ ] **Paso 6:** commit `feat: esqueleto y prueba de audio`.

### Task 2: Canales del chip

**Archivos:** crear `tuning.rs`, `pulse.rs`, `triangle.rs`, `noise.rs`, `dpcm.rs` en `crates/engine/src/`, con pruebas en el mismo archivo.

**Produce:**
```rust
pub fn pulse_period(midi: f32) -> u16;     // round(CPU/(16 f) - 1), limitado a 8..=2047
pub fn triangle_period(midi: f32) -> u16;  // round(CPU/(32 f) - 1), limitado a 2..=2047
pub trait Channel {
    fn level(&self) -> u8;            // 0..=15; en DPCM 0..=127
    fn cycles_to_next(&self) -> f64;  // ciclos de CPU hasta el próximo cambio
    fn clock(&mut self);              // avanza un paso
}
// Pulse::set(period, duty 0..=3, volume) · Pulse::reset_phase()
// Triangle::set(period, on) · Noise::set(period_index 0..=15, short, volume)
// Dpcm::start(sample: &[u8], rate_index 0..=15) · Dpcm::stop()
```

- [ ] **Paso 1: pruebas que fallan**
```rust
assert_eq!(pulse_period(69.0), 253);     // La4
assert_eq!(pulse_period(33.0), 2033);    // La1
assert_eq!(triangle_period(69.0), 126);
assert_eq!(triangle_period(21.0), 2033); // La0
assert_eq!(pulse_period(20.0), 2047);    // fuera de rango: se limita
// pasos con nivel > 0 en 8 relojes, por duty 0..=3
assert_eq!(high_steps, [1, 2, 4, 6]);
// relojes hasta que el LFSR vuelve a 1
assert_eq!(noise_cycle(false), 32767);
assert_eq!(noise_cycle(true), 93);
// DPCM: desde 64, un byte 0xFF da 80, y se queda en 80 al terminar
assert_eq!(dpcm_after(&[0xFF]), 80);
// triángulo apagado conserva su último nivel (sin chasquido)
assert_eq!(level_before_off, level_after_off);
```
- [ ] **Paso 2:** `cargo test -p engine` → falla al compilar.
- [ ] **Paso 3:** implementar. Duty: `01000000`, `01100000`, `01111000`, `10011111`. Un paso de pulso dura `2*(period+1)` ciclos; uno de triángulo, `period+1`. Ruido, en ciclos: `4 8 16 32 64 96 128 160 202 254 380 508 762 1016 2034 4068`. DPCM, en ciclos por bit: `428 380 340 320 286 254 226 214 190 160 142 128 106 84 72 54`.
- [ ] **Paso 4:** `cargo test -p engine` → pasa.
- [ ] **Paso 5:** commit `feat(engine): canales del 2A03`.

### Task 3: Salida limpia y mezcla

**Archivos:** crear `blip.rs` y `mixer.rs`.

**Produce:**
```rust
Blip::new() ; Blip::add_delta(pos: f64, delta: f32) ; Blip::read(out: &mut [f32])
pub fn nes_mix(p1: u8, p2: u8, tri: u8, noise: u8, dpcm: u8) -> f32;  // 0.0..=1.0
pub enum Output { Clean, Tv }
OutputFilter::new(sample_rate: f32, output: Output) ; .process(x: f32) -> f32
```

- [ ] **Paso 1: pruebas que fallan**
```rust
assert!((nes_mix(15,15,0,0,0) - 0.25848).abs() < 1e-4);
assert!((nes_mix(0,0,15,15,127) - 0.74152).abs() < 1e-4);
assert_eq!(nes_mix(0,0,0,0,0), 0.0);
// un escalón de 1.0 en la posición 10.3 se asienta en 1.0 ± 1e-4 antes de la muestra 32
// aliasing: pulso al 50 % cerca de 4186 Hz a 48 kHz; el armónico 9, plegado
// en 48000 - 9*f0, queda al menos 50 dB por debajo de f0 (Goertzel)
// Clean deja 55 Hz con menos de 1 dB de pérdida; Tv lo atenúa más de 12 dB
```
- [ ] **Paso 2:** `cargo test -p engine` → fallan las nuevas.
- [ ] **Paso 3:** implementar. `Blip` usa un núcleo sinc con ventana Blackman, de 16 muestras y 32 fases, normalizado a suma 1, y un acumulador `f64`. El escalón se calcula sobre la **mezcla ya combinada**, porque la del chip no es lineal. `Clean`: pasoaltos de 5 Hz y pasobajos de 14 kHz. `Tv`: pasoaltos de 90 y 440 Hz y pasobajos de 14 kHz.
- [ ] **Paso 4:** pasa. **Paso 5:** commit `feat(engine): síntesis sin aliasing y mezcla`.

### Task 4: Instrumentos, secuenciador y motor

**Archivos:** crear `macros.rs`, `song.rs`, `engine.rs`, `crates/engine/tests/engine.rs` y `crates/engine/tests/no_alloc.rs`.

**Produce:**
```rust
impl Engine {
  pub fn new(sample_rate: f32) -> Self;
  pub fn load_song(&mut self, words: &[i32]) -> Result<(), SongError>;
  pub fn play(&mut self, from_tick: f64);
  pub fn stop(&mut self);
  pub fn is_playing(&self) -> bool;
  pub fn position(&self) -> f64;                       // en ticks
  pub fn preview(&mut self, track: usize, instrument: usize, pitch: i32, velocity: i32);
  pub fn preview_off(&mut self);
  pub fn render(&mut self, left: &mut [f32], right: &mut [f32]);
  pub fn scope(&self, track: usize) -> &[f32; 256];
}
```

**Canción compilada** (`i32`, capacidad 90 000 palabras; máximos: 16 pistas, 128 instrumentos, 8192 notas, 16 samples de 4081 bytes):

| Bloque | Palabras |
|---|---|
| Cabecera (16) | `0x50554C38`, versión `1`, bpm × 100, inicio del loop, fin del loop, nº pistas, nº instrumentos, nº notas, nº samples, opciones (bit 0 = Tv, bit 1 = loop), 6 reservadas |
| Pista (4) | tipo (0 pulso, 1 triángulo, 2 ruido, 3 DPCM), volumen 0–15, silenciada 0/1, reservada |
| Instrumento (144) | 4 secuencias (volumen, arpegio, tono, timbre) de 35: largo, loop o −1, salida o −1, 32 valores; después sample o −1 y 3 reservadas |
| Nota (6), ordenadas por inicio | pista, inicio, duración, altura, fuerza 0–15, instrumento |
| Sample | nº de bytes y los bytes, 4 por palabra |

Altura: nota MIDI en pulso y triángulo; índice 0–15 en ruido y DPCM. El tono va en 1/16 de semitono. El timbre es duty 0–3 en pulso y 0/1 (metálico) en ruido.

Comportamiento:
- Cada secuencia avanza 60 veces por segundo. Al llegar al final vuelve a su loop; si no tiene, se queda en el último valor.
- Con salida, la parte anterior se sostiene mientras dura la nota y la salida suena al soltarla. Sin salida, la nota calla al terminar.
- Volumen final: `secuencia × fuerza × pista / 225`, redondeado; mínimo 1 si los tres son mayores que 0. En triángulo, más de 0 es encendido.
- Cada nota de pulso reinicia su fase.
- Sin el bit de loop, la reproducción se detiene al llegar al fin del loop.

- [ ] **Paso 1: pruebas que fallan**
```rust
fn macro_loops_and_releases()      // [15,12,8 | 4,0], loop 1, salida 3
fn note_starts_on_exact_sample()   // tick 96 a 120 bpm y 48 kHz → muestra 24000 ± 16
fn loop_returns_to_start()         // 1 compás, 2,5 s → posición 96 ± 1
fn load_while_playing_keeps_position()
fn deleting_sounding_note_silences_it_within_one_frame()   // Review Focus 1
fn stop_silences_all_voices()
fn muted_track_is_silent()
fn bad_magic_version_or_truncated_is_error_and_keeps_old_song()
fn works_at_44100_and_48000()
fn render_and_load_do_not_allocate()                       // no_alloc.rs
```
- [ ] **Paso 2:** fallan.
- [ ] **Paso 3:** implementar. `load_song` escribe en una segunda canción ya reservada y las intercambia. Tras el cambio, una voz sigue sonando solo si la canción nueva conserva una nota con la misma pista, inicio, altura e instrumento.
- [ ] **Paso 4:** `cargo test -p engine` → pasa.
- [ ] **Paso 5:** prueba `cargo test -p engine --release --test engine -- --ignored perf`: 60 s de 5 pistas densas se generan en menos de 3 s.
- [ ] **Paso 6:** commit `feat(engine): instrumentos y secuenciador`.

### Task 5: El motor en el navegador

**Archivos:** reescribir `crates/engine-wasm/src/lib.rs` y `public/pulso8-worklet.js`; crear `src/audio/wasm.ts` y `src/audio/player.ts`; borrar `src/spike/`.

**Produce:** funciones wasm `p8_init(sr)`, `p8_song_ptr()`, `p8_load_song(words) -> i32` (0 = bien), `p8_play(tick)`, `p8_stop()`, `p8_position()`, `p8_is_playing()`, `p8_preview(track, instr, pitch, vel)`, `p8_preview_off()`, `p8_left_ptr()`, `p8_right_ptr()`, `p8_render(frames)` (máximo 1024) y `p8_scope_ptr(track)`. Y en TypeScript:
```ts
export class Player {
  start(): Promise<void>;              // crea o reanuda el AudioContext; solo tras un gesto
  load(words: Int32Array): void;
  play(fromTick?: number): void;
  stop(): void;
  preview(track: number, instrument: number, pitch: number, velocity?: number): void;
  previewOff(): void;
  onFrame(cb: (f: { tick: number; playing: boolean; scopes: Float32Array[] }) => void): () => void;
  onError(cb: (message: string) => void): () => void;
}
export async function createEngine(sampleRate: number, wasm?: BufferSource): Promise<OfflineEngine>; // sin wasm, lo descarga; las pruebas en Node le pasan los bytes
// OfflineEngine: load(words), play(tick), render(frames) -> { left, right }
```

- [ ] **Paso 1: prueba que falla** (`src/audio/wasm.test.ts`): carga `public/pulso8.wasm`, toca una canción de una nota y comprueba que hay sonido, que dos motores dan muestras idénticas y que una canción inválida lanza error.
- [ ] **Paso 2:** `pnpm wasm && pnpm vitest run src/audio` → falla.
- [ ] **Paso 3:** implementar. El worklet envía posición y ondas unas 60 veces por segundo. Al cambiar la salida de audio, `Player` reanuda; si no puede, llama a `onError`.
- [ ] **Paso 4:** pasa. **Paso 5:** commit `feat: motor en el navegador`.

### Task 6: La canción

**Archivos:** crear `types.ts`, `factory.ts`, `scales.ts`, `compile.ts`, `store.ts`, `file.ts` en `src/song/`, con sus `.test.ts`.

**Produce:**
```ts
export type TrackKind = 'pulse' | 'triangle' | 'noise' | 'dpcm';
export interface Macro { values: number[]; loop: number; release: number }   // -1 = no tiene
export interface Instrument { id: string; name: string; kind: TrackKind;
  volume: Macro; arpeggio: Macro; pitch: Macro; timbre: Macro; sampleId?: string }
export interface DrumHit { id: string; name: string; pitch: number; instrument: Instrument }
export interface Track { id: string; name: string; kind: TrackKind; instrument: Instrument | null;
  kit: DrumHit[] | null; basePitch: number; volume: number; muted: boolean; solo: boolean }
export interface Note { id: string; trackId: string; start: number; length: number;
  pitch: number; velocity: number }          // en batería, pitch = fila del kit 0..7
export interface Pattern { id: string; name: string; bars: number; notes: Note[];
  overrides: Record<string, Instrument> }    // instrumento propio por pista
export interface Song { format: 'pulso8'; version: 1; title: string; bpm: number; beatsPerBar: 3 | 4;
  scale: { root: number; kind: ScaleKind }; output: 'clean' | 'tv'; tracks: Track[]; patterns: Pattern[] }

export function createSong(): Song;
export function compilePattern(song: Song, patternId: string, opts?: { audition?: Instrument; loop?: boolean }): // loop: true por defecto
  { words: Int32Array; auditionIndex: number; noteCount: number };
export function serializeSong(song: Song): string;
export function parseSong(text: string): { ok: true; song: Song } | { ok: false; reason: 'damaged' | 'newer' };
// store.ts (Zustand + Immer): song, selectedTrackId, selectedPatternId, dirty
// edit(recipe) · undo() · redo() · replaceSong(song) · markSaved()
// beginGesture() / endGesture(): un arrastre cuenta como un solo paso de deshacer
```

- [ ] **Paso 1: pruebas que fallan**
```ts
test('dos notas a la vez: suena la más aguda')
test('dos golpes a la vez: suena el de más arriba en el kit')
test('una nota nueva corta a la anterior')
test('una nota que cruza el final del patrón se recorta')               // Review Focus 3
test('al acortar el patrón, las notas de fuera no suenan pero siguen')  // Review Focus 3
test('solo silencia a las demás pistas')
test('overrides usa el instrumento del patrón')
test('serializar y leer devuelve la misma canción')
test('JSON roto → damaged; version 2 → newer; nota con valores imposibles → damaged')
test('deshacer llega a 200 pasos y un arrastre es un solo paso')
```
- [ ] **Paso 2:** fallan. **Paso 3:** implementar. Una pista en solo y silenciada a la vez queda en silencio. Índices de instrumento estables: primero los de las pistas en orden (con sus kits), luego los overrides y al final la audición, para que editar no corte lo que suena. Los samples llegan en la tarea 8; hasta entonces, cero. **Paso 4:** pasan.
- [ ] **Paso 5:** commit `feat: modelo de canción`.

### Task 7: Ventana, barra superior y atajos

**Archivos:** crear `src/ui/App.tsx`, `TopBar.tsx`, `useShortcuts.ts`, `src/i18n/es.ts`, `src/ui/theme.css`.

**Consume:** `Player` (tarea 5) y el store (tarea 6). **Produce:** la disposición del diseño, con huecos para Sonidos, Patrón y el panel inferior. En este plan solo existe la vista Patrón; no se muestran pestañas vacías.

- [ ] **Paso 1:** cargar `frontend-design:frontend-design` y fijar en `theme.css` tipografía, espaciado y un color por tipo de sonido, con contraste AA comprobado.
- [ ] **Paso 2: pruebas que fallan** (`useShortcuts.test.ts`)
```ts
test('espacio reproduce y detiene')
test('Cmd/Ctrl+Z deshace; con Mayús rehace; Cmd/Ctrl+S guarda')
test('las filas Z–M y Q–P tocan la pista seleccionada')
test('con el foco en un campo de texto, ninguna de ellas actúa, salvo guardar')  // Review Focus 2
```
- [ ] **Paso 3:** implementar. Barra: título editable, reproducir, detener, loop, tempo, escala, selector de patrón, deshacer, salida Limpia o Televisor, y el hueco de exportar (el botón llega en la tarea 11). `useShortcuts` recibe las acciones como parámetro; guardar se conecta en la tarea 10. Cada control lleva una explicación al pasar el cursor.
- [ ] **Paso 4:** pasan. **Paso 5:** commit `feat: ventana principal`.

### Task 8: Sonidos y canción de ejemplo

**Archivos:** crear `src/song/presets.ts`, `samples.ts`, `demo.ts`, `src/ui/SoundLibrary.tsx`; modificar `src/song/compile.ts`.

**Produce:**
```ts
export const PRESETS: { category: 'melodias' | 'bajos' | 'arpegios' | 'bateria' | 'efectos'; instrument: Instrument; pitch: number }[];
export const SAMPLES: Record<string, Uint8Array>;  // DPCM generados por código: bombo, caja, tom
export function demoSong(): Song;                  // «Bosque»: 4 compases, usa las 5 pistas
```

- [ ] **Paso 1: pruebas que fallan:** hay al menos 24 presets y al menos 3 por categoría; los nombres no se repiten; **cada preset suena** (nivel máximo > 0,01) al generarlo con `createEngine`; la canción de ejemplo usa las 5 pistas; ningún sample pasa de 4081 bytes.
- [ ] **Paso 2:** fallan. **Paso 3:** implementar. `compilePattern` incluye `SAMPLES`. Un clic escucha; doble clic o arrastrar aplica a la pista; «Solo en este patrón» crea un override. Un preset de batería cambia el golpe seleccionado. Los que no sirven para la pista se ven atenuados y explican por qué.
- [ ] **Paso 4:** pasan. **Paso 5:** commit `feat: sonidos y canción de ejemplo`.

### Task 9: Cuadrícula y piano roll

**Archivos:** crear `src/ui/pattern/{PatternView,TrackRow,StepGrid,MiniRoll,Scope}.tsx`, `src/ui/piano/{PianoRoll,Keyboard}.tsx`, `src/ui/piano/geometry.ts` y `src/song/steps.ts`.

**Produce:**
```ts
export function toggleStep(p: Pattern, t: Track, step: number, hit?: number): void; // receta de Immer
export function isGridCompatible(p: Pattern, t: Track, hit?: number): boolean;      // si no, MiniRoll
// geometry.ts: xToTick, tickToX, yToPitch, pitchToY, snap(tick, 24)
```

- [ ] **Paso 1: pruebas que fallan:** poner y quitar un paso; un paso dura 24 ticks en `basePitch`; una nota larga o de otra altura hace que la fila no sea compatible; las filas de batería son independientes; ida y vuelta de la geometría; la altura se limita al rango del chip (pulso desde 33, triángulo desde 21).
- [ ] **Paso 2:** fallan. **Paso 3:** implementar.
  - Cuadrícula: clic activa y suena; arrastrar pinta varios; ruido y samples se despliegan con una fila por golpe.
  - Piano roll: clic izquierdo pone, arrastrar mueve, el borde derecho alarga, clic derecho o Supr borra, selección múltiple con Mayús. Las teclas fuera de la escala se ven atenuadas.
  - La fuerza se edita en una franja inferior. En triángulo y samples se oculta y explica que el chip no puede.
  - Cabezal de reproducción y onda en `canvas`, sin pasar por el estado de React.
- [ ] **Paso 4:** pasan. **Paso 5:** commit `feat: cuadrícula y piano roll`.

### Task 10: Guardar, abrir y autoguardado

**Archivos:** crear `src/platform/{files,web,tauri}.ts`, `src/song/autosave.ts`, `src/ui/UnsavedDialog.tsx`; modificar `src-tauri/`.

**Produce:**
```ts
export interface FilePort {
  open(): Promise<{ name: string; text: string; handle: unknown } | null>;
  save(text: string, name: string, handle?: unknown): Promise<unknown | null>; // null = cancelado
  saveBinary(bytes: Uint8Array, name: string): Promise<boolean>;
}
```

- [ ] **Paso 1: pruebas que fallan:** cancelar no cambia nada; un archivo dañado muestra un mensaje y conserva la canción actual; tras guardar, `dirty` es falso; si falla al guardar, sigue en verdadero; el autoguardado recupera la última canción; abrir, crear o cerrar con cambios pregunta «Guardar», «No guardar» o «Cancelar» (Review Focus 5).
- [ ] **Paso 2:** fallan. **Paso 3:** implementar. Autoguardado en IndexedDB 3 s después del último cambio. Web: File System Access si existe; si no, descargar y subir; `beforeunload` al cerrar. Tauri: `plugin-dialog`, `plugin-fs`, `onCloseRequested` y asociación de `.pulso8`.
- [ ] **Paso 4:** pasan. **Paso 5:** commit `feat: guardar y abrir`.

### Task 11: Exportar el loop en WAV

**Archivos:** crear `src/audio/wav.ts`, `src/audio/exportWorker.ts`, `src/audio/renderLoop.ts`, `src/ui/ExportDialog.tsx`.

**Produce:**
```ts
export function renderLoop(engine: OfflineEngine, words: Int32Array, loopTicks: number, bpm: number, sampleRate: number):
  { left: Float32Array; right: Float32Array };
export function encodeWav(a: { left: Float32Array; right: Float32Array; sampleRate: number; loop: boolean }): Uint8Array;
```
El loop se genera tocando dos vueltas y 5 ms más. Se conserva la segunda vuelta, y sus primeros 5 ms se funden con los 5 ms sobrantes. Así el principio del archivo continúa exactamente su final.

- [ ] **Paso 1: pruebas que fallan**
```ts
test('un compás a 120 bpm y 48 kHz mide 96000 muestras')
test('a 44,1 kHz mide 88200')
test('el salto de la última a la primera muestra no supera el mayor salto interno')
test('WAV: RIFF, PCM de 16 bits, estéreo, y smpl con inicio 0 y fin N-1')
test('patrón vacío o todo silenciado → error "nothing-to-export", sin archivo')  // Review Focus 4
```
- [ ] **Paso 2:** fallan. **Paso 3:** implementar. El diálogo ofrece 44,1 o 48 kHz, muestra el progreso y, si falla, el motivo. **Paso 4:** pasan.
- [ ] **Paso 5:** commit `feat: exportar loop en WAV`.

### Task 12: Verificación final en web y macOS

**Archivos:** crear `e2e/primer-loop.spec.ts`, `playwright.config.ts`, `README.md`.

- [ ] **Paso 1:** prueba Playwright en Chromium y WebKit: abrir → suena el ejemplo (la posición avanza) → patrón nuevo → poner melodía, bajo y bombo → deshacer → guardar → reabrir → exportar → el WAV descargado es válido y no está mudo.
- [ ] **Paso 2:** accesibilidad: recorrido con teclado, contraste AA y movimiento reducido.
- [ ] **Paso 3:** rendimiento: en un minuto de reproducción en este Mac, el motor usa menos del 25 % del tiempo de audio.
- [ ] **Paso 4:** `pnpm tauri build` genera la app de macOS; se abre y completa el mismo recorrido a mano.
- [ ] **Paso 5:** el usuario escucha el ejemplo y el loop exportado, y hace la prueba de los 10 minutos.
- [ ] **Paso 6:** `cargo test && pnpm test && pnpm e2e` → todo pasa. Commit `test: recorrido completo`.
