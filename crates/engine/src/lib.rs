//! Motor de audio de Pulso8: emula el chip 2A03 y reproduce canciones compiladas.
//! No reserva memoria al sonar y no depende del navegador ni de Tauri.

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
