//! Sintetizador de escalones limitado en banda.
//!
//! Cada cambio de nivel se registra con `add_delta` en una posición fraccionaria
//! (en muestras desde el inicio del bloque actual) y `read` integra los escalones.
//! El núcleo es un sinc con ventana Blackman, de 16 muestras y 32 fases, con
//! interpolación lineal entre fases y normalizado a suma 1 en cada fase.

use std::f64::consts::PI;

/// Longitud máxima de un bloque de `read`, en muestras.
pub const MAX_BLOCK: usize = 1024;
/// Latencia fija, en muestras: un escalón en `pos` se asienta alrededor de `pos + LATENCY`.
pub const LATENCY: usize = KERNEL_LEN / 2 - 1;

const KERNEL_LEN: usize = 16;
const PHASES: usize = 32;

pub struct Blip {
    /// Filas de fase 0..=PHASES (la última repite la primera desplazada una muestra).
    kernel: [[f64; KERNEL_LEN]; PHASES + 1],
    /// Impulsos pendientes; el índice 0 es la primera muestra del bloque actual.
    buf: [f64; MAX_BLOCK + KERNEL_LEN],
    acc: f64,
}

impl Default for Blip {
    fn default() -> Self {
        Self::new()
    }
}

impl Blip {
    pub fn new() -> Self {
        let mut kernel = [[0.0; KERNEL_LEN]; PHASES + 1];
        for (phase, row) in kernel.iter_mut().enumerate() {
            let frac = phase as f64 / PHASES as f64;
            let mut sum = 0.0;
            for (i, tap) in row.iter_mut().enumerate() {
                let x = i as f64 - (LATENCY as f64) - frac;
                let u = (x + KERNEL_LEN as f64 / 2.0) / KERNEL_LEN as f64;
                let sinc = if x == 0.0 {
                    1.0
                } else {
                    (PI * x).sin() / (PI * x)
                };
                let window = 0.42 - 0.5 * (2.0 * PI * u).cos() + 0.08 * (4.0 * PI * u).cos();
                *tap = sinc * window;
                sum += *tap;
            }
            for tap in row.iter_mut() {
                *tap /= sum;
            }
        }
        Self {
            kernel,
            buf: [0.0; MAX_BLOCK + KERNEL_LEN],
            acc: 0.0,
        }
    }

    /// Registra un cambio de nivel `delta` en `pos` (muestras desde el inicio del bloque,
    /// 0 <= pos < MAX_BLOCK). Una posición fuera de rango o no finita se acota.
    pub fn add_delta(&mut self, pos: f64, delta: f32) {
        let pos = if pos >= 0.0 {
            pos.min(MAX_BLOCK as f64 - 1e-6)
        } else {
            0.0
        };
        let whole = pos as usize;
        let scaled = (pos - whole as f64) * PHASES as f64;
        let phase = (scaled as usize).min(PHASES - 1);
        let t = scaled - phase as f64;
        let delta = f64::from(delta);
        let (lo, hi) = (&self.kernel[phase], &self.kernel[phase + 1]);
        for (i, slot) in self.buf[whole..whole + KERNEL_LEN].iter_mut().enumerate() {
            *slot += delta * (lo[i] + (hi[i] - lo[i]) * t);
        }
    }

    /// Produce `out.len()` muestras y avanza el bloque; la cola del núcleo pasa al siguiente.
    pub fn read(&mut self, out: &mut [f32]) {
        for chunk in out.chunks_mut(MAX_BLOCK) {
            let n = chunk.len();
            for (o, v) in chunk.iter_mut().zip(&self.buf[..n]) {
                self.acc += v;
                *o = self.acc as f32;
            }
            self.buf.copy_within(n.., 0);
            let len = self.buf.len();
            self.buf[len - n..].fill(0.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::channel::Channel;
    use crate::mixer::nes_mix;
    use crate::pulse::Pulse;
    use crate::tuning::{pulse_period, CPU_HZ};

    #[test]
    fn step_settles_before_sample_32() {
        let mut blip = Blip::new();
        blip.add_delta(10.3, 1.0);
        let mut out = [0.0; 64];
        blip.read(&mut out);
        for (n, v) in out.iter().enumerate().skip(32) {
            assert!((v - 1.0).abs() < 1e-4, "muestra {n}: {v}");
        }
        assert!(out[0].abs() < 1e-4);
    }

    #[test]
    fn out_of_range_positions_are_clamped() {
        let mut blip = Blip::new();
        blip.add_delta(-5.0, 1.0);
        blip.add_delta(1e9, 1.0);
        blip.add_delta(f64::NAN, 1.0);
        blip.add_delta(f64::INFINITY, 1.0);
        let mut out = vec![0.0; 3000];
        blip.read(&mut out);
        assert!((out[2999] - 4.0).abs() < 1e-4);
    }

    /// Eventos (posición absoluta en muestras, delta) de un pulso al 50 % en MIDI 108.
    /// Devuelve también la frecuencia fundamental exacta.
    fn pulse_events(sample_rate: f64, total: f64) -> (Vec<(f64, f32)>, f64) {
        let period = pulse_period(108.0);
        let f0 = CPU_HZ / (16.0 * (f64::from(period) + 1.0));
        let mut pulse = Pulse::new();
        pulse.set(period, 2, 15);
        let mut events = Vec::new();
        let (mut time, mut last) = (0.0, 0.0f32);
        while time < total {
            let level = nes_mix(pulse.level(), 0, 0, 0, 0);
            if level != last {
                events.push((time, level - last));
                last = level;
            }
            time += pulse.cycles_to_next() * sample_rate / CPU_HZ;
            pulse.clock();
        }
        (events, f0)
    }

    /// Renderiza los eventos en bloques de `block` muestras.
    fn render(events: &[(f64, f32)], total: usize, block: usize) -> Vec<f32> {
        let mut blip = Blip::new();
        let mut out = vec![0.0; total];
        let mut next = 0;
        for (index, chunk) in out.chunks_mut(block).enumerate() {
            let start = (index * block) as f64;
            let end = start + chunk.len() as f64;
            while next < events.len() && events[next].0 < end {
                blip.add_delta(events[next].0 - start, events[next].1);
                next += 1;
            }
            blip.read(chunk);
        }
        out
    }

    /// Magnitud de la DFT en `hz` con ventana de Hann.
    fn goertzel(signal: &[f32], hz: f64, sample_rate: f64) -> f64 {
        let n = signal.len();
        let (mut re, mut im) = (0.0, 0.0);
        for (i, &s) in signal.iter().enumerate() {
            let w = 0.5 - 0.5 * (2.0 * PI * i as f64 / n as f64).cos();
            let phase = 2.0 * PI * hz * i as f64 / sample_rate;
            re += f64::from(s) * w * phase.cos();
            im -= f64::from(s) * w * phase.sin();
        }
        (re * re + im * im).sqrt()
    }

    #[test]
    fn ninth_harmonic_alias_is_at_least_50_db_down() {
        for sr in [48_000.0, 44_100.0] {
            let total = sr as usize;
            let (events, f0) = pulse_events(sr, total as f64);
            let out = render(&events, total, MAX_BLOCK);
            let signal = &out[2000..];
            let alias = (sr - 9.0 * f0).abs();
            let fundamental = goertzel(signal, f0, sr);
            let folded = goertzel(signal, alias, sr);
            let db = 20.0 * (fundamental / folded).log10();
            assert!(
                db >= 50.0,
                "{sr} Hz: {db:.1} dB (f0 {f0:.2}, alias {alias:.2})"
            );
        }
    }

    #[test]
    fn output_does_not_depend_on_block_size() {
        let total = 12_000;
        let (events, _) = pulse_events(48_000.0, total as f64);
        let reference = render(&events, total, MAX_BLOCK);
        for block in [1, 7, 64, 333, 1000] {
            assert_eq!(render(&events, total, block), reference, "bloque {block}");
        }
    }
}
