# Pulso8

Estudio de música de 8 bits para quien hace juegos retro. Se compone con patrones y piano roll, y el sonido sale de un motor que imita el chip de la NES (2A03), no de muestras que lo imitan. El resultado se exporta como WAV con el punto de loop marcado, listo para Unity, Godot o la web.

Funciona como aplicación web y como aplicación de escritorio (Tauri 2). La interfaz está en español.

## Qué funciona hoy

Es la primera fase, «primer loop»:

- Motor de audio propio en Rust, compilado a WebAssembly para el navegador y el escritorio: dos pulsos, triángulo, ruido y DPCM, con instrumentos de secuencias a 60 Hz.
- Cinco pistas fijas (melodía, armonía, bajo, ruido y samples) con una nota a la vez por pista.
- Volumen de cada pista, de 0 a 100 %, con un mando junto a su nombre: se arrastra, se gira con la rueda o se mueve con el teclado, y vale igual al reproducir, al escuchar un sonido y al exportar.
- Patrones de 1 a 16 compases, en 3/4 o 4/4, de 60 a 240 de tempo, con escala elegida (el piano atenúa las notas que no son de la escala).
- Cuadrícula de pasos y piano roll, con velocidad de cada nota, zoom y edición con ratón o teclado.
- Biblioteca de sonidos originales (melodías, bajos, arpegios, batería y efectos) que se sueltan sobre una pista.
- Paquetes de sonidos (`.pulso8pack`): se instalan desde la biblioteca o arrastrándolos sobre ella, y añaden sonidos a la biblioteca. Son solo datos, se comprueban enteros al instalarlos y siguen instalados al volver a abrir. Las canciones guardan una copia de lo que usan, así que suenan igual sin el paquete. Cómo hacer uno: [`docs/paquetes-de-sonidos.md`](docs/paquetes-de-sonidos.md); hay un ejemplo en [`examples/`](examples/). El **Creador de sonidos** (**Nuevo sonido**) crea sonidos propios de cualquier tipo sin escribir JSON, los guarda en **Mis sonidos** y los exporta como paquete.
- Salida «Limpio» o «Televisor» (con menos graves, como sonaba en una tele).
- Deshacer y rehacer, hasta 200 pasos.
- Guardar y abrir canciones (`.pulso8`) y autoguardado: al volver a abrir la aplicación, la canción sigue donde estaba.
- Exportar el patrón como WAV de 16 bits a 44,1 o 48 kHz, con el loop marcado (trozo `smpl`) y unido sin cortes.
- Aplicación de escritorio para macOS, con su menú y la pregunta de guardar al cerrar: con el botón de cerrar, con Cmd+Q y también al salir desde el Dock, al cerrar la sesión o al apagar. En estos dos últimos casos macOS cancela el cierre de sesión o el apagado mientras Pulso8 pregunta, y luego hay que repetirlo.
- El autoguardado escribe medio segundo después de cada cambio, así que si la aplicación se cierra de golpe se pierde como mucho ese medio segundo. En el escritorio, guardar una canción o un WAV escribe primero una copia al lado y la cambia por el archivo de una vez: un fallo o un corte a mitad deja el archivo anterior intacto.

## Qué no funciona todavía

- Windows y Linux: **sin probar**. No se ha abierto ni escuchado en ninguno de los dos.
- Canción completa: ordenar varios patrones en una línea de tiempo, mezclador, editor de sonidos propios, modo libre, samples propios y exportar a OGG (fases siguientes).
- Instaladores, publicación de la web e idioma inglés.
- Falta la prueba de escucha del ejemplo y del loop exportado en un motor de juego, y la prueba de los 10 minutos con una persona sin experiencia. Las pruebas automáticas comprueban la señal de audio que produce la aplicación (no una salida de audio real), que el WAV es válido y que no está mudo, pero no sustituyen a un oído.
- El navegador necesita Web Audio con AudioWorklet. En Safari (la web), el tabulador solo para en los botones si el sistema tiene activado el acceso total al teclado; con Opción + Tab se llega a todos. En la aplicación de macOS el tabulador llega a los botones aunque ese ajuste esté desactivado (comprobado a mano).

## Cómo se usa

Se necesita Node 22, pnpm 9 y Rust estable con el objetivo `wasm32-unknown-unknown` (`rustup target add wasm32-unknown-unknown`).

```sh
pnpm install
pnpm dev          # compila el motor y abre el servidor de desarrollo en http://localhost:1420
```

Para usarlo en escritorio, en desarrollo: `pnpm tauri dev`.

La aplicación arranca con «Bosque», una canción de ejemplo. Pulsa Espacio para oírla; otra vez Espacio la pausa y vuelve a seguir desde donde estaba, y Mayús + Espacio la para y vuelve al principio. El cabezal se mueve a mano: arrastra su asa, o haz clic en la regla de compases (arriba de la cuadrícula y del piano roll). Se ajusta a los pasos, con Alt al tick; parado queda en pausa en ese punto, y sonando salta al soltar. Con el asa enfocada, las flechas mueven un paso, Mayús + flechas un compás, y Inicio y Fin van a los extremos.

## Cómo se construye

```sh
pnpm build                          # la web, en dist/
pnpm tauri build --bundles app      # la aplicación de macOS (release), en target/release/bundle/macos/
```

`pnpm build` compila antes el motor a WebAssembly (`scripts/build-wasm.sh`) y comprueba los tipos.

## Cómo se prueba

```sh
cargo test --workspace                                      # el motor
cargo clippy --workspace --all-targets -- -D warnings
pnpm test                                                   # unidades y componentes (Vitest)
pnpm e2e                                                    # construye y prueba en Chromium y WebKit (Playwright)
```

Las pruebas de extremo a extremo cubren el recorrido completo (abrir, oír el ejemplo, hacer un loop, deshacer, guardar, reabrir y exportar, con comprobación de la salida de audio y del WAV), el teclado, axe (contraste AA incluido), el foco visible, el movimiento reducido y el rendimiento del motor (menos del 25 % del tiempo de audio). Usan los navegadores que instala Playwright; con `pnpm exec playwright install chromium webkit` se descargan si faltan. Los resultados van a `e2e-results/`.

Para medir sin afirmar nada (fotogramas al arrastrar notas con el patrón sonando): `pnpm e2e:medir`.

## Atajos

En macOS se usa Cmd; en los demás sistemas, Ctrl.

| Acción | Tecla |
|---|---|
| Reproducir o detener | Espacio |
| Tocar notas con el teclado | Filas Z–M y Q–P, como en un teclado de piano |
| Deshacer / rehacer | Cmd o Ctrl + Z / con Mayús |
| Guardar / guardar como | Cmd o Ctrl + S / con Mayús |
| Abrir | Cmd o Ctrl + O |
| Poner o quitar un paso | Clic, o Intro con el foco en el paso; arrastrar pinta |
| En el piano roll: poner / mover / borrar nota | Clic / arrastrar / clic derecho o Supr |
| En el piano roll: recorrer notas | Flechas o tabulador; con notas elegidas, las flechas las mueven |
| En el piano roll: dejar de elegir | Escape |

## Mapa del código

| Ruta | Qué hay |
|---|---|
| `crates/engine/` | El motor: canales del chip, mezcla y filtros, instrumentos, secuenciador. No depende del navegador ni de Tauri. |
| `crates/engine-wasm/` | Las funciones del motor que se exportan a WebAssembly. |
| `public/pulso8-worklet.js` | El AudioWorklet que ejecuta el motor en el navegador. |
| `src/audio/` | Reproductor, carga del motor, render del loop, codificación del WAV y worker de exportación. |
| `src/song/` | La canción: tipos, almacén con deshacer, compilación hacia el motor, presets, escalas, archivo y autoguardado. También los paquetes de sonidos: formato y validación (`pack.ts`) e instalados (`packLibrary.ts`). |
| `src/platform/` | Archivos y cierre de ventana: `web.ts` (navegador) y `tauri.ts` (escritorio). |
| `src/ui/` | La interfaz: barra superior, sonidos, patrón (`pattern/`), piano roll (`piano/`), exportar, atajos y tema. |
| `src/i18n/es.ts` | Todos los textos visibles. |
| `src-tauri/` | La aplicación de escritorio. |
| `e2e/` | Pruebas de extremo a extremo y medidas. |
| `examples/` | Un paquete de sonidos de ejemplo. |
| `docs/superpowers/` | Diseño y plan de trabajo. |

## Licencia

Pulso8 es software libre: puedes redistribuirlo y modificarlo según los términos de la GNU Affero General Public License, versión 3 o (a tu elección) cualquier versión posterior (`AGPL-3.0-or-later`); ver [`LICENSE`](LICENSE). Copyright © 2026 Los autores de Pulso8. Las dependencias y la tipografía tienen sus propias licencias, que se listan en [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
