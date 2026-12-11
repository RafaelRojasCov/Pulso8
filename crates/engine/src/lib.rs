//! Motor desechable de la fase 0: pulso al 25 % en arpegio Do-Mi-Sol más ruido.
//! Se sustituye por el motor real en la tarea 5. No reserva memoria al sonar.

pub mod blip;
pub mod channel;
pub mod dpcm;
pub mod engine;
pub mod macros;
pub mod mixer;
pub mod noise;
pub mod pulse;
pub mod song;
pub mod triangle;
pub mod tuning;
pub mod voice;

pub use engine::Engine;
pub use song::{MAX_WORDS, SongError};

const NOTE_SECONDS: f64 = 0.15;
const ARPEGGIO_HZ: [f64; 3] = [523.25, 659.25, 783.99]; // Do5, Mi5, Sol5
const PULSE_DUTY: f64 = 0.25;
const PULSE_GAIN: f32 = 0.15;
const NOISE_GAIN: f32 = 0.12;
const NOISE_SECONDS: f64 = 0.04;

pub struct Spike {
    sample_rate: f64,
    /// Muestras generadas desde el principio.
    frame: u64,
    pulse_phase: f64,
    lfsr: u16,
    /// Salida del ruido, se renueva a 1/8 del ritmo de muestreo.
    noise_hold: f32,
}

impl Spike {
    pub fn new(sample_rate: f32) -> Self {
        Self {
            sample_rate: f64::from(sample_rate),
            frame: 0,
            pulse_phase: 0.0,
            lfsr: 1,
            noise_hold: 0.0,
        }
    }

    /// Rellena ambos canales con la misma señal (centro).
    pub fn render(&mut self, left: &mut [f32], right: &mut [f32]) {
        let note_frames = (NOTE_SECONDS * self.sample_rate) as u64;
        let noise_frames = NOISE_SECONDS * self.sample_rate;
        for (l, r) in left.iter_mut().zip(right.iter_mut()) {
            let note_index = self.frame / note_frames;
            let into_note = (self.frame % note_frames) as f64;
            let hz = ARPEGGIO_HZ[(note_index % 3) as usize];

            self.pulse_phase += hz / self.sample_rate;
            self.pulse_phase -= self.pulse_phase.floor();
            let square = if self.pulse_phase < PULSE_DUTY {
                1.0
            } else {
                -1.0
            };
            let pulse = square * PULSE_GAIN;

            if self.frame.is_multiple_of(6) {
                let bit = (self.lfsr ^ (self.lfsr >> 1)) & 1;
                self.lfsr = (self.lfsr >> 1) | (bit << 14);
                self.noise_hold = if self.lfsr & 1 == 0 { 1.0 } else { -1.0 };
            }
            let decay = (1.0 - into_note / noise_frames).max(0.0) as f32;
            let noise = self.noise_hold * decay * NOISE_GAIN;

            let sample = pulse + noise;
            *l = sample;
            *r = sample;
            self.frame += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render_seconds(sample_rate: f32, chunk: usize) -> Vec<f32> {
        let mut spike = Spike::new(sample_rate);
        let total = sample_rate as usize;
        let mut out = Vec::with_capacity(total);
        let (mut l, mut r) = (vec![0.0; chunk], vec![0.0; chunk]);
        while out.len() < total {
            spike.render(&mut l, &mut r);
            assert_eq!(l, r);
            out.extend_from_slice(&l);
        }
        out
    }

    #[test]
    fn sounds_at_both_sample_rates() {
        for rate in [44_100.0, 48_000.0] {
            let out = render_seconds(rate, 128);
            let peak = out.iter().fold(0.0_f32, |p, s| p.max(s.abs()));
            assert!(out.iter().all(|s| s.is_finite()));
            assert!(peak > 0.1, "demasiado bajo a {rate} Hz: {peak}");
            assert!(peak <= 1.0, "satura a {rate} Hz: {peak}");
        }
    }

    #[test]
    fn output_does_not_depend_on_block_size() {
        assert_eq!(render_seconds(48_000.0, 128), render_seconds(48_000.0, 100));
    }
}
