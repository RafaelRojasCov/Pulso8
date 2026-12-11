//! Lee la canción compilada: un bloque de palabras `i32` que prepara la interfaz.

use crate::dpcm::SAMPLE_CAPACITY;
use crate::macros::{MAX_STEPS, Sequence};
use std::ops::Range;

/// Palabras máximas de una canción compilada.
pub const MAX_WORDS: usize = 90_000;
pub const MAX_TRACKS: usize = 16;
pub const TICKS_PER_BEAT: f64 = 96.0;

const MAX_INSTRUMENTS: usize = 128;
const MAX_NOTES: usize = 8192;
const MAX_SAMPLES: usize = 16;

const MAGIC: i32 = 0x50554C38;
/// 2: la segunda palabra de cada pista es su volumen en el mezclador, de 0 a 100 %.
const VERSION: i32 = 2;
const HEADER_WORDS: usize = 16;
const TRACK_WORDS: usize = 4;
const INSTRUMENT_WORDS: usize = 144;
const SEQUENCE_WORDS: usize = 3 + MAX_STEPS;
const NOTE_WORDS: usize = 6;
const OPTION_TV: i32 = 1;
const OPTION_LOOP: i32 = 2;

/// Canales del chip, en el orden del mezclador.
pub const SLOTS: usize = 5;
pub const TRIANGLE: usize = 2;
pub const NOISE: usize = 3;
pub const DPCM: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SongError {
    BadMagic,
    BadVersion,
    Truncated,
    TooLarge,
    BadValue,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Pulse,
    Triangle,
    Noise,
    Dpcm,
}

#[derive(Debug, Clone, Copy)]
pub struct Track {
    pub kind: Kind,
    /// Volumen en el mezclador, de 0.0 a 1.0. A 1.0 suena como el chip sin más.
    pub volume: f32,
    pub muted: bool,
    /// Canal del chip; ninguno si ya los ocupan pistas anteriores del mismo tipo.
    pub slot: Option<usize>,
}

impl Track {
    /// Volumen 0..=15 del registro del chip: 0 si está silenciada. El volumen de la pista no
    /// entra aquí sino en el mezclador, para que también valga en el triángulo y el DPCM.
    pub fn gain(&self) -> u8 {
        if self.muted { 0 } else { 15 }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Instrument {
    pub volume: Sequence,
    pub arpeggio: Sequence,
    pub tone: Sequence,
    pub timbre: Sequence,
    pub sample: Option<usize>,
}

#[derive(Debug, Clone, Copy)]
pub struct Note {
    pub track: usize,
    pub start: i32,
    pub end: i32,
    pub pitch: i32,
    pub velocity: u8,
    pub instrument: usize,
}

/// Una canción ya leída. Reserva toda su memoria al crearse; `parse` no reserva más.
pub struct Song {
    pub bpm: f64,
    pub loop_start: f64,
    pub loop_end: f64,
    pub tv: bool,
    pub looping: bool,
    pub tracks: Vec<Track>,
    pub instruments: Vec<Instrument>,
    /// Ordenadas por inicio.
    pub notes: Vec<Note>,
    /// Pista que maneja cada canal del chip.
    pub slots: [Option<usize>; SLOTS],
    samples: Vec<Range<usize>>,
    sample_bytes: Vec<u8>,
}

impl Song {
    /// Canción vacía, sin pistas.
    pub fn new() -> Self {
        Self {
            bpm: 120.0,
            loop_start: 0.0,
            loop_end: 1.0,
            tv: false,
            looping: false,
            tracks: Vec::with_capacity(MAX_TRACKS),
            instruments: Vec::with_capacity(MAX_INSTRUMENTS),
            notes: Vec::with_capacity(MAX_NOTES),
            slots: [None; SLOTS],
            samples: Vec::with_capacity(MAX_SAMPLES),
            sample_bytes: Vec::with_capacity(MAX_SAMPLES * SAMPLE_CAPACITY),
        }
    }

    /// Sustituye el contenido por el de `words`. Si falla, el contenido queda a medias
    /// y no debe usarse hasta que otra lectura salga bien.
    pub fn parse(&mut self, words: &[i32]) -> Result<(), SongError> {
        if words.len() > MAX_WORDS {
            return Err(SongError::TooLarge);
        }
        let mut rest = words;
        let header = take(&mut rest, HEADER_WORDS)?;
        if header[0] != MAGIC {
            return Err(SongError::BadMagic);
        }
        if header[1] != VERSION {
            return Err(SongError::BadVersion);
        }
        let (bpm, loop_start, loop_end) = (header[2], header[3], header[4]);
        ensure((6_000..=24_000).contains(&bpm) && loop_start >= 0 && loop_end > loop_start)?;
        self.bpm = f64::from(bpm) / 100.0;
        self.loop_start = f64::from(loop_start);
        self.loop_end = f64::from(loop_end);
        let track_count = count(header[5], MAX_TRACKS)?;
        let instrument_count = count(header[6], MAX_INSTRUMENTS)?;
        let note_count = count(header[7], MAX_NOTES)?;
        let sample_count = count(header[8], MAX_SAMPLES)?;
        self.tv = header[9] & OPTION_TV != 0;
        self.looping = header[9] & OPTION_LOOP != 0;

        self.read_tracks(take(&mut rest, track_count * TRACK_WORDS)?)?;
        self.read_instruments(
            take(&mut rest, instrument_count * INSTRUMENT_WORDS)?,
            sample_count,
        )?;
        self.read_notes(take(&mut rest, note_count * NOTE_WORDS)?)?;
        self.read_samples(rest, sample_count)
    }

    fn read_tracks(&mut self, words: &[i32]) -> Result<(), SongError> {
        self.tracks.clear();
        self.slots = [None; SLOTS];
        for (index, word) in words.chunks_exact(TRACK_WORDS).enumerate() {
            let (kind, candidates) = match word[0] {
                0 => (Kind::Pulse, 0..2),
                1 => (Kind::Triangle, TRIANGLE..TRIANGLE + 1),
                2 => (Kind::Noise, NOISE..NOISE + 1),
                3 => (Kind::Dpcm, DPCM..DPCM + 1),
                _ => return Err(SongError::BadValue),
            };
            let slot = candidates.into_iter().find(|s| self.slots[*s].is_none());
            if let Some(slot) = slot {
                self.slots[slot] = Some(index);
            }
            self.tracks.push(Track {
                kind,
                volume: percent(word[1]),
                muted: word[2] != 0,
                slot,
            });
        }
        Ok(())
    }

    fn read_instruments(&mut self, words: &[i32], samples: usize) -> Result<(), SongError> {
        self.instruments.clear();
        for word in words.chunks_exact(INSTRUMENT_WORDS) {
            let sequence = |index: usize| read_sequence(&word[index * SEQUENCE_WORDS..]);
            let sample = match word[4 * SEQUENCE_WORDS] {
                -1 => None,
                sample => Some(index(sample, samples)?),
            };
            self.instruments.push(Instrument {
                volume: sequence(0)?,
                arpeggio: sequence(1)?,
                tone: sequence(2)?,
                timbre: sequence(3)?,
                sample,
            });
        }
        Ok(())
    }

    fn read_notes(&mut self, words: &[i32]) -> Result<(), SongError> {
        self.notes.clear();
        let mut previous_start = 0;
        for word in words.chunks_exact(NOTE_WORDS) {
            let (start, length) = (word[1], word[2]);
            ensure(start >= previous_start && length >= 0)?;
            previous_start = start;
            self.notes.push(Note {
                track: index(word[0], self.tracks.len())?,
                start,
                end: start.saturating_add(length),
                pitch: word[3],
                velocity: level(word[4]),
                instrument: index(word[5], self.instruments.len())?,
            });
        }
        Ok(())
    }

    /// Lee `total` samples. Las palabras que sobren al final se ignoran.
    fn read_samples(&mut self, mut rest: &[i32], total: usize) -> Result<(), SongError> {
        self.samples.clear();
        self.sample_bytes.clear();
        for _ in 0..total {
            let len = count(take(&mut rest, 1)?[0], SAMPLE_CAPACITY)?;
            let words = take(&mut rest, len.div_ceil(4))?;
            let start = self.sample_bytes.len();
            let bytes = words.iter().flat_map(|word| word.to_le_bytes());
            for byte in bytes.take(len) {
                self.sample_bytes.push(byte);
            }
            self.samples.push(start..start + len);
        }
        Ok(())
    }

    /// Bytes del sample de un instrumento, si tiene.
    pub fn sample(&self, instrument: usize) -> Option<&[u8]> {
        let sample = self.instruments[instrument].sample?;
        Some(&self.sample_bytes[self.samples[sample].clone()])
    }

    /// Índice de la primera nota que empieza en `tick` o después.
    pub fn first_note_from(&self, tick: f64) -> usize {
        self.notes
            .partition_point(|note| f64::from(note.start) < tick)
    }

    /// Nota de `track` que empieza en `start` con esa altura y ese instrumento.
    pub fn find_note(
        &self,
        track: usize,
        start: i32,
        pitch: i32,
        instrument: usize,
    ) -> Option<&Note> {
        let first = self.notes.partition_point(|note| note.start < start);
        self.notes[first..]
            .iter()
            .take_while(|note| note.start == start)
            .filter(|n| n.track == track && n.pitch == pitch && n.instrument == instrument)
            .last()
    }
}

impl Default for Song {
    fn default() -> Self {
        Self::new()
    }
}

/// Separa las primeras `n` palabras de `rest`.
fn take<'a>(rest: &mut &'a [i32], n: usize) -> Result<&'a [i32], SongError> {
    let (head, tail) = rest.split_at_checked(n).ok_or(SongError::Truncated)?;
    *rest = tail;
    Ok(head)
}

fn ensure(valid: bool) -> Result<(), SongError> {
    if valid {
        Ok(())
    } else {
        Err(SongError::BadValue)
    }
}

fn count(word: i32, max: usize) -> Result<usize, SongError> {
    let n = usize::try_from(word).map_err(|_| SongError::BadValue)?;
    if n > max {
        Err(SongError::TooLarge)
    } else {
        Ok(n)
    }
}

fn index(word: i32, len: usize) -> Result<usize, SongError> {
    usize::try_from(word)
        .ok()
        .filter(|i| *i < len)
        .ok_or(SongError::BadValue)
}

/// Volumen o fuerza, acotado a 0..=15.
pub fn level(word: i32) -> u8 {
    word.clamp(0, 15) as u8
}

/// Volumen en %, acotado a 0..=100, como fracción de 0.0 a 1.0 (100 % da 1.0 exacto).
fn percent(word: i32) -> f32 {
    word.clamp(0, 100) as f32 / 100.0
}

/// Largo, loop, salida y 32 valores.
fn read_sequence(words: &[i32]) -> Result<Sequence, SongError> {
    let values = &words[3..SEQUENCE_WORDS];
    let len = usize::try_from(words[0]).map_err(|_| SongError::BadValue)?;
    let values = values.get(..len).ok_or(SongError::BadValue)?;
    Ok(Sequence::new(values, words[1], words[2]))
}
