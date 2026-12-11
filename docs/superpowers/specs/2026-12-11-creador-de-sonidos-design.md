# Pulso8: creador de sonidos y de paquetes

**Fecha:** 11 de diciembre de 2026
**Estado:** borrador, pendiente de aprobación del usuario

> Las decisiones marcadas con **[propuesta]** son de Claude y se pueden cambiar. Las marcadas con **[usuario]** las pidió o eligió el usuario.

## 1. Qué es y para qué

Crear sonidos propios dentro de Pulso8, sin escribir JSON a mano. **[usuario]**

- Un sonido nuevo se puede crear para cada tipo: melodía, armonía, bajo, ruido y sample. **[usuario]**
- Lo que se crea se guarda en la biblioteca, en el apartado **Mis sonidos**, para usarlo en las pistas igual que los de Pulso8. **[usuario]**
- Los sonidos de **Mis sonidos** también se pueden exportar como paquete `.pulso8pack` para compartirlos. **[usuario]**
- Hay un **generador** que propone sonidos para empezar, sin saber cómo funciona el chip. **[usuario]**

Hoy, para tener un sonido propio, hay que escribir el JSON del paquete, conocer las secuencias del chip y, para un sample, conseguir un `.dmc` con otro programa (FamiTracker) y pasarlo a base64. Este cambio pone todo eso en la app.

## 2. Lo que hay hoy (tech discovery)

Lo que existe y se reutiliza casi tal cual:

| Pieza | Dónde | Qué aporta |
|---|---|---|
| Modelo de sonido | `src/song/types.ts` (`Instrument`, `Macro`) | Un sonido es `kind` + cuatro secuencias (volumen, arpegio, desvío fino, timbre) + `sampleId`. El creador edita exactamente esto. |
| Sonido de biblioteca | `src/song/presets.ts` (`Preset`) | `category`, `group`, `pitch` de escucha y `samples` que viajan a la canción. |
| Paquetes | `src/song/pack.ts` | Validación completa con mensajes en castellano, límites del chip (`PACK_LIMITS`, `RANGES`), `serializePack`, `packPresets`. |
| Almacén de paquetes | `src/song/packLibrary.ts` | Guarda en IndexedDB, vuelve a validar al leer, publica los presets en la biblioteca. |
| Escucha | `playback.preview(trackId, pitch, { instrument, samples })` | Ya toca un instrumento cualquiera (sin estar en la canción) en una pista de su tipo. Sirve para escuchar cada cambio en vivo. |
| Codificador DPCM | `src/song/samples.ts` (`encode`) | Pasa una señal a DPCM del chip; hoy solo para los samples sintetizados de Pulso8 (bombo, caja, tom…). |
| Canciones autónomas | `applyPreset`, `Song.samples` | Al poner un sonido en una pista, la canción se queda con una copia. Los sonidos propios funcionan en canciones sin más trabajo. |
| Archivos | `FilePort.save(text, name)` | Guarda texto con diálogo, en web y escritorio. Falta abrir un archivo binario (para importar audio). |

Conclusión: **no hace falta tocar el motor (Rust) ni el formato de canción ni el de paquete.** Todo el trabajo es TypeScript y React: un almacén nuevo, funciones puras de generación, la importación de audio y la interfaz.

### Los cinco tipos sobre el chip

El chip de la NES tiene un canal por tipo, y cada canal toca una nota a la vez. **[propuesta]**

| Tipo (como lo dice el usuario) | Canal (`kind`) | Categoría de la biblioteca | Nota |
|---|---|---|---|
| Melodía | `pulse` | `melodias` | |
| Armonía | `pulse` | `arpegios` | Un canal no toca acordes: la armonía se hace con un arpegio rápido (0, 4, 7…), como en la música de NES. El creador lo ofrece como «acorde» (mayor, menor, séptima…). |
| Bajo | `triangle` | `bajos` | El triángulo no tiene volumen: solo encendido o apagado. |
| Ruido | `noise` | `bateria` o `efectos` | Golpes (hi-hat, caja) o efectos (explosión, viento). |
| Sample | `dpcm` | `bateria` | Audio de verdad, a 1 bit, hasta ~1 s. |

## 3. Objetivos, no objetivos y lo que sería un fracaso

### Objetivos

1. Alguien que nunca usó un tracker crea un sonido que le gusta, de cualquiera de los cinco tipos, en menos de 2 minutos.
2. Cada cambio se escucha al momento.
3. Lo creado aparece en la biblioteca y se usa como cualquier otro sonido (escuchar, **Usar**, arrastrar a una pista).
4. Un paquete exportado se instala en otro equipo sin errores.

### No objetivos (versión 1) [propuesta]

- Grabar con el micrófono. (Permisos distintos en web y escritorio; se puede importar un audio grabado con otro programa.)
- Editar los sonidos que trae Pulso8 o los de un paquete instalado en su sitio. Se hace con **Editar una copia**, que los pasa a **Mis sonidos**.
- Editar el sample bit a bit o con forma de onda dibujada.
- Más de un canal por sonido (capas).
- Compartir paquetes en línea.

### Lo que sería un fracaso

- Que crear un sonido exija entender «macros», «loop» o «release» antes de oír algo.
- Que un sonido guardado deje de sonar igual en una canción (debe ser imposible: la canción ya guarda copias).
- Que un paquete exportado no lo acepte el propio instalador.
- Que se pierdan los sonidos propios al cerrar la app.

## 4. Enfoques considerados

**A. Editor de secuencias tipo tracker** (como FamiTracker): una gráfica de barras por secuencia. Potente y fiel al chip, pero exige saber qué es cada secuencia. Falla el objetivo 1.

**B. Generador con plantillas y perillas** (como sfxr y jsfxr): eliges el tipo, una plantilla («Láser», «Bajo suave», «Hi-hat»…) o **Al azar**, y ajustas perillas con nombres llanos (Ataque, Caída, Sostener, Vibrato, Barrido, Timbre). Las perillas generan las secuencias. Fácil, pero sin control fino.

**C. B con un modo «Avanzado» que muestra las secuencias de A.** **[propuesta, recomendada]** Se empieza siempre por B. **Avanzado** abre las gráficas de barras con las secuencias que generaron las perillas, para retocarlas paso a paso. Si se edita a mano, las perillas quedan como «personalizado» hasta que se vuelvan a mover. Cubre a quien empieza y a quien ya sabe, y la parte de A es la misma que haría falta de todos modos para que las perillas sean comprensibles al verlas.

Para el **sample**, tres fuentes posibles:

1. **Importar audio** (WAV, MP3, OGG… lo que decodifique el navegador): se recorta, se normaliza, se pasa a mono, se remuestrea a la velocidad del chip y se codifica en DPCM. **[propuesta: sí]**
2. **Sintetizar un golpe** con perillas (tono, caída, ruido), generalizando los generadores que ya usa `samples.ts` (bombo, caja, tom). **[propuesta: sí]**
3. Grabar con el micrófono. **[propuesta: no en v1]**

Para **dónde viven los sonidos propios**:

- **Un paquete local reservado** (`id` `mis-sonidos`) guardado con el mismo mecanismo que los paquetes instalados. **[propuesta, recomendada]** Reutiliza validación, almacén, publicación en la biblioteca y copia de samples. Exportar es serializar una selección como un paquete con otro `id`.
- Un almacén distinto con su propio formato. Más trabajo y dos formatos que mantener; descartado.

## 5. Diseño

### 5.1 Mis sonidos (datos)

- `src/song/userSounds.ts`: un almacén como `packLibrary`, que guarda un `SoundPack` con `id: 'mis-sonidos'` (id reservado, como `pulso8`) en IndexedDB, clave `pulso8:mis-sonidos`.
- Operaciones: `load`, `add(sound, samples?)`, `update(id, sound, samples?)`, `remove(id)`, `duplicate(id)`, `get(id)`. Cada operación valida el resultado con las mismas reglas de `pack.ts` (se extrae la validación de un sonido a una función exportada) y no guarda nada inválido.
- Los samples que ya no usa ningún sonido se borran al guardar.
- Publica sus presets en la biblioteca con la marca `pack: { id: 'mis-sonidos', name: 'Mis sonidos' }`. La biblioteca los muestra en su categoría, con una marca propia (estrella o lápiz) en vez de la del paquete.
- El límite de 64 sonidos y 16 samples por paquete también vale para **Mis sonidos** en v1. **[propuesta]** Al llegar al límite, el aviso lo dice y sugiere exportar y borrar.
- `exportPack(ids, meta)`: devuelve el texto `.pulso8pack` de los sonidos elegidos, con sus samples y los datos que ponga el usuario (`id`, nombre, versión, autor, descripción). Pasa por `parsePack` antes de devolverlo.

### 5.2 Generación (funciones puras)

- `src/sound/shape.ts`: perillas → secuencias, por canal. Parámetros comunes: ataque, caída, sostener (nivel), soltar, vibrato (retardo, profundidad, velocidad), barrido de tono (desde, cuadros), timbre (ciclo en pulso; largo o corto en ruido), acorde (en armonía). Respeta `PACK_LIMITS.steps` (32 pasos) y los `RANGES` de cada canal.
- `src/sound/templates.ts`: unas 6 plantillas por tipo, con nombres llanos. Cada una es un juego de valores de perillas.
- `src/sound/randomize.ts`: **Al azar** por tipo, con semilla (para poder deshacer y para las pruebas). Elige valores dentro de rangos que suenan bien, no por todo el espacio.
- `src/sound/describe.ts` (opcional): del juego de secuencias a perillas, si encaja; si no, «personalizado».

### 5.3 Samples

- `src/sound/dpcm.ts`: el codificador de `samples.ts` pasa aquí, generalizado: `encodeDpcm(pcm: Float32Array, rate: number, { gain, trimSilence, maxBytes })`. `samples.ts` lo usa sin cambiar ni un byte de los samples de Pulso8 (prueba de igualdad con los actuales).
- `src/sound/importAudio.ts`: `ArrayBuffer` → `AudioContext.decodeAudioData` (u `OfflineAudioContext`) → mono → recorte de silencio → normalización → remuestreo a la velocidad 15 del chip (`RATE_HZ` de `samples.ts`, 1 789 773 / 54 ≈ 33 144 Hz; la misma constante) → `encodeDpcm`, cortando a 4081 bytes (~1 s) con un fundido al final. Devuelve los bytes y cuánto se recortó, para avisarlo.
- `src/sound/drumSynth.ts`: los generadores de `samples.ts` (bombo, caja, tom, palmas…) con parámetros, para la opción **Sintetizar**.
- `FilePort.openBinary(extensions)`: nuevo, en web (input de archivo) y escritorio (diálogo de Tauri + `readFile`).

### 5.4 Interfaz

Un diálogo grande, **Creador de sonidos**, que se abre:

- con **Nuevo sonido** (botón junto al título **Sonidos** de la biblioteca),
- con **Editar** en un sonido de **Mis sonidos**,
- con **Editar una copia** en cualquier otro sonido (menú contextual de la biblioteca),
- con **Editar el sonido** en el menú de una pista (edita una copia del instrumento de la pista).

```
┌ Creador de sonidos ───────────────────────────────────────────────┐
│ Tipo: [Melodía] [Armonía] [Bajo] [Ruido] [Sample]                 │
│ Nombre: [Silbido      ]   Apartado: [Percusión ▾]                 │
│                                                                   │
│ Plantillas: (Suave) (Brillante) (Flauta) (Campana) …  [🎲 Al azar] │
│                                                                   │
│  ◯ Ataque  ◯ Caída  ◯ Sostener  ◯ Soltar  ◯ Vibrato  ◯ Timbre     │
│                                                                   │
│ ▸ Avanzado (secuencias)                                           │
│   Volumen  ▁▃▅▇▇▆▅▅▃▁   [loop ⟲ 3] [salida ↘ 4]                    │
│   Arpegio  ▄▄▄▄                                                   │
│   …                                                               │
│                                                                   │
│ ▒▒ teclado de prueba ▒▒  (o «Escuchar» con la altura de escucha)  │
│                                                                   │
│        [Cancelar]   [Aplicar a la pista]   [Guardar en Mis sonidos] │
└───────────────────────────────────────────────────────────────────┘
```

- **Sample** cambia el centro del diálogo: **Importar audio…** o **Sintetizar** (perillas de golpe), con la forma de onda resultante, la duración y la velocidad de escucha (0–15).
- Cada cambio de perilla, plantilla o barra suena una vez (si la canción no está sonando), con `playback.preview` en una pista del tipo. Si la canción no tiene pista de ese tipo, la escucha usa una pista temporal del motor (a resolver en el plan; ver 7).
- **Guardar en Mis sonidos** valida con las reglas de `pack.ts` y muestra el error donde está («el nombre ya existe»).
- **Aplicar a la pista** pone el sonido en la pista desde la que se abrió, con deshacer, sin guardarlo en la biblioteca.
- **Exportar paquete…** (en el diálogo **Paquetes de sonidos**, nueva sección **Mis sonidos**): elegir sonidos con casillas, poner nombre, `id` (sugerido a partir del nombre), versión, autor y descripción, y guardar el `.pulso8pack` con `FilePort.save`.
- Accesible con teclado y lector de pantalla, como el resto (las perillas ya existen en `src/ui/components/Knob.tsx`). Probado con axe en e2e.

## 6. Esfuerzo y reparto

Tamaño: **proyecto**. Unas 3 500–5 000 líneas con pruebas. Dos oleadas; dentro de cada una, las tareas no comparten archivos y van en paralelo. Cada tarea: un subagente, su propio worktree, un PR a `main`. Claude orquesta: revisa cada PR, pide cambios, resuelve conflictos y une. **[usuario]**

| # | Tarea | Archivos | Modelo | Por qué ese modelo | Tamaño |
|---|---|---|---|---|---|
| **Oleada 1** (sin interfaz, contra interfaces fijadas en el plan) |||||
| 1 | Mis sonidos: almacén, validación extraída de `pack.ts`, exportar paquete | `song/userSounds.ts`, `song/pack.ts` | Sonnet | Patrón ya hecho en `packLibrary`; mucho test, poco riesgo | M |
| 2 | Generación: perillas → secuencias, plantillas, al azar | `sound/shape.ts`, `templates.ts`, `randomize.ts` | Opus | Diseño de sonido: que las plantillas y el azar suenen bien pide criterio | M |
| 3 | Samples: codificador generalizado, importar audio, sintetizar golpes, `openBinary` | `sound/dpcm.ts`, `importAudio.ts`, `drumSynth.ts`, `song/samples.ts`, `platform/*` | Opus | Señal y remuestreo; no puede cambiar ni un byte de los samples actuales | M |
| **Oleada 2** (tras unir la 1) |||||
| 4 | Diálogo Creador de sonidos: tipos, plantillas, perillas, avanzado, escucha, guardar y aplicar | `ui/creator/*`, `SoundLibrary.tsx`, `TrackRow.tsx`, `i18n/es.ts` | Opus | La pieza de diseño e interacción más grande | L |
| 5 | Exportar paquete en **Paquetes de sonidos**, marca de **Mis sonidos** en la biblioteca | `PacksDialog.tsx`, `ui/packActions.ts` | Sonnet | Formulario y lista con piezas existentes | S |
| 6 | e2e (crear, guardar, usar en pista, exportar e instalar el exportado) y documentación | `e2e/creador.spec.ts`, `docs/paquetes-de-sonidos.md`, `README.md` | Sonnet (e2e) + Haiku (docs) | Pruebas guiadas por la interfaz ya hecha; la doc es redacción | S |

`i18n/es.ts` lo tocan 4 y 5: la 5 añade sus textos en una sección propia (`es.creatorExport`) para no chocar; si chocan, Claude resuelve el conflicto al unir.

Reglas para todos los subagentes:

- Pruebas en silencio: nada suena por los altavoces del Mac.
- `pnpm test` y `pnpm build` en verde antes del PR; e2e de lo que toquen.
- Commits con la dirección noreply de GitHub del usuario.
- Un informe al terminar: qué hicieron, qué decidieron, qué queda.

## 7. Decisiones tras la revisión [propuesta]

Un revisor leyó el documento como quien lo va a construir. Estas son las respuestas a sus preguntas; todas son decisiones de Claude.

1. **Mis sonidos puede estar vacío.** No se guarda como un `.pulso8pack` ni pasa por `parsePack` entero: se guarda como `{ version: 1, sounds: PackSound[], samples }`. Al leerlo, cada sonido se valida por separado con la función extraída de `pack.ts` (`validateSound`). Un sonido que no se puede leer se conserva tal cual, como hace `packLibrary` con los paquetes, y no se pierde. Nombre fijo «Mis sonidos»; no tiene autor, versión ni descripción. Las reglas del paquete completo (al menos 1 sonido, autor, versión) solo se aplican al **exportar**, y el exportado pasa por `parsePack`.
2. **`mis-sonidos` es un id reservado**, como `pulso8`: se añade a `RESERVED_IDS` y nadie puede instalar un paquete con ese id. En **Paquetes de sonidos**, Mis sonidos va arriba, en su propia sección, con cuántos sonidos tiene y **Exportar paquete…**. No se desinstala. Un sonido suelto se borra desde la biblioteca (menú contextual, **Borrar**, con confirmación) o desde el creador.
3. **Ids y nombres.**
   - **Editar** conserva el `instrument.id`.
   - **Editar una copia** crea un id nuevo a partir del nombre (`slug`, con `-2`, `-3`… si ya existe) y el nombre «X (copia)», «X (copia 2)»…, recortado a 40 caracteres.
   - Si el nombre choca con uno de Pulso8 o de Mis sonidos, **Guardar** lo dice en el propio campo de nombre y no guarda.
   - Las canciones no cambian al editar, porque guardan copias.
4. **A qué se aplica.**
   - **Aplicar a la pista** usa el mismo destino que **Usar** en la biblioteca (`applyPreset`): la fila del kit en batería, o la pista o el patrón según lo que ya haga la biblioteca.
   - **Editar el sonido** (menú de la pista) abre lo que suena en el patrón actual: el sonido propio del patrón si lo tiene, si no el de la pista; en batería, la fila del kit seleccionada (o la primera).
   - Al aplicar se vuelve a escribir en ese mismo sitio, con su nombre y, en batería, con su `pitch`. Todo se puede deshacer.
5. **Tipo, categoría y apartado.** El tipo se deduce del canal; entre los dos de pulso, `arpegios` es Armonía y lo demás es Melodía. Categorías por tipo:

   | Tipo | Categorías |
   |---|---|
   | Melodía | `melodias` o `efectos` |
   | Armonía | `arpegios` |
   | Bajo | `bajos` |
   | Ruido | `bateria` o `efectos` |
   | Sample | `bateria` o `efectos` |

   El **Apartado** solo aparece con `bateria`: bombos, cajas, toms, platillos, percusión u **Otro…** con texto libre.
6. **Escuchar sin pista de ese tipo.** `playback.preview` toca el sonido en el canal de una pista existente. El creador usa la primera pista del canal del sonido. Si la canción no tiene ninguna, la tarea 4 añade una pista temporal, solo en lo que se compila para escuchar, sin tocar la canción. Puede tocar `compile.ts` y `playback.ts` para ello, con pruebas.
7. **Samples.** Se codifican siempre a la velocidad 15, con la constante `RATE_HZ` de `samples.ts`. La velocidad de escucha (0–15, el `pitch` del sonido) se elige después y solo cambia cómo suena.
8. **Marca en la biblioteca.** `Preset` gana `own?: true` para los de Mis sonidos. `SoundLibrary.tsx` les pone su propia marca y el texto «De Mis sonidos» en vez de «Del paquete X».

## 8. Lo que queda para quien lo construya

- Los valores exactos de las plantillas y de los rangos del azar.
- El dibujo exacto de las gráficas de barras y su manejo con teclado.
- Si `describe.ts` (secuencias → perillas) vale la pena o basta con «personalizado».
