#[cfg(target_os = "macos")]
mod menu;
mod opened;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::FsExt;

use opened::Opened;

/// Evento con la ruta de una canción que el sistema pidió abrir con la aplicación ya en marcha.
const OPEN_EVENT: &str = "open-file";

type Pending = Mutex<Opened>;

/// Permite leer y escribir ese archivo, y lo da como texto a la interfaz.
fn allow(app: &AppHandle, path: &Path) -> Option<String> {
    let text = path.to_str()?.to_owned();
    app.fs_scope().allow_file(path).ok()?;
    Some(text)
}

fn offer(app: &AppHandle, path: PathBuf) {
    let ready = app
        .state::<Pending>()
        .lock()
        .ok()
        .and_then(|mut o| o.offer(path));
    if let Some(text) = ready.as_ref().and_then(|path| allow(app, path)) {
        let _ = app.emit(OPEN_EVENT, text);
    }
}

/// La interfaz ya escucha el evento: devuelve la canción con la que se abrió la aplicación, si hubo.
#[tauri::command]
fn frontend_ready(app: AppHandle, pending: State<'_, Pending>) -> Option<String> {
    let path = pending.lock().ok()?.ready()?;
    allow(&app, &path)
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::on_event);
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(Pending::default())
        .invoke_handler(tauri::generate_handler![frontend_ready])
        .setup(|app| {
            // Windows y Linux: el sistema pasa la canción como primer argumento.
            if let Some(path) = opened::from_args(std::env::args()) {
                offer(app.handle(), path);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al ejecutar Pulso8");

    app.run(|app, event| {
        // macOS: el sistema avisa con un evento, al arrancar y con la aplicación abierta.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &event {
            let paths = urls.iter().filter_map(|url| url.to_file_path().ok());
            if let Some(path) = opened::first_song(paths) {
                offer(app, path);
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}
