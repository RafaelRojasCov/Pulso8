export const es = {
  app: {
    title: 'Pulso8',
  },
  audio: {
    unsupported: 'Este navegador no admite el audio que necesita Pulso8.',
    engineFailed: 'No se pudo cargar el motor de audio.',
    outputLost: 'Se perdió la salida de audio. Vuelve a pulsar reproducir.',
    songFailed: 'No se pudo reproducir la canción.',
    /** Por qué el motor rechazó una canción, según el código que devuelve. */
    songErrors: {
      '-1': 'firma incorrecta',
      '-2': 'versión no admitida',
      '-3': 'datos incompletos',
      '-4': 'demasiado grande',
      '-5': 'valor fuera de rango',
      '-6': 'motor no iniciado',
    },
    songErrorUnknown: (code: number) => `código ${code}`,
  },
  /** Exportar el loop en WAV. */
  export: {
    button: 'Exportar',
    fileDescription: 'Audio WAV',
    title: 'Exportar el loop en WAV',
    summary: (pattern: string, bars: number, seconds: string) =>
      `«${pattern}» · ${bars === 1 ? '1 compás' : `${bars} compases`} · ${seconds} s`,
    intro:
      'El archivo suena como lo oyes ahora y se repite sin cortes. Lleva marcado el punto de loop para que tu motor de juego lo use tal cual.',
    rate: 'Frecuencia de muestreo',
    rates: { 44100: '44,1 kHz', 48000: '48 kHz' },
    progress: 'Progreso de la exportación',
    working: 'Preparando el audio…',
    ready: 'Listo',
    readyHint: 'Elige dónde guardar el archivo.',
    nothingTitle: 'No hay nada que exportar',
    nothing:
      'Este patrón no tiene ninguna nota que suene. Añade notas, quita el silencio o el solo de las pistas, o sube su volumen, y vuelve a exportar.',
    cancel: 'Cancelar',
    run: 'Exportar',
    save: 'Guardar',
    failed: (reason: string) => `No se pudo exportar: ${reason}.`,
    workerFailed: 'no se pudo iniciar el trabajo en segundo plano',
    saved: (name: string) => `Se guardó «${name}».`,
  },
  notice: {
    retry: 'Reintentar',
    dismiss: 'Cerrar el aviso',
    understood: 'Entendido',
  },
  file: {
    untitled: 'Sin título',
    pickerDescription: 'Canción de Pulso8',
    damaged: (name: string) => `«${name}» está dañado y no se pudo abrir. Tu canción sigue como estaba.`,
    newer: (name: string) =>
      `«${name}» se hizo con una versión más nueva de Pulso8 y esta no lo puede abrir. Tu canción sigue como estaba.`,
    openFailedAny: (reason: string) => `No se pudo abrir el archivo: ${reason}.`,
    saveFailed: (reason: string) => `No se pudo guardar: ${reason}. Los cambios siguen sin guardar.`,
    unknownError: 'error desconocido',
    /** Un error del sistema que llega sin traducir: al menos se dice qué es. */
    systemError: (detail: string) => `el sistema respondió «${detail}»`,
    /** Por qué no se pudo escribir un archivo en el escritorio. */
    writeErrors: {
      notAllowed: 'Pulso8 no tiene permiso para escribir en ese archivo',
      storageFull: 'el disco está lleno',
      permissionDenied: 'el sistema no deja escribir en esa carpeta',
      notFound: 'la carpeta ya no existe',
      readOnly: 'el disco es de solo lectura',
    },
    rescued:
      'El autoguardado anterior estaba dañado y no se pudo recuperar, así que se empezó con la canción de ejemplo. Las canciones que guardaste en archivos no se han tocado.',
    autosaveFailed:
      'No se pudo autoguardar. Si Pulso8 se cierra de golpe, se perderían los cambios desde el último guardado en archivo. Guarda la canción en un archivo.',
    unavailable:
      'No se pudo leer el autoguardado: esta sesión no se guardará sola. Guarda la canción en un archivo.',
  },
  menu: {
    button: 'Archivo',
    buttonHint: 'Nueva, abrir y guardar canciones.',
    new: 'Nueva',
    open: 'Abrir…',
    save: 'Guardar',
    saveAs: 'Guardar como…',
    unsavedDot: 'Cambios sin guardar',
    shortcuts: {
      open: { mac: '⌘ O', other: 'Ctrl + O' },
      save: { mac: '⌘ S', other: 'Ctrl + S' },
      saveAs: { mac: '⇧ ⌘ S', other: 'Ctrl + Mayús + S' },
    },
  },
  unsaved: {
    title: (name: string) => `¿Guardar los cambios de «${name}»?`,
    body: 'Si no los guardas, se perderán.',
    save: 'Guardar',
    discard: 'No guardar',
    cancel: 'Cancelar',
  },
  /** Nombres de los atajos, según el sistema. */
  shortcuts: {
    toggle: 'Espacio',
    stop: { mac: '⇧ Espacio', other: 'Mayús + Espacio' },
    undo: { mac: '⌘ Z', other: 'Ctrl + Z' },
    redo: { mac: '⇧ ⌘ Z', other: 'Ctrl + Mayús + Z' },
  },
  topBar: {
    label: 'Barra superior',
    songTitle: 'Nombre de la canción',
    songTitleHint: 'Haz clic para cambiarlo.',
    transport: 'Reproducción',
    play: 'Reproducir',
    playHint: 'Suena el patrón desde el principio.',
    pause: 'Pausar',
    pauseHint: 'Calla el sonido y deja el cursor donde está.',
    resume: 'Reanudar',
    resumeHint: 'Sigue desde donde lo dejaste.',
    stop: 'Detener',
    stopHint: 'Para y vuelve al principio del patrón.',
    stopIdle: 'Ya está parado, al principio del patrón.',
    loop: 'Repetir',
    loopOn: 'Activado: al terminar, el patrón vuelve a empezar.',
    loopOff: 'Desactivado: el patrón suena una vez y se para.',
    settings: 'Ajustes de la canción',
    tempo: 'Tempo',
    tempoHint:
      'Velocidad de la música, en pulsos por minuto. Escríbela, usa las flechas o arrastra hacia los lados.',
    meter: 'Compás',
    meterHint:
      'Cuántos pulsos forman un compás. 4/4 es lo habitual; 3/4 suena a vals. Cambiarlo no toca ninguna nota.',
    scale: 'Escala',
    scaleRoot: 'Nota principal de la escala',
    scaleKind: 'Tipo de escala',
    scaleHint: 'Las notas que suenan bien juntas. El piano atenúa las demás.',
    output: 'Salida',
    outputHint: {
      clean: 'Limpio: el sonido del chip tal cual, con todos los graves.',
      tv: 'Televisor: como sonaba una NES conectada a la tele, con menos graves.',
    },
    outputs: { clean: 'Limpio', tv: 'Televisor' },
    undo: 'Deshacer',
    redo: 'Rehacer',
  },
  time: {
    label: 'Tiempo de reproducción',
    toMusical: 'Mostrar la posición musical (compás.tiempo.paso)',
    toTime: 'Mostrar el tiempo (minutos:segundos.milésimas)',
    hintTime:
      'Dónde va la reproducción y cuánto dura el patrón, en minutos, segundos y milésimas. Haz clic para ver compás.tiempo.paso.',
    hintMusical: 'Dónde va la reproducción en compás.tiempo.paso. Haz clic para ver el tiempo en minutos y segundos.',
    bars: (count: number) => `${count} ${count === 1 ? 'compás' : 'compases'}`,
    pausedAt: (now: string, total: string) => `En pausa en ${now} de ${total}`,
    stopped: 'Detenido',
  },
  playhead: {
    label: 'Posición de reproducción',
    description:
      'Arrástrala, o haz clic en la regla de compases, para colocar la reproducción. Flechas: un paso. Mayús y flechas: un compás. Alt y flechas: un tick. Inicio y Fin: al principio y al final del patrón.',
    valueText: (time: string, bar: number, beat: number, step: number) =>
      `${time}, compás ${bar}, tiempo ${beat}, paso ${step}`,
    bubble: (time: string, musical: string) => `${time} · ${musical}`,
  },
  notes: ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'],
  scales: {
    major: { name: 'Mayor', hint: 'Mayor: alegre y luminosa.' },
    minor: { name: 'Menor', hint: 'Menor: seria o triste.' },
    harmonicMinor: { name: 'Menor armónica', hint: 'Menor armónica: dramática, de castillo o de jefe.' },
    dorian: { name: 'Dórica', hint: 'Dórica: aventurera, entre alegre y triste.' },
    phrygian: { name: 'Frigia', hint: 'Frigia: oscura y tensa.' },
    pentatonicMajor: {
      name: 'Pentatónica mayor',
      hint: 'Pentatónica mayor: cinco notas alegres; es difícil equivocarse.',
    },
    pentatonicMinor: {
      name: 'Pentatónica menor',
      hint: 'Pentatónica menor: cinco notas con fuerza; es difícil equivocarse.',
    },
    chromatic: { name: 'Cromática', hint: 'Cromática: todas las notas, sin atenuar ninguna.' },
  },
  sounds: {
    title: 'Sonidos',
    categories: {
      melodias: 'Melodías',
      bajos: 'Bajos',
      arpegios: 'Arpegios',
      bateria: 'Batería',
      efectos: 'Efectos',
    },
    /** Apartados de la batería. */
    groups: {
      bombos: 'Bombos',
      cajas: 'Cajas y rimshots',
      toms: 'Toms y timbales',
      platillos: 'Hi-hats y platillos',
      percusion: 'Palmas y percusión',
    } as Record<string, string>,
    /** Qué recibirá el sonido elegido: la pista y, en batería, el golpe. */
    target: (track: string, hit?: string) => (hit ? `Para: ${track} · ${hit}` : `Para: ${track}`),
    use: 'Usar',
    useHint: (name: string) => `Usar ${name}`,
    list: 'Lista de sonidos',
    forTracks: (names: string[], list: string) =>
      names.length === 1 ? `Es para la pista ${list}.` : `Es para las pistas ${list}.`,
    onlyPattern: 'Solo en este patrón',
    onlyPatternHint:
      'Activado: el sonido solo cambia en el patrón que ves; los demás siguen igual. Desactivado: cambia en toda la pista.',
    applied: (name: string, target: string) => `${name} puesto en ${target}.`,
    wrongTrack: (name: string, list: string) =>
      `${name} no cabe en esta pista. Elige ${list} para usarlo.`,
    /** Marca de los sonidos que vienen de un paquete instalado. */
    fromPack: (pack: string) => `Del paquete «${pack}».`,
  },
  packs: {
    /** Lo que lleva el botón de la biblioteca y del diálogo. */
    install: 'Instalar paquete…',
    dropHint: 'o arrastra aquí un archivo .pulso8pack',
    manage: 'Paquetes de sonidos',
    manageHint: 'Mira los paquetes instalados o desinstálalos.',
    pickerDescription: 'Paquete de sonidos de Pulso8',
    title: 'Paquetes de sonidos',
    intro:
      'Un paquete añade sonidos a la biblioteca. Las canciones guardan una copia de los sonidos que usan: si desinstalas un paquete, tus canciones siguen sonando igual.',
    empty: 'Aún no hay paquetes instalados. Instala uno con el botón de abajo o arrastra un archivo .pulso8pack a la biblioteca.',
    list: 'Paquetes instalados',
    by: (author: string) => `de ${author}`,
    version: (version: string) => `versión ${version}`,
    sounds: (n: number) => (n === 1 ? '1 sonido' : `${n} sonidos`),
    uninstall: 'Desinstalar',
    uninstallLabel: (name: string) => `Desinstalar ${name}`,
    confirmUninstall: (name: string) =>
      `¿Desinstalar «${name}»? Sus sonidos saldrán de la biblioteca; tus canciones no cambian.`,
    confirm: 'Sí, desinstalar',
    cancel: 'Cancelar',
    close: 'Cerrar',
    dropHere: 'Suelta para instalar el paquete',
    installed: (name: string, version: string, sounds: string) =>
      `Paquete «${name}» ${version} instalado: ${sounds} en la biblioteca.`,
    updated: (name: string, from: string, to: string, sounds: string) =>
      `Paquete «${name}» actualizado de la versión ${from} a la ${to}: ${sounds} en la biblioteca.`,
    reinstalled: (name: string, version: string) => `El paquete «${name}» ${version} ya estaba instalado; se ha vuelto a instalar.`,
    uninstalled: (name: string) => `Paquete «${name}» desinstalado. Tus canciones no cambian.`,
    notStored:
      'No se pudo guardar en este equipo: el paquete solo estará hasta que cierres Pulso8.',
    notAPackFile: (name: string) => `«${name}» no es un paquete de sonidos: tiene que terminar en .pulso8pack.`,
    readFailed: (name: string, reason: string) => `No se pudo leer «${name}»: ${reason}.`,
    invalid: (name: string, reason: string) => `No se instaló «${name}». ${reason}`,
    /** Por qué un paquete no es válido. Cada frase termina en punto. */
    errors: {
      tooBig: (kb: number, max: number) => `El archivo pesa ${kb} KB y un paquete puede pesar como mucho ${max} KB.`,
      notJson: 'El archivo no es JSON válido.',
      notPack: 'No es un paquete de sonidos de Pulso8: falta "format": "pulso8pack".',
      newer: (version: number) =>
        `Usa la versión ${version} del formato, más nueva que la que entiende esta versión de Pulso8. Actualiza Pulso8 para instalarlo.`,
      reservedId: (id: string) => `El id «${id}» está reservado para los sonidos que trae Pulso8.`,
      /** Dónde está el problema. */
      inPack: (problem: string) => `El paquete: ${problem}.`,
      inSound: (n: number, name: string | null, problem: string) =>
        `El sonido ${n}${name ? ` («${name}»)` : ''}: ${problem}.`,
      inSample: (key: string, problem: string) => `El sample «${key}»: ${problem}.`,
      /** Un sonido suelto (Mis sonidos): sin número, solo el nombre si lo hay. */
      soundProblem: (name: string | null, problem: string) => (name ? `«${name}»: ${problem}.` : `El sonido: ${problem}.`),
      missing: (field: string) => `falta «${field}»`,
      unknown: (field: string) => `«${field}» no es parte del formato (¿está bien escrito?)`,
      notObject: (field: string) => `«${field}» debe ser un objeto { … }`,
      notList: (field: string) => `«${field}» debe ser una lista [ … ]`,
      listSize: (field: string, min: number, max: number) => `«${field}» debe tener entre ${min} y ${max} elementos`,
      notText: (field: string) => `«${field}» debe ser un texto entre comillas`,
      textSize: (field: string, min: number, max: number) =>
        min > 0 ? `«${field}» debe tener entre ${min} y ${max} caracteres` : `«${field}» puede tener como mucho ${max} caracteres`,
      notInt: (field: string) => `«${field}» debe ser un número entero`,
      range: (field: string, value: number, min: number, max: number) =>
        min === max ? `«${field}» vale ${value} y solo puede valer ${min}` : `«${field}» vale ${value} y debe estar entre ${min} y ${max}`,
      loopAfterRelease: (field: string) =>
        `en «${field}», «loop» tiene que ir antes de «release»: solo lo anterior a la salida se repite`,
      slug: (field: string) => `«${field}» solo admite minúsculas sin tildes, números y guiones, como «mi-paquete»`,
      version: (field: string) => `«${field}» debe ser una versión como «1.0» o «1.2.3»`,
      category: (value: string) =>
        `la categoría «${value}» no existe; usa melodias, bajos, arpegios, bateria o efectos`,
      kind: (value: string) => `el tipo «${value}» no existe; usa pulse, triangle, noise o dpcm`,
      duplicateId: (id: string) => `hay otro sonido con el id «${id}»`,
      duplicateName: (name: string) => `hay otro sonido que se llama «${name}»`,
      builtInName: (name: string) => `«${name}» ya es el nombre de un sonido de Pulso8; elige otro`,
      needsSample: 'un sonido dpcm necesita «instrument.sampleId» con el nombre de uno de los samples del paquete',
      noSample: 'solo los sonidos dpcm usan samples: quita «instrument.sampleId»',
      unknownSample: (id: string) => `usa el sample «${id}», que no está en «samples»`,
      base64: 'no está en base64 válido',
      sampleSize: (bytes: number, max: number) => `tiene ${bytes} bytes y un sample DPCM tiene entre 1 y ${max}`,
      tooManySamples: (max: number) => `«samples» puede tener como mucho ${max} samples`,
      unusedSample: 'ningún sonido lo usa: quítalo para que el paquete pese menos',
    },
  },
  exportPack: {
    /** La sección de arriba de «Paquetes de sonidos». */
    mine: 'Mis sonidos',
    button: 'Exportar paquete…',
    empty: 'Aún no has creado sonidos propios. Crea uno y podrás exportarlo como paquete.',
    title: 'Exportar paquete',
    intro: 'Elige los sonidos y dale un nombre. Se guarda un archivo .pulso8pack que se puede instalar en otro Pulso8.',
    sounds: 'Sonidos del paquete',
    name: 'Nombre del paquete',
    id: 'Id',
    idHint: 'Sin tildes ni espacios. Si instalas dos paquetes con el mismo id, el último reemplaza al primero.',
    version: 'Versión',
    author: 'Autor',
    description: 'Descripción (opcional)',
    save: 'Guardar paquete…',
    cancel: 'Cancelar',
    saved: (fileName: string, count: number) =>
      `Paquete «${fileName}» guardado con ${count === 1 ? '1 sonido' : `${count} sonidos`}.`,
    saveFailed: (reason: string) => `No se pudo guardar el paquete. ${reason}`,
  },
  userSounds: {
    /** Nombre fijo del paquete local de sonidos propios. */
    name: 'Mis sonidos',
    added: (name: string) => `«${name}» guardado en Mis sonidos.`,
    updated: (name: string) => `«${name}» actualizado en Mis sonidos.`,
    notStored: 'No se pudo guardar en este equipo: el sonido solo estará hasta que cierres Pulso8.',
    full: (max: number) =>
      `Mis sonidos ya tiene el máximo de ${max} sonidos. Exporta un paquete y borra algunos para hacer sitio.`,
    fullSamples: (max: number) =>
      `Mis sonidos ya tiene el máximo de ${max} samples. Exporta un paquete y borra algunos para hacer sitio.`,
    notFound: 'Ese sonido ya no está en Mis sonidos.',
    needsSample: 'Un sonido de tipo sample necesita su audio.',
    badSample: 'El audio del sample no es válido.',
    sampleSize: (bytes: number, max: number) => `El sample tiene ${bytes} bytes y tiene que tener entre 1 y ${max}.`,
    exportNothing: 'Elige al menos un sonido para exportar.',
    exportInvalid: (reason: string) => `No se pudo crear el paquete. ${reason}`,
  },
  patterns: {
    area: 'Patrón',
    list: 'Patrones',
    defaultName: (n: number) => `Patrón ${n}`,
    copyName: (name: string, n: number) => (n === 1 ? `${name} (copia)` : `${name} (copia ${n})`),
    chooseHint: 'Haz doble clic para cambiarle el nombre.',
    name: 'Nombre del patrón',
    add: 'Añadir patrón',
    addHint: 'Un patrón es un trozo corto de música que se repite.',
    full: 'La canción ya tiene el máximo de patrones.',
    rename: 'Cambiar nombre',
    duplicate: 'Duplicar patrón',
    duplicateHint: 'Crea una copia para probar una variación.',
    remove: 'Eliminar patrón',
    removeHint: 'Si te arrepientes, puedes deshacerlo.',
    removeLast: 'La canción necesita al menos un patrón.',
    bars: 'Compases',
    barsHint: 'Duración del patrón, de 1 a 16 compases. Al acortarlo no se borra ninguna nota.',
    fewerBars: 'Un compás menos',
    moreBars: 'Un compás más',
  },
  /** Cuadrícula de pasos. */
  grid: {
    hint: 'Clic pone o quita · arrastra para pintar',
    track: (name: string) => `Pista ${name}`,
    select: (name: string) => `Elegir ${name}`,
    steps: (name: string) => `Pasos de ${name}`,
    step: (row: string, bar: number, step: number, state: string) =>
      `${row}, compás ${bar}, paso ${step}, ${state}`,
    on: 'activado',
    off: 'desactivado',
    silent: 'activado, pero lo tapa otro golpe',
    mute: (name: string) => `Silenciar ${name}`,
    muteHint: 'La pista deja de sonar, sin borrar nada.',
    solo: (name: string) => `Solo ${name}`,
    soloHint: 'Calla las pistas que no tengan el solo puesto.',
    volume: (name: string) => `Volumen de ${name}`,
    volumeTip: (name: string, value: string) => `Volumen de ${name}: ${value}`,
    percent: (value: number) => `${value}\u00a0%`,
    volumeHint: 'Arrastra arriba o abajo, o gira la rueda; con Alt, más fino. Doble clic: vuelve a 100\u00a0%.',
    expand: (name: string) => `Desplegar ${name}`,
    collapse: (name: string) => `Plegar ${name}`,
    openRoll: (name: string, notes: number) =>
      `${name}: ${notes === 1 ? '1 nota' : `${notes} notas`}. Abrir en el piano roll`,
    openRollTitle: 'Abrir en el piano roll',
    openRollHint: 'Aquí hay notas largas o de varias alturas; los pasos no bastan para editarlas.',
    addHit: 'Añadir golpe',
    addHitHint: 'Otro sonido de batería para esta pista. También puedes soltar aquí uno de la lista.',
    addHitFull: 'Un kit tiene como mucho ocho golpes.',
    removeHit: (name: string) => `Quitar ${name}`,
    removeHitHint: 'Quita el golpe y sus notas en todos los patrones. Se puede deshacer.',
    removeLastHit: 'El kit necesita al menos un golpe.',
    wrongSound: 'Este sonido no cabe aquí',
  },
  /** Piano roll. */
  roll: {
    label: (track: string) => `Piano roll de ${track}`,
    description:
      'Flechas o tabulador: ir de nota en nota. Intro: añadir. Con notas elegidas, las flechas las mueven y Suprimir las borra. Escape: dejar de elegir.',
    hint: 'Clic pone · arrastra mueve · clic derecho borra',
    hintTitle: 'Cómo se usa',
    hintMore:
      'Arrastra el borde derecho de una nota para alargarla. Con Mayús eliges varias. Con Alt, el ajuste es más fino.',
    zoomIn: 'Acercar',
    zoomOut: 'Alejar',
    zoomHint: { mac: '⌘ + rueda', other: 'Ctrl + rueda' },
    note: (name: string, bar: number, step: number, steps: string, velocity: number) =>
      `${name}, compás ${bar}, paso ${step}, dura ${steps}, fuerza ${velocity}`,
    steps: (n: string) => (n === '1' ? '1 paso' : `${n} pasos`),
    playKey: (name: string) => `Tocar ${name}`,
    keys: 'Teclado',
    mutedTitle: 'No suena',
    covered: (name: string) => `Empieza a la vez que ${name}, y en cada pista suena una sola nota.`,
    outside: 'Queda fuera del patrón. Añade compases para oírla.',
    cutTitle: 'Se corta',
    cutByNote: 'Otra nota empieza antes de que esta acabe, y en cada pista suena una sola.',
    cutByEnd: 'El patrón acaba antes que la nota.',
    tooManyNotes: (max: string) =>
      `Este patrón ya tiene ${max} notas, el máximo. Borra alguna o sigue en otro patrón.`,
    velocity: 'Fuerza',
    velocityHint: 'Arrastra una barra hacia arriba o hacia abajo: más alta, suena más fuerte.',
    noVelocity: {
      triangle: 'En el triángulo todas las notas suenan igual de fuerte. El volumen de la pista se ajusta con su mando, junto al nombre.',
      dpcm: 'Todos los samples suenan igual de fuerte. El volumen de la pista se ajusta con su mando, junto al nombre.',
    },
  },
  panel: {
    label: 'Panel inferior',
    hide: 'Ocultar el panel',
    show: 'Mostrar el panel',
    resize: 'Altura del panel',
  },
  /** Importar un audio como sample DPCM. */
  sampleImport: {
    pickerDescription: 'Audio o sample DPCM',
    unreadable: 'No se pudo leer el audio. Prueba con un archivo WAV, MP3, OGG o FLAC.',
    silent: 'El audio está en silencio: no hay nada que convertir en sample.',
    truncated: (seconds: string) => `El audio era más largo de lo que cabe en un sample: se ha quedado en ${seconds} s.`,
  },
} as const;
