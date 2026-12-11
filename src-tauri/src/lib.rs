#[cfg(target_os = "macos")]
mod menu;
mod opened;
#[cfg(target_os = "macos")]
mod quit;
mod save;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::FsExt;

use opened::Opened;
use save::SaveError;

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

/// La ruta del archivo que se guarda, en la cabecera `path` (codificada como en una URL).
fn header_path(request: &tauri::ipc::Request<'_>) -> Option<PathBuf> {
    let raw = request.headers().get("path")?;
    let text = percent_encoding::percent_decode(raw.as_bytes())
        .decode_utf8()
        .ok()?;
    Some(PathBuf::from(text.into_owned()))
}

/// Los bytes que se guardan: el cuerpo tal cual o, si llegó como JSON, una lista de bytes.
fn body_bytes(request: &tauri::ipc::Request<'_>) -> Option<Vec<u8>> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Some(bytes.clone()),
        tauri::ipc::InvokeBody::Json(serde_json::Value::Array(values)) => values
            .iter()
            .map(|v| v.as_u64().and_then(|v| u8::try_from(v).ok()))
            .collect(),
        _ => None,
    }
}

/// Guarda una canción o un WAV sin dejarlo a medias (ver `save`). Solo en rutas que la aplicación
/// puede tocar: las que el usuario eligió en un diálogo o abrió desde el sistema.
#[tauri::command]
async fn save_file(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), SaveError> {
    let path = header_path(&request).ok_or_else(SaveError::not_allowed)?;
    let bytes = body_bytes(&request).ok_or_else(SaveError::not_allowed)?;
    tauri::async_runtime::spawn_blocking(move || {
        save::save_checked(&path, &bytes, |p| app.fs_scope().is_allowed(p))
    })
    .await
    .unwrap_or_else(|e| {
        Err(SaveError {
            kind: "other",
            message: e.to_string(),
        })
    })
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::on_event);
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(Pending::default())
        .invoke_handler(tauri::generate_handler![frontend_ready, save_file])
        .setup(|app| {
            // macOS: salir desde el Dock o al cerrar la sesión pasa por el cierre de la ventana.
            #[cfg(target_os = "macos")]
            quit::install(app.handle());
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
