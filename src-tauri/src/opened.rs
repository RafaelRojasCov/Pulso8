//! Archivos `.pulso8` que el sistema le pide abrir a la aplicación (doble clic).

use std::path::{Path, PathBuf};

pub const EXTENSION: &str = "pulso8";

/// Solo se abren canciones: cualquier otra ruta se ignora.
pub fn is_song(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case(EXTENSION))
}

/// El primer argumento de la línea de comandos (el 0 es el programa), si es una canción.
pub fn from_args<I: IntoIterator<Item = String>>(args: I) -> Option<PathBuf> {
    let path = PathBuf::from(args.into_iter().nth(1)?);
    is_song(&path).then_some(path)
}

/// Las rutas de una lista, ya filtradas: la primera que sea una canción.
pub fn first_song<I: IntoIterator<Item = PathBuf>>(paths: I) -> Option<PathBuf> {
    paths.into_iter().find(|path| is_song(path))
}

/// Qué se le ha pedido abrir y si la interfaz ya está lista para recibirlo.
#[derive(Debug, Default)]
pub struct Opened {
    ready: bool,
    pending: Option<PathBuf>,
}

impl Opened {
    /// Llega una petición. Si la interfaz ya escucha, se devuelve para avisarle;
    /// si no, se guarda hasta que diga que está lista.
    pub fn offer(&mut self, path: PathBuf) -> Option<PathBuf> {
        if self.ready {
            Some(path)
        } else {
            self.pending = Some(path);
            None
        }
    }

    /// La interfaz está lista: entrega lo que llegó antes.
    pub fn ready(&mut self) -> Option<PathBuf> {
        self.ready = true;
        self.pending.take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn only_song_extensions_count() {
        assert!(is_song(Path::new("/a/b/Bosque.pulso8")));
        assert!(is_song(Path::new("C:\\a\\Bosque.PULSO8")));
        assert!(!is_song(Path::new("/a/b/Bosque.wav")));
        assert!(!is_song(Path::new("/a/b/pulso8")));
        assert!(!is_song(Path::new("/a/b/Bosque.pulso8.exe")));
        assert!(!is_song(Path::new("")));
    }

    #[test]
    fn first_argument_after_the_program() {
        assert_eq!(
            from_args(args(&["pulso8", "/x/a.pulso8"])),
            Some(PathBuf::from("/x/a.pulso8"))
        );
        assert_eq!(from_args(args(&["pulso8"])), None);
        assert_eq!(from_args(args(&[])), None);
        // Solo el primero cuenta: el programa mismo o un segundo archivo no.
        assert_eq!(from_args(args(&["/x/a.pulso8"])), None);
        assert_eq!(from_args(args(&["pulso8", "--flag", "/x/a.pulso8"])), None);
        assert_eq!(from_args(args(&["pulso8", "/x/a.txt"])), None);
    }

    #[test]
    fn first_song_skips_other_files() {
        let paths = vec![PathBuf::from("/x/a.txt"), PathBuf::from("/x/b.pulso8")];
        assert_eq!(first_song(paths), Some(PathBuf::from("/x/b.pulso8")));
        assert_eq!(first_song(Vec::new()), None);
    }

    #[test]
    fn waits_for_the_interface_and_then_delivers_directly() {
        let mut opened = Opened::default();
        assert_eq!(opened.offer(PathBuf::from("/x/a.pulso8")), None);
        assert_eq!(opened.ready(), Some(PathBuf::from("/x/a.pulso8")));
        // Ya entregado: no se entrega dos veces.
        assert_eq!(opened.ready(), None);
        assert_eq!(
            opened.offer(PathBuf::from("/x/b.pulso8")),
            Some(PathBuf::from("/x/b.pulso8"))
        );
    }

    #[test]
    fn keeps_only_the_latest_request_before_ready() {
        let mut opened = Opened::default();
        opened.offer(PathBuf::from("/x/a.pulso8"));
        opened.offer(PathBuf::from("/x/b.pulso8"));
        assert_eq!(opened.ready(), Some(PathBuf::from("/x/b.pulso8")));
    }
}
