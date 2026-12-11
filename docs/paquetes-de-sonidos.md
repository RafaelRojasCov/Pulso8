# Paquetes de sonidos (`.pulso8pack`)

Un paquete de sonidos añade sonidos a la biblioteca de Pulso8. Es un archivo de texto en JSON con la extensión `.pulso8pack`: solo datos, nunca código. Pulso8 lo lee, lo comprueba entero y, si todo está bien, sus sonidos aparecen en la biblioteca junto a los que trae. Funciona igual en la web y en la aplicación de escritorio.

Hay un paquete de ejemplo en [`examples/sonidos-extra.pulso8pack`](../examples/sonidos-extra.pulso8pack) y un esquema JSON en [`paquetes-de-sonidos.schema.json`](paquetes-de-sonidos.schema.json), que muchos editores usan para avisar de errores mientras escribes.

## Usar un paquete

- **Instalar:** en la biblioteca de sonidos, al final de la lista, pulsa **Instalar paquete…** y elige el archivo. También puedes arrastrar el archivo `.pulso8pack` sobre la biblioteca.
- **Actualizar:** instala la versión nueva. Si ya hay un paquete con el mismo `id`, se sustituye y Pulso8 te dice de qué versión a qué versión pasó.
- **Ver y desinstalar:** el botón del paquete, junto al título **Sonidos**, abre **Paquetes de sonidos**: los instalados, con su autor, su versión y cuántos sonidos tienen. **Desinstalar** pregunta antes.
- Los paquetes instalados se guardan en el equipo (en el almacén del navegador o de la aplicación) y siguen ahí al volver a abrir Pulso8.

Los sonidos de un paquete se usan igual que los demás: clic para escucharlos, doble clic o **Usar** para ponerlos en la pista elegida, y arrastrarlos a una pista. Llevan una marca discreta (un pequeño paquete a la derecha) y, al pasar por encima, dicen de qué paquete vienen. Van detrás de los de Pulso8 en su categoría; por eso **Añadir golpe** ofrece primero los golpes de Pulso8 y luego los de los paquetes.

**Las canciones no dependen de los paquetes.** Al poner un sonido en una canción, la canción se queda con una copia completa: sus secuencias y, si tiene, su sample. Una canción se abre y suena igual en un equipo sin el paquete, y desinstalar o actualizar un paquete no cambia ninguna canción.

## El formato

```json
{
  "$schema": "../docs/paquetes-de-sonidos.schema.json",
  "format": "pulso8pack",
  "formatVersion": 1,
  "id": "mi-paquete",
  "name": "Mi paquete",
  "version": "1.0",
  "author": "Ana",
  "description": "Dos sonidos para probar.",
  "sounds": [
    {
      "category": "melodias",
      "instrument": {
        "id": "silbido",
        "name": "Silbido",
        "kind": "pulse",
        "volume": { "values": [15, 13, 12, 12, 8, 4, 0], "loop": 3, "release": 4 },
        "pitch": { "values": [0, 0, 0, 0, 0, 0, 3, 5, 3, 0, -3, -5, -3], "loop": 5 },
        "timbre": { "values": [2] }
      },
      "pitch": 76
    },
    {
      "category": "bateria",
      "group": "percusion",
      "instrument": {
        "id": "toc",
        "name": "Toc",
        "kind": "dpcm",
        "volume": { "values": [15] },
        "sampleId": "toc"
      },
      "pitch": 15
    }
  ],
  "samples": {
    "toc": "VaoP8DM="
  }
}
```

### El paquete

| Campo | Obligatorio | Qué es |
|---|---|---|
| `format` | Sí | Siempre `"pulso8pack"`. |
| `formatVersion` | Sí | Versión del formato: hoy `1`. Un paquete con un número mayor necesita una versión más nueva de Pulso8. |
| `id` | Sí | Identifica el paquete. Minúsculas sin tildes, números y guiones (`mi-paquete`), hasta 48 caracteres. Instalar otro paquete con el mismo `id` lo actualiza. `pulso8` está reservado. |
| `name` | Sí | Nombre que se ve, de 1 a 60 caracteres. |
| `version` | Sí | Como `"1.0"` o `"1.2.3"`. |
| `author` | Sí | Quién lo hizo, de 1 a 60 caracteres. |
| `description` | No | Hasta 400 caracteres. |
| `sounds` | Sí | Lista de 1 a 64 sonidos. |
| `samples` | Si hay sonidos `dpcm` | Samples DPCM en base64, por nombre (hasta 16). |
| `$schema` | No | Ruta al esquema JSON, para el editor. Pulso8 no la usa. |

Cualquier otro campo es un error: así una errata (`"volumen"` en vez de `"volume"`) no pasa callada.

### Cada sonido

Tiene la misma forma que los sonidos que trae Pulso8:

| Campo | Obligatorio | Qué es |
|---|---|---|
| `category` | Sí | `melodias`, `bajos`, `arpegios`, `bateria` o `efectos`. |
| `group` | No | Apartado dentro de la categoría, de 1 a 40 caracteres. Con `bombos`, `cajas`, `toms`, `platillos` o `percusion` va con los de Pulso8 de ese apartado; cualquier otro texto crea un apartado con ese título. |
| `instrument.id` | Sí | Único dentro del paquete, con las mismas reglas que el `id` del paquete. |
| `instrument.name` | Sí | Nombre que se ve, de 1 a 40 caracteres. Único dentro del paquete (sin distinguir mayúsculas) y distinto de los de Pulso8 («Bombo», «Héroe»…). |
| `instrument.kind` | Sí | El canal del chip: `pulse` (pulso: melodías, efectos), `triangle` (triángulo: bajos), `noise` (ruido: batería) o `dpcm` (samples). El sonido solo se puede poner en pistas de ese tipo. |
| `instrument.volume` | Sí | Secuencia de volumen. |
| `instrument.arpeggio` | No | Secuencia de arpegio. Sin ella, `[0]`. |
| `instrument.pitch` | No | Secuencia de desvío fino. Sin ella, `[0]`. |
| `instrument.timbre` | No | Secuencia de timbre. Sin ella, `[0]`. |
| `instrument.sampleId` | Solo en `dpcm` | Nombre de uno de los `samples` del paquete. |
| `pitch` | Sí | Altura con la que se escucha en la biblioteca y con la que entra en un golpe de batería: nota MIDI de 0 a 127 en `pulse` y `triangle` (60 es el do central), índice del chip de 0 a 15 en `noise` (más alto, más grave) y en `dpcm` (la velocidad del sample; 15 es la más rápida). |

### Las secuencias

Cada secuencia da un valor por cuadro, 60 veces por segundo, mientras suena la nota:

```json
{ "values": [15, 13, 12, 12, 8, 4, 0], "loop": 3, "release": 4 }
```

- `values`: de 1 a 32 números enteros.
- `loop` (opcional, `-1` si falta): mientras la nota sigue pulsada, al llegar al final vuelve a este paso. Con `-1`, se queda en el último valor.
- `release` (opcional, `-1` si falta): al soltar la nota, salta a este paso. Así un sonido puede sostenerse y luego apagarse poco a poco. En el ejemplo, sostiene el 12 (paso 3) y al soltar baja por 8, 4 y 0.
- `loop` y `release` tienen que ser `-1` o un paso que exista. Si hay los dos, `loop` va antes que `release`: lo anterior a la salida es lo que se sostiene y se repite.

| Secuencia | Unidad | `pulse` | `triangle` | `noise` | `dpcm` |
|---|---|---|---|---|---|
| `volume` | volumen | 0 a 15 | 0 a 15 (más de 0 es encendido: el triángulo no tiene volumen) | 0 a 15 | 0 a 15 |
| `arpeggio` | semitonos sumados a la nota | −96 a 96 | −96 a 96 | −15 a 15 (pasos del índice) | −15 a 15 |
| `pitch` | 1/16 de semitono | −2048 a 2048 | −2048 a 2048 | −2048 a 2048 | −2048 a 2048 |
| `timbre` | — | 0 a 3: ciclo de 12,5, 25, 50 o 75 % | solo 0 | 0 (largo) o 1 (corto, metálico) | solo 0 |

### Los samples

Un sample es audio DPCM del chip de la NES: cada bit sube (1) o baja (0) el nivel en 2 unidades, empezando por el bit menos significativo de cada byte. Es el mismo formato que los archivos `.dmc` de FamiTracker. Pulso8 los reproduce a la velocidad del `pitch` del sonido; a la 15 (33 143 bits por segundo), los 4081 bytes del máximo duran casi un segundo.

En el paquete van en `samples`, por nombre (minúsculas, números y guiones), como texto base64 estándar, sin saltos de línea. Cada sample tiene de 1 a 4081 bytes, y todos tienen que usarse en algún sonido. Para pasar un `.dmc` a base64:

```sh
base64 -i golpe.dmc        # macOS
base64 -w0 golpe.dmc       # Linux
```

### Límites y comprobaciones

Al instalar, Pulso8 comprueba todo lo anterior y además que el archivo no pase de 512 KB. Si algo falla, el paquete no se instala y el aviso dice qué y dónde, por ejemplo:

> No se instaló «mi-paquete.pulso8pack». El sonido 2 («Toc»): «pitch» vale 20 y debe estar entre 0 y 15.

## Ideas para hacer un buen paquete

- Prueba cada sonido en una pista antes de publicarlo: la biblioteca lo toca a la altura de `pitch`.
- Pon nombres cortos y claros: la biblioteca es estrecha.
- Para la batería, usa los apartados de Pulso8 (`bombos`, `cajas`…): así cada golpe sale junto a los parecidos.
- Sube `version` cada vez que cambies algo: quien lo reinstale verá que se actualizó.
