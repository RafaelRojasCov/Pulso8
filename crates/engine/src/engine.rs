//! El motor: reproduce una canción compilada en tiempo real.
//!
//! Solo `Engine::new` reserva memoria; todo lo demás puede llamarse desde el hilo de audio.

use crate::blip::MAX_BLOCK;
use crate::mixer::{Output, OutputFilter};
use crate::song::{DPCM, Kind, MAX_TRACKS, Note, SLOTS, Song, SongError, TICKS_PER_BEAT, level};
use crate::voice::{Chip, Voice};

/// Muestras de la onda de cada pista.
const SCOPE_LEN: usize = 256;
static SILENT_SCOPE: [f32; SCOPE_LEN] = [0.0; SCOPE_LEN];
const FRAMES_PER_SECOND: f64 = 60.0;
/// Margen en ticks (menos de una milésima de muestra) para que el redondeo acumulado de la
/// posición no adelante una muestra lo que cae justo en ella.
const TICK_MARGIN: f64 = 1e-6;

pub struct Engine {
    sample_rate: f64,
    /// Muestras por cuadro de 1/60 s.
    frame_len: f64,
    song: Song,
    /// Donde se lee la canción siguiente antes de intercambiarla.
    spare: Song,
    loaded: bool,
    /// Voz de cada pista; las pistas sin canal nunca tienen.
    voices: [Option<Voice>; MAX_TRACKS],
    chip: Chip,
    /// Los dos filtros corren siempre: cambiar de uno a otro no arranca desde cero.
    clean: OutputFilter,
    tv: OutputFilter,
    /// Onda de cada canal, escrita dos veces para poder leerla seguida desde `scope_pos`.
    scopes: [[f32; SCOPE_LEN * 2]; SLOTS],
    scope_pos: usize,
    playing: bool,
    /// Posición de la próxima muestra. Las notas anteriores (salvo `TICK_MARGIN`) ya se
    /// han disparado.
    tick: f64,
    start_tick: f64,
    ticks_per_sample: f64,
    /// Próxima nota por disparar.
    next_note: usize,
}

impl Engine {
    pub fn new(sample_rate: f32) -> Self {
        // Fuera de este rango los filtros de salida no son estables.
        let sample_rate = if sample_rate.is_finite() {
            sample_rate.clamp(32_000.0, 192_000.0)
        } else {
            48_000.0
        };
        let rate = f64::from(sample_rate);
        Self {
            sample_rate: rate,
            frame_len: rate / FRAMES_PER_SECOND,
            song: Song::new(),
            spare: Song::new(),
            loaded: false,
            voices: [None; MAX_TRACKS],
            chip: Chip::new(rate),
            clean: OutputFilter::new(sample_rate, Output::Clean),
            tv: OutputFilter::new(sample_rate, Output::Tv),
            scopes: [[0.0; SCOPE_LEN * 2]; SLOTS],
            scope_pos: 0,
            playing: false,
            tick: 0.0,
            start_tick: 0.0,
            ticks_per_sample: 0.0,
            next_note: 0,
        }
    }

    /// Cambia la canción sin interrumpir la reproducción. Si hay un error, sigue la anterior.
    pub fn load_song(&mut self, words: &[i32]) -> Result<(), SongError> {
        self.spare.parse(words)?;
        std::mem::swap(&mut self.song, &mut self.spare);
        self.loaded = true;
        self.ticks_per_sample = self.song.bpm * TICKS_PER_BEAT / (60.0 * self.sample_rate);

        for track in 0..MAX_TRACKS {
            self.voices[track] = self.voices[track].and_then(|voice| self.carry_over(track, voice));
        }
        for slot in 0..SLOTS {
            let track = self.song.slots[slot];
            let volume = track.map_or(1.0, |t| self.song.tracks[t].volume);
            let sounding = track.is_some_and(|t| self.voices[t].is_some());
            self.chip.set_volume(slot, volume, sounding);
        }
        if self.playing {
            if self.tick >= self.song.loop_end {
                self.release_song_voices(f64::INFINITY);
                if self.song.looping {
                    self.tick = self.wrapped(self.tick);
                } else {
                    self.finish();
                }
            }
            self.next_note = self.song.first_note_from(self.tick - TICK_MARGIN);
        }
        for slot in 0..SLOTS {
            self.refresh(slot);
        }
        Ok(())
    }

    /// Reproduce desde `from_tick`, sin perseguir las notas que ya habrían empezado.
    pub fn play(&mut self, from_tick: f64) {
        if !self.loaded {
            return;
        }
        self.cut_voices(|voice| !voice.preview);
        let from = if from_tick.is_finite() {
            from_tick.max(0.0)
        } else {
            0.0
        };
        self.start_tick = if self.song.looping {
            self.wrapped(from)
        } else {
            from
        };
        self.tick = self.start_tick;
        self.next_note = self.song.first_note_from(self.tick);
        self.playing = self.tick < self.song.loop_end;
    }

    /// Para, calla todo y vuelve al punto de partida.
    pub fn stop(&mut self) {
        self.cut_voices(|_| true);
        self.finish();
    }

    pub fn is_playing(&self) -> bool {
        self.playing
    }

    /// Posición en ticks.
    pub fn position(&self) -> f64 {
        self.tick
    }

    /// Toca una nota suelta en la pista hasta `preview_off` o la siguiente en ella.
    pub fn preview(&mut self, track: usize, instrument: usize, pitch: i32, velocity: i32) {
        if track < self.song.tracks.len() && instrument < self.song.instruments.len() {
            let note = Note {
                track,
                start: 0,
                end: 0,
                pitch,
                velocity: level(velocity),
                instrument,
            };
            self.start_voice(&note, true);
        }
    }

    /// Suelta todas las notas de la escucha previa.
    pub fn preview_off(&mut self) {
        self.release_voices(|voice| voice.preview);
    }

    /// Genera audio. Los dos canales llevan la misma señal.
    pub fn render(&mut self, left: &mut [f32], right: &mut [f32]) {
        for (left, right) in left.chunks_mut(MAX_BLOCK).zip(right.chunks_mut(MAX_BLOCK)) {
            let len = left.len().min(right.len());
            self.render_block(&mut left[..len]);
            right[..len].copy_from_slice(&left[..len]);
        }
    }

    /// Últimas 256 muestras del canal de la pista, de 0 a 1 por su volumen, de la más antigua
    /// a la más nueva.
    pub fn scope(&self, track: usize) -> &[f32; SCOPE_LEN] {
        self.song
            .tracks
            .get(track)
            .filter(|track| !track.muted)
            .and_then(|track| track.slot)
            .and_then(|slot| self.scopes[slot][self.scope_pos..].first_chunk())
            .unwrap_or(&SILENT_SCOPE)
    }

    fn render_block(&mut self, out: &mut [f32]) {
        for index in 0..out.len() {
            if self.playing {
                self.advance_transport();
            }
            self.advance_voices();
            let active = self
                .song
                .slots
                .map(|track| track.is_some_and(|t| self.voices[t].is_some()));
            self.chip.run(index, active);
            self.write_scopes();
        }
        self.chip.read(out);
        for sample in out {
            let (clean, tv) = (self.clean.process(*sample), self.tv.process(*sample));
            *sample = if self.song.tv { tv } else { clean }.clamp(-1.0, 1.0);
        }
    }

    // --- Transporte ---

    /// Avanza una muestra: termina y dispara las notas que caen en ella.
    fn advance_transport(&mut self) {
        let next = self.tick + self.ticks_per_sample;
        let due = next - TICK_MARGIN;
        let loop_end = self.song.loop_end;
        if due < loop_end {
            self.release_song_voices(due);
            self.start_notes_before(due);
            self.tick = next;
            return;
        }
        self.release_song_voices(loop_end);
        self.start_notes_before(loop_end);
        self.release_song_voices(f64::INFINITY);
        if self.song.looping {
            self.tick = self.song.loop_start + (next - loop_end);
            self.next_note = self.song.first_note_from(self.song.loop_start);
            self.start_notes_before(self.tick - TICK_MARGIN);
        } else {
            self.finish();
        }
    }

    fn finish(&mut self) {
        self.playing = false;
        self.tick = self.start_tick;
    }

    /// Lleva al interior del loop un tick que queda más allá de su final.
    fn wrapped(&self, tick: f64) -> f64 {
        let (start, end) = (self.song.loop_start, self.song.loop_end);
        if tick < end {
            tick
        } else {
            start + (tick - start) % (end - start)
        }
    }

    fn start_notes_before(&mut self, tick: f64) {
        while let Some(&note) = self.song.notes.get(self.next_note) {
            if f64::from(note.start) >= tick {
                break;
            }
            self.next_note += 1;
            let previewing = self.voices[note.track].is_some_and(|v| v.preview && v.is_held());
            if !previewing && !self.song.tracks[note.track].muted {
                self.start_voice(&note, false);
            }
        }
    }

    /// Termina las notas de la canción que acaban antes de `tick`.
    fn release_song_voices(&mut self, tick: f64) {
        self.release_voices(|voice| !voice.preview && f64::from(voice.end) < tick);
    }

    // --- Voces ---

    fn start_voice(&mut self, note: &Note, preview: bool) {
        let track = self.song.tracks[note.track];
        let Some(slot) = track.slot else { return };
        self.voices[note.track] = Some(Voice::new(note, preview, self.frame_len));
        if slot == DPCM {
            self.chip.silence(slot);
            let audible = note.velocity > 0 && track.gain() > 0;
            if let Some(sample) = self.song.sample(note.instrument).filter(|_| audible) {
                self.chip.start_sample(sample, note.pitch);
            }
        } else {
            self.chip.attack(slot);
            self.refresh(slot);
        }
    }

    /// Corta al instante las voces que cumplan `which`.
    fn cut_voices(&mut self, which: impl Fn(&Voice) -> bool) {
        for slot in 0..SLOTS {
            let Some(track) = self.song.slots[slot] else {
                continue;
            };
            if self.voices[track].is_some_and(|voice| which(&voice)) {
                self.voices[track] = None;
                self.refresh(slot);
            }
        }
    }

    /// Termina las notas que cumplan `which` y sigan pulsadas.
    fn release_voices(&mut self, which: impl Fn(&Voice) -> bool) {
        for slot in 0..SLOTS {
            let Some(track) = self.song.slots[slot] else {
                continue;
            };
            let Some(voice) = &mut self.voices[track] else {
                continue;
            };
            if voice.released || !which(voice) {
                continue;
            }
            let instrument = &self.song.instruments[voice.instrument];
            voice.release(instrument, self.frame_len);
            // El DPCM no tiene secuencias: su sample suena hasta el final.
            if slot != DPCM && !instrument.volume.has_release() {
                self.voices[track] = None;
            }
            self.refresh(slot);
        }
    }

    /// Deja pasar una muestra en todas las voces.
    fn advance_voices(&mut self) {
        for slot in 0..SLOTS {
            let Some(track) = self.song.slots[slot] else {
                continue;
            };
            let Some(voice) = &mut self.voices[track] else {
                continue;
            };
            if slot == DPCM {
                if voice.released && !self.chip.sample_is_playing() {
                    self.voices[track] = None;
                }
            } else if voice.tick(self.frame_len) {
                if !voice.advance(&self.song.instruments[voice.instrument]) {
                    self.voices[track] = None;
                }
                self.refresh(slot);
            }
        }
    }

    /// Pone el canal como pide su voz, o lo calla si no tiene.
    fn refresh(&mut self, slot: usize) {
        let track = self.song.slots[slot];
        let Some((track, voice)) = track.and_then(|t| Some((t, self.voices[t].as_ref()?))) else {
            self.chip.silence(slot);
            return;
        };
        let gain = self.song.tracks[track].gain();
        if slot != DPCM {
            let instrument = &self.song.instruments[voice.instrument];
            self.chip.set(slot, &voice.sound(instrument, gain));
        } else if gain == 0 || voice.velocity == 0 {
            self.chip.silence(slot);
        }
    }

    /// Decide si una voz sobrevive al cambio de canción (la anterior está en `spare`)
    /// y la pone al día con la nueva.
    fn carry_over(&self, index: usize, mut voice: Voice) -> Option<Voice> {
        let track = self.song.tracks.get(index)?;
        track.slot?;
        let instrument = self.song.instruments.get(voice.instrument)?;
        let same_kind = self
            .spare
            .tracks
            .get(index)
            .is_some_and(|t| t.kind == track.kind);
        // Ya soltada y sin salida que la termine, quedaría pegada.
        let stuck = voice.released && track.kind != Kind::Dpcm && !instrument.volume.has_release();
        if !same_kind || stuck {
            return None;
        }
        if !voice.preview {
            let (start, pitch) = (voice.start, voice.pitch);
            let note = self.song.find_note(index, start, pitch, voice.instrument)?;
            if track.muted {
                return None;
            }
            voice.end = note.end;
            voice.velocity = note.velocity;
        }
        Some(voice)
    }

    fn write_scopes(&mut self) {
        for (slot, scope) in self.scopes.iter_mut().enumerate() {
            let level = self.chip.level(slot);
            scope[self.scope_pos] = level;
            scope[self.scope_pos + SCOPE_LEN] = level;
        }
        self.scope_pos = (self.scope_pos + 1) % SCOPE_LEN;
    }
}
