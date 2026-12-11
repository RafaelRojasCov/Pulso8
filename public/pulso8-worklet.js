// Prueba de audio (fase 0, desechable). Recibe los BYTES del .wasm por mensaje y los
// compila aquí dentro: enviar el módulo ya compilado no es fiable en todos los navegadores.
class Pulso8Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.wasm = null;
    this.frames = 128;
    this.maxProcessMs = 0;
    this.lastReport = 0;
    this.port.onmessage = (event) => {
      if (event.data.type === 'init') this.load(event.data.bytes);
    };
  }

  async load(bytes) {
    try {
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const x = instance.exports;
      x.pulso8_init(sampleRate);
      this.frames = x.pulso8_block_frames();
      this.wasm = x;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      this.port.postMessage({ type: 'error', message: String(error) });
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!this.wasm) return true;
    // `performance` no existe en todos los AudioWorkletGlobalScope.
    const t0 = typeof performance !== 'undefined' ? performance.now() : null;
    const x = this.wasm;
    x.pulso8_render();
    const mem = x.memory.buffer;
    const left = new Float32Array(mem, x.pulso8_left_ptr(), this.frames);
    const right = new Float32Array(mem, x.pulso8_right_ptr(), this.frames);
    out[0].set(left.subarray(0, out[0].length));
    if (out[1]) out[1].set(right.subarray(0, out[1].length));
    if (t0 !== null) {
      this.maxProcessMs = Math.max(this.maxProcessMs, performance.now() - t0);
    }
    if (currentTime - this.lastReport >= 0.25) {
      this.lastReport = currentTime;
      this.port.postMessage({
        type: 'stats',
        maxProcessMs: t0 === null ? null : this.maxProcessMs,
      });
    }
    return true;
  }
}

registerProcessor('pulso8-processor', Pulso8Processor);
