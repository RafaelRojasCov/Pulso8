//! El motor no reserva ni libera memoria después de crearse.

mod common;

use common::*;
use pulso8_engine::Engine;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

thread_local! {
    static CALLS: Cell<usize> = const { Cell::new(0) };
}

struct Counting;

fn count() {
    CALLS.with(|calls| calls.set(calls.get() + 1));
}

// SAFETY: delega todo en `System`; solo añade un contador por hilo que no reserva memoria.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        count();
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        count();
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        count();
        unsafe { System.realloc(ptr, layout, size) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

/// La canción más grande que admite el formato.
fn largest_song() -> Song {
    let mut song = dense_song();
    song.tracks.resize(
        16,
        Track {
            kind: PULSE,
            volume: 100,
            muted: false,
        },
    );
    song.instruments.resize(128, Instr::default());
    song.samples.resize(16, vec![0x55; 4081]);
    let last = song.notes[song.notes.len() - 1];
    song.notes.resize(8192, last);
    song
}

#[test]
fn render_and_load_do_not_allocate() {
    let dense = dense_song().words();
    let largest = largest_song().words();
    let truncated = &largest[..largest.len() - 1];
    let mut quieter = dense_song();
    quieter.tracks[0].volume = 40;
    quieter.tracks[2].volume = 0;
    let quieter = quieter.words();
    let mut engine = Engine::new(48_000.0);
    let (mut l, mut r) = (vec![0.0; 3000], vec![0.0; 3000]);

    let before = CALLS.with(Cell::get);
    engine.render(&mut l, &mut r);
    engine.load_song(&dense).unwrap();
    engine.play(0.0);
    for _ in 0..40 {
        engine.render(&mut l, &mut r);
    }
    // Cambiar el volumen mientras suena: el fundido tampoco reserva memoria.
    engine.load_song(&quieter).unwrap();
    for _ in 0..40 {
        engine.render(&mut l, &mut r);
    }
    engine.load_song(&largest).unwrap();
    engine.render(&mut l, &mut r);
    assert!(engine.load_song(truncated).is_err());
    engine.preview(4, 1, 15, 15);
    engine.preview(0, 0, 60, 15);
    engine.render(&mut l, &mut r);
    engine.load_song(&dense).unwrap();
    engine.preview_off();
    engine.render(&mut l, &mut r);
    engine.play(100.0);
    engine.render(&mut l, &mut r);
    engine.pause();
    engine.render(&mut l, &mut r);
    engine.load_song(&dense).unwrap();
    engine.resume();
    engine.render(&mut l, &mut r);
    engine.pause();
    engine.render(&mut l, &mut r);
    // Saltar en pausa, parado y sonando (con su fundido) tampoco reserva memoria.
    engine.seek(200.0);
    engine.resume();
    engine.render(&mut l, &mut r);
    engine.seek(40.0);
    engine.render(&mut l, &mut r);
    engine.seek(300.0);
    engine.seek(12.0);
    for _ in 0..4 {
        engine.render(&mut l, &mut r);
    }
    engine.pause();
    engine.seek(150.0);
    engine.stop();
    engine.seek(96.0);
    engine.render(&mut l, &mut r);
    engine.stop();
    engine.render(&mut l, &mut r);
    let scope_len = engine.scope(0).len();
    let calls = CALLS.with(Cell::get) - before;

    assert_eq!(calls, 0);
    assert_eq!(scope_len, 256);

    // El contador funciona de verdad.
    drop(std::hint::black_box(vec![1u8; 10]));
    assert_eq!(CALLS.with(Cell::get) - before, 2);
}
