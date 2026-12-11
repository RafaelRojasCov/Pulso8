//! Guardar sin dejar archivos a medias.
//!
//! Se escribe una copia al lado del archivo, se fuerza al disco y se cambia por el original de una
//! vez (`rename`). Si algo falla antes del cambio, el archivo de antes queda intacto y la copia se
//! borra; si la aplicación muere a mitad, queda el archivo de antes y, como mucho, una copia oculta.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use serde::Serialize;

/// Por qué no se pudo guardar. La interfaz pone el texto en español según `kind`.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct SaveError {
    pub kind: &'static str,
    pub message: String,
}

impl SaveError {
    pub fn not_allowed() -> Self {
        Self {
            kind: "notAllowed",
            message: String::new(),
        }
    }
}

fn describe(error: &io::Error) -> SaveError {
    let kind = match error.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "storageFull",
        io::ErrorKind::PermissionDenied => "permissionDenied",
        io::ErrorKind::NotFound => "notFound",
        io::ErrorKind::ReadOnlyFilesystem => "readOnly",
        _ => "other",
    };
    SaveError {
        kind,
        message: error.to_string(),
    }
}

/// Guarda `bytes` en `path` si `allowed` lo permite (el alcance de archivos de la aplicación).
pub fn save_checked(
    path: &Path,
    bytes: &[u8],
    allowed: impl FnOnce(&Path) -> bool,
) -> Result<(), SaveError> {
    if !path.is_absolute() || !allowed(path) {
        return Err(SaveError::not_allowed());
    }
    write_atomic(path, bytes).map_err(|e| describe(&e))
}

pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    write_atomic_with(path, |file| file.write_all(bytes))
}

/// El archivo de verdad: a través de un enlace se escribe en su destino y el enlace sigue.
fn real_target(path: &Path) -> io::Result<PathBuf> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => fs::canonicalize(path),
        _ => Ok(path.to_path_buf()),
    }
}

/// Una copia oculta nueva en la misma carpeta (el cambio de nombre solo es atómico dentro de un disco).
fn create_temp(dir: &Path, name: &str) -> io::Result<(PathBuf, File)> {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let mut last = None;
    for _ in 0..64 {
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let temp = dir.join(format!(".{name}.{}-{n}.guardando", std::process::id()));
        match OpenOptions::new().write(true).create_new(true).open(&temp) {
            Ok(file) => return Ok((temp, file)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => last = Some(e),
            Err(e) => return Err(e),
        }
    }
    Err(last.unwrap_or_else(|| io::Error::other("sin nombre libre")))
}

fn write_atomic_with(
    path: &Path,
    fill: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    let target = real_target(path)?;
    let dir = match target.parent() {
        Some(dir) if !dir.as_os_str().is_empty() => dir,
        _ => Path::new("."),
    };
    let name = target
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "ruta sin nombre de archivo"))?
        .to_string_lossy()
        .into_owned();
    let (temp, mut file) = create_temp(dir, &name)?;

    let written = (|| {
        fill(&mut file)?;
        // Si había un archivo, el nuevo conserva sus permisos. No poder copiarlos no impide guardar.
        if let Ok(meta) = fs::metadata(&target) {
            let _ = file.set_permissions(meta.permissions());
        }
        // En macOS, `sync_all` es F_FULLFSYNC: llega al disco, no solo a su caché.
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, &target)
    })();
    if let Err(error) = written {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    sync_dir(dir);
    Ok(())
}

/// Que el cambio de nombre también llegue al disco. Si no se puede, el archivo ya está completo.
#[cfg(unix)]
fn sync_dir(dir: &Path) {
    if let Ok(dir) = File::open(dir) {
        let _ = dir.sync_all();
    }
}

#[cfg(not(unix))]
fn sync_dir(_dir: &Path) {}

#[cfg(test)]
mod tests {
    use super::*;

    /// Una carpeta nueva y vacía para cada prueba, que se borra al terminar.
    struct Folder(PathBuf);

    impl std::ops::Deref for Folder {
        type Target = Path;
        fn deref(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn folder() -> Folder {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "pulso8-save-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Folder(dir)
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn writes_a_new_file_and_leaves_nothing_else() {
        let dir = folder();
        let path = dir.join("Bosque.pulso8");
        write_atomic(&path, b"nueva").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"nueva");
        assert_eq!(names(&dir), vec!["Bosque.pulso8"]);
    }

    #[test]
    fn replaces_an_existing_file() {
        let dir = folder();
        let path = dir.join("Bosque.pulso8");
        fs::write(&path, b"vieja y mas larga").unwrap();
        write_atomic(&path, b"nueva").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"nueva");
        assert_eq!(names(&dir), vec!["Bosque.pulso8"]);
    }

    #[test]
    fn a_write_that_fails_halfway_leaves_the_old_file_untouched_and_no_temp() {
        let dir = folder();
        let path = dir.join("Bosque.pulso8");
        fs::write(&path, b"la cancion de antes").unwrap();
        let result = write_atomic_with(&path, |file| {
            file.write_all(b"la mit")?;
            Err(io::Error::new(io::ErrorKind::StorageFull, "disco lleno"))
        });
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::StorageFull);
        assert_eq!(fs::read(&path).unwrap(), b"la cancion de antes");
        assert_eq!(names(&dir), vec!["Bosque.pulso8"]);
    }

    #[test]
    fn a_rename_that_fails_removes_the_temp() {
        // El destino es una carpeta con algo dentro: no se puede cambiar un archivo por ella.
        let dir = folder();
        let target = dir.join("carpeta.pulso8");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("dentro"), b"x").unwrap();
        assert!(write_atomic(&target, b"nueva").is_err());
        assert_eq!(names(&dir), vec!["carpeta.pulso8"]);
        assert_eq!(fs::read(target.join("dentro")).unwrap(), b"x");
    }

    #[test]
    fn a_missing_folder_is_an_error_without_leftovers() {
        let dir = folder();
        let err =
            save_checked(&dir.join("no-existe").join("a.pulso8"), b"x", |_| true).unwrap_err();
        assert_eq!(err.kind, "notFound");
        assert_eq!(names(&dir), Vec::<String>::new());
    }

    #[test]
    fn a_path_outside_the_scope_is_refused_and_not_touched() {
        let dir = folder();
        let path = dir.join("ajeno.txt");
        fs::write(&path, b"de otro").unwrap();
        let mut asked = None;
        let err = save_checked(&path, b"pisado", |p| {
            asked = Some(p.to_path_buf());
            false
        })
        .unwrap_err();
        assert_eq!(err.kind, "notAllowed");
        assert_eq!(asked.as_deref(), Some(path.as_path()));
        assert_eq!(fs::read(&path).unwrap(), b"de otro");
        assert_eq!(names(&dir), vec!["ajeno.txt"]);
    }

    #[test]
    fn a_relative_path_is_refused_even_if_the_scope_would_allow_it() {
        let err = save_checked(Path::new("a.pulso8"), b"x", |_| true).unwrap_err();
        assert_eq!(err.kind, "notAllowed");
        assert!(!Path::new("a.pulso8").exists());
    }

    #[cfg(unix)]
    #[test]
    fn keeps_the_permissions_of_the_file_it_replaces() {
        use std::os::unix::fs::PermissionsExt;
        let dir = folder();
        let path = dir.join("a.pulso8");
        fs::write(&path, b"vieja").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        write_atomic(&path, b"nueva").unwrap();
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    #[cfg(unix)]
    #[test]
    fn through_a_link_it_writes_the_real_file_and_keeps_the_link() {
        let dir = folder();
        let real = dir.join("real.pulso8");
        let link = dir.join("enlace.pulso8");
        fs::write(&real, b"vieja").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        write_atomic(&link, b"nueva").unwrap();
        assert!(
            fs::symlink_metadata(&link)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(fs::read(&real).unwrap(), b"nueva");
        assert_eq!(names(&dir), vec!["enlace.pulso8", "real.pulso8"]);
    }

    #[test]
    fn error_kinds_the_interface_knows() {
        let kind = |k| describe(&io::Error::from(k)).kind;
        assert_eq!(kind(io::ErrorKind::StorageFull), "storageFull");
        assert_eq!(kind(io::ErrorKind::PermissionDenied), "permissionDenied");
        assert_eq!(kind(io::ErrorKind::NotFound), "notFound");
        assert_eq!(kind(io::ErrorKind::ReadOnlyFilesystem), "readOnly");
        assert_eq!(kind(io::ErrorKind::Other), "other");
    }
}
