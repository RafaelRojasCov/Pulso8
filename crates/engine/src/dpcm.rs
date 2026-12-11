//! Canal DPCM del 2A03: reproduce bits de una muestra y ajusta un nivel de 7 bits.

use crate::channel::Channel;

/// Bytes máximos de muestra que se copian al buffer interno.
pub const SAMPLE_CAPACITY: usize = 4081;

/// Ciclos de CPU por bit, por índice de velocidad.
const RATE_CYCLES: [u16; 16] = [
    428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 84, 72, 54,
];

#[derive(Debug, Clone)]
pub struct Dpcm {
    buffer: [u8; SAMPLE_CAPACITY],
    len: usize,
    byte_pos: usize,
    bit: u8,
    rate_index: u8,
    level: u8,
    playing: bool,
}

impl Default for Dpcm {
    fn default() -> Self {
        Self::new()
    }
}

impl Dpcm {
    pub fn new() -> Self {
        Self {
            buffer: [0; SAMPLE_CAPACITY],
            len: 0,
            byte_pos: 0,
            bit: 0,
            rate_index: 0,
            level: 0,
            playing: false,
        }
    }

    /// Copia la muestra (truncada a `SAMPLE_CAPACITY`) y empieza desde su primer bit.
    /// El nivel actual se conserva.
    pub fn start(&mut self, sample: &[u8], rate_index: u8) {
        let len = sample.len().min(SAMPLE_CAPACITY);
        self.buffer[..len].copy_from_slice(&sample[..len]);
        self.len = len;
        self.byte_pos = 0;
        self.bit = 0;
        self.rate_index = rate_index & 0x0F;
        self.playing = len > 0;
    }

    /// Detiene la reproducción; el nivel se conserva.
    pub fn stop(&mut self) {
        self.playing = false;
    }

    /// Fija el nivel actual (0..=127).
    pub fn set_level(&mut self, level: u8) {
        self.level = level.min(127);
    }

    pub fn is_playing(&self) -> bool {
        self.playing
    }
}

impl Channel for Dpcm {
    fn level(&self) -> u8 {
        self.level
    }

    fn cycles_to_next(&self) -> f64 {
        if self.playing {
            f64::from(RATE_CYCLES[usize::from(self.rate_index)])
        } else {
            f64::INFINITY
        }
    }

    fn clock(&mut self) {
        if !self.playing {
            return;
        }
        let bit_set = (self.buffer[self.byte_pos] >> self.bit) & 1 == 1;
        let next = if bit_set {
            self.level.checked_add(2)
        } else {
            self.level.checked_sub(2)
        };
        if let Some(next) = next.filter(|v| *v <= 127) {
            self.level = next;
        }
        self.bit += 1;
        if self.bit == 8 {
            self.bit = 0;
            self.byte_pos += 1;
            if self.byte_pos == self.len {
                self.playing = false;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nivel final tras reproducir `sample` desde 64 a la velocidad 0.
    fn dpcm_after(sample: &[u8]) -> u8 {
        let mut dpcm = Dpcm::new();
        dpcm.set_level(64);
        dpcm.start(sample, 0);
        while dpcm.is_playing() {
            dpcm.clock();
        }
        dpcm.level()
    }

    #[test]
    fn all_ones_byte_raises_level_by_sixteen() {
        assert_eq!(dpcm_after(&[0xFF]), 80);
    }

    #[test]
    fn level_holds_after_sample_finishes() {
        let mut dpcm = Dpcm::new();
        dpcm.set_level(64);
        dpcm.start(&[0xFF], 0);
        while dpcm.is_playing() {
            dpcm.clock();
        }
        assert_eq!(dpcm.cycles_to_next(), f64::INFINITY);
        dpcm.clock();
        assert_eq!(dpcm.level(), 80);
    }

    #[test]
    fn all_zero_byte_lowers_level_by_sixteen() {
        assert_eq!(dpcm_after(&[0x00]), 48);
    }

    #[test]
    fn bits_are_read_least_significant_first() {
        // Primer bit 1 (+2), siete bits 0 (-14): 64 + 2 - 14 = 52.
        assert_eq!(dpcm_after(&[0x01]), 52);
    }

    #[test]
    fn step_past_ceiling_is_skipped() {
        let mut dpcm = Dpcm::new();
        dpcm.set_level(126);
        dpcm.start(&[0xFF], 0);
        while dpcm.is_playing() {
            dpcm.clock();
        }
        assert_eq!(dpcm.level(), 126);
    }

    #[test]
    fn start_keeps_current_level() {
        let mut dpcm = Dpcm::new();
        dpcm.set_level(40);
        dpcm.start(&[0x00], 0);
        assert_eq!(dpcm.level(), 40);
    }

    #[test]
    fn stop_freezes_playback() {
        let mut dpcm = Dpcm::new();
        dpcm.set_level(64);
        dpcm.start(&[0xFF, 0xFF], 0);
        dpcm.clock();
        dpcm.stop();
        let level = dpcm.level();
        assert!(!dpcm.is_playing());
        assert_eq!(dpcm.cycles_to_next(), f64::INFINITY);
        dpcm.clock();
        assert_eq!(dpcm.level(), level);
    }

    #[test]
    fn rate_index_selects_cycles_per_bit() {
        let mut dpcm = Dpcm::new();
        dpcm.start(&[0xFF], 0);
        assert_eq!(dpcm.cycles_to_next(), 428.0);
        dpcm.start(&[0xFF], 15);
        assert_eq!(dpcm.cycles_to_next(), 54.0);
    }

    #[test]
    fn samples_longer_than_buffer_are_truncated() {
        let sample = vec![0xFFu8; SAMPLE_CAPACITY + 100];
        let mut dpcm = Dpcm::new();
        dpcm.start(&sample, 0);
        let mut clocks = 0usize;
        while dpcm.is_playing() {
            dpcm.clock();
            clocks += 1;
        }
        assert_eq!(clocks, SAMPLE_CAPACITY * 8);
    }
}
