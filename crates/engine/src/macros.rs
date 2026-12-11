//! Secuencias de instrumento: valores que avanzan a 60 pasos por segundo.

use std::ops::Range;

/// Pasos máximos de una secuencia.
pub const MAX_STEPS: usize = 32;

/// Una secuencia. Con salida, lo anterior a ella se sostiene mientras dura la nota.
#[derive(Debug, Clone, Copy)]
pub struct Sequence {
    values: [i16; MAX_STEPS],
    len: usize,
    loop_start: Option<usize>,
    release: Option<usize>,
}

impl Sequence {
    /// Lee `values` (hasta `MAX_STEPS`; el resto se ignora). Un loop o una salida
    /// fuera de la secuencia equivalen a no tenerlos.
    pub fn new(values: &[i32], loop_start: i32, release: i32) -> Self {
        let len = values.len().min(MAX_STEPS);
        let mut steps = [0; MAX_STEPS];
        for (step, value) in steps.iter_mut().zip(values) {
            *step = (*value).clamp(i16::MIN.into(), i16::MAX.into()) as i16;
        }
        let inside = |index: i32| usize::try_from(index).ok().filter(|i| *i < len);
        Self {
            values: steps,
            len,
            loop_start: inside(loop_start),
            release: inside(release),
        }
    }

    pub fn has_release(&self) -> bool {
        self.release.is_some()
    }
}

/// Posición de una voz dentro de una secuencia. La secuencia se pasa en cada llamada
/// porque puede cambiar por otra mientras la voz suena.
#[derive(Debug, Clone, Copy, Default)]
pub struct Cursor {
    index: usize,
    released: bool,
}

impl Cursor {
    /// Pasos por los que se mueve ahora: la parte sostenida o la de salida.
    fn bounds(&self, sequence: &Sequence) -> Range<usize> {
        match sequence.release {
            Some(release) if self.released => release..sequence.len,
            Some(release) => 0..release,
            None => 0..sequence.len,
        }
    }

    /// Valor actual, o `empty` si no hay pasos.
    pub fn value(&self, sequence: &Sequence, empty: i32) -> i32 {
        let bounds = self.bounds(sequence);
        if bounds.is_empty() {
            return empty;
        }
        i32::from(sequence.values[self.index.clamp(bounds.start, bounds.end - 1)])
    }

    /// Avanza un paso. Devuelve falso si la salida ya había llegado a su último valor.
    pub fn advance(&mut self, sequence: &Sequence) -> bool {
        let bounds = self.bounds(sequence);
        if self.index + 1 < bounds.end {
            self.index += 1;
        } else if self.released {
            return false;
        } else if let Some(start) = sequence.loop_start.filter(|s| *s < bounds.end) {
            self.index = start;
        }
        true
    }

    /// Salta a la parte de salida, si la hay.
    pub fn release(&mut self, sequence: &Sequence) {
        if let Some(release) = sequence.release {
            self.index = release;
            self.released = true;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(cursor: &mut Cursor, sequence: &Sequence, steps: usize) -> Vec<i32> {
        (0..steps)
            .map(|_| {
                let value = cursor.value(sequence, -99);
                cursor.advance(sequence);
                value
            })
            .collect()
    }

    #[test]
    fn loops_while_held_and_then_plays_the_release() {
        let sequence = Sequence::new(&[15, 12, 8, 4, 0], 1, 3);
        let mut cursor = Cursor::default();
        assert_eq!(play(&mut cursor, &sequence, 7), [15, 12, 8, 12, 8, 12, 8]);
        cursor.release(&sequence);
        assert_eq!(cursor.value(&sequence, 15), 4);
        assert!(cursor.advance(&sequence));
        assert_eq!(cursor.value(&sequence, 15), 0);
        assert!(!cursor.advance(&sequence));
        assert_eq!(cursor.value(&sequence, 15), 0);
    }

    #[test]
    fn without_loop_holds_the_last_value() {
        let sequence = Sequence::new(&[3, 2, 1], -1, -1);
        assert_eq!(play(&mut Cursor::default(), &sequence, 5), [3, 2, 1, 1, 1]);
        let sequence = Sequence::new(&[3, 2, 1], -1, 2);
        assert_eq!(play(&mut Cursor::default(), &sequence, 4), [3, 2, 2, 2]);
    }

    #[test]
    fn release_without_release_part_keeps_looping() {
        let sequence = Sequence::new(&[1, 2], 0, -1);
        let mut cursor = Cursor::default();
        cursor.release(&sequence);
        assert_eq!(play(&mut cursor, &sequence, 4), [1, 2, 1, 2]);
    }

    #[test]
    fn empty_sequence_gives_the_default() {
        let sequence = Sequence::new(&[], -1, -1);
        assert_eq!(play(&mut Cursor::default(), &sequence, 2), [-99, -99]);
    }

    #[test]
    fn loop_or_release_outside_the_sequence_is_ignored() {
        for outside in [2, 99, -7, i32::MIN, i32::MAX] {
            let sequence = Sequence::new(&[1, 2], outside, outside);
            assert!(!sequence.has_release());
            assert_eq!(play(&mut Cursor::default(), &sequence, 4), [1, 2, 2, 2]);
        }
    }

    #[test]
    fn loop_inside_the_release_does_not_apply_while_held() {
        let sequence = Sequence::new(&[1, 2, 3, 4], 3, 2);
        assert_eq!(play(&mut Cursor::default(), &sequence, 4), [1, 2, 2, 2]);
    }

    #[test]
    fn cursor_survives_a_shorter_sequence() {
        let mut cursor = Cursor::default();
        play(&mut cursor, &Sequence::new(&[0; 32], -1, -1), 40);
        let short = Sequence::new(&[7, 5], 0, -1);
        assert_eq!(cursor.value(&short, 0), 5);
        cursor.advance(&short);
        assert_eq!(cursor.value(&short, 0), 7);
    }
}
