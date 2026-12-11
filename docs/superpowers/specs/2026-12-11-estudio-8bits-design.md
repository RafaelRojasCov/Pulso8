# Pulso8: estudio de música de 8 bits

**Fecha:** 11 de diciembre de 2026
**Estado:** aprobado por el usuario el 11 de diciembre de 2026
**Nombre:** «Pulso8» es provisional

> Las decisiones marcadas con **[propuesta]** son de Claude y se pueden cambiar. Las marcadas con **[usuario]** las pidió o eligió el usuario.

## 1. Qué es y para qué

Una aplicación para componer pistas musicales de 8 bits para juegos retro, con la forma de trabajar de FL Studio: patrones, piano roll, playlist y mezclador. **[usuario]**

- La música se usará en **juegos modernos** (Unity, Godot, web), no en una consola NES real. **[usuario]**
- Funciona en **macOS, Windows, Linux y web**. **[usuario]**
- La interfaz es **moderna, intuitiva y fácil de usar**. **[usuario]**
- Stack: Tauri, Rust, TypeScript, React, Tailwind CSS, Motion y Lucide. **[usuario]**

## 2. Objetivos y límites

### Objetivos

1. **Fácil:** alguien que nunca usó un programa de música crea un loop de 4 compases con melodía, bajo y batería, y lo exporta, en menos de 10 minutos y sin ayuda.
2. **Auténtico:** el sonido se genera como lo hacía el chip de la NES, no con muestras que lo imitan.
3. **Igual en todas partes:** un proyecto suena igual en escritorio, en web y en el archivo exportado.
4. **Listo para el juego:** la exportación entra en un loop sin cortes ni chasquidos.

### Fuera de la versión 1 [propuesta]

- Exportar a NES real (NSF o ROM).
- Plugins VST, grabación de voz o instrumentos y mezcla estilo DJ.
- Teclados MIDI y tocar en vivo con retardo mínimo.
- Importar proyectos de FL Studio o archivos MIDI.
- Cuentas, nube y colaboración.
- Móviles. Se diseña para pantallas de 1280 × 720 o más.

### Lo que sería un fracaso

- Que se parezca a FL Studio en lo difícil: ventanas flotantes, menús profundos y botones sin explicar.
- Que suene a «sintetizador genérico» y no a NES.
- Que copie el aspecto, los iconos, los sonidos o el nombre de FL Studio.

## 3. Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Motor único:** Rust en WebAssembly, igual en escritorio y web | Un solo motor que probar; lo que se oye es lo que se exporta | Depende del audio del navegador integrado de cada sistema |
| **B. Motor nativo:** Rust nativo en escritorio y WebAssembly en web | Menor retardo al tocar en vivo | Dos salidas de audio que sincronizar y probar |
| **C. TypeScript:** audio del navegador | Rápido de empezar | Habría que programar igualmente el sonido NES; Rust casi no se usaría |

**Elegido: A [usuario].** La música se compone con patrones y piano roll, donde el pequeño retardo no se nota. El motor queda separado de la salida de audio, así que se puede añadir la B en un sistema concreto sin rehacerlo.

**Riesgo conocido:** no hay datos fiables sobre este tipo de audio en Tauri para Linux. Se prueba primero (fase 0).

## 4. La interfaz

### Principios

1. **Una sola ventana.** Sin ventanas flotantes. Tres pestañas: Patrón, Canción y Mezcla.
2. **Nunca una pantalla vacía.** La primera vez se abre una canción de ejemplo: se pulsa espacio y suena. «Nueva» ofrece plantillas: Aventura, Acción, Jefe, Menú, Mazmorra y En blanco.
3. **Todo responde con sonido.** Poner una nota, elegir un instrumento o pasar por el teclado del piano hace sonar lo que se va a oír.
4. **Primero lo simple.** Cada instrumento muestra 4 controles; lo demás está en «Avanzado».
5. **Difícil equivocarse.** Deshacer ilimitado en la práctica (200 pasos), autoguardado y notas fuera de la escala atenuadas.
6. **Palabras normales.** Cada control tiene una explicación breve al pasar el cursor. «Pulso al 25 %» se muestra como «Brillante», con el dato técnico al lado.

### Distribución

```
┌──────────────────────────────────────────────────────────────────────┐
│ Pulso8  Bosque ▾   ▶ ■ ⟲   120 BPM   Do mayor ▾   [NES|Libre]  Exportar│
├────────────┬─────────────────────────────────────────────────────────┤
│ SONIDOS    │  Patrón    Canción    Mezcla          ◂ Patrón 1 ▸  +   │
│            │                                                         │
│ Melodías   │  ■ Melodía   ■□□□ ■□□□ ■□■□ □□□□   ∿∿∿                  │
│  Héroe     │  ■ Armonía   □□■□ □□■□ □□■□ □□■□   ∿∿∿                  │
│  Campana   │  ■ Bajo      ■□□□ □□■□ ■□□□ □□■□   ⋀⋁⋀                  │
│ Bajos      │  ■ Ruido ▾                         ▚▞▚                  │
│ Batería    │     Caja     □□□□ ■□□□ □□□□ ■□□□                        │
│ Efectos    │     Hi-hat   ■□■□ □□■□ ■□■□ □□■□                        │
│            │  ■ Samples ▾                       ▂▅▂                  │
│            │     Bombo    ■□□□ □□□□ ■□□□ □□□□                        │
│            ├─────────────────────────────────────────────────────────┤
│            │  Melodía:  Piano | Sonido                        ▾      │
│            │  Sol▕▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁              │
│            │  Fa ▕        ████                                       │
│            │  Mi ▕  ██████                                           │
│            │  Re ▕              ████████                             │
└────────────┴─────────────────────────────────────────────────────────┘
```

- **Barra superior:** nombre de la canción, reproducir, detener, repetir, tempo, escala, modo y exportar. Siempre visible.
- **Sonidos (izquierda):** presets por categoría. Un clic lo escucha; arrastrarlo a una pista o doble clic lo aplica a la pista seleccionada.
- **Patrón:** una fila por pista y una cuadrícula de pasos. Un clic activa el paso. Las pistas de batería se despliegan con una fila por golpe.
- **Panel inferior:** de la pista seleccionada, el piano roll o el editor de sonido. Se puede ocultar.
- **Canción:** los patrones como bloques en una línea de tiempo, con las marcas de inicio y fin del loop.
- **Mezcla:** un canal por pista.

### Aspecto [propuesta]

- Tema oscuro, moderno y con aire. El píxel aparece solo en el logo y en detalles; el texto usa una tipografía legible.
- Un color por tipo de sonido, el mismo en todas las vistas.
- Cada pista muestra la onda real que está sonando.
- Animaciones de 120 a 200 ms con Motion, siempre para explicar un cambio. Se respeta «reducir movimiento».
- Contraste WCAG AA, foco visible y uso con teclado.
- Textos en español e inglés. Arranca en español.

### Atajos

| Acción | Tecla |
|---|---|
| Reproducir o detener | Espacio |
| Tocar notas con el teclado | Filas Z–M y Q–P, como en FL Studio |
| Poner nota / borrar nota | Clic izquierdo / clic derecho o Supr |
| Deshacer / rehacer | Cmd o Ctrl + Z / con Mayús |
| Guardar | Cmd o Ctrl + S |
| Cambiar de pestaña | 1, 2, 3 |

## 5. Cómo funciona la música

### Dos modos

| | NES (por defecto) | Libre |
|---|---|---|
| Pistas | 5 fijas: pulso 1, pulso 2, triángulo, ruido, samples | Hasta 16, de cualquiera de esos tipos |
| Notas a la vez por pista | 1 | Hasta 8 |
| Volumen por pista | Sí, de 0 a 100 %, en el mezclador del chip: vale también para el triángulo y los samples | Sí |
| Paneo y efectos | No (la NES es mono) | Sí |
| Mezcla | La del chip | Suma normal, con limitador |

Cambiar de modo **nunca borra nada**. Al volver a NES, lo que no cabe queda en silencio y marcado: las pistas sobrantes, los efectos y las notas simultáneas. Suena la última que empezó; si empiezan a la vez, la más aguda o, en batería, el golpe que esté más arriba en el kit.

El modo NES limita canales, notas y efectos. No ajusta las notas a los 60 cuadros por segundo de la consola; haría falta si algún día se exporta a NES real.

### Piezas

- **Canción:** tempo (60–240), compás de 3/4 o 4/4, escala, modo, pistas, patrones, bloques y marcas de loop.
- **Pista:** tipo de sonido, instrumento o kit, volumen, paneo, silenciar, solo y efectos.
- **Patrón:** de 1 a 16 compases, con notas de todas las pistas. Un compás de 4/4 tiene 16 pasos.
- **Nota:** pista, inicio, duración, altura y fuerza. Resolución: 24 divisiones por paso.
- **Bloque:** un patrón colocado en la línea de tiempo. Hay hasta 8 filas y los bloques pueden coincidir.

**Instrumentos y batería [propuesta].**

- Las pistas de pulso y triángulo tienen **un instrumento**. Un patrón puede usar otro en esa pista, por ejemplo para que el estribillo suene distinto al verso.
- Las pistas de ruido y samples tienen **un kit** de hasta 8 golpes (bombo, caja, hi-hat…). Cada golpe es una fila de la cuadrícula y una altura del piano roll, y tiene su propio sonido.
- Al aplicar un preset a una pista, cambia toda la pista, salvo que se elija «Solo en este patrón». En una pista de batería, cambia el golpe seleccionado.

La cuadrícula de pasos y el piano roll **editan las mismas notas**. Un paso es una nota de un paso de duración en la altura base de la pista o, en batería, del golpe de esa fila. Si la pista tiene notas más largas o de otras alturas, su fila muestra una miniatura del piano roll; un clic lo abre.

Se reproduce el patrón en las pestañas Patrón y Mezcla, y la canción en la pestaña Canción. Un selector junto a «Reproducir» permite cambiarlo.

### Sonido

El motor imita el chip 2A03 en su versión NTSC (reloj de 1 789 773 Hz).

| Tipo | Comportamiento | Límite útil |
|---|---|---|
| Pulso | Duty de 12,5, 25, 50 y 75 %; 16 volúmenes; periodo de 11 bits | Desde La1 (55 Hz) |
| Triángulo | 32 pasos de 4 bits; sin volumen | Desde La0 (27,5 Hz) |
| Ruido | LFSR de 15 bits, 16 tonos, modo normal y metálico | 16 alturas |
| Samples | DPCM de 1 bit, 16 velocidades, hasta 4081 bytes (cerca de 1 s) | Batería y golpes |

- Todas las alturas usan los periodos reales del chip, en los dos modos. La ligera desafinación aguda es parte del sonido.
- La síntesis evita el aliasing.
- Salida «Limpia» por defecto, con graves completos. Opción «Televisor» con los filtros de la consola (pasoaltos de 90 y 440 Hz, pasobajos de 14 kHz).

**Instrumentos.** Cada uno tiene cuatro secuencias que avanzan 60 veces por segundo, con loop y salida: volumen, arpegio, tono y timbre. Es lo que da el carácter de 8 bits. En la vista simple se ven como **Ataque**, **Caída**, **Vibrato** y **Timbre**; en «Avanzado» se dibujan como barras.

**Presets:** al menos 24, originales. Melodías, bajos, arpegios, batería y efectos.

**Samples:** batería propia incluida, y se puede importar un WAV que la app convierte a DPCM.

**Efectos del modo Libre:** cada pista tiene cuatro perillas fijas (Eco, Reverb, Crujido y Filtro). Sin cadenas de efectos.

## 6. Guardar y exportar

**Proyecto:** un archivo `.pulso8` (JSON con número de versión, samples incluidos). Es el mismo en escritorio y web.

- **Escritorio:** diálogos del sistema.
- **Web:** guardar y abrir archivos donde el navegador lo permita; si no, descargar y subir.
- **Autoguardado** local cada pocos segundos, con recuperación al abrir.

**Exportar:** un diálogo con tres opciones claras.

| Opción | Resultado |
|---|---|
| Loop | Un archivo que se repite sin cortes |
| Intro + loop | Dos archivos: la intro y el loop |
| Canción completa | De principio a fin, con la cola del eco |

- Formatos: WAV de 16 bits y OGG Vorbis, a 44,1 o 48 kHz.
- El loop se calcula repitiendo la sección y grabando la segunda vuelta, para incluir ecos y colas.
- Los puntos de loop se escriben en el archivo: bloque `smpl` en WAV y `LOOPSTART`/`LOOPLENGTH` en OGG.
- Opción «Pistas por separado» en WAV, para música adaptativa.

## 7. Arquitectura

```
React (pantalla)  ──canción──▶  AudioWorklet + motor Rust/WASM  ──▶ altavoces
       ▲                                  │
       └──── posición y ondas ────────────┘

React  ──canción──▶  Web Worker + el mismo motor  ──▶  WAV / OGG
```

| Pieza | Qué hace |
|---|---|
| `crates/engine` | Motor en Rust puro: síntesis, instrumentos, secuenciador, mezcla y efectos. No sabe nada de navegadores ni de Tauri |
| `crates/engine-wasm` | Envoltorio mínimo para WebAssembly |
| `src/` | Interfaz React, estado de la canción, deshacer, archivos y exportación |
| `src-tauri/` | Escritorio con Tauri 2: ventana, diálogos, menús y asociación de `.pulso8` |

- La interfaz es dueña de la canción. Envía al motor una versión completa cuando cambia, y el motor la aplica sin detener la reproducción.
- El motor no reserva memoria mientras suena.
- Sin `SharedArrayBuffer`, para poder alojar la web en cualquier hosting estático.
- La web funciona sin conexión después de la primera visita.

### Errores

| Caso | Qué ocurre |
|---|---|
| El navegador bloquea el audio | Se activa con la primera pulsación de «Reproducir» |
| Se cambia o desconecta la salida de audio | Se reconecta; si no puede, avisa y ofrece reintentar |
| Archivo dañado o de una versión más nueva | Mensaje claro; nunca se sobrescribe |
| Fallo al guardar o exportar | Mensaje con el motivo; el autoguardado sigue intacto |
| Navegador sin soporte | Pantalla que indica qué navegador usar |

## 8. Fases

| Fase | Resultado | Se da por buena cuando |
|---|---|---|
| **0. Prueba de audio** | App mínima desechable que toca un arpegio y ruido | Se oye sin cortes 5 minutos en macOS y en web. Donde falle, se usa el enfoque B |
| **1. Primer loop** | Motor, patrón, piano roll, presets, guardar y exportar WAV | Se compone y exporta un loop en macOS y web |
| **2. Canción completa** | Canción, mezcla, editor de sonido, modo Libre, samples y OGG | Se termina una pista con intro y loop |
| **3. Distribución** | Instaladores, web, plantillas, idioma inglés y pulido | Se instala en los tres sistemas y se abre en web |

**Windows y Linux [propuesta].** La prueba de escucha necesita un equipo real con cada sistema; para Linux, la referencia es Ubuntu 24.04. Se hace en cuanto haya uno, sin frenar las fases 1 y 2. Hasta entonces, esos sistemas figuran como «sin probar» y no se dan por terminados.

Sus instaladores se generan con GitHub Actions, así que hace falta un repositorio antes de probarlos. Crear el repositorio y publicar la web se pedirá antes de hacerlo. La versión 1 va sin firmar: macOS y Windows mostrarán un aviso al instalar.

## 9. Pruebas

- **Motor:** altura de cada nota, largo de la secuencia de ruido (32 767 y 93), timbres, mezcla, ausencia de reservas de memoria y comparación con audio de referencia.
- **Igualdad:** el audio de la web y el exportado coinciden, con una diferencia menor de −90 dB.
- **Loop:** sin salto audible en la unión, medido y probado en Unity y Godot.
- **Rendimiento:** con 16 pistas, el motor usa menos del 25 % del tiempo disponible para el audio en este Mac.
- **Interfaz:** pruebas automáticas en navegador del recorrido crear, editar, guardar, abrir y exportar.
- **Facilidad:** una persona sin experiencia hace la prueba de los 10 minutos.

## 10. Decisiones del constructor

Librerías de estado, pruebas y codificación OGG; formato interno de los mensajes; tipografía y tonos exactos; curvas de los efectos; nombres y ajustes de los presets.
