mod common;

use common::*;
use pulso8_engine::{Engine, MAX_WORDS, SongError};

/// Volumen 0..=15 que suena ahora en la pista, según su onda.
fn scope_volume(engine: &Engine, track: usize) -> i32 {
    (engine.scope(track).iter().fold(0.0f32, |m, v| m.max(*v)) * 15.0).round() as i32
}

/// Volumen de la pista al final de cada uno de los próximos `frames` cuadros de 1/60 s.
fn volume_per_frame(engine: &mut Engine, track: usize, frames: usize) -> Vec<i32> {
    (0..frames)
        .map(|_| {
            render(engine, 800);
            scope_volume(engine, track)
        })
        .collect()
}

fn sounds(engine: &Engine, track: usize) -> bool {
    let scope = engine.scope(track);
    scope.iter().any(|v| *v != scope[0])
}

/// Frecuencia de la pista por cruces ascendentes de su nivel medio durante medio segundo.
fn frequency(engine: &mut Engine, track: usize) -> f32 {
    let mut levels = Vec::new();
    for _ in 0..94 {
        render(engine, 256);
        levels.extend_from_slice(engine.scope(track));
    }
    let max = levels.iter().copied().fold(0.0, f32::max);
    let rises = levels
        .windows(2)
        .filter(|w| w[0] < max / 2.0 && w[1] >= max / 2.0)
        .count();
    rises as f32 * 48_000.0 / levels.len() as f32
}

fn assert_near(actual: f32, expected: f32, tolerance: f32) {
    assert!(
        (actual - expected).abs() <= tolerance,
        "{actual} en vez de {expected}"
    );
}

fn dpcm_song(length: i32) -> Song {
    let mut song = Song::with_notes(&[(4, 0, length, 15)]);
    // 1000 bytes a 54 ciclos por bit: unos 11 600 muestras a 48 kHz.
    song.samples = vec![vec![0x0F; 1000]];
    song.instruments[0].sample = 0;
    song
}

// --- Secuencias y voces ---

#[test]
fn macro_loops_and_releases() {
    // 32 ticks = 8000 muestras = 10 cuadros.
    let mut song = Song::with_notes(&[(0, 0, 32, 69)]);
    song.instruments[0].volume = Seq(vec![15, 12, 8, 4, 0], 1, 3);
    let mut engine = engine(&song);
    engine.play(0.0);
    assert_eq!(
        volume_per_frame(&mut engine, 0, 13),
        [15, 12, 8, 12, 8, 12, 8, 12, 8, 12, 4, 0, 0]
    );
}

#[test]
fn release_starts_at_note_end_and_lasts_whole_frames() {
    // 5 ticks = 1250 muestras: la nota acaba a mitad de su segundo cuadro.
    let mut song = Song::with_notes(&[(0, 0, 5, 81)]);
    song.instruments[0].volume = Seq(vec![15, 9], -1, 1);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 1250);
    assert_eq!(scope_volume(&engine, 0), 15);
    render(&mut engine, 800);
    assert_eq!(scope_volume(&engine, 0), 9);
    render(&mut engine, 257);
    assert_eq!(scope_volume(&engine, 0), 0);
}

#[test]
fn volume_without_release_is_silent_at_note_end() {
    let mut song = Song::with_notes(&[(0, 0, 5, 81)]); // 1250 muestras
    song.instruments[0].volume = Seq(vec![15, 10], -1, -1);
    song.instruments[0].arpeggio = Seq(vec![0, 12, 24], -1, 1);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 1_200);
    assert_eq!(scope_volume(&engine, 0), 10);
    render(&mut engine, 50 + 256);
    assert_eq!(scope_volume(&engine, 0), 0);
}

#[test]
fn volume_combines_sequence_velocity_and_track() {
    // (secuencia, fuerza, volumen de pista en %, esperado). La pista no pasa por el registro
    // de volumen del chip sino por el mezclador, y el osciloscopio lo refleja.
    for (seq, velocity, track, expected) in [
        (15, 15, 100, 15),
        (10, 10, 100, 7),
        (1, 1, 100, 1),
        (8, 15, 100, 8),
        (0, 15, 100, 0),
        (15, 0, 100, 0),
        (15, 15, 40, 6),
        (15, 15, 0, 0),
    ] {
        let mut song = Song::with_notes(&[(0, 0, 96, 81)]);
        song.instruments[0].volume = Seq(vec![seq], -1, -1);
        song.notes[0].velocity = velocity;
        song.tracks[0].volume = track;
        let mut engine = engine(&song);
        engine.play(0.0);
        render(&mut engine, 1000);
        assert_eq!(
            scope_volume(&engine, 0),
            expected,
            "{seq} {velocity} {track}"
        );
    }
}

#[test]
fn silent_velocity_or_track_volume_keeps_triangle_and_dpcm_quiet() {
    for (velocity, volume) in [(0, 100), (15, 0)] {
        let mut song = dpcm_song(96);
        song.notes.push(Note {
            track: 2,
            start: 0,
            length: 96,
            pitch: 60,
            velocity,
            instrument: 0,
        });
        song.notes[0].velocity = velocity;
        song.tracks[2].volume = volume;
        song.tracks[4].volume = volume;
        let mut engine = engine(&song);
        engine.play(0.0);
        assert_eq!(peak(&render(&mut engine, 4000)), 0.0);
    }
}

#[test]
fn pitch_adds_arpeggio_and_sixteenths_of_tone() {
    let mut song = Song::with_notes(&[(0, 0, 384, 57), (2, 0, 384, 57)]);
    song.instruments[0].arpeggio = Seq(vec![12], -1, -1);
    let mut plain = engine(&song);
    plain.play(0.0);
    assert_near(frequency(&mut plain, 0), 440.0, 4.0);
    let mut plain = engine(&song);
    plain.play(0.0);
    assert_near(frequency(&mut plain, 2), 440.0, 4.0);

    song.instruments[0].tone = Seq(vec![32], -1, -1); // dos semitonos
    let mut raised = engine(&song);
    raised.play(0.0);
    assert_near(frequency(&mut raised, 0), 493.9, 4.0);
}

#[test]
fn extreme_pitches_and_values_are_clamped() {
    for extreme in [i32::MIN, i32::MAX] {
        let mut song = Song::with_notes(&[
            (0, 0, 96, extreme),
            (2, 0, 96, extreme),
            (3, 0, 96, extreme),
            (4, 0, 96, extreme),
        ]);
        song.samples = vec![vec![0x0F; 100]];
        song.instruments[0] = Instr {
            volume: Seq(vec![extreme], -1, -1),
            arpeggio: Seq(vec![extreme], -1, -1),
            tone: Seq(vec![extreme], -1, -1),
            timbre: Seq(vec![extreme], -1, -1),
            sample: 0,
        };
        for note in &mut song.notes {
            note.velocity = extreme;
        }
        let mut engine = engine(&song);
        engine.play(0.0);
        render(&mut engine, 5000);
        engine.preview(0, 0, extreme, extreme);
        assert!(render(&mut engine, 5000).iter().all(|s| s.abs() <= 1.0));
    }
}

#[test]
fn every_pulse_note_restarts_its_phase() {
    let mut song = Song::with_notes(&[(0, 0, 24, 45), (0, 24, 24, 45)]);
    song.instruments[0].timbre = Seq(vec![0], -1, -1);
    let mut engine = engine(&song);
    engine.play(0.0);
    // Al 12,5 % el nivel sube en el paso 1: cada nota suena igual desde su inicio.
    let mut attacks = Vec::new();
    for _ in 0..2 {
        render(&mut engine, 256);
        attacks.push(engine.scope(0).to_vec());
        render(&mut engine, 6000 - 256);
    }
    assert!(attacks[0].iter().any(|v| *v > 0.0));
    assert_eq!(attacks[0], attacks[1]);
}

#[test]
fn new_note_replaces_the_track_voice() {
    let song = Song::with_notes(&[(0, 0, 384, 57), (0, 48, 24, 81)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 12_100);
    assert!(sounds(&engine, 0));
    render(&mut engine, 6_200); // la segunda acaba en el tick 72; la primera ya no vuelve
    assert!(!sounds(&engine, 0));
}

#[test]
fn dpcm_plays_to_its_end_after_a_short_note() {
    let mut engine = engine(&dpcm_song(1));
    engine.play(0.0);
    render(&mut engine, 8_000);
    assert!(sounds(&engine, 4));
    render(&mut engine, 5_000);
    assert!(!sounds(&engine, 4));
}

#[test]
fn dpcm_is_cut_by_stop_mute_and_deletion() {
    let song = dpcm_song(1);
    type Cut = fn(&mut Engine, Song);
    let cuts: [(&str, Cut); 3] = [
        ("stop", |e, _| e.stop()),
        ("silenciar", |e, mut s| {
            s.tracks[4].muted = true;
            load(e, &s);
        }),
        ("borrar", |e, mut s| {
            s.notes.clear();
            load(e, &s);
        }),
    ];
    for (name, cut) in cuts {
        let mut engine = engine(&song);
        engine.play(0.0);
        render(&mut engine, 4_000);
        cut(&mut engine, song.clone());
        render(&mut engine, 800);
        assert!(!sounds(&engine, 4), "{name}");
        render(&mut engine, 15_000);
        assert!(peak(&render(&mut engine, 100)) < 1e-3, "{name}");
    }
}

#[test]
fn retriggered_sample_sounds_like_the_first_time() {
    // El 0xFF sube el nivel hasta el máximo: si no volviera a 0, el segundo golpe sería mudo.
    let mut song = Song::with_notes(&[(4, 0, 1, 0), (4, 12, 1, 0)]);
    song.samples = vec![vec![0xFF; 200]];
    song.instruments[0].sample = 0;
    let mut engine = engine(&song);
    engine.play(0.0);
    let mut attacks = Vec::new();
    for _ in 0..2 {
        render(&mut engine, 256);
        attacks.push(engine.scope(4).to_vec());
        render(&mut engine, 3_000 - 256);
    }
    assert!(attacks[0][255] > 0.1);
    assert_eq!(attacks[0], attacks[1]);
}

#[test]
fn extra_tracks_of_the_same_kind_stay_silent() {
    let mut song = Song::with_notes(&[(5, 0, 96, 69)]);
    song.tracks.push(Track {
        kind: PULSE,
        volume: 15,
        muted: false,
    });
    let mut engine = engine(&song);
    engine.play(0.0);
    engine.preview(5, 0, 60, 15);
    assert_eq!(peak(&render(&mut engine, 5_000)), 0.0);
    assert_eq!(engine.scope(5), &[0.0; 256]);
}

// --- Transporte ---

#[test]
fn note_starts_on_exact_sample() {
    for (sample_rate, expected) in [(48_000.0, 24_000), (44_100.0, 22_050)] {
        let mut engine = engine_at(sample_rate, &Song::with_notes(&[(0, 96, 48, 100)]));
        engine.play(0.0);
        let out = render(&mut engine, 30_000);
        let first = out.iter().position(|s| s.abs() > 0.01).expect("suena");
        assert!(first.abs_diff(expected) <= 16, "{sample_rate}: {first}");
    }
}

#[test]
fn loop_returns_to_start() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 24, 69)]));
    engine.play(0.0);
    render(&mut engine, 120_000); // 2,5 s
    assert!(
        (engine.position() - 96.0).abs() < 1.0,
        "{}",
        engine.position()
    );
    assert!(engine.is_playing());
}

#[test]
fn loop_keeps_the_fractional_remainder() {
    // 1 tick = 229,6875 muestras a 44,1 kHz: 1000 vueltas de 1 tick no acumulan error.
    let mut song = Song::with_notes(&[]);
    song.loop_start = 10;
    song.loop_end = 11;
    let mut engine = engine_at(44_100.0, &song);
    engine.play(10.0);
    render(&mut engine, 229_687);
    let position = engine.position();
    assert!((position - 10.998).abs() < 0.001, "{position}");
}

#[test]
fn notes_repeat_on_every_loop() {
    let mut song = Song::with_notes(&[(0, 0, 12, 81)]);
    song.loop_end = 96;
    let mut engine = engine(&song);
    engine.play(0.0);
    for lap in 0..4 {
        render(&mut engine, 1_000);
        assert!(sounds(&engine, 0), "vuelta {lap}");
        render(&mut engine, 23_000);
        assert!(!sounds(&engine, 0), "vuelta {lap}");
    }
}

#[test]
fn release_tail_rings_across_the_loop_point_but_held_notes_end() {
    let mut song = Song::with_notes(&[(0, 48, 500, 81), (1, 48, 500, 81)]);
    song.loop_end = 96;
    song.instruments.push(Instr {
        volume: Seq(vec![15, 9, 9, 9], -1, 1),
        ..Instr::default()
    });
    song.notes[1].instrument = 1;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 24_000 + 400);
    assert_eq!(scope_volume(&engine, 0), 0);
    assert_eq!(scope_volume(&engine, 1), 9);
    render(&mut engine, 3_000);
    assert_eq!(scope_volume(&engine, 1), 0);
}

#[test]
fn without_loop_playback_stops_at_the_end() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69)]);
    song.looping = false;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 95_000);
    assert!(engine.is_playing());
    render(&mut engine, 2_000);
    assert!(!engine.is_playing());
    assert!(!sounds(&engine, 0));
    engine.play(1_000.0);
    render(&mut engine, 10);
    assert!(!engine.is_playing());
}

#[test]
fn play_starts_at_the_tick_without_chasing_notes() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 96, 69), (1, 48, 48, 81)]));
    engine.play(48.0);
    render(&mut engine, 1_000);
    assert!(!sounds(&engine, 0));
    assert!(sounds(&engine, 1));
    engine.stop();
    assert!(!engine.is_playing());
    assert_eq!(engine.position(), 48.0);
}

#[test]
fn play_again_cuts_what_was_sounding() {
    let mut song = dpcm_song(1);
    song.notes.push(Note {
        track: 0,
        pitch: 69,
        length: 96,
        ..song.notes[0]
    });
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 2_000);
    assert!(sounds(&engine, 0) && sounds(&engine, 4));
    engine.play(50.0);
    render(&mut engine, 800);
    assert!(!sounds(&engine, 0) && !sounds(&engine, 4));
}

#[test]
fn play_accepts_any_tick() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 96, 69)]));
    for tick in [
        f64::NAN,
        f64::INFINITY,
        f64::NEG_INFINITY,
        -5.0,
        1e300,
        400.0,
    ] {
        engine.play(tick);
        render(&mut engine, 10);
        assert!((0.0..384.0).contains(&engine.position()), "{tick}");
    }
}

#[test]
fn stop_silences_all_voices() {
    let mut engine = engine(&dense_song());
    engine.play(0.0);
    engine.preview(0, 0, 60, 15);
    render(&mut engine, 20_000);
    engine.stop();
    render(&mut engine, 800);
    for track in 0..5 {
        assert!(!sounds(&engine, track), "pista {track}");
    }
    render(&mut engine, 24_000);
    assert!(peak(&render(&mut engine, 4_800)) < 1e-3);
}

#[test]
fn muted_track_is_silent() {
    let mut song = dense_song();
    for track in &mut song.tracks {
        track.muted = true;
    }
    let mut engine = engine(&song);
    engine.play(0.0);
    engine.preview(0, 0, 60, 15);
    assert_eq!(peak(&render(&mut engine, 20_000)), 0.0);
    assert_eq!(engine.scope(0), &[0.0; 256]);
    assert_eq!(engine.scope(2), &[0.0; 256]);
}

// --- Pausa y reanudar ---

/// Salto más grande entre dos muestras seguidas.
fn max_step(signal: &[f32]) -> f32 {
    signal
        .windows(2)
        .fold(0.0, |m, w| m.max((w[1] - w[0]).abs()))
}

#[test]
fn pause_keeps_the_position_and_silences_everything() {
    let mut engine = engine(&dense_song());
    engine.play(0.0);
    engine.preview(0, 0, 60, 15);
    engine.preview_off();
    render(&mut engine, 20_000);
    engine.pause();
    assert!(!engine.is_playing() && engine.is_paused());
    let at = engine.position();
    assert!(at > 70.0, "{at}");
    render(&mut engine, 24_000);
    assert_eq!(engine.position(), at, "la posición no se mueve en pausa");
    for track in 0..5 {
        assert!(!sounds(&engine, track), "pista {track}");
    }
    assert!(peak(&render(&mut engine, 4_800)) < 1e-3);
    assert_eq!(engine.position(), at);
}

#[test]
fn pause_position_is_exact_to_the_sample() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 384, 69)]));
    engine.play(0.0);
    render(&mut engine, 12_000); // a 120 ppm, un tick son 250 muestras: 48 ticks
    engine.pause();
    assert!(
        (engine.position() - 48.0).abs() < 1e-3,
        "{}",
        engine.position()
    );
}

#[test]
fn pause_and_resume_do_nothing_when_they_do_not_apply() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 96, 69)]));
    engine.pause();
    engine.resume();
    assert!(!engine.is_playing() && !engine.is_paused());
    assert_eq!(engine.position(), 0.0);
    engine.play(0.0);
    engine.resume();
    assert!(engine.is_playing() && !engine.is_paused());
    engine.pause();
    engine.pause();
    assert!(engine.is_paused());
    engine.resume();
    engine.resume();
    assert!(engine.is_playing() && !engine.is_paused());
}

#[test]
fn resume_continues_from_the_paused_tick_and_fires_later_notes_on_time() {
    // La nota cae en el tick 96 (24 000 muestras); se pausa a mitad de camino.
    let mut engine = engine(&Song::with_notes(&[(0, 96, 48, 100)]));
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.pause();
    render(&mut engine, 48_000);
    engine.resume();
    assert!(engine.is_playing() && !engine.is_paused());
    let out = render(&mut engine, 20_000);
    // Faltaban 12 000 muestras para la nota.
    let first = out.iter().position(|s| s.abs() > 0.01).expect("suena");
    assert!(first.abs_diff(12_000) <= 16 + 144, "{first}");
    assert!((engine.position() - (48.0 + 80.0)).abs() < 1e-3);
}

#[test]
fn resume_sounds_the_note_that_was_held_at_the_pause() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 384, 69), (2, 0, 384, 57)]));
    engine.play(0.0);
    render(&mut engine, 30_000);
    engine.pause();
    render(&mut engine, 4_800);
    assert!(!sounds(&engine, 0) && !sounds(&engine, 2));
    engine.resume();
    render(&mut engine, 4_800);
    assert!(sounds(&engine, 0) && sounds(&engine, 2));
}

#[test]
fn resume_does_not_play_notes_that_already_ended_or_muted_tracks() {
    let mut song = Song::with_notes(&[(0, 0, 48, 69), (1, 0, 384, 69)]);
    song.tracks[1].muted = true;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 24_000); // tick 96: la primera nota ya acabó
    engine.pause();
    render(&mut engine, 2_000);
    engine.resume();
    render(&mut engine, 4_800);
    assert!(!sounds(&engine, 0));
    assert!(!sounds(&engine, 1));
}

#[test]
fn pausing_and_resuming_do_not_click() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69), (2, 0, 384, 45), (3, 0, 384, 7)]);
    song.tv = false;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 12_000);
    // Lo más brusco que hace la propia señal (los pulsos cambian de golpe).
    let playing = render(&mut engine, 12_000);
    let natural = max_step(&playing);
    engine.pause();
    let paused = render(&mut engine, 12_000);
    assert!(
        max_step(&paused) <= natural * 1.05,
        "{} contra {natural}",
        max_step(&paused)
    );
    // Un fundido, no un corte: sigue sonando unos instantes y luego es silencio exacto
    // (sin la cola de continua que deja un corte en seco en los filtros).
    assert!(peak(&paused[..16]) > 0.05);
    assert!(paused[400..].iter().all(|s| *s == 0.0));
    let ramp = &paused[..150];
    assert!(peak(&ramp[130..]) < peak(&ramp[..20]));
    engine.resume();
    let resumed = render(&mut engine, 12_000);
    assert!(
        max_step(&resumed) <= natural * 1.05,
        "{} contra {natural}",
        max_step(&resumed)
    );
    assert!(swing(&resumed[1_000..]) > 0.05, "vuelve a sonar");
}

// --- Saltar a otro punto (seek) ---

/// Muestras que tarda en terminar el fundido de un salto mientras suena: lo que pasa hasta que
/// la posición vuelve a avanzar (a 48 kHz, 0,003 s son 144; más la muestra en que ya está a cero).
fn seek_fade_samples(engine: &mut Engine, at: f64) -> usize {
    for n in 1..2_000 {
        render(engine, 1);
        if engine.position() != at {
            return n;
        }
    }
    panic!("el salto no terminó");
}

#[test]
fn seek_while_paused_moves_the_pause_point_and_resume_follows_from_it() {
    // Una nota que cubre el tick 200 y otra que empieza en el 240.
    let mut engine = engine(&Song::with_notes(&[(0, 192, 96, 69), (2, 240, 48, 45)]));
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.pause();
    render(&mut engine, 4_800);
    engine.seek(200.0);
    assert!(engine.is_paused() && !engine.is_playing());
    assert_eq!(engine.position(), 200.0);
    // En pausa sigue sin sonar nada y la posición no se mueve.
    assert!(peak(&render(&mut engine, 4_800)) < 1e-3);
    assert_eq!(engine.position(), 200.0);
    engine.resume();
    assert!(engine.is_playing());
    render(&mut engine, 2_000);
    assert!(sounds(&engine, 0), "la nota que cubre el punto vuelve a sonar");
    assert!(!sounds(&engine, 2));
    // La del 240 empieza a su hora: faltan 40 ticks (10 000 muestras).
    render(&mut engine, 8_000 - 2_000);
    assert!(!sounds(&engine, 2));
    render(&mut engine, 4_000);
    assert!(sounds(&engine, 2));
    // Exacto a la muestra: 200 + 12 000 muestras * 0,004.
    assert!((engine.position() - (200.0 + 12_000.0 * 0.004)).abs() < 1e-6);
}

#[test]
fn seek_while_stopped_pauses_at_that_point_and_stop_goes_back_to_the_start() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 384, 69)]));
    engine.seek(150.0);
    assert!(engine.is_paused() && !engine.is_playing());
    assert_eq!(engine.position(), 150.0);
    assert!(peak(&render(&mut engine, 4_800)) < 1e-3);
    assert_eq!(engine.position(), 150.0);
    engine.resume();
    render(&mut engine, 4_800);
    assert!(sounds(&engine, 0));
    assert!((engine.position() - (150.0 + 4_800.0 * 0.004)).abs() < 1e-6);
    engine.pause();
    engine.stop();
    assert!(!engine.is_playing() && !engine.is_paused());
    assert_eq!(engine.position(), 0.0);

    // Parado de nuevo: salta, y Detener vuelve al principio sin pasar por la reproducción.
    engine.seek(96.0);
    assert!(engine.is_paused());
    engine.stop();
    assert!(!engine.is_paused());
    assert_eq!(engine.position(), 0.0);
    // Y reproducir desde el principio suena con normalidad.
    engine.play(0.0);
    render(&mut engine, 2_000);
    assert!(swing(&render(&mut engine, 4_800)) > 0.05);
}

#[test]
fn seek_while_playing_fades_out_then_continues_exactly_from_the_new_tick() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69), (2, 192, 96, 45)]);
    song.tv = false;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.seek(192.0);
    // La posición que se lee ya es la nueva y sigue siendo la de un motor que suena.
    assert!(engine.is_playing() && !engine.is_paused());
    assert_eq!(engine.position(), 192.0);
    let fade = seek_fade_samples(&mut engine, 192.0);
    assert!((144..=146).contains(&fade), "{fade}");
    // La posición avanza desde el punto, muestra a muestra, sin saltos ni retrasos.
    let after = engine.position();
    assert!((after - (192.0 + 0.004)).abs() < 1e-9, "{after}");
    render(&mut engine, 4_999);
    assert!((engine.position() - (192.0 + 5_000.0 * 0.004)).abs() < 1e-6);
    // La nota que empieza justo en el punto suena, y la que lo cubría también.
    assert!(sounds(&engine, 0) && sounds(&engine, 2));
}

#[test]
fn seek_while_playing_leaves_no_hanging_notes_and_retriggers_the_ones_that_cover_the_point() {
    let mut engine = engine(&dense_song());
    engine.play(0.0);
    render(&mut engine, 30_000);
    // El tick 21 cae en el hueco entre dos semicorcheas (duran 20 de 24): no debe sonar nada.
    engine.seek(21.0);
    let out = render(&mut engine, 400);
    // Sin rastro de lo anterior: ni notas ni la cola de continua que dejan los filtros.
    assert!(peak(&out[300..]) < 1e-3, "calla del todo antes de seguir");
    for track in 0..5 {
        assert!(!sounds(&engine, track), "pista {track} colgada");
    }
    // El 24 llega a su hora: (24 - 21) / 0,004 = 750 muestras tras el salto.
    render(&mut engine, 1_200);
    assert!(sounds(&engine, 0) && sounds(&engine, 2));
    // Un salto en mitad de las notas las vuelve a disparar desde su principio.
    engine.seek(30.0);
    render(&mut engine, 600);
    assert!(sounds(&engine, 0) && sounds(&engine, 2));
    // Y al parar no queda ninguna.
    engine.stop();
    render(&mut engine, 2_000);
    for track in 0..5 {
        assert!(!sounds(&engine, track), "pista {track} colgada");
    }
}

#[test]
fn seeking_does_not_click() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69), (2, 0, 384, 45), (3, 0, 384, 7)]);
    song.tv = false;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 12_000);
    let natural = max_step(&render(&mut engine, 12_000));
    engine.seek(300.0);
    let jumped = render(&mut engine, 12_000);
    assert!(
        max_step(&jumped) <= natural * 1.05,
        "{} contra {natural}",
        max_step(&jumped)
    );
    // Un fundido, no un corte: aún suena al principio y luego hay silencio exacto.
    assert!(peak(&jumped[..16]) > 0.05);
    assert!(swing(&jumped[2_000..]) > 0.05, "vuelve a sonar");
    // Varios saltos seguidos tampoco hacen clic.
    for to in [10.0, 90.0, 40.0, 350.0] {
        engine.seek(to);
        let out = render(&mut engine, 30);
        assert!(max_step(&out) <= natural * 1.05);
    }
    let settled = render(&mut engine, 12_000);
    assert!(max_step(&settled) <= natural * 1.05);
}

#[test]
fn the_last_of_several_seeks_wins_and_pause_or_stop_cancel_the_jump() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 384, 69)]));
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.seek(100.0);
    render(&mut engine, 20);
    engine.seek(250.0);
    assert_eq!(engine.position(), 250.0);
    assert!(seek_fade_samples(&mut engine, 250.0) > 100);
    assert!(engine.position() > 250.0 && engine.position() < 252.0);

    // Pausar en pleno salto: se queda en el punto nuevo, en pausa.
    render(&mut engine, 500);
    engine.seek(40.0);
    render(&mut engine, 50);
    engine.pause();
    assert!(engine.is_paused() && !engine.is_playing());
    render(&mut engine, 4_800);
    assert_eq!(engine.position(), 40.0);
    engine.resume();
    render(&mut engine, 4_800);
    assert!((engine.position() - (40.0 + 4_800.0 * 0.004)).abs() < 1e-6);

    // Parar en pleno salto: vuelve al principio y no se reanuda solo.
    render(&mut engine, 500);
    engine.seek(300.0);
    render(&mut engine, 50);
    engine.stop();
    assert_eq!(engine.position(), 0.0);
    render(&mut engine, 4_800);
    assert!(!engine.is_playing() && !engine.is_paused());
    assert_eq!(engine.position(), 0.0);
    assert!(peak(&render(&mut engine, 4_800)) < 1e-3);

    // Tocar en pleno salto empieza de nuevo donde se pida.
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.seek(300.0);
    render(&mut engine, 50);
    engine.play(10.0);
    render(&mut engine, 4_800);
    assert!((engine.position() - (10.0 + 4_800.0 * 0.004)).abs() < 1e-6);
}

#[test]
fn seek_is_clamped_to_the_pattern_and_ignores_bad_values() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 384, 69)]));
    engine.seek(-50.0);
    assert_eq!(engine.position(), 0.0);
    engine.seek(1_000_000.0);
    assert_eq!(engine.position(), 384.0);
    engine.seek(f64::NAN);
    assert_eq!(engine.position(), 0.0);
    engine.seek(f64::INFINITY);
    assert_eq!(engine.position(), 0.0);
    // Reanudar en el mismísimo final da la vuelta al principio (el patrón se repite).
    engine.seek(384.0);
    engine.resume();
    assert!(engine.is_playing());
    assert!(engine.position() < 1.0);

    // Sin canción cargada, no hace nada.
    let mut empty = Engine::new(48_000.0);
    empty.seek(100.0);
    assert!(!empty.is_paused() && !empty.is_playing());
    assert_eq!(empty.position(), 0.0);
}

#[test]
fn seek_to_the_end_without_repeating_stops_like_reaching_the_end() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69)]);
    song.looping = false;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.seek(384.0);
    render(&mut engine, 2_000);
    assert!(!engine.is_playing() && !engine.is_paused());
    assert_eq!(engine.position(), 0.0);
    assert!(peak(&render(&mut engine, 4_800)) < 1e-3);
}

#[test]
fn stop_while_playing_fades_out_instead_of_cutting() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69), (2, 0, 384, 45)]);
    song.tv = false;
    let mut engine = engine(&song);
    engine.play(0.0);
    engine.preview(1, 0, 60, 15);
    render(&mut engine, 12_000);
    engine.stop();
    // La posición vuelve al principio en el acto; el sonido se apaga en unos milisegundos.
    assert!(!engine.is_playing() && !engine.is_paused());
    assert_eq!(engine.position(), 0.0);
    let out = render(&mut engine, 12_000);
    assert!(peak(&out[..16]) > 0.05, "no es un corte en seco");
    assert!(out[400..].iter().all(|s| *s == 0.0));
    for track in 0..5 {
        assert!(!sounds(&engine, track), "pista {track}");
    }
    // Y tocar enseguida suena con normalidad.
    engine.play(0.0);
    render(&mut engine, 2_000);
    assert!(swing(&render(&mut engine, 4_800)) > 0.05);
}

#[test]
fn stop_from_pause_goes_back_to_the_start() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 384, 69)]));
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.pause();
    engine.stop();
    assert!(!engine.is_playing() && !engine.is_paused());
    assert_eq!(engine.position(), 0.0);
    // Y reanudar ya no hace nada.
    engine.resume();
    assert!(!engine.is_playing());
    // Un nuevo play suena con normalidad, sin quedar en silencio.
    engine.play(0.0);
    render(&mut engine, 2_000);
    assert!(swing(&render(&mut engine, 4_800)) > 0.05);
}

#[test]
fn play_from_pause_starts_over_at_the_given_tick() {
    let mut engine = engine(&Song::with_notes(&[(0, 0, 384, 69)]));
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.pause();
    engine.play(0.0);
    assert!(engine.is_playing() && !engine.is_paused());
    render(&mut engine, 4_800);
    assert!(sounds(&engine, 0));
    assert!((engine.position() - 19.2).abs() < 1e-3);
}

#[test]
fn notes_can_be_previewed_while_paused() {
    let mut engine = engine(&dense_song());
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.pause();
    render(&mut engine, 12_000);
    let at = engine.position();
    engine.preview(0, 0, 60, 15);
    render(&mut engine, 2_000);
    assert!(swing(&render(&mut engine, 4_800)) > 0.05, "se oye la nota");
    engine.preview_off();
    assert_eq!(engine.position(), at);
    assert!(engine.is_paused());
}

#[test]
fn edits_while_paused_are_heard_on_resume() {
    let mut song = Song::with_notes(&[(0, 96, 48, 69)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 12_000);
    engine.pause();
    // Se añade una nota en el tick 60 (faltan 12 ticks para llegar) y se quita la otra.
    song.notes.clear();
    song.notes.push(Note {
        track: 2,
        start: 60,
        length: 24,
        pitch: 45,
        velocity: 15,
        instrument: 0,
    });
    load(&mut engine, &song);
    assert!(engine.is_paused());
    assert!((engine.position() - 48.0).abs() < 1e-6);
    engine.resume();
    render(&mut engine, 1_000);
    assert!(!sounds(&engine, 2));
    render(&mut engine, 3_000);
    assert!(sounds(&engine, 2));
    assert!(!sounds(&engine, 0));
}

#[test]
fn shortening_the_pattern_past_a_paused_position() {
    let mut song = Song::with_notes(&[(0, 0, 300, 69)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 48_000); // tick 192
    engine.pause();
    song.loop_end = 96;
    load(&mut engine, &song);
    assert!(engine.is_paused());
    // 192 dentro de un loop de 96: vuelve a empezar (el redondeo la deja justo antes del final).
    assert!(
        (0.0..96.0).contains(&engine.position()),
        "{}",
        engine.position()
    );

    song.loop_end = 384;
    load(&mut engine, &song);
    engine.stop();
    engine.play(0.0);
    render(&mut engine, 48_000);
    engine.pause();
    song.looping = false;
    song.loop_end = 96;
    load(&mut engine, &song);
    assert!(!engine.is_paused() && !engine.is_playing());
    assert_eq!(engine.position(), 0.0);
}

// --- Editar mientras suena ---

#[test]
fn load_while_playing_keeps_position() {
    let mut song = Song::with_notes(&[(0, 0, 48, 69)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 48_000);
    let before = engine.position();
    song.bpm_x100 = 24_000;
    load(&mut engine, &song);
    assert_eq!(engine.position(), before);
    assert!(engine.is_playing());
    render(&mut engine, 12_000); // a 240 ppm, un cuarto de segundo es una negra
    assert!((engine.position() - before - 96.0).abs() < 0.1);

    song.loop_end = 192; // la posición (288) queda fuera: 288 - 192 = 96
    load(&mut engine, &song);
    assert!(
        (engine.position() - 96.0).abs() < 0.1,
        "{}",
        engine.position()
    );
    assert!(engine.is_playing());
}

#[test]
fn shortening_past_the_position_without_loop_stops() {
    let mut song = Song::with_notes(&[(0, 0, 300, 69)]);
    song.looping = false;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 48_000);
    song.loop_end = 96;
    load(&mut engine, &song);
    render(&mut engine, 800);
    assert!(!engine.is_playing());
    assert!(!sounds(&engine, 0));
}

#[test]
fn deleting_sounding_note_silences_it_within_one_frame() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69), (2, 0, 384, 57), (3, 0, 384, 5)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    assert!(swing(&render(&mut engine, 4_800)[2_400..]) > 0.1);
    song.notes.clear();
    load(&mut engine, &song);
    render(&mut engine, 800);
    // Ya no oscila: solo queda el filtro de continua asentándose, sin saltos.
    let tail = render(&mut engine, 24_000);
    assert!(tail.windows(2).all(|w| (w[1] - w[0]).abs() < 1e-3));
    assert!(peak(&tail[12_000..]) < 1e-3);
    assert!(engine.is_playing());
}

#[test]
fn voice_survives_only_if_its_note_does() {
    type Edit = fn(&mut Song);
    let edits: [(&str, bool, Edit); 8] = [
        ("igual", true, |_| ()),
        ("otra duración y fuerza", true, |s| {
            s.notes[0].length = 200;
            s.notes[0].velocity = 5;
        }),
        ("otra nota añadida", true, |s| {
            s.notes.push(Note {
                start: 350,
                ..s.notes[0]
            })
        }),
        ("inicio", false, |s| s.notes[0].start = 1),
        ("altura", false, |s| s.notes[0].pitch = 70),
        ("pista", false, |s| s.notes[0].track = 1),
        ("instrumento", false, |s| {
            s.instruments.push(Instr::default());
            s.notes[0].instrument = 1;
        }),
        ("silenciada", false, |s| s.tracks[0].muted = true),
    ];
    for (name, survives, edit) in edits {
        let mut song = Song::with_notes(&[(0, 0, 384, 69)]);
        let mut engine = engine(&song);
        engine.play(0.0);
        render(&mut engine, 5_000);
        edit(&mut song);
        load(&mut engine, &song);
        render(&mut engine, 800);
        assert_eq!(sounds(&engine, 0), survives, "{name}");
        assert!(!sounds(&engine, 1), "{name}: no se vuelve a disparar");
    }
}

#[test]
fn unmuting_does_not_bring_back_a_cut_note() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 5_000);
    for muted in [true, false] {
        song.tracks[0].muted = muted;
        load(&mut engine, &song);
        render(&mut engine, 5_000);
    }
    assert!(!sounds(&engine, 0));
}

#[test]
fn a_tail_does_not_stick_when_the_new_song_has_no_release() {
    let mut song = Song::default();
    song.instruments[0].volume = Seq(vec![15, 9, 9, 9, 9, 9], -1, 1);
    let mut engine = engine(&song);
    engine.preview(0, 0, 81, 15);
    render(&mut engine, 500);
    engine.preview_off();
    render(&mut engine, 500);
    assert!(sounds(&engine, 0));
    song.instruments[0].volume = Seq(vec![15, 12], 0, -1);
    load(&mut engine, &song);
    render(&mut engine, 500);
    assert!(!sounds(&engine, 0));
}

#[test]
fn changing_a_track_kind_cuts_its_voice() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 5_000);
    song.tracks[0].kind = NOISE;
    load(&mut engine, &song);
    render(&mut engine, 800);
    assert_eq!(scope_volume(&engine, 0), 0);
}

#[test]
fn surviving_voice_takes_end_velocity_and_instrument_from_new_song() {
    let mut song = Song::with_notes(&[(0, 0, 384, 81)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 5_000); // tick 20
    song.notes[0].velocity = 10;
    load(&mut engine, &song);
    render(&mut engine, 300);
    assert_eq!(scope_volume(&engine, 0), 10);
    song.instruments[0].volume = Seq(vec![6], -1, -1);
    load(&mut engine, &song);
    render(&mut engine, 300);
    assert_eq!(scope_volume(&engine, 0), 4);
    song.notes[0].length = 40;
    load(&mut engine, &song);
    render(&mut engine, 4_000);
    assert!(sounds(&engine, 0));
    render(&mut engine, 1_000); // pasa del tick 40
    assert!(!sounds(&engine, 0));
    // Alargarla después no la resucita.
    song.notes[0].length = 384;
    load(&mut engine, &song);
    render(&mut engine, 1_000);
    assert!(!sounds(&engine, 0));
}

#[test]
fn reloading_the_same_song_every_block_changes_nothing() {
    let song = dense_song();
    let mut reference = engine(&song);
    reference.play(0.0);
    let expected = render(&mut reference, 200 * 512);
    let mut edited = engine(&song);
    edited.play(0.0);
    let mut out = Vec::new();
    for _ in 0..200 {
        load(&mut edited, &song);
        out.extend(render(&mut edited, 512));
    }
    assert_eq!(out, expected);
}

// --- Escucha previa ---

#[test]
fn preview_works_stopped_and_releases() {
    let mut song = Song::default();
    song.instruments[0].volume = Seq(vec![15, 9, 5], -1, 1);
    let mut engine = engine(&song);
    engine.preview(0, 0, 81, 15);
    assert_eq!(volume_per_frame(&mut engine, 0, 5), [15; 5]);
    engine.preview_off();
    assert_eq!(volume_per_frame(&mut engine, 0, 3), [9, 5, 0]);
    assert!(!engine.is_playing());
}

#[test]
fn preview_suppresses_song_notes_until_the_next_one() {
    let mut song = Song::with_notes(&[(0, 0, 300, 57), (0, 24, 24, 57), (0, 96, 24, 57)]);
    song.instruments.push(Instr {
        volume: Seq(vec![7], -1, -1),
        ..Instr::default()
    });
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 2_000);
    engine.preview(0, 1, 81, 15);
    render(&mut engine, 7_000); // pasa el tick 24
    assert_eq!(scope_volume(&engine, 0), 7);
    engine.preview_off();
    render(&mut engine, 800);
    assert!(!sounds(&engine, 0));
    render(&mut engine, 15_200); // pasa el tick 96
    assert_eq!(scope_volume(&engine, 0), 15);
}

#[test]
fn previews_on_different_tracks_coexist_and_the_next_one_replaces() {
    let mut engine = engine(&Song::default());
    engine.preview(0, 0, 81, 15);
    engine.preview(1, 0, 81, 8);
    render(&mut engine, 500);
    assert_eq!(
        (scope_volume(&engine, 0), scope_volume(&engine, 1)),
        (15, 8)
    );
    engine.preview(0, 0, 81, 4);
    render(&mut engine, 500);
    assert_eq!((scope_volume(&engine, 0), scope_volume(&engine, 1)), (4, 8));
    engine.preview_off();
    render(&mut engine, 500);
    assert!(!sounds(&engine, 0) && !sounds(&engine, 1));
}

#[test]
fn load_keeps_a_preview_while_its_track_and_instrument_exist() {
    let mut song = Song::with_notes(&[(0, 0, 24, 69)]);
    song.instruments.push(Instr::default());
    let mut engine = engine(&song);
    engine.preview(0, 1, 81, 15);
    song.notes.clear();
    song.tracks[1].volume = 3;
    load(&mut engine, &song);
    render(&mut engine, 500);
    assert!(sounds(&engine, 0));
    song.instruments.pop();
    load(&mut engine, &song);
    render(&mut engine, 500);
    assert!(!sounds(&engine, 0));
}

#[test]
fn play_and_preview_of_dpcm_hold_the_track_until_preview_off() {
    let mut song = dpcm_song(1);
    song.notes[0].start = 96;
    let mut engine = engine(&song);
    engine.play(0.0);
    engine.preview(4, 0, 15, 15);
    render(&mut engine, 4_000);
    assert!(sounds(&engine, 4));
    render(&mut engine, 24_000); // la muestra ya acabó, pero la tecla sigue pulsada en el tick 96
    assert!(!sounds(&engine, 4));
    engine.preview_off();
    render(&mut engine, 96_000 - 2_000); // vuelve al tick 96 en la vuelta siguiente
    assert!(sounds(&engine, 4));
}

// --- Volumen de pista ---

/// Huella de una señal: FNV-1a sobre los bits de cada muestra.
fn fingerprint(signal: &[f32]) -> u64 {
    signal.iter().fold(0xcbf2_9ce4_8422_2325, |hash, sample| {
        (hash ^ u64::from(sample.to_bits())).wrapping_mul(0x0100_0000_01b3)
    })
}

/// Mayor salto entre dos muestras seguidas.
fn biggest_step(signal: &[f32]) -> f32 {
    signal
        .windows(2)
        .fold(0.0, |m, w| m.max((w[1] - w[0]).abs()))
}

/// Las huellas se tomaron con el motor de antes del volumen por pista (rama main), en macOS:
/// la biblioteca matemática de otros sistemas puede redondear distinto los filtros.
#[test]
#[cfg_attr(not(target_os = "macos"), ignore = "huella tomada en macOS")]
fn full_volume_sounds_exactly_as_before() {
    for (rate, tv, expected) in [
        (48_000.0, true, 0x239b_d7a1_8297_0689_u64),
        (44_100.0, false, 0xbd07_d396_640b_0980),
    ] {
        let mut song = dense_song();
        song.tv = tv;
        let mut engine = engine_at(rate, &song);
        engine.play(0.0);
        let mut out = render(&mut engine, 100_000);
        engine.preview(2, 0, 50, 15);
        out.extend(render(&mut engine, 20_000));
        engine.preview_off();
        out.extend(render(&mut engine, 20_000));
        assert_eq!(fingerprint(&out), expected, "{rate}");
    }
}

#[test]
fn zero_volume_is_exact_silence() {
    let mut song = dense_song();
    for track in &mut song.tracks {
        track.volume = 0;
    }
    let mut engine = engine(&song);
    engine.play(0.0);
    engine.preview(2, 0, 50, 15);
    assert_eq!(peak(&render(&mut engine, 100_000)), 0.0);
    for track in 0..5 {
        assert!(!sounds(&engine, track), "pista {track}");
    }
}

#[test]
fn zero_volume_sounds_like_the_track_without_notes() {
    // El triángulo no entra: sin notas descansa en 15, no en 0.
    for track in [0, 1, 3, 4] {
        let mut quiet = dense_song();
        quiet.tracks[track as usize].volume = 0;
        let mut without = dense_song();
        without.notes.retain(|note| note.track != track);
        let (mut a, mut b) = (engine(&quiet), engine(&without));
        a.play(0.0);
        b.play(0.0);
        assert!(
            render(&mut a, 60_000) == render(&mut b, 60_000),
            "pista {track}"
        );
    }
}

#[test]
fn volume_scales_every_kind_including_triangle_and_samples() {
    let mut songs = vec![
        (0, Song::with_notes(&[(0, 0, 384, 69)])),
        (2, Song::with_notes(&[(2, 0, 384, 57)])),
        (3, Song::with_notes(&[(3, 0, 384, 4)])),
        (4, dpcm_song(384)),
    ];
    songs[2].1.instruments[0].timbre = Seq::none();
    for (track, song) in songs {
        let swing_at = |volume: i32| {
            let mut song = song.clone();
            song.tracks[track].volume = volume;
            let mut engine = engine(&song);
            engine.play(0.0);
            render(&mut engine, 2_400);
            swing(&render(&mut engine, 4_800))
        };
        let (full, half) = (swing_at(100), swing_at(50));
        assert!(full > 0.01, "pista {track}: {full}");
        // El mezclador del chip no es lineal: a la mitad de nivel suena algo más de la mitad.
        let ratio = half / full;
        assert!((0.45..0.65).contains(&ratio), "pista {track}: {ratio}");
    }
}

#[test]
fn scope_follows_the_volume() {
    let mut song = Song::with_notes(&[(0, 0, 96, 81)]);
    song.tracks[0].volume = 50;
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 1000);
    let top = engine.scope(0).iter().fold(0.0f32, |m, v| m.max(*v));
    assert_eq!(top, 0.5);
}

#[test]
fn volume_change_while_playing_fades_without_clicks() {
    let mut song = Song::with_notes(&[(0, 0, 384, 69)]);
    let mut engine = engine(&song);
    engine.play(0.0);
    let before = render(&mut engine, 4_800);
    song.tracks[0].volume = 0;
    load(&mut engine, &song);
    let fade = render(&mut engine, 4_800);
    // Ningún salto mayor que los de la propia onda.
    assert!(biggest_step(&fade) <= biggest_step(&before));
    // Se nota al momento, pero no de golpe: a los 5 ms aún suena…
    assert!(swing(&fade[..240]) > 0.5 * swing(&before[..240]));
    // …y en 20 ms ya no: solo queda lo que tarda en asentarse el filtro.
    assert!(biggest_step(&fade[1_000..]) < 1e-3);
    // Y vuelve igual de suave.
    song.tracks[0].volume = 100;
    load(&mut engine, &song);
    let back = render(&mut engine, 4_800);
    assert!(biggest_step(&back) <= biggest_step(&before));
    assert!(biggest_step(&back[1_000..]) > 0.95 * biggest_step(&before));
}

#[test]
fn changing_the_volume_of_a_resting_track_makes_no_sound() {
    // El triángulo descansa en 15: bajarle el volumen no debe oírse como un golpe.
    let mut song = Song::default();
    song.tracks[2].volume = 30;
    let mut engine = engine(&song);
    assert_eq!(peak(&render(&mut engine, 1_000)), 0.0);
    for volume in [100, 0, 70] {
        song.tracks[2].volume = volume;
        load(&mut engine, &song);
        assert_eq!(peak(&render(&mut engine, 2_000)), 0.0, "{volume}");
    }
    // Y la primera nota sale con el volumen puesto, sin arrastrar el cambio.
    engine.play(0.0);
    engine.preview(2, 0, 57, 15);
    let quiet = swing(&render(&mut engine, 4_800));
    let mut loud = common::engine(&Song::default());
    loud.preview(2, 0, 57, 15);
    let ratio = quiet / swing(&render(&mut loud, 4_800));
    assert!((0.6..0.85).contains(&ratio), "{ratio}");
}

// --- Salida ---

#[test]
fn resting_levels_do_not_click() {
    let mut engine = engine(&Song::default());
    engine.play(0.0);
    assert_eq!(peak(&render(&mut engine, 5_000)), 0.0);
    // El triángulo descansa en 15: la primera nota de otra pista no debe sumar ese nivel.
    engine.preview(0, 0, 69, 1);
    let first = peak(&render(&mut engine, 5_000));
    assert!((0.005..0.03).contains(&first), "{first}");
}

#[test]
fn output_does_not_depend_on_block_size() {
    let song = dense_song();
    let total = 130_000; // más de una vuelta
    let mut reference = engine(&song);
    reference.play(0.0);
    let expected = render(&mut reference, total);
    assert!(peak(&expected) > 0.1);
    for block in [1, 7, 128, 333, 1024, 5_000] {
        let mut engine = engine(&song);
        engine.play(0.0);
        let mut out = Vec::new();
        while out.len() < total {
            out.extend(render(&mut engine, block.min(total - out.len())));
        }
        assert!(out == expected, "bloque {block}");
        assert_eq!(engine.position(), reference.position());
    }
}

#[test]
fn works_at_44100_and_48000() {
    for rate in [44_100.0, 48_000.0] {
        let mut engine = engine_at(rate, &dense_song());
        engine.play(0.0);
        let out = render(&mut engine, rate as usize * 2);
        assert!(out.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
        assert!(peak(&out) > 0.1, "{rate}");
        // 2 s a 120 ppm son 384 ticks: una vuelta exacta.
        let position = engine.position();
        assert!(!(0.1..=383.9).contains(&position), "{rate}: {position}");
    }
}

#[test]
fn tv_option_changes_the_sound() {
    let mut song = dense_song();
    let mut tv = engine(&song);
    tv.play(0.0);
    song.tv = false;
    let mut clean = engine(&song);
    clean.play(0.0);
    assert_ne!(render(&mut tv, 5_000), render(&mut clean, 5_000));
}

#[test]
fn scope_is_chronological_and_normalized() {
    let mut song = Song::with_notes(&[(0, 0, 4, 45)]);
    song.instruments[0].timbre = Seq(vec![2], -1, -1);
    let mut engine = engine(&song);
    engine.play(0.0);
    render(&mut engine, 1_000 + 100); // la nota acaba en la muestra 1000
    let scope = engine.scope(0);
    assert!(scope[..156].contains(&1.0));
    assert!(scope[156..].iter().all(|v| *v == 0.0));
    assert_eq!(engine.scope(99), &[0.0; 256]);
    assert_eq!(engine.scope(usize::MAX), &[0.0; 256]);
}

// --- Seguridad ---

#[test]
fn everything_is_safe_before_a_song_is_loaded() {
    let mut engine = Engine::new(48_000.0);
    engine.play(0.0);
    engine.preview(0, 0, 60, 15);
    engine.preview_off();
    assert_eq!(peak(&render(&mut engine, 3_000)), 0.0);
    engine.stop();
    assert_eq!(engine.position(), 0.0);
    assert_eq!(engine.scope(0), &[0.0; 256]);
    assert!(engine.load_song(&[]).is_err());
    engine.play(0.0);
    assert!(!engine.is_playing());
    engine.render(&mut [], &mut []);
}

#[test]
fn preview_ignores_unknown_track_or_instrument() {
    let mut engine = engine(&Song::default());
    engine.preview(99, 0, 60, 15);
    engine.preview(usize::MAX, usize::MAX, 60, 15);
    engine.preview(0, 1, 60, 15);
    assert_eq!(peak(&render(&mut engine, 1_000)), 0.0);
}

#[test]
fn bad_magic_version_or_truncated_is_error_and_keeps_old_song() {
    let song = dense_song();
    let good = song.words();
    let mut engine = engine(&song);
    let mut reference = common::engine(&song);
    engine.play(0.0);
    reference.play(0.0);
    let with = |index: usize, value: i32| {
        let mut words = good.clone();
        words[index] = value;
        words
    };
    let instrument = 16 + 4 * 5;
    let note = instrument + 144 * 2;
    let sample = note + 6 * song.notes.len();
    let cases = [
        (vec![], SongError::Truncated),
        (good[..15].to_vec(), SongError::Truncated),
        (good[..good.len() - 1].to_vec(), SongError::Truncated),
        (vec![0; MAX_WORDS + 1], SongError::TooLarge),
        (with(0, 1), SongError::BadMagic),
        (with(1, 1), SongError::BadVersion), // la versión anterior, sin volumen en %
        (with(1, 3), SongError::BadVersion),
        (with(2, 5_999), SongError::BadValue),
        (with(2, 24_001), SongError::BadValue),
        (with(3, -1), SongError::BadValue),
        (with(3, 384), SongError::BadValue),
        (with(4, 0), SongError::BadValue),
        (with(5, 17), SongError::TooLarge),
        (with(5, -1), SongError::BadValue),
        (with(6, 129), SongError::TooLarge),
        (with(7, 8_193), SongError::TooLarge),
        (with(7, i32::MIN), SongError::BadValue),
        (with(8, 17), SongError::TooLarge),
        (with(16, 4), SongError::BadValue), // tipo de pista
        (with(16, -1), SongError::BadValue),
        (with(instrument, 33), SongError::BadValue), // largo de secuencia
        (with(instrument, -1), SongError::BadValue),
        (with(instrument + 140, 1), SongError::BadValue), // sample
        (with(instrument + 140, -2), SongError::BadValue),
        (with(note, 5), SongError::BadValue), // pista
        (with(note, -1), SongError::BadValue),
        (with(note + 1, -1), SongError::BadValue), // inicio
        (with(note + 1, 1), SongError::BadValue),  // desordenada
        (with(note + 2, -1), SongError::BadValue), // duración
        (with(note + 5, 2), SongError::BadValue),  // instrumento
        (with(note + 5, -1), SongError::BadValue),
        (with(sample, 4_082), SongError::TooLarge),
        (with(sample, -1), SongError::BadValue),
    ];
    for (n, (words, error)) in cases.into_iter().enumerate() {
        assert_eq!(engine.load_song(&words), Err(error), "caso {n}");
        assert_eq!(
            render(&mut engine, 500),
            render(&mut reference, 500),
            "caso {n}"
        );
    }
    assert!(engine.is_playing());
}

#[test]
fn limits_are_accepted() {
    for bpm_x100 in [6_000, 24_000] {
        let song = Song {
            bpm_x100,
            ..Song::default()
        };
        engine(&song);
    }
    let empty = Song {
        tracks: vec![],
        instruments: vec![],
        ..Song::default()
    };
    let mut engine = engine(&empty);
    engine.play(0.0);
    assert_eq!(peak(&render(&mut engine, 1_000)), 0.0);
}

/// Generador xorshift: determinista y suficiente para las pruebas.
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    fn word(&mut self) -> i32 {
        match self.below(6) {
            0 => i32::MIN,
            1 => i32::MAX,
            2 => -1,
            3 => self.below(40) as i32,
            4 => self.below(10_000) as i32,
            _ => self.next() as i32,
        }
    }
}

/// Usa el motor tras una carga cualquiera, haya salido bien o mal.
fn exercise(engine: &mut Engine, random: &mut Random) {
    match random.below(4) {
        0 => engine.play(f64::from(random.word())),
        1 => engine.preview(
            random.below(18),
            random.below(4),
            random.word(),
            random.word(),
        ),
        2 => engine.preview_off(),
        _ => (),
    }
    let frames = random.below(300);
    let out = render(engine, frames);
    assert!(out.iter().all(|s| s.abs() <= 1.0));
    assert!(engine.position() >= 0.0);
    engine.scope(random.below(20));
    if random.below(20) == 0 {
        engine.stop();
    }
}

#[test]
fn garbage_never_panics() {
    let mut random = Random(0x9E37_79B9_7F4A_7C15);
    let mut engine = engine(&dense_song());
    for _ in 0..500 {
        let len = random.below(800);
        let mut words: Vec<i32> = (0..len).map(|_| random.word()).collect();
        // La mitad, con cabecera creíble para llegar más adentro.
        if len > 16 && random.below(2) == 0 {
            words[..10].copy_from_slice(&[0x50554C38, 2, 12_000, 0, 384, 2, 1, 8, 1, 3]);
        }
        let _ = engine.load_song(&words);
        exercise(&mut engine, &mut random);
    }
}

#[test]
fn mutated_songs_never_panic() {
    let mut random = Random(0x0123_4567_89AB_CDEF);
    let valid = dense_song().words();
    let mut engine = engine(&dense_song());
    let mut accepted = 0;
    for round in 0..3_000 {
        let mut words = valid.clone();
        for _ in 0..=random.below(3) {
            let index = random.below(words.len());
            words[index] = random.word();
        }
        if round % 10 == 0 {
            words.truncate(random.below(words.len()));
        }
        accepted += usize::from(engine.load_song(&words).is_ok());
        exercise(&mut engine, &mut random);
    }
    assert!((300..2_900).contains(&accepted), "{accepted}");
}

// --- Rendimiento: cargo test -p pulso8-engine --release --test engine -- --ignored perf ---

#[test]
#[ignore = "solo en release"]
fn perf_sixty_seconds_of_five_dense_tracks() {
    let mut engine = engine(&dense_song());
    engine.play(0.0);
    let started = std::time::Instant::now();
    let (mut l, mut r) = ([0.0; 128], [0.0; 128]);
    for _ in 0..60 * 48_000 / 128 {
        engine.render(&mut l, &mut r);
    }
    let elapsed = started.elapsed();
    println!("60 s en {elapsed:?}");
    assert!(elapsed.as_secs_f64() < 3.0, "{elapsed:?}");
}
