//! Canal de pulso del 2A03: ocho pasos con ciclo de trabajo seleccionable.

use crate::channel::Channel;

/// Patrones de ciclo de trabajo; el paso 0 es el bit más significativo.
const DUTY_PATTERNS: [u8; 4] = [0b0100_0000, 0b0110_0000, 0b0111_1000, 0b1001_1111];

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Pulse {
    period: u16,
    duty: u8,
    volume: u8,
    step: u8,
}

impl Pulse {
    pub fn new() -> Self {
        Self::default()
    }

    /// Configura periodo, ciclo de trabajo (0..=3) y volumen (0..=15) sin tocar la fase.
    pub fn set(&mut self, period: u16, duty: u8, volume: u8) {
        self.period = period;
        self.duty = duty & 3;
        self.volume = volume.min(15);
    }

    /// Vuelve al paso 0 del ciclo.
    pub fn reset_phase(&mut self) {
        self.step = 0;
    }

    fn step_is_high(&self) -> bool {
        (DUTY_PATTERNS[usize::from(self.duty)] >> (7 - self.step)) & 1 == 1
    }
}

impl Channel for Pulse {
    fn level(&self) -> u8 {
        if self.step_is_high() { self.volume } else { 0 }
    }

    fn cycles_to_next(&self) -> f64 {
        2.0 * (f64::from(self.period) + 1.0)
    }

    fn clock(&mut self) {
        self.step = (self.step + 1) % 8;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Pasos con nivel > 0 en 8 relojes, para cada ciclo de trabajo 0..=3.
    fn high_steps_per_duty() -> [usize; 4] {
        let mut counts = [0; 4];
        for (duty, count) in counts.iter_mut().enumerate() {
            let mut pulse = Pulse::new();
            pulse.set(100, duty as u8, 15);
            for _ in 0..8 {
                if pulse.level() > 0 {
                    *count += 1;
                }
                pulse.clock();
            }
        }
        counts
    }

    #[test]
    fn high_steps_match_each_duty_cycle() {
        assert_eq!(high_steps_per_duty(), [1, 2, 4, 6]);
    }

    #[test]
    fn step_lasts_two_times_period_plus_one_cycles() {
        let mut pulse = Pulse::new();
        pulse.set(100, 2, 15);
        assert_eq!(pulse.cycles_to_next(), 202.0);
    }

    #[test]
    fn reset_phase_returns_to_step_zero() {
        let mut pulse = Pulse::new();
        pulse.set(100, 0, 15);
        pulse.clock();
        assert_eq!(pulse.level(), 15);
        pulse.reset_phase();
        assert_eq!(pulse.level(), 0);
    }

    #[test]
    fn set_does_not_change_phase() {
        let mut pulse = Pulse::new();
        pulse.set(100, 0, 15);
        pulse.clock();
        pulse.set(200, 0, 7);
        assert_eq!(pulse.level(), 7);
    }

    #[test]
    fn duty_and_volume_are_masked_or_clamped() {
        let mut pulse = Pulse::new();
        pulse.set(100, 7, 99);
        // duty 7 & 3 = 3 (seis pasos altos); volumen acotado a 15.
        let mut high = 0;
        let mut max_level = 0;
        for _ in 0..8 {
            max_level = max_level.max(pulse.level());
            if pulse.level() > 0 {
                high += 1;
            }
            pulse.clock();
        }
        assert_eq!(high, 6);
        assert_eq!(max_level, 15);
    }
}
