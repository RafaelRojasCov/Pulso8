//! Exportaciones planas para el AudioWorklet. Todo el estado es estático:
//! el motor no reserva memoria mientras suena.

use core::cell::UnsafeCell;
use pulso8_engine::Spike;

pub const BLOCK_FRAMES: usize = 128;

struct State {
    engine: Option<Spike>,
    left: [f32; BLOCK_FRAMES],
    right: [f32; BLOCK_FRAMES],
}

struct Global(UnsafeCell<State>);

// SAFETY: el worklet es un único hilo; en nativo solo lo toca una prueba.
unsafe impl Sync for Global {}

static GLOBAL: Global = Global(UnsafeCell::new(State {
    engine: None,
    left: [0.0; BLOCK_FRAMES],
    right: [0.0; BLOCK_FRAMES],
}));

fn state() -> &'static mut State {
    // SAFETY: ver `unsafe impl Sync`; nunca se mantienen dos referencias a la vez.
    unsafe { &mut *GLOBAL.0.get() }
}

#[unsafe(no_mangle)]
pub extern "C" fn pulso8_init(sample_rate: f32) {
    state().engine = Some(Spike::new(sample_rate));
}

#[unsafe(no_mangle)]
pub extern "C" fn pulso8_block_frames() -> u32 {
    BLOCK_FRAMES as u32
}

/// Genera un bloque; deja los canales en `pulso8_left_ptr` y `pulso8_right_ptr`.
#[unsafe(no_mangle)]
pub extern "C" fn pulso8_render() {
    let s = state();
    if let Some(engine) = s.engine.as_mut() {
        engine.render(&mut s.left, &mut s.right);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn pulso8_left_ptr() -> *const f32 {
    state().left.as_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn pulso8_right_ptr() -> *const f32 {
    state().right.as_ptr()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exports_render_a_non_silent_block() {
        pulso8_init(48_000.0);
        pulso8_render();
        let left = unsafe { core::slice::from_raw_parts(pulso8_left_ptr(), BLOCK_FRAMES) };
        assert!(left.iter().any(|s| s.abs() > 0.05));
        assert_eq!(pulso8_block_frames() as usize, BLOCK_FRAMES);
    }
}
