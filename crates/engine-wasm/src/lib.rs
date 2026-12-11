//! Exportaciones planas (`extern "C"`, sin wasm-bindgen) para el AudioWorklet y el motor
//! sin conexión. Hay un único motor global; todas las exportaciones son seguras de llamar
//! antes de `p8_init` y con argumentos fuera de rango.
//!
//! El estado vive en estáticos y solo se toca con punteros crudos dentro de cada
//! exportación: nunca se entrega un `&'static mut`.

use core::cell::UnsafeCell;
use core::ptr::addr_of_mut;
use pulso8_engine::{Engine, MAX_WORDS, SongError};

/// Máximo de muestras por llamada a `p8_render`.
pub const MAX_FRAMES: usize = 1024;
const SCOPE_LEN: usize = 256;
const TRACKS: usize = 16;

const ERR_NOT_INIT: i32 = -6;

struct Shared {
    engine: Option<Engine>,
    song: [i32; MAX_WORDS],
    left: [f32; MAX_FRAMES],
    right: [f32; MAX_FRAMES],
    silent_scope: [f32; SCOPE_LEN],
}

struct Global(UnsafeCell<Shared>);

// SAFETY: el worklet y el motor sin conexión usan un único hilo de wasm; en nativo solo
// lo toca una prueba con exclusión mutua.
unsafe impl Sync for Global {}

static GLOBAL: Global = Global(UnsafeCell::new(Shared {
    engine: None,
    song: [0; MAX_WORDS],
    left: [0.0; MAX_FRAMES],
    right: [0.0; MAX_FRAMES],
    silent_scope: [0.0; SCOPE_LEN],
}));

fn shared() -> *mut Shared {
    GLOBAL.0.get()
}

/// Ejecuta `f` con el motor, si existe. La referencia no sale de la llamada.
fn with_engine<R>(f: impl FnOnce(&mut Engine) -> R) -> Option<R> {
    // SAFETY: un solo hilo; la referencia vive solo dentro de `f`, que no vuelve a entrar
    // en ninguna exportación.
    unsafe { (*addr_of_mut!((*shared()).engine)).as_mut().map(f) }
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_init(sample_rate: f32) {
    // SAFETY: ver `with_engine`.
    unsafe { *addr_of_mut!((*shared()).engine) = Some(Engine::new(sample_rate)) };
}

/// Donde el llamador escribe las palabras de la canción antes de `p8_load_song`.
#[unsafe(no_mangle)]
pub extern "C" fn p8_song_ptr() -> *mut i32 {
    // SAFETY: solo se calcula la dirección.
    unsafe { addr_of_mut!((*shared()).song).cast() }
}

/// Capacidad, en palabras, del búfer de `p8_song_ptr`.
#[unsafe(no_mangle)]
pub extern "C" fn p8_song_capacity() -> i32 {
    MAX_WORDS as i32
}

/// Carga la canción de las primeras `words` palabras del búfer. Devuelve 0 si va bien o
/// un número negativo distinto por cada `SongError` (-1 a -5); -6 si no hay motor.
/// Si falla, sigue sonando la canción anterior.
#[unsafe(no_mangle)]
pub extern "C" fn p8_load_song(words: i32) -> i32 {
    let Ok(count) = usize::try_from(words) else {
        return error_code(SongError::Truncated);
    };
    if count > MAX_WORDS {
        return error_code(SongError::TooLarge);
    }
    // SAFETY: `count <= MAX_WORDS`; la porción solo se lee dentro de `load_song`.
    let song: &[i32] = unsafe { core::slice::from_raw_parts(p8_song_ptr(), count) };
    match with_engine(|engine| engine.load_song(song)) {
        None => ERR_NOT_INIT,
        Some(Ok(())) => 0,
        Some(Err(error)) => error_code(error),
    }
}

fn error_code(error: SongError) -> i32 {
    match error {
        SongError::BadMagic => -1,
        SongError::BadVersion => -2,
        SongError::Truncated => -3,
        SongError::TooLarge => -4,
        SongError::BadValue => -5,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_play(tick: f64) {
    with_engine(|engine| engine.play(tick));
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_stop() {
    with_engine(|engine| engine.stop());
}

/// Pausa: se queda en la posición actual y se calla con un fundido corto.
#[unsafe(no_mangle)]
pub extern "C" fn p8_pause() {
    with_engine(|engine| engine.pause());
}

/// Sigue desde donde se pausó (nada si no estaba en pausa).
#[unsafe(no_mangle)]
pub extern "C" fn p8_resume() {
    with_engine(|engine| engine.resume());
}

/// Salta a `tick`: en pausa o parado, deja la pausa ahí; sonando, se calla con un fundido corto y
/// sigue desde ahí. Se acota al patrón.
#[unsafe(no_mangle)]
pub extern "C" fn p8_seek(tick: f64) {
    with_engine(|engine| engine.seek(tick));
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_is_paused() -> i32 {
    i32::from(with_engine(|engine| engine.is_paused()).unwrap_or(false))
}

/// Posición en ticks.
#[unsafe(no_mangle)]
pub extern "C" fn p8_position() -> f64 {
    with_engine(|engine| engine.position()).unwrap_or(0.0)
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_is_playing() -> i32 {
    i32::from(with_engine(|engine| engine.is_playing()).unwrap_or(false))
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_preview(track: i32, instrument: i32, pitch: i32, velocity: i32) {
    let (Ok(track), Ok(instrument)) = (usize::try_from(track), usize::try_from(instrument)) else {
        return;
    };
    with_engine(|engine| engine.preview(track, instrument, pitch, velocity));
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_preview_off() {
    with_engine(|engine| engine.preview_off());
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_left_ptr() -> *const f32 {
    // SAFETY: solo se calcula la dirección.
    unsafe { addr_of_mut!((*shared()).left).cast::<f32>().cast_const() }
}

#[unsafe(no_mangle)]
pub extern "C" fn p8_right_ptr() -> *const f32 {
    // SAFETY: solo se calcula la dirección.
    unsafe { addr_of_mut!((*shared()).right).cast::<f32>().cast_const() }
}

/// Genera `frames` muestras (máximo 1024; lo que sobre se ignora) en los dos búferes.
/// Sin motor, los deja en silencio.
#[unsafe(no_mangle)]
pub extern "C" fn p8_render(frames: i32) {
    let frames = usize::try_from(frames).unwrap_or(0).min(MAX_FRAMES);
    // SAFETY: `frames <= MAX_FRAMES`; los búferes solo se tocan aquí y en las lecturas del llamador.
    let (left, right) = unsafe {
        (
            core::slice::from_raw_parts_mut(p8_left_ptr().cast_mut(), frames),
            core::slice::from_raw_parts_mut(p8_right_ptr().cast_mut(), frames),
        )
    };
    if with_engine(|engine| engine.render(left, right)).is_none() {
        left.fill(0.0);
        right.fill(0.0);
    }
}

/// Apunta a 256 `f32` con la onda de la pista (silencio si no existe).
#[unsafe(no_mangle)]
pub extern "C" fn p8_scope_ptr(track: i32) -> *const f32 {
    let track = usize::try_from(track).ok().filter(|&t| t < TRACKS);
    let scope = track.and_then(|track| with_engine(|engine| engine.scope(track).as_ptr()));
    // SAFETY: solo se calcula la dirección.
    scope.unwrap_or(unsafe {
        addr_of_mut!((*shared()).silent_scope)
            .cast::<f32>()
            .cast_const()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    /// El motor es global: las pruebas no pueden correr a la vez.
    static LOCK: Mutex<()> = Mutex::new(());

    const HEADER: usize = 16;
    const MAGIC: i32 = 0x5055_4c38;

    /// Una pista de pulso, un instrumento constante y una nota de un compás de 4/4.
    fn one_note_song() -> Vec<i32> {
        let mut words = vec![0; HEADER];
        words[0] = MAGIC;
        words[1] = 2;
        words[2] = 12_000;
        words[4] = 384;
        words[5] = 1;
        words[6] = 1;
        words[7] = 1;
        words[9] = 2;
        // Pulso al 100 %.
        words.extend([0, 100, 0, 0]);
        // Cuatro secuencias de 32 pasos: volumen 15, el resto en 0.
        for sequence in 0..4 {
            let mut macro_words = vec![0; 35];
            macro_words[0] = 1;
            macro_words[1] = -1;
            macro_words[2] = -1;
            if sequence == 0 {
                macro_words[3] = 15;
            }
            words.extend(macro_words);
        }
        words.extend([-1, 0, 0, 0]);
        words.extend([0, 0, 96, 72, 15, 0]);
        words
    }

    fn write_song(words: &[i32]) -> i32 {
        let ptr = p8_song_ptr();
        for (i, word) in words.iter().enumerate() {
            unsafe { ptr.add(i).write(*word) };
        }
        p8_load_song(words.len() as i32)
    }

    fn peak(frames: usize) -> f32 {
        let left = unsafe { core::slice::from_raw_parts(p8_left_ptr(), frames) };
        left.iter().fold(0.0, |p: f32, s| p.max(s.abs()))
    }

    #[test]
    fn exports_are_safe_before_init() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        // El motor global puede venir de otra prueba: se prueba el camino sin motor aparte.
        unsafe { *addr_of_mut!((*shared()).engine) = None };
        assert_eq!(p8_load_song(0), ERR_NOT_INIT);
        p8_play(0.0);
        p8_stop();
        p8_pause();
        p8_resume();
        p8_seek(100.0);
        p8_preview(0, 0, 60, 15);
        p8_preview_off();
        assert_eq!(p8_position(), 0.0);
        assert_eq!(p8_is_playing(), 0);
        assert_eq!(p8_is_paused(), 0);
        p8_render(2000);
        assert_eq!(peak(MAX_FRAMES), 0.0);
        let scope = unsafe { core::slice::from_raw_parts(p8_scope_ptr(0), SCOPE_LEN) };
        assert!(scope.iter().all(|s| *s == 0.0));
    }

    #[test]
    fn plays_a_song_and_rejects_bad_input() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        p8_init(48_000.0);
        assert_eq!(p8_song_capacity() as usize, MAX_WORDS);
        assert_eq!(write_song(&one_note_song()), 0);
        p8_play(0.0);
        assert_eq!(p8_is_playing(), 1);
        p8_render(1024);
        p8_render(1024);
        assert!(peak(1024) > 0.01);
        assert!(p8_position() > 0.0);

        // Errores distintos, sin romper la canción actual.
        assert_eq!(p8_load_song(3), -3);
        assert_eq!(p8_load_song(-1), -3);
        let mut bad_magic = one_note_song();
        bad_magic[0] = 7;
        assert_eq!(write_song(&bad_magic), -1);
        assert_eq!(p8_load_song(MAX_WORDS as i32 + 1), -4);
        let mut bad_version = one_note_song();
        bad_version[1] = 99;
        assert_eq!(write_song(&bad_version), -2);
        assert_eq!(p8_is_playing(), 1);

        // Argumentos fuera de rango.
        p8_preview(-1, 0, 60, 15);
        p8_preview(99, 99, 60, 15);
        p8_render(-5);
        p8_render(1_000_000);
        for track in [-1, 16, 1000, i32::MAX] {
            let scope = unsafe { core::slice::from_raw_parts(p8_scope_ptr(track), SCOPE_LEN) };
            assert!(scope.iter().all(|s| *s == 0.0));
        }
        let scope = unsafe { core::slice::from_raw_parts(p8_scope_ptr(0), SCOPE_LEN) };
        assert!(scope.iter().all(|s| (0.0..=1.0).contains(s)));

        p8_stop();
        assert_eq!(p8_is_playing(), 0);
    }

    #[test]
    fn pauses_resumes_and_stops_from_pause() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        p8_init(48_000.0);
        assert_eq!(write_song(&one_note_song()), 0);
        p8_play(0.0);
        p8_render(1024);
        p8_pause();
        let at = p8_position();
        assert!(at > 0.0);
        assert_eq!((p8_is_playing(), p8_is_paused()), (0, 1));
        p8_render(1024);
        p8_render(1024);
        assert_eq!(p8_position(), at);
        assert_eq!(peak(1024), 0.0);
        p8_resume();
        assert_eq!((p8_is_playing(), p8_is_paused()), (1, 0));
        p8_render(1024);
        assert!(p8_position() > at);
        p8_pause();
        p8_stop();
        assert_eq!((p8_is_playing(), p8_is_paused()), (0, 0));
        assert_eq!(p8_position(), 0.0);
    }

    #[test]
    fn seeks_while_stopped_paused_and_playing() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        p8_init(48_000.0);
        assert_eq!(write_song(&one_note_song()), 0);
        // Parado: queda en pausa en ese punto.
        p8_seek(100.0);
        assert_eq!((p8_is_playing(), p8_is_paused()), (0, 1));
        assert_eq!(p8_position(), 100.0);
        // En pausa: cambia el punto.
        p8_seek(-5.0);
        assert_eq!(p8_position(), 0.0);
        p8_seek(1e9);
        assert_eq!(p8_position(), 384.0);
        p8_seek(f64::NAN);
        assert_eq!(p8_position(), 0.0);
        p8_resume();
        p8_render(1024);
        assert!(p8_position() > 0.0);
        // Sonando: la posición ya es la nueva y se sigue desde ahí.
        p8_seek(200.0);
        assert_eq!((p8_is_playing(), p8_is_paused()), (1, 0));
        assert_eq!(p8_position(), 200.0);
        p8_render(1024);
        p8_render(1024);
        assert!(p8_position() > 200.0);
        p8_stop();
        assert_eq!(p8_position(), 0.0);
    }
}
