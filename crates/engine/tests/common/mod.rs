//! Constructor de canciones compiladas, solo para pruebas.
#![allow(dead_code)] // cada archivo de pruebas usa una parte

use pulso8_engine::Engine;

pub const PULSE: i32 = 0;
pub const TRIANGLE: i32 = 1;
pub const NOISE: i32 = 2;
pub const DPCM: i32 = 3;

/// Secuencia de instrumento: valores, loop o -1 y salida o -1.
#[derive(Clone)]
pub struct Seq(pub Vec<i32>, pub i32, pub i32);

impl Seq {
    pub fn none() -> Self {
        Seq(vec![], -1, -1)
    }
}

#[derive(Clone)]
pub struct Instr {
    pub volume: Seq,
    pub arpeggio: Seq,
    pub tone: Seq,
    pub timbre: Seq,
    pub sample: i32,
}

impl Default for Instr {
    /// Volumen 15 sostenido y ciclo de trabajo del 50 %.
    fn default() -> Self {
        Instr {
            volume: Seq::none(),
            arpeggio: Seq::none(),
            tone: Seq::none(),
            timbre: Seq(vec![2], -1, -1),
            sample: -1,
        }
    }
}

#[derive(Clone, Copy)]
pub struct Track {
    pub kind: i32,
    /// Volumen en el mezclador, de 0 a 100 %.
    pub volume: i32,
    pub muted: bool,
}

#[derive(Clone, Copy)]
pub struct Note {
    pub track: i32,
    pub start: i32,
    pub length: i32,
    pub pitch: i32,
    pub velocity: i32,
    pub instrument: i32,
}

/// Por defecto: 120 ppm, un compás de 4/4 en loop, las cinco pistas del NES y un instrumento.
#[derive(Clone)]
pub struct Song {
    pub bpm_x100: i32,
    pub loop_start: i32,
    pub loop_end: i32,
    pub tv: bool,
    pub looping: bool,
    pub tracks: Vec<Track>,
    pub instruments: Vec<Instr>,
    pub notes: Vec<Note>,
    pub samples: Vec<Vec<u8>>,
}

impl Default for Song {
    fn default() -> Self {
        Song {
            bpm_x100: 12_000,
            loop_start: 0,
            loop_end: 384,
            tv: false,
            looping: true,
            tracks: [PULSE, PULSE, TRIANGLE, NOISE, DPCM]
                .map(|kind| Track {
                    kind,
                    volume: 100,
                    muted: false,
                })
                .to_vec(),
            instruments: vec![Instr::default()],
            notes: vec![],
            samples: vec![],
        }
    }
}

impl Song {
    /// Canción por defecto con estas notas: (pista, inicio, duración, altura).
    pub fn with_notes(notes: &[(i32, i32, i32, i32)]) -> Self {
        let mut song = Song::default();
        for &(track, start, length, pitch) in notes {
            song.notes.push(Note {
                track,
                start,
                length,
                pitch,
                velocity: 15,
                instrument: 0,
            });
        }
        song
    }

    pub fn words(&self) -> Vec<i32> {
        let options = i32::from(self.tv) | (i32::from(self.looping) << 1);
        let mut w = vec![
            0x50554C38,
            2,
            self.bpm_x100,
            self.loop_start,
            self.loop_end,
            self.tracks.len() as i32,
            self.instruments.len() as i32,
            self.notes.len() as i32,
            self.samples.len() as i32,
            options,
        ];
        w.resize(16, 0);
        for t in &self.tracks {
            w.extend([t.kind, t.volume, i32::from(t.muted), 0]);
        }
        for i in &self.instruments {
            for Seq(values, loop_at, release_at) in [&i.volume, &i.arpeggio, &i.tone, &i.timbre] {
                w.extend([values.len() as i32, *loop_at, *release_at]);
                w.extend((0..32).map(|n| values.get(n).copied().unwrap_or(0)));
            }
            w.extend([i.sample, 0, 0, 0]);
        }
        for n in &self.notes {
            w.extend([
                n.track,
                n.start,
                n.length,
                n.pitch,
                n.velocity,
                n.instrument,
            ]);
        }
        for s in &self.samples {
            w.push(s.len() as i32);
            for bytes in s.chunks(4) {
                let mut word = [0; 4];
                word[..bytes.len()].copy_from_slice(bytes);
                w.push(i32::from_le_bytes(word));
            }
        }
        w
    }
}

pub fn engine_at(sample_rate: f32, song: &Song) -> Engine {
    let mut engine = Engine::new(sample_rate);
    engine.load_song(&song.words()).expect("canción válida");
    engine
}

/// Motor a 48 kHz con la canción cargada.
pub fn engine(song: &Song) -> Engine {
    engine_at(48_000.0, song)
}

pub fn load(engine: &mut Engine, song: &Song) {
    engine.load_song(&song.words()).expect("canción válida");
}

/// Genera `frames` muestras y devuelve el canal izquierdo.
pub fn render(engine: &mut Engine, frames: usize) -> Vec<f32> {
    let (mut l, mut r) = (vec![0.0; frames], vec![0.0; frames]);
    engine.render(&mut l, &mut r);
    assert_eq!(l, r);
    l
}

pub fn peak(signal: &[f32]) -> f32 {
    signal.iter().fold(0.0, |p, s| p.max(s.abs()))
}

/// Diferencia entre el máximo y el mínimo: ignora la componente continua que aún se asienta.
pub fn swing(signal: &[f32]) -> f32 {
    let max = signal.iter().copied().fold(f32::MIN, f32::max);
    let min = signal.iter().copied().fold(f32::MAX, f32::min);
    max - min
}

/// Cinco pistas densas: semicorcheas con arpegio, vibrato, ruido rápido y DPCM.
pub fn dense_song() -> Song {
    let mut song = Song {
        tv: true,
        ..Song::default()
    };
    song.instruments = vec![
        Instr {
            volume: Seq(vec![15, 12, 9, 7, 4, 2], 1, 4),
            arpeggio: Seq(vec![0, 4, 7, 12], 0, -1),
            tone: Seq(vec![0, 3, 0, -3], 0, -1),
            timbre: Seq(vec![0, 1, 2, 3], 0, -1),
            sample: -1,
        },
        Instr {
            sample: 0,
            ..Instr::default()
        },
    ];
    song.samples = vec![
        (0..1500u32)
            .map(|n| if n % 16 < 8 { 0xFF } else { 0x00 })
            .collect(),
    ];
    for step in 0..16 {
        for (track, pitch) in [(0, 72), (1, 84), (2, 48), (3, 0), (4, 15)] {
            song.notes.push(Note {
                track,
                start: step * 24,
                length: 20,
                pitch,
                velocity: 15,
                instrument: i32::from(track == 4),
            });
        }
    }
    song
}
