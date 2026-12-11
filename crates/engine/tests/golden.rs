//! El lector de Rust acepta la canción que compila `src/song/compile.ts`.
//! El fichero lo regenera `UPDATE_GOLDEN=1 pnpm vitest run src/song/golden`.

use pulso8_engine::song::{Kind, Song};

const FIXTURE: &str = include_str!("../../../src/song/fixtures/compiled-golden.json");

#[test]
fn reads_the_words_compiled_by_typescript() {
    let words: Vec<i32> = FIXTURE
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .split(',')
        .map(|word| word.trim().parse().expect("palabra entera"))
        .collect();
    let mut song = Song::new();
    song.parse(&words).expect("el lector acepta la canción");

    assert_eq!(
        (song.bpm, song.loop_start, song.loop_end),
        (140.0, 0.0, 768.0)
    );
    assert!(song.tv && song.looping);
    let kinds: Vec<Kind> = song.tracks.iter().map(|t| t.kind).collect();
    assert_eq!(
        kinds,
        [
            Kind::Pulse,
            Kind::Pulse,
            Kind::Triangle,
            Kind::Noise,
            Kind::Dpcm
        ]
    );
    // 6 instrumentos de las pistas + 1 de patrón; el lector exige índices válidos.
    assert_eq!(song.instruments.len(), 7);
    // Gana la nota más aguda (76) y la anterior se corta donde empieza la siguiente.
    let lead: Vec<_> = song.notes.iter().filter(|n| n.track == 0).collect();
    assert_eq!(
        lead.iter()
            .map(|n| (n.start, n.end, n.pitch))
            .collect::<Vec<_>>(),
        [(0, 48, 76), (48, 144, 74)]
    );
    assert_eq!(lead[1].velocity, 9);
    // 2 de la melodía, 1 de la armonía, 1 del bajo, 2 de ruido y 1 de DPCM (dos a la vez se resuelven en una).
    assert_eq!(song.notes.len(), 7);
    assert!(song.notes.windows(2).all(|w| w[0].start <= w[1].start));
}
