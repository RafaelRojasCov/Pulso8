//! Canal de ruido del 2A03: LFSR de 15 bits con modo corto opcional.

use crate::channel::Channel;

/// Ciclos de CPU entre relojes del LFSR, por índice de periodo.
const PERIOD_CYCLES: [u16; 16] = [
    4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068,
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Noise {
    period_index: u8,
    short: bool,
    volume: u8,
    lfsr: u16,
}

impl Default for Noise {
    fn default() -> Self {
        Self {
            period_index: 0,
            short: false,
            volume: 0,
            lfsr: 1,
        }
    }
}

impl Noise {
    pub fn new() -> Self {
        Self::default()
    }

    /// Configura periodo (índice 0..=15), modo corto y volumen (0..=15).
    pub fn set(&mut self, period_index: u8, short: bool, volume: u8) {
        self.period_index = period_index & 0x0F;
        self.short = short;
        self.volume = volume.min(15);
    }
}

impl Channel for Noise {
    fn level(&self) -> u8 {
        if self.lfsr & 1 == 0 { self.volume } else { 0 }
    }

    fn cycles_to_next(&self) -> f64 {
        f64::from(PERIOD_CYCLES[usize::from(self.period_index)])
    }

    fn clock(&mut self) {
        let tap = if self.short { 6 } else { 1 };
        let feedback = (self.lfsr ^ (self.lfsr >> tap)) & 1;
        self.lfsr = (self.lfsr >> 1) | (feedback << 14);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Relojes hasta que el LFSR vuelve a su semilla 1.
    fn noise_cycle(short: bool) -> u32 {
        let mut noise = Noise::new();
        noise.set(0, short, 15);
        let mut clocks = 0;
        loop {
            noise.clock();
            clocks += 1;
            if noise.lfsr == 1 {
                return clocks;
            }
        }
    }

    #[test]
    fn long_mode_cycles_through_32767_states() {
        assert_eq!(noise_cycle(false), 32767);
    }

    #[test]
    fn short_mode_cycles_through_93_states() {
        assert_eq!(noise_cycle(true), 93);
    }

    #[test]
    fn period_index_selects_cycles_from_table() {
        let mut noise = Noise::new();
        noise.set(0, false, 15);
        assert_eq!(noise.cycles_to_next(), 4.0);
        noise.set(15, false, 15);
        assert_eq!(noise.cycles_to_next(), 4068.0);
    }

    #[test]
    fn level_is_volume_when_bit_zero_is_clear() {
        let mut noise = Noise::new();
        noise.set(0, false, 15);
        // Semilla 1: bit0 = 1, silencio.
        assert_eq!(noise.level(), 0);
        // Tras un reloj el bit0 es 0, suena el volumen.
        noise.clock();
        assert_eq!(noise.level(), 15);
    }
}
