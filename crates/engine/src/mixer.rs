//! Mezclador no lineal del 2A03 y filtros de salida.

use std::f64::consts::PI;

/// Mezcla las salidas de los cinco canales con las fórmulas no lineales del NES.
/// Pulsos 0..=15, triángulo 0..=15, ruido 0..=15, DPCM 0..=127. Resultado en 0.0..=1.0.
pub fn nes_mix(p1: u8, p2: u8, tri: u8, noise: u8, dpcm: u8) -> f32 {
    nes_mix_levels([p1, p2, tri, noise, dpcm].map(f32::from))
}

/// Como `nes_mix`, con el nivel de cada canal multiplicado por su volumen (0.0..=1.0), en el
/// orden pulso 1, pulso 2, triángulo, ruido y DPCM. Con volumen 1 da exactamente lo mismo que
/// `nes_mix`: multiplicar por 1 no cambia ningún valor de coma flotante.
pub fn nes_mix_gained(levels: [u8; 5], volumes: [f32; 5]) -> f32 {
    let mut scaled = [0.0; 5];
    for (out, (level, volume)) in scaled.iter_mut().zip(levels.into_iter().zip(volumes)) {
        *out = f32::from(level) * volume;
    }
    nes_mix_levels(scaled)
}

/// Las fórmulas del NES con niveles que pueden tener decimales.
fn nes_mix_levels([p1, p2, tri, noise, dpcm]: [f32; 5]) -> f32 {
    let pulses = p1 + p2;
    let pulse_part = if pulses == 0.0 {
        0.0
    } else {
        95.88 / (8128.0 / pulses + 100.0)
    };
    let tnd = tri / 8227.0 + noise / 12241.0 + dpcm / 22638.0;
    let tnd_part = if tnd == 0.0 {
        0.0
    } else {
        159.79 / (1.0 / tnd + 100.0)
    };
    pulse_part + tnd_part
}

/// Volumen de un canal que cambia sin saltos: va en línea recta hasta el valor pedido en el
/// número de muestras que se le diga, y llega a él exacto. No reserva memoria.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Fader {
    value: f32,
    target: f32,
    step: f32,
    left: u32,
}

impl Default for Fader {
    fn default() -> Self {
        Self::new()
    }
}

impl Fader {
    /// Empieza a volumen 1, el de siempre.
    pub const fn new() -> Self {
        Self {
            value: 1.0,
            target: 1.0,
            step: 0.0,
            left: 0,
        }
    }

    pub fn value(&self) -> f32 {
        self.value
    }

    pub fn target(&self) -> f32 {
        self.target
    }

    /// Va hacia `target` en `samples` muestras, desde donde esté ahora.
    pub fn glide(&mut self, target: f32, samples: u32) {
        if samples == 0 {
            self.snap(target);
            return;
        }
        self.target = target;
        self.step = (target - self.value) / samples as f32;
        self.left = samples;
    }

    /// Salta a `target` sin fundido.
    pub fn snap(&mut self, target: f32) {
        self.value = target;
        self.target = target;
        self.left = 0;
    }

    /// Avanza una muestra. Devuelve verdadero si el valor ha cambiado.
    pub fn advance(&mut self) -> bool {
        if self.left == 0 {
            return false;
        }
        self.left -= 1;
        self.value = if self.left == 0 {
            self.target
        } else {
            self.value + self.step
        };
        true
    }
}

/// Carácter de la salida: limpia o con el filtrado de un televisor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Output {
    /// Pasoaltos de 5 Hz y pasobajos de 14 kHz.
    Clean,
    /// Pasoaltos de 90 y 440 Hz y pasobajos de 14 kHz.
    Tv,
}

/// Valores por debajo de este umbral se tratan como cero (evita números subnormales).
const FLUSH: f64 = 1e-18;

fn flush(v: f64) -> f64 {
    if v.abs() < FLUSH { 0.0 } else { v }
}

/// Prefiltro bilineal con deformación de frecuencia: `k = tan(pi fc / fs)` da -3 dB exactos en `fc`.
fn prewarp(sample_rate: f64, cutoff: f64) -> f64 {
    (PI * cutoff / sample_rate).tan()
}

/// Pasoaltos de primer orden (transformada bilineal).
#[derive(Debug, Clone, Copy)]
struct HighPass {
    gain: f64,
    feedback: f64,
    x1: f64,
    y1: f64,
}

impl HighPass {
    fn new(sample_rate: f64, cutoff: f64) -> Self {
        let k = prewarp(sample_rate, cutoff);
        Self {
            gain: 1.0 / (1.0 + k),
            feedback: (1.0 - k) / (1.0 + k),
            x1: 0.0,
            y1: 0.0,
        }
    }

    fn process(&mut self, x: f64) -> f64 {
        let y = flush(self.gain * (x - self.x1) + self.feedback * self.y1);
        self.x1 = x;
        self.y1 = y;
        y
    }
}

/// Pasobajos de primer orden (transformada bilineal).
#[derive(Debug, Clone, Copy)]
struct LowPass {
    gain: f64,
    feedback: f64,
    x1: f64,
    y1: f64,
}

impl LowPass {
    fn new(sample_rate: f64, cutoff: f64) -> Self {
        let k = prewarp(sample_rate, cutoff);
        Self {
            gain: k / (1.0 + k),
            feedback: (1.0 - k) / (1.0 + k),
            x1: 0.0,
            y1: 0.0,
        }
    }

    fn process(&mut self, x: f64) -> f64 {
        let y = flush(self.gain * (x + self.x1) + self.feedback * self.y1);
        self.x1 = x;
        self.y1 = y;
        y
    }
}

/// Cadena de filtros de primer orden de la salida. No reserva memoria.
#[derive(Debug, Clone, Copy)]
pub struct OutputFilter {
    high: [HighPass; 2],
    high_count: usize,
    low: LowPass,
}

impl OutputFilter {
    pub fn new(sample_rate: f32, output: Output) -> Self {
        let sr = f64::from(sample_rate);
        let (cuts, high_count) = match output {
            Output::Clean => ([5.0, 0.0], 1),
            Output::Tv => ([90.0, 440.0], 2),
        };
        let stage = |c: f64| HighPass::new(sr, if c > 0.0 { c } else { 1.0 });
        Self {
            high: [stage(cuts[0]), stage(cuts[1])],
            high_count,
            low: LowPass::new(sr, 14_000.0),
        }
    }

    /// Olvida lo que había pasado por los filtros: la salida vuelve a empezar desde el silencio.
    pub fn reset(&mut self) {
        for stage in &mut self.high {
            stage.x1 = 0.0;
            stage.y1 = 0.0;
        }
        self.low.x1 = 0.0;
        self.low.y1 = 0.0;
    }

    pub fn process(&mut self, x: f32) -> f32 {
        let mut v = f64::from(x);
        for stage in &mut self.high[..self.high_count] {
            v = stage.process(v);
        }
        self.low.process(v) as f32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_volume_mixes_exactly_like_the_chip() {
        for p1 in 0..16 {
            for p2 in 0..16 {
                for tri in 0..16 {
                    for noise in 0..16 {
                        for dpcm in (0..128).step_by(3).chain([127]) {
                            let levels = [p1, p2, tri, noise, dpcm];
                            let plain = nes_mix(p1, p2, tri, noise, dpcm);
                            let gained = nes_mix_gained(levels, [1.0; 5]);
                            assert_eq!(plain.to_bits(), gained.to_bits(), "{levels:?}");
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn zero_volume_takes_the_channel_out_of_the_mix() {
        assert_eq!(nes_mix_gained([15, 15, 15, 15, 127], [0.0; 5]), 0.0);
        let without_pulse = nes_mix(0, 9, 15, 4, 60);
        let gained = nes_mix_gained([15, 9, 15, 4, 60], [0.0, 1.0, 1.0, 1.0, 1.0]);
        assert_eq!(gained, without_pulse);
        // Medio volumen es medio nivel, con la curva no lineal del chip.
        let half = nes_mix_gained([0, 0, 15, 0, 0], [1.0, 1.0, 0.5, 1.0, 1.0]);
        assert_eq!(half, 159.79 / (1.0 / (7.5 / 8227.0) + 100.0));
    }

    #[test]
    fn fader_glides_in_a_straight_line_and_lands_exactly() {
        let mut fader = Fader::new();
        assert!(!fader.advance());
        fader.glide(0.3, 4);
        let values: Vec<f32> = (0..6)
            .map(|_| {
                fader.advance();
                fader.value()
            })
            .collect();
        assert!((values[0] - 0.825).abs() < 1e-6 && (values[1] - 0.65).abs() < 1e-6);
        assert_eq!(&values[3..], &[0.3, 0.3, 0.3]);
        assert!(!fader.advance());
        // A medio camino, otro valor sale desde donde está.
        fader.glide(1.0, 10);
        fader.advance();
        fader.glide(0.0, 2);
        fader.advance();
        assert!((fader.value() - 0.185).abs() < 1e-6);
        fader.advance();
        assert_eq!(fader.value(), 0.0);
        fader.glide(0.5, 0);
        assert_eq!((fader.value(), fader.target()), (0.5, 0.5));
        fader.snap(1.0);
        assert!(!fader.advance());
        assert_eq!(fader.value(), 1.0);
    }

    #[test]
    fn mix_matches_nes_reference_levels() {
        assert!((nes_mix(15, 15, 0, 0, 0) - 0.25848).abs() < 1e-4);
        assert!((nes_mix(0, 0, 15, 15, 127) - 0.74152).abs() < 1e-4);
        assert_eq!(nes_mix(0, 0, 0, 0, 0), 0.0);
    }

    /// Pérdida en dB de una senoide tras el filtro, medida con el RMS tras asentarse.
    fn gain_db(output: Output, hz: f64, sample_rate: f32) -> f64 {
        let mut filter = OutputFilter::new(sample_rate, output);
        let sr = f64::from(sample_rate);
        let total = (sr * 2.0) as usize;
        let (mut sum_in, mut sum_out) = (0.0, 0.0);
        for n in 0..total {
            let x = (2.0 * PI * hz * n as f64 / sr).sin() as f32;
            let y = filter.process(x);
            if n >= total / 2 {
                sum_in += f64::from(x) * f64::from(x);
                sum_out += f64::from(y) * f64::from(y);
            }
        }
        10.0 * (sum_out / sum_in).log10()
    }

    #[test]
    fn clean_keeps_55_hz_and_tv_attenuates_it() {
        for sr in [44_100.0, 48_000.0] {
            assert!(gain_db(Output::Clean, 55.0, sr) > -1.0);
            assert!(gain_db(Output::Tv, 55.0, sr) < -12.0);
        }
    }

    /// Ganancia en dB de un filtro individual a su propia frecuencia de corte.
    fn gain_at(mut process: impl FnMut(f64) -> f64, hz: f64, sample_rate: f64) -> f64 {
        let total = (sample_rate * 2.0) as usize;
        let (mut sum_in, mut sum_out) = (0.0, 0.0);
        for n in 0..total {
            let x = (2.0 * PI * hz * n as f64 / sample_rate).sin();
            let y = process(x);
            if n >= total / 2 {
                sum_in += x * x;
                sum_out += y * y;
            }
        }
        10.0 * (sum_out / sum_in).log10()
    }

    #[test]
    fn every_filter_is_3_db_down_at_its_cutoff() {
        for sr in [44_100.0, 48_000.0] {
            let mut low = LowPass::new(sr, 14_000.0);
            let db = gain_at(|x| low.process(x), 14_000.0, sr);
            assert!(
                (db + 3.0).abs() < 0.5,
                "pasobajos 14 kHz a {sr}: {db:.2} dB"
            );
            for cutoff in [5.0, 90.0, 440.0] {
                let mut high = HighPass::new(sr, cutoff);
                let db = gain_at(|x| high.process(x), cutoff, sr);
                assert!(
                    (db + 3.0).abs() < 0.5,
                    "pasoaltos {cutoff} Hz a {sr}: {db:.2} dB"
                );
            }
        }
    }

    #[test]
    fn silence_stays_exactly_zero_after_a_decay() {
        let mut filter = OutputFilter::new(48_000.0, Output::Tv);
        filter.process(1.0);
        let mut last = 1.0;
        for _ in 0..200_000 {
            last = filter.process(0.0);
        }
        assert_eq!(last, 0.0);
    }
}
