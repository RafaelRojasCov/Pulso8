//! Interfaz común de los cinco canales del 2A03.

/// Un canal del chip: nivel actual y tiempo hasta su próximo cambio.
pub trait Channel {
    /// Nivel de salida actual: 0..=15, o 0..=127 en DPCM.
    fn level(&self) -> u8;
    /// Ciclos de CPU hasta el próximo cambio; infinito si no volverá a cambiar.
    fn cycles_to_next(&self) -> f64;
    /// Avanza un paso del canal.
    fn clock(&mut self);
}
