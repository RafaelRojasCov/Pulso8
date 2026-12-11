//! Lo que suena: las voces de cada pista y los canales del chip que las tocan.

use crate::blip::Blip;
use crate::channel::Channel;
use crate::dpcm::Dpcm;
use crate::macros::Cursor;
use crate::mixer::{Fader, nes_mix_gained};
use crate::noise::Noise;
use crate::pulse::Pulse;
use crate::song::{DPCM, Instrument, NOISE, Note, SLOTS, TRIANGLE};
use crate::triangle::Triangle;
use crate::tuning::{CPU_HZ, pulse_period, triangle_period};

/// Periodo de un canal en reposo.
const IDLE_PERIOD: u16 = 2047;
/// Las posiciones dentro de una muestra se redondean a 1/65536: así la parte fraccionaria
/// es exacta en cualquier lugar del bloque y el audio no depende de cómo se trocee.
const POSITION_STEPS: f64 = 65_536.0;

/// Una nota sonando en una pista.
#[derive(Debug, Clone, Copy)]
pub struct Voice {
    pub start: i32,
    pub end: i32,
    pub pitch: i32,
    pub velocity: u8,
    pub instrument: usize,
    /// Viene de la escucha previa y no de la canción.
    pub preview: bool,
    /// La nota ya terminó; suena su salida.
    pub released: bool,
    /// Muestras hasta el próximo cuadro de 1/60 s.
    until_frame: f64,
    volume: Cursor,
    arpeggio: Cursor,
    tone: Cursor,
    timbre: Cursor,
}

/// Lo que una voz pide a su canal en un cuadro.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Sound {
    pub volume: u8,
    /// Altura sin el tono: nota MIDI o índice de ruido.
    pub pitch: f32,
    /// Desvío en semitonos.
    pub tone: f32,
    pub timbre: i32,
}

impl Voice {
    pub fn new(note: &Note, preview: bool, frame_len: f64) -> Self {
        Self {
            start: note.start,
            end: note.end,
            pitch: note.pitch,
            velocity: note.velocity,
            instrument: note.instrument,
            preview,
            released: false,
            until_frame: frame_len,
            volume: Cursor::default(),
            arpeggio: Cursor::default(),
            tone: Cursor::default(),
            timbre: Cursor::default(),
        }
    }

    pub fn is_held(&self) -> bool {
        !self.released
    }

    /// Termina la nota: las secuencias con salida saltan a ella y su primer valor dura
    /// un cuadro entero.
    pub fn release(&mut self, instrument: &Instrument, frame_len: f64) {
        self.released = true;
        self.until_frame = frame_len;
        self.volume.release(&instrument.volume);
        self.arpeggio.release(&instrument.arpeggio);
        self.tone.release(&instrument.tone);
        self.timbre.release(&instrument.timbre);
    }

    /// Deja pasar una muestra. Devuelve verdadero si en ella empieza un cuadro nuevo.
    pub fn tick(&mut self, frame_len: f64) -> bool {
        let due = self.until_frame <= 0.0;
        if due {
            self.until_frame += frame_len;
        }
        self.until_frame -= 1.0;
        due
    }

    /// Avanza las secuencias un cuadro. Devuelve falso si la voz ha terminado.
    pub fn advance(&mut self, instrument: &Instrument) -> bool {
        self.arpeggio.advance(&instrument.arpeggio);
        self.tone.advance(&instrument.tone);
        self.timbre.advance(&instrument.timbre);
        self.volume.advance(&instrument.volume)
    }

    /// Lo que debe sonar ahora, con el volumen de pista `gain`.
    pub fn sound(&self, instrument: &Instrument, gain: u8) -> Sound {
        let sequence = self.volume.value(&instrument.volume, 15);
        let arpeggio = self.arpeggio.value(&instrument.arpeggio, 0);
        Sound {
            volume: mix_volume(sequence, self.velocity, gain),
            pitch: self.pitch as f32 + arpeggio as f32,
            tone: self.tone.value(&instrument.tone, 0) as f32 / 16.0,
            timbre: self.timbre.value(&instrument.timbre, 0),
        }
    }
}

/// `secuencia × fuerza × pista / 225` redondeado; al menos 1 si ninguno es 0.
fn mix_volume(sequence: i32, velocity: u8, gain: u8) -> u8 {
    let product = sequence.clamp(0, 15) as u32 * u32::from(velocity) * u32::from(gain);
    if product == 0 {
        0
    } else {
        ((2 * product + 225) / 450).max(1) as u8
    }
}

/// Duración del fundido al cambiar el volumen de una pista que suena, en segundos.
const FADE_SECONDS: f64 = 0.02;

/// Los cinco canales del 2A03 y la síntesis de su mezcla.
pub struct Chip {
    pulses: [Pulse; 2],
    triangle: Triangle,
    noise: Noise,
    dpcm: Dpcm,
    /// Ciclos de CPU hasta el próximo cambio de cada canal, desde la muestra actual.
    timers: [f64; SLOTS],
    cycles_per_sample: f64,
    /// Niveles y mezcla ya enviados a `blip`.
    levels: [u8; SLOTS],
    mix: f32,
    /// Volumen de cada canal en el mezclador.
    faders: [Fader; SLOTS],
    /// Muestras que dura un fundido.
    fade_len: u32,
    blip: Blip,
}

impl Chip {
    pub fn new(sample_rate: f64) -> Self {
        let mut chip = Self {
            pulses: [Pulse::new(); 2],
            triangle: Triangle::new(),
            noise: Noise::new(),
            dpcm: Dpcm::new(),
            timers: [f64::INFINITY; SLOTS],
            cycles_per_sample: CPU_HZ / sample_rate,
            levels: [0; SLOTS],
            mix: 0.0,
            faders: [Fader::new(); SLOTS],
            fade_len: (sample_rate * FADE_SECONDS).round() as u32,
            blip: Blip::new(),
        };
        // El nivel de reposo (el triángulo descansa en 15) es el punto de partida, no un salto.
        chip.levels = chip.current_levels();
        chip.mix = chip.mixed(chip.levels);
        chip
    }

    /// Pone el volumen de un canal en el mezclador. Si suena, llega con un fundido corto para
    /// no hacer clic. Si no, salta: su nivel de reposo solo cambiaría la componente continua,
    /// que no se oye, así que el cambio se absorbe sin mover la salida.
    pub fn set_volume(&mut self, slot: usize, volume: f32, sounding: bool) {
        let fader = &mut self.faders[slot];
        if fader.target() == volume {
            return;
        }
        if sounding {
            fader.glide(volume, self.fade_len);
        } else {
            fader.snap(volume);
            self.mix = self.mixed(self.levels);
        }
    }

    /// Calla un canal.
    pub fn silence(&mut self, slot: usize) {
        match slot {
            TRIANGLE => self.triangle.set(IDLE_PERIOD, false),
            NOISE => self.noise.set(15, false, 0),
            // Los samples empiezan en nivel 0; uno cortado a medias debe volver a él.
            DPCM if self.dpcm.is_playing() => {
                self.dpcm.stop();
                self.dpcm.set_level(0);
            }
            DPCM => (),
            _ => self.pulses[slot].set(IDLE_PERIOD, 0, 0),
        }
    }

    /// Prepara el canal para una nota nueva: el pulso reinicia su fase.
    pub fn attack(&mut self, slot: usize) {
        if let Some(pulse) = self.pulses.get_mut(slot) {
            pulse.reset_phase();
            self.timers[slot] = f64::INFINITY;
        }
    }

    /// Ajusta un canal de pulso, triángulo o ruido.
    pub fn set(&mut self, slot: usize, sound: &Sound) {
        let midi = sound.pitch + sound.tone;
        match slot {
            TRIANGLE => self.triangle.set(triangle_period(midi), sound.volume > 0),
            NOISE => {
                let period = sound.pitch.clamp(0.0, 15.0) as u8;
                self.noise.set(period, sound.timbre > 0, sound.volume);
            }
            DPCM => (),
            _ => {
                let duty = sound.timbre.clamp(0, 3) as u8;
                self.pulses[slot].set(pulse_period(midi), duty, sound.volume);
            }
        }
        if self.timers[slot].is_infinite() {
            self.timers[slot] = self.channel(slot).cycles_to_next();
        }
    }

    /// Empieza un sample a la velocidad `rate` (0..=15, acotada).
    pub fn start_sample(&mut self, sample: &[u8], rate: i32) {
        self.dpcm.start(sample, rate.clamp(0, 15) as u8);
        self.timers[DPCM] = self.dpcm.cycles_to_next();
    }

    pub fn sample_is_playing(&self) -> bool {
        self.dpcm.is_playing()
    }

    /// Genera la muestra `index` del bloque. Los canales inactivos no corren.
    pub fn run(&mut self, index: usize, active: [bool; SLOTS]) {
        let start = index as f64;
        let mut fading = false;
        for fader in &mut self.faders {
            fading |= fader.advance();
        }
        self.emit(start, fading);
        let mut next = [f64::INFINITY; SLOTS];
        for slot in 0..SLOTS {
            if active[slot] {
                next[slot] = self.timers[slot];
            }
        }
        loop {
            let mut slot = 0;
            for other in 1..SLOTS {
                if next[other] < next[slot] {
                    slot = other;
                }
            }
            let at = next[slot];
            if at >= self.cycles_per_sample {
                break;
            }
            self.channel_mut(slot).clock();
            next[slot] += self.channel(slot).cycles_to_next();
            let offset = (at / self.cycles_per_sample * POSITION_STEPS).floor() / POSITION_STEPS;
            self.emit(start + offset, false);
        }
        for slot in 0..SLOTS {
            if active[slot] {
                self.timers[slot] = next[slot] - self.cycles_per_sample;
            }
        }
    }

    /// Entrega el bloque generado con `run`.
    pub fn read(&mut self, out: &mut [f32]) {
        self.blip.read(out);
    }

    /// Nivel de un canal, de 0 a 1, con su volumen aplicado.
    pub fn level(&self, slot: usize) -> f32 {
        let max = if slot == DPCM { 127.0 } else { 15.0 };
        f32::from(self.levels[slot]) / max * self.faders[slot].value()
    }

    /// Registra en `pos` el salto de la mezcla, si algún nivel ha cambiado o si `fading`
    /// (un volumen se está moviendo).
    fn emit(&mut self, pos: f64, fading: bool) {
        let levels = self.current_levels();
        if fading || levels != self.levels {
            self.levels = levels;
            let mix = self.mixed(levels);
            self.blip.add_delta(pos, mix - self.mix);
            self.mix = mix;
        }
    }

    fn mixed(&self, levels: [u8; SLOTS]) -> f32 {
        nes_mix_gained(levels, self.faders.map(|fader| fader.value()))
    }

    fn current_levels(&self) -> [u8; SLOTS] {
        [
            self.pulses[0].level(),
            self.pulses[1].level(),
            self.triangle.level(),
            self.noise.level(),
            self.dpcm.level(),
        ]
    }

    fn channel(&self, slot: usize) -> &dyn Channel {
        match slot {
            TRIANGLE => &self.triangle,
            NOISE => &self.noise,
            DPCM => &self.dpcm,
            _ => &self.pulses[slot],
        }
    }

    fn channel_mut(&mut self, slot: usize) -> &mut dyn Channel {
        match slot {
            TRIANGLE => &mut self.triangle,
            NOISE => &mut self.noise,
            DPCM => &mut self.dpcm,
            _ => &mut self.pulses[slot],
        }
    }
}
