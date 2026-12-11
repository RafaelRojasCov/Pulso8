//! Canal triangular del 2A03: 32 pasos de 15 a 0 y de vuelta a 15.

use crate::channel::Channel;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Triangle {
    period: u16,
    on: bool,
    step: u8,
}

impl Triangle {
    pub fn new() -> Self {
        Self::default()
    }

    /// Configura periodo y encendido. Apagado, el contador se detiene y el nivel se conserva.
    pub fn set(&mut self, period: u16, on: bool) {
        self.period = period;
        self.on = on;
    }
}

impl Channel for Triangle {
    fn level(&self) -> u8 {
        if self.step < 16 {
            15 - self.step
        } else {
            self.step - 16
        }
    }

    fn cycles_to_next(&self) -> f64 {
        if self.on {
            f64::from(self.period) + 1.0
        } else {
            f64::INFINITY
        }
    }

    fn clock(&mut self) {
        if self.on {
            self.step = (self.step + 1) % 32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn walks_down_to_zero_then_back_up_over_32_steps() {
        let mut triangle = Triangle::new();
        triangle.set(100, true);
        let mut levels = Vec::new();
        for _ in 0..32 {
            levels.push(triangle.level());
            triangle.clock();
        }
        let expected: Vec<u8> = (0..16).rev().chain(0..16).collect();
        assert_eq!(levels, expected);
    }

    #[test]
    fn cycles_to_next_is_period_plus_one() {
        let mut triangle = Triangle::new();
        triangle.set(126, true);
        assert_eq!(triangle.cycles_to_next(), 127.0);
    }

    #[test]
    fn off_triangle_holds_its_last_level() {
        let mut triangle = Triangle::new();
        triangle.set(100, true);
        for _ in 0..5 {
            triangle.clock();
        }
        let level_before_off = triangle.level();
        triangle.set(100, false);
        for _ in 0..10 {
            triangle.clock();
        }
        let level_after_off = triangle.level();
        assert_eq!(level_before_off, level_after_off);
    }
}
