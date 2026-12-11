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
/// Lo que dura el fundido al pausar y al reanudar, en segundos: lo justo para que no haya clic.
const FADE_SECONDS: f64 = 0.003;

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
    /// En pausa: no avanza, está callado y recuerda dónde estaba (`tick`).
    paused: bool,
    /// Volumen de salida (0 a 1) y hacia dónde va. Solo se aparta de 1 al pausar y reanudar.
    gain: f32,
    gain_target: f32,
    gain_step: f32,
    /// Al pausar o parar: en cuanto la salida está callada, se cortan las voces de la canción
    /// (y las de escucha previa, si `cut_previews`).
    cut_when_silent: bool,
    cut_previews: bool,
    /// Volumen de cada muestra del bloque que se genera.
    gains: [f32; MAX_BLOCK],
    /// Posición de la próxima muestra. Las notas anteriores (salvo `TICK_MARGIN`) ya se
    /// han disparado.
    tick: f64,
    start_tick: f64,
    ticks_per_sample: f64,
    /// Próxima nota por disparar.
    next_note: usize,
    /// Muestra del bloque en que los filtros de salida vuelven a empezar desde el silencio.
    filter_reset: Option<usize>,
    /// Un salto (`seek`) mientras suena espera a que el fundido de salida termine: la posición ya
    /// es la nueva, pero el transporte está quieto y la salida baja a cero. Al llegar, se sigue
    /// desde ahí como al reanudar.
    seeking: bool,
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
            paused: false,
            gain: 1.0,
            gain_target: 1.0,
            gain_step: (1.0 / (FADE_SECONDS * rate)) as f32,
            cut_when_silent: false,
            cut_previews: false,
            gains: [1.0; MAX_BLOCK],
            tick: 0.0,
            start_tick: 0.0,
            ticks_per_sample: 0.0,
            next_note: 0,
            filter_reset: None,
            seeking: false,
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
        if self.playing || self.paused {
            if self.tick >= self.song.loop_end {
                self.release_song_voices(f64::INFINITY);
                if self.song.looping {
                    self.tick = self.wrapped(self.tick);
                } else {
                    self.finish();
                }
            }
            if self.playing {
                self.next_note = self.song.first_note_from(self.tick - TICK_MARGIN);
            }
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
        self.unmute();
        self.paused = false;
        self.seeking = false;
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

    /// Para, calla todo y vuelve al punto de partida. También desde la pausa. Si sonaba, se
    /// calla con el mismo fundido corto que la pausa (un corte en seco hace un golpe).
    pub fn stop(&mut self) {
        if self.playing || (self.paused && self.cut_when_silent) {
            self.fade_out(true);
        } else {
            self.cut_voices(|_| true);
            self.unmute();
        }
        self.finish();
    }

    /// Pausa: la posición se queda donde está, el sonido se apaga con un fundido de unos
    /// milisegundos (sin clic) y no queda ninguna nota de la canción. Sin efecto si no suena.
    pub fn pause(&mut self) {
        if !self.playing {
            return;
        }
        self.playing = false;
        self.paused = true;
        // Pausar en pleno salto: se queda en el punto nuevo.
        self.seeking = false;
        self.fade_out(false);
    }

    /// Sigue desde donde se pausó. Las notas que estaban sonando en ese punto vuelven a
    /// sonar (desde su principio); las que empiezan después, a su hora. Sin efecto si no está pausado.
    pub fn resume(&mut self) {
        if !self.paused {
            return;
        }
        // Si se reanuda en medio del fundido, se termina de cortar lo que quedaba.
        self.cut_voices(|voice| !voice.preview);
        self.cut_when_silent = false;
        self.gain_target = 1.0;
        self.paused = false;
        self.continue_from_tick();
    }

    /// Mueve la reproducción a `tick` (se acota a 0 y al final del patrón).
    /// - En pausa: solo cambia el punto de pausa; reanudar sigue desde él.
    /// - Parado: queda en pausa en ese punto (`stop` vuelve al principio).
    /// - Sonando: la salida baja a cero con el mismo fundido corto que la pausa, y al llegar
    ///   sigue desde `tick`, volviendo a disparar las notas que lo cubren (como `resume`). La
    ///   posición que se lee ya es la nueva. Varios saltos seguidos: gana el último.
    pub fn seek(&mut self, tick: f64) {
        if !self.loaded {
            return;
        }
        let tick = if tick.is_finite() {
            tick.max(0.0).min(self.song.loop_end)
        } else {
            0.0
        };
        self.tick = tick;
        if self.playing {
            if !self.seeking {
                self.seeking = true;
                self.fade_out(false);
            }
        } else if !self.paused {
            self.paused = true;
        }
    }

    /// Sigue desde `self.tick`: las notas que lo cubren vuelven a sonar desde su principio y
    /// las que empiezan después, a su hora.
    fn continue_from_tick(&mut self) {
        self.seeking = false;
        if self.song.looping {
            self.tick = self.wrapped(self.tick);
        }
        if self.tick >= self.song.loop_end {
            self.finish();
            return;
        }
        let tick = self.tick;
        let before = self.song.first_note_from(tick - TICK_MARGIN);
        for index in 0..before {
            let note = self.song.notes[index];
            let held = self.voices[note.track].is_some_and(|v| v.preview && v.is_held());
            if f64::from(note.end) > tick && !held && !self.song.tracks[note.track].muted {
                self.start_voice(&note, false);
            }
        }
        self.next_note = before;
        self.playing = true;
    }

    pub fn is_playing(&self) -> bool {
        self.playing
    }

    pub fn is_paused(&self) -> bool {
        self.paused
    }

    /// Posición en ticks.
    pub fn position(&self) -> f64 {
        self.tick
    }

    /// Toca una nota suelta en la pista hasta `preview_off` o la siguiente en ella.
    pub fn preview(&mut self, track: usize, instrument: usize, pitch: i32, velocity: i32) {
        // En pausa la salida está callada: una nota suelta debe oírse.
        self.unmute();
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
            if self.seeking && self.gain == 0.0 {
                // La salida ya está callada y las voces cortadas: se sigue desde el punto nuevo.
                self.cut_voices(|voice| !voice.preview);
                self.unmute();
                // Con la salida a cero, el rastro de continua que dejó lo cortado en los filtros
                // sonaría al subir el volumen como un golpe sordo: se borra.
                self.filter_reset = Some(index);
                self.continue_from_tick();
            }
            if self.playing && !self.seeking {
                self.advance_transport();
            }
            let gain = self.next_gain();
            self.gains[index] = gain;
            if self.cut_when_silent && gain == 0.0 {
                let previews = self.cut_previews;
                self.cut_when_silent = false;
                self.cut_previews = false;
                self.cut_voices(|voice| previews || !voice.preview);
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
        let reset = self.filter_reset.take();
        for (index, (sample, gain)) in out.iter_mut().zip(&self.gains).enumerate() {
            if reset == Some(index) {
                self.clean.reset();
                self.tv.reset();
            }
            let (clean, tv) = (self.clean.process(*sample), self.tv.process(*sample));
            let filtered = if self.song.tv { tv } else { clean };
            *sample = (filtered * gain).clamp(-1.0, 1.0);
        }
    }

    /// El volumen de la próxima muestra: se acerca a su destino sin saltos.
    fn next_gain(&mut self) -> f32 {
        if self.gain < self.gain_target {
            self.gain = (self.gain + self.gain_step).min(self.gain_target);
        } else if self.gain > self.gain_target {
            self.gain = (self.gain - self.gain_step).max(self.gain_target);
        }
        self.gain
    }

    /// Baja la salida a cero y, al llegar, corta las voces.
    fn fade_out(&mut self, previews: bool) {
        self.gain_target = 0.0;
        self.cut_when_silent = true;
        self.cut_previews |= previews;
    }

    /// Vuelve a dejar oír la salida, con un fundido de entrada si estaba callada.
    fn unmute(&mut self) {
        self.cut_when_silent = false;
        self.cut_previews = false;
        self.gain_target = 1.0;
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
        self.paused = false;
        self.seeking = false;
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
