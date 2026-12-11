//! Mezclador no lineal del 2A03 y filtros de salida.

use std::f64::consts::PI;

/// Mezcla las salidas de los cinco canales con las fórmulas no lineales del NES.
/// Pulsos 0..=15, triángulo 0..=15, ruido 0..=15, DPCM 0..=127. Resultado en 0.0..=1.0.
pub fn nes_mix(p1: u8, p2: u8, tri: u8, noise: u8, dpcm: u8) -> f32 {
    let pulses = f32::from(p1) + f32::from(p2);
    let pulse_part = if pulses == 0.0 {
        0.0
    } else {
        95.88 / (8128.0 / pulses + 100.0)
    };
    let tnd = f32::from(tri) / 8227.0 + f32::from(noise) / 12241.0 + f32::from(dpcm) / 22638.0;
    let tnd_part = if tnd == 0.0 {
        0.0
    } else {
        159.79 / (1.0 / tnd + 100.0)
    };
    pulse_part + tnd_part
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
    if v.abs() < FLUSH {
        0.0
    } else {
        v
    }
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
