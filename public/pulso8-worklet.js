// AudioWorklet de Pulso8. Recibe los BYTES del .wasm por mensaje y los compila aquí dentro
// (enviar el módulo ya compilado no es fiable en todos los navegadores).
//
// Mensajes de entrada: init { bytes }, load { words }, play { tick }, pause, resume, seek { tick }, stop,
//   preview { track, instrument, pitch, velocity }, previewOff,
//   scopes { scopes } (la ventana principal devuelve las ondas de un fotograma ya dibujado).
// Mensajes de salida: ready, error { kind: 'engine' | 'song', message },
//   frame { tick, playing, paused, seeks, scopes } (`seeks`: cuántos `seek` ha recibido; sirve para saber
//   si un fotograma es anterior a un salto) con 5 ondas de 256 muestras seguidas (Float32Array de 1280,
//   transferido). Las ondas salen de una reserva fija: el hilo de audio no crea ninguna mientras
//   suena. Si la ventana principal se retrasa y la reserva se agota, se salta el fotograma.

const TRACKS = 5;
const SCOPE_LEN = 256;
const FRAMES_PER_SECOND = 60;
const MAX_FRAMES = 1024;
/** Ondas en circulación entre el worklet y la ventana principal. */
const SCOPE_POOL = 8;
/** Frecuencias que el motor admite (ver `Engine::new`): fuera de ellas sonaría a otra velocidad. */
const MIN_RATE = 32000;
const MAX_RATE = 192000;

class Pulso8Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.x = null;
    this.failed = false;
    this.buffer = null;
    this.f32 = null;
    this.i32 = null;
    this.leftIndex = 0;
    this.rightIndex = 0;
    this.sinceFrame = 0;
    /** Saltos recibidos: cada fotograma lo lleva para que la ventana distinga los de antes de un salto. */
    this.seeks = 0;
    this.frameEvery = sampleRate / FRAMES_PER_SECOND;
    this.pool = [];
    for (let i = 0; i < SCOPE_POOL; i++) this.pool.push(new Float32Array(TRACKS * SCOPE_LEN));
    this.port.onmessage = (event) => this.onMessage(event.data);
  }

  onMessage(message) {
    try {
      switch (message.type) {
        case 'init':
          this.init(message.bytes);
          break;
        case 'load':
          this.loadSong(message.words);
          break;
        case 'play':
          if (this.x) this.x.p8_play(message.tick);
          break;
        case 'pause':
          if (this.x) this.x.p8_pause();
          break;
        case 'resume':
          if (this.x) this.x.p8_resume();
          break;
        case 'seek':
          this.seeks += 1;
          if (this.x) this.x.p8_seek(message.tick);
          break;
        case 'stop':
          if (this.x) this.x.p8_stop();
          break;
        case 'preview':
          if (this.x) {
            this.x.p8_preview(message.track, message.instrument, message.pitch, message.velocity);
          }
          break;
        case 'previewOff':
          if (this.x) this.x.p8_preview_off();
          break;
        case 'scopes':
          this.returnScopes(message.scopes);
          break;
      }
    } catch (error) {
      this.fail('engine', error);
    }
  }

  async init(bytes) {
    try {
      if (!(sampleRate >= MIN_RATE && sampleRate <= MAX_RATE)) {
        throw new Error('frecuencia no admitida: ' + sampleRate);
      }
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const x = instance.exports;
      x.p8_init(sampleRate);
      this.x = x;
      this.refreshViews();
      this.leftIndex = x.p8_left_ptr() >> 2;
      this.rightIndex = x.p8_right_ptr() >> 2;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      this.fail('engine', error);
    }
  }

  loadSong(words) {
    const x = this.x;
    if (!x) return;
    if (!(words instanceof Int32Array) || words.length > x.p8_song_capacity()) {
      this.port.postMessage({ type: 'error', kind: 'song', message: 'canción demasiado grande' });
      return;
    }
    this.refreshViews();
    this.i32.set(words, x.p8_song_ptr() >> 2);
    const code = x.p8_load_song(words.length);
    if (code !== 0) {
      this.port.postMessage({ type: 'error', kind: 'song', message: 'código ' + code });
    }
  }

  /** Las vistas solo se rehacen si la memoria wasm ha crecido (cambia su buffer). */
  refreshViews() {
    const buffer = this.x.memory.buffer;
    if (buffer !== this.buffer) {
      this.buffer = buffer;
      this.f32 = new Float32Array(buffer);
      this.i32 = new Int32Array(buffer);
    }
  }

  /** Un fallo interno: silencio y un único aviso. */
  fail(kind, error) {
    if (this.failed) return;
    this.failed = true;
    this.port.postMessage({ type: 'error', kind, message: String(error) });
  }

  process(_inputs, outputs) {
    try {
      const out = outputs[0];
      if (!this.x || this.failed || !out || out.length === 0) return true;
      const x = this.x;
      const left = out[0];
      const right = out.length > 1 ? out[1] : null;
      const total = left.length;
      for (let done = 0; done < total; done += MAX_FRAMES) {
        const count = Math.min(MAX_FRAMES, total - done);
        x.p8_render(count);
        this.refreshViews();
        const f32 = this.f32;
        for (let i = 0; i < count; i++) {
          left[done + i] = f32[this.leftIndex + i];
          if (right) right[done + i] = f32[this.rightIndex + i];
        }
      }
      for (let c = 2; c < out.length; c++) out[c].set(left);
      this.sinceFrame += total;
      if (this.sinceFrame >= this.frameEvery) {
        this.sinceFrame %= this.frameEvery;
        this.postFrame();
      }
    } catch (error) {
      this.fail('engine', error);
      try {
        for (const channel of outputs[0] || []) channel.fill(0);
      } catch {
        // Nada más que hacer: process nunca lanza.
      }
    }
    return true;
  }

  /** Una onda devuelta vuelve a la reserva, si es de las nuestras y cabe. */
  returnScopes(scopes) {
    if (scopes instanceof Float32Array && scopes.length === TRACKS * SCOPE_LEN && this.pool.length < SCOPE_POOL) {
      this.pool.push(scopes);
    }
  }

  postFrame() {
    const x = this.x;
    const scopes = this.pool.pop();
    // Sin ondas libres la ventana principal va por detrás: este fotograma no le hace falta.
    if (!scopes) return;
    const f32 = this.f32;
    for (let track = 0; track < TRACKS; track++) {
      const from = x.p8_scope_ptr(track) >> 2;
      const into = track * SCOPE_LEN;
      for (let i = 0; i < SCOPE_LEN; i++) scopes[into + i] = f32[from + i];
    }
    this.port.postMessage(
      {
        type: 'frame',
        tick: x.p8_position(),
        playing: x.p8_is_playing() === 1,
        paused: x.p8_is_paused() === 1,
        seeks: this.seeks,
        scopes,
      },
      [scopes.buffer],
    );
  }
}

registerProcessor('pulso8-processor', Pulso8Processor);
