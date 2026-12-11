//! Afinación: convierte notas MIDI en periodos del 2A03.

/// Reloj de CPU del 2A03 en NTSC, en Hz.
pub const CPU_HZ: f64 = 1_789_773.0;

/// Frecuencia en Hz de una nota MIDI (69 = La4 = 440 Hz).
fn midi_hz(midi: f32) -> f64 {
    440.0 * ((f64::from(midi) - 69.0) / 12.0).exp2()
}

/// Periodo del canal pulso: round(CPU / (16 f) - 1), limitado a 8..=2047.
pub fn pulse_period(midi: f32) -> u16 {
    let raw = (CPU_HZ / (16.0 * midi_hz(midi)) - 1.0).round();
    raw.clamp(8.0, 2047.0) as u16
}

/// Periodo del triángulo: round(CPU / (32 f) - 1), limitado a 2..=2047.
pub fn triangle_period(midi: f32) -> u16 {
    let raw = (CPU_HZ / (32.0 * midi_hz(midi)) - 1.0).round();
    raw.clamp(2.0, 2047.0) as u16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pulse_period_matches_la4() {
        assert_eq!(pulse_period(69.0), 253);
    }

    #[test]
    fn pulse_period_matches_la1() {
        assert_eq!(pulse_period(33.0), 2033);
    }

    #[test]
    fn pulse_period_clamps_out_of_range_notes() {
        assert_eq!(pulse_period(20.0), 2047);
    }

    #[test]
    fn triangle_period_matches_la4() {
        assert_eq!(triangle_period(69.0), 126);
    }

    #[test]
    fn triangle_period_matches_la0() {
        assert_eq!(triangle_period(21.0), 2033);
    }
}
