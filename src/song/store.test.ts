import { describe, expect, test } from 'vitest';
import { createNote, createPattern, createSong } from './factory';
import { MAX_HISTORY, createStudioStore } from './store';

function setup() {
  const store = createStudioStore();
  const s = () => store.getState();
  const addNote = (start: number) =>
    s().edit((song) => {
      song.patterns[0]!.notes.push(createNote({ trackId: song.tracks[0]!.id, start, length: 24, pitch: 60 }));
    });
  return { store, s, addNote };
}

describe('historial', () => {
  test('deshacer y rehacer', () => {
    const { s, addNote } = setup();
    addNote(0);
    addNote(24);
    expect(s().song.patterns[0]!.notes).toHaveLength(2);
    s().undo();
    expect(s().song.patterns[0]!.notes).toHaveLength(1);
    s().redo();
    expect(s().song.patterns[0]!.notes).toHaveLength(2);
    expect([s().canUndo, s().canRedo]).toEqual([true, false]);
  });

  test('una edición que no cambia nada no deja paso', () => {
    const { s } = setup();
    s().edit((song) => {
      song.title = song.title;
    });
    s().edit(() => {});
    expect(s().canUndo).toBe(false);
    expect(s().dirty).toBe(false);
  });

  test('una edición nueva borra lo rehacible', () => {
    const { s, addNote } = setup();
    addNote(0);
    s().undo();
    expect(s().canRedo).toBe(true);
    addNote(48);
    expect(s().canRedo).toBe(false);
    s().redo();
    expect(s().song.patterns[0]!.notes.map((n) => n.start)).toEqual([48]);
  });

  test('deshacer llega a 200 pasos', () => {
    const { s, addNote } = setup();
    for (let i = 0; i < MAX_HISTORY + 20; i++) addNote(i);
    let undone = 0;
    while (s().canUndo) {
      s().undo();
      undone++;
    }
    expect(undone).toBe(200);
    expect(s().song.patterns[0]!.notes).toHaveLength(20);
  });

  test('un arrastre es un solo paso', () => {
    const { s, addNote } = setup();
    addNote(0);
    s().beginGesture();
    for (let i = 1; i <= 10; i++) {
      s().edit((song) => {
        song.patterns[0]!.notes[0]!.start = i * 24;
      });
    }
    expect(s().song.patterns[0]!.notes[0]!.start).toBe(240);
    s().endGesture();
    s().undo();
    expect(s().song.patterns[0]!.notes[0]!.start).toBe(0);
    s().undo();
    expect(s().song.patterns[0]!.notes).toHaveLength(0);
  });

  test('un arrastre que no cambia nada no deja paso', () => {
    const { s } = setup();
    s().beginGesture();
    s().endGesture();
    expect(s().canUndo).toBe(false);
  });
});

describe('dirty', () => {
  test('deshacer hasta lo guardado deja la canción limpia', () => {
    const { s, addNote } = setup();
    expect(s().dirty).toBe(false);
    addNote(0);
    expect(s().dirty).toBe(true);
    s().markSaved(s().song);
    expect(s().dirty).toBe(false);
    addNote(24);
    expect(s().dirty).toBe(true);
    s().undo();
    expect(s().dirty).toBe(false);
    s().undo();
    expect(s().dirty).toBe(true);
    s().redo();
    expect(s().dirty).toBe(false);
  });

  test('lo que se editó mientras se guardaba sigue sin guardar', () => {
    const { s, addNote } = setup();
    addNote(0);
    const serialized = s().song;
    addNote(24);
    s().markSaved(serialized);
    expect(s().dirty).toBe(true);
    s().undo();
    expect(s().dirty).toBe(false);
  });

  test('replaceSong puede dejar la canción como sin guardar', () => {
    const { s } = setup();
    const other = createSong();
    s().replaceSong(other, { dirty: true });
    expect(s().song).toBe(other);
    expect(s().dirty).toBe(true);
    s().markSaved(other);
    expect(s().dirty).toBe(false);
  });

  test('replaceSong borra el historial y deja limpio', () => {
    const { s, addNote } = setup();
    addNote(0);
    const other = createSong();
    s().replaceSong(other);
    expect(s().song).toBe(other);
    expect([s().dirty, s().canUndo, s().canRedo]).toEqual([false, false, false]);
    s().undo();
    expect(s().song).toBe(other);
  });
});

describe('selección', () => {
  test('siempre apunta a una pista y un patrón que existen', () => {
    const { s } = setup();
    const second = createPattern('Patrón 2', 2);
    s().edit((song) => {
      song.patterns.push(second);
    });
    s().selectPattern(second.id);
    expect(s().selectedPatternId).toBe(second.id);
    s().selectPattern('nope');
    s().selectTrack('nope');
    expect(s().selectedPatternId).toBe(second.id);
    s().undo();
    expect(s().selectedPatternId).toBe(s().song.patterns[0]!.id);
    s().redo();
    s().selectPattern(second.id);
    s().edit((song) => {
      song.patterns.pop();
    });
    expect(s().selectedPatternId).toBe(s().song.patterns[0]!.id);
  });

  test('replaceSong recoloca la selección en la canción nueva', () => {
    const { s } = setup();
    const other = createSong();
    s().replaceSong(other);
    expect(s().selectedTrackId).toBe(other.tracks[0]!.id);
    expect(s().selectedPatternId).toBe(other.patterns[0]!.id);
  });
});

describe('golpe seleccionado', () => {
  const noiseId = (s: () => ReturnType<ReturnType<typeof createStudioStore>['getState']>) => s().song.tracks[3]!.id;

  test('empieza en 0, se elige dentro del kit y se ignora lo de fuera', () => {
    const { s } = setup();
    expect(s().selectedHit).toBe(0);
    s().selectTrack(noiseId(s));
    s().selectHit(1);
    expect(s().selectedHit).toBe(1);
    s().selectHit(2);
    s().selectHit(-1);
    s().selectHit(0.5);
    expect(s().selectedHit).toBe(1);
  });

  test('en pistas melódicas no hay golpes', () => {
    const { s } = setup();
    s().selectHit(1);
    expect(s().selectedHit).toBe(0);
  });

  test('cambiar de pista lo reinicia; volver a elegir la misma, no', () => {
    const { s } = setup();
    s().selectTrack(noiseId(s));
    s().selectHit(1);
    s().selectTrack(noiseId(s));
    expect(s().selectedHit).toBe(1);
    s().selectTrack(s().song.tracks[4]!.id);
    expect(s().selectedHit).toBe(0);
  });

  test('si el kit se acorta o se cambia la canción, sigue dentro del kit', () => {
    const { s } = setup();
    s().selectTrack(noiseId(s));
    s().selectHit(1);
    s().edit((song) => {
      song.tracks[3]!.kit!.pop();
    });
    expect(s().selectedHit).toBe(0);
    s().replaceSong(createSong());
    expect([s().selectedTrackId, s().selectedHit]).toEqual([s().song.tracks[0]!.id, 0]);
  });
});
